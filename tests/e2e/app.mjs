#!/usr/bin/env node
// Browser-Test der eigenständigen Web-App: Installationsseite, eigenes Lager ohne Netz, Sicherung,
// später mit dem Heimserver zusammenführen. Die Seite läuft dabei unter ihrer echten Adresse (github.io, nachgestellt),
// damit auch die Herkunftsprüfung des Heimservers mitgetestet wird. Beim Abgleich per QR-Code „filmt“ jedes Gerät den
// Bildschirm des anderen (nachgestellte Kamera); Lesen des Codes, Verbindung und Abgleich sind echt.
//
//   npm run build && npm run build:app && npm run test:app
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { HTTPS_PORT, loadPlaywright, ROOT, startHeimserver } from "./hilfen.mjs";

const BASE = "/mb-logistics/app/";
const SITE = "https://pr3mutos88.github.io";
const DIST = join(ROOT, "dist-app");
const BACKUP = join(ROOT, "tests/fixtures/backup.json");
const BILDER = process.env.BILDER; // Ordner für Bildschirmfotos (freiwillig)
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
if (!existsSync(join(DIST, "index.html"))) {
  console.error("dist-app/ fehlt – bitte zuerst: npm run build:app");
  process.exit(1);
}

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".txt": "text/plain" };
/** Wie GitHub Pages: nur Dateien unter /mb-logistics/app/, keine Umleitung unbekannter Pfade auf die App. */
function datei(pathname) {
  if (!pathname.startsWith(BASE)) return null;
  const f = join(DIST, pathname.slice(BASE.length) || "index.html");
  return f.startsWith(DIST) && existsSync(f) && statSync(f).isFile() ? { body: readFileSync(f), type: types[extname(f)] || "application/octet-stream" } : null;
}
const web = createServer((req, res) => {
  const f = datei(new URL(req.url, "http://x").pathname);
  res.writeHead(f ? 200 : 404, { "Content-Type": f?.type || "text/plain" });
  res.end(f?.body);
});
await new Promise((ok) => web.listen(0, "127.0.0.1", ok));

let failures = 0;
const errors = [];
const NUR = process.env.NUR; // nur Prüfungen, deren Name damit beginnt
async function check(name, fn) {
  if (NUR && !name.startsWith(NUR)) return;
  try {
    await fn();
    console.log(`  ✔ ${name}`);
  } catch (error) {
    failures++;
    if (BILDER)
      for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries())
        await p.screenshot({ path: join(BILDER, `fehler-${failures}-${i}.png`) }).catch(() => undefined);
    console.log(`  ✖ ${name}\n      ${String(error?.message || error).split("\n").slice(0, 3).join("\n      ")}`);
  }
}
const expect = (cond, message) => { if (!cond) throw new Error(message); };

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,WebRtcHideLocalIpsWithMdns"] });
const dataDir = mkdtempSync(join(tmpdir(), "mb-e2e-app-"));
let hs = await startHeimserver(dataDir);

async function iphone({ installed, github = true }) {
  const ctx = await browser.newContext({
    viewport: { width: 393, height: 760 }, userAgent: IPHONE, hasTouch: true, deviceScaleFactor: BILDER ? 2 : 1, ignoreHTTPSErrors: true, locale: "de-DE",
    serviceWorkers: github ? "block" : "allow", acceptDownloads: true,
  });
  if (installed) await ctx.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await ctx.addInitScript(() => {
    const kamera = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    const g = kamera.getContext("2d");
    let bild = null;
    const malen = () => {
      g.fillStyle = "#777";
      g.fillRect(0, 0, 1280, 720);
      if (bild) g.setTransform(0.98, 0.08, -0.08, 0.98, 400, 90), g.drawImage(bild, 0, 0, 480, 480), g.setTransform(1, 0, 0, 1, 0, 0);
    };
    window.__filmen = async (svg) => {
      if (!svg) return void (bild = null);
      const img = new Image();
      img.src = "data:image/svg+xml," + encodeURIComponent(svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"'));
      await img.decode();
      bild = img;
    };
    const medien = navigator.mediaDevices || {};
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: medien });
    medien.getUserMedia = async () => {
      setInterval(malen, 100);
      malen();
      return kamera.captureStream(10);
    };
  });
  if (github)
    await ctx.route(`${SITE}/**`, (route) => {
      const f = datei(new URL(route.request().url()).pathname);
      return route.fulfill(f ? { body: f.body, contentType: f.type } : { status: 404, body: "" });
    });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("response", (r) => r.status() === 404 && errors.push(`404: ${r.url()}`));
  await page.goto((github ? SITE : `http://localhost:${web.address().port}`) + BASE);
  const vis = page.locator(".tab-page:not([hidden])");
  const d = {
    ctx, page, vis,
    tab: (t) => page.locator("nav.tabs button", { hasText: t }).first().click(),
    tile: () => page.locator(".statusbar > div").first().innerText(),
    ok: () => page.getByRole("button", { name: "OK", exact: true }).click(),
    bild: (name) => BILDER && page.screenshot({ path: join(BILDER, `${name}.png`) }),
    async platz(code, name) {
      await d.tab("Stammdaten");
      await vis.locator("button:visible", { hasText: "Lagerplätze" }).first().click();
      if (!(await page.locator("#addLocationCode").isVisible())) await vis.locator("summary:visible", { hasText: "Lagerplatz anlegen" }).click();
      await page.locator("#addLocationCode").fill(code);
      await page.locator("#addLocationName").fill(name);
      await vis.getByRole("button", { name: "Lagerplatz speichern" }).click();
      await vis.locator(".loclist", { hasText: name }).waitFor();
      await vis.locator("button:visible", { hasText: "Artikel" }).first().click();
    },
    async artikel(name, sku, barcode = "") {
      await d.tab("Stammdaten");
      if (!(await page.locator("#addItemName").isVisible())) await vis.locator("summary", { hasText: "Artikel anlegen" }).click();
      await page.locator("#addItemName").fill(name);
      await page.locator("#addItemSku").fill(sku);
      if (barcode) await page.locator("#addItemBarcode").fill(barcode);
      await vis.getByRole("button", { name: "Artikel speichern" }).click();
      await vis.locator("article", { hasText: name }).first().waitFor();
    },
    async einlagern(name, menge) {
      await d.tab("Bestand");
      await vis.locator(".search input").first().fill(name);
      await vis.locator("article.item").first().getByRole("button", { name: "Einlagern" }).click();
      const platz = page.locator(".booking-modal select").nth(1);
      await d.bild("einlagern");
      if (!(await platz.inputValue())) await platz.selectOption({ index: 1 });
      await page.locator(".booking-modal input[inputmode=decimal]").fill(String(menge));
      await page.locator(".booking-modal .primary").click();
      await d.ok();
    },
    async bestand(name) {
      await d.tab("Bestand");
      await vis.locator(".search input").first().fill(name);
      await page.waitForTimeout(200);
      return vis.locator("article.item .qty strong").allInnerTexts();
    },
    async verbinden() {
      await d.tab("Sicherung");
      const box = vis.locator(".homeserver-option");
      await box.waitFor();
      await page.waitForTimeout(150);
      if (!(await box.locator("input").first().isVisible())) await box.locator("summary").first().click();
      await box.locator("input").nth(0).fill(`localhost:${HTTPS_PORT}`);
      await box.locator("input").nth(1).fill("test-schl");
      await box.getByRole("button", { name: /synchronisieren/i }).click();
    },
    async fertig() {
      await vis.locator(".homesync-status").waitFor();
      await page.waitForFunction(() => ![...document.querySelectorAll(".homesync .primary")].some((b) => b.textContent.includes("Synchronisiere …")));
      return vis.locator(".homesync-status").innerText();
    },
  };
  return d;
}

console.log("MB Logistics – Browser-Test der eigenständigen Web-App");
try {
  await check("Im iPhone-Browser erscheint zuerst die Installationsseite, Ausprobieren ist möglich", async () => {
    const d = await iphone({ installed: false });
    await d.page.getByRole("heading", { name: "Auf den Home-Bildschirm legen" }).waitFor();
    expect((await d.page.locator("nav.tabs").count()) === 0, "App schon sichtbar");
    await d.bild("installieren");
    await d.page.getByRole("button", { name: "Nur im Browser ausprobieren" }).click();
    await d.page.locator("nav.tabs").waitFor();
    await d.page.locator(".trial-banner").waitFor();
    await d.ctx.close();
  });

  await check("Vom Home-Bildschirm: startet und bucht ohne Netz, Daten bleiben, Handbuch ist offline da", async () => {
    const d = await iphone({ installed: true, github: false });
    await d.page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) location.reload();
    });
    await d.page.waitForFunction(() => navigator.serviceWorker.controller);
    await d.ctx.setOffline(true);
    web.closeAllConnections();
    await d.page.reload();
    await d.platz("K1", "Keller");
    await d.artikel("Cola", "A-1");
    await d.einlagern("Cola", 3);
    await d.page.reload();
    expect((await d.bestand("Cola")).join() === "3", `Bestand ${await d.bestand("Cola")}`);
    await d.page.locator(".footer-link").click();
    await d.page.getByRole("heading", { name: "Inhaltsverzeichnis" }).waitFor();
    await d.page.getByRole("link", { name: /Zurück zur App/ }).click();
    await d.page.locator("nav.tabs").waitFor();
    await d.ctx.close();
  });

  await check("Schmales iPhone, dunkel: Fußzeile ohne Überlappung, Felder lesbar, keine hellen Flächen", async () => {
    const d = await iphone({ installed: true });
    await d.page.locator(".theme-toggle").click();
    await d.page.waitForTimeout(500); // Farbübergang abwarten
    const fuss = await d.page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { link: r(".footer-link").right, knopf: r(".footer button").left, hoehe: r(".footer button").height };
    });
    expect(fuss.link < fuss.knopf && fuss.hoehe < 44, `Fußzeile: ${JSON.stringify(fuss)}`);
    const hell = await d.page.evaluate(() =>
      [...document.querySelectorAll(".tab-page:not([hidden]) button")]
        .filter((b) => getComputedStyle(b).backgroundColor.match(/\d+/g).slice(0, 3).every((n) => n > 180) && !/, 0\)$/.test(getComputedStyle(b).backgroundColor))
        .map((b) => b.textContent),
    );
    expect(!hell.length, `Helle Knöpfe: ${hell}`);
    await d.tab("Stammdaten");
    await d.vis.locator("summary", { hasText: "Artikel anlegen" }).click();
    const felder = await d.page.evaluate(() =>
      [...document.querySelectorAll(".formdetails[open] .formgrid :is(input:not([type=checkbox]), select, textarea)")].map((f) => getComputedStyle(f).fontSize),
    );
    expect(felder.length > 7 && felder.every((f) => f === "14px"), `Schriftgrößen: ${felder}`);
    expect(/maximum-scale=1/.test(await d.page.locator('meta[name="viewport"]').getAttribute("content")), "Safari würde beim Antippen vergrößern");
    const haken = await d.vis.locator(".formdetails[open] input[type=checkbox]").boundingBox();
    expect(haken.width <= 24, `Kästchen ${haken.width} px`);
    for (const id of ["addItemSku", "addItemBarcode"])
      expect((await d.page.locator(`#${id}`).getAttribute("autocorrect")) === "off", `Autokorrektur bei ${id}`);
    await d.artikel("Kabelbinder", "VB-0001");
    const symbol = await d.vis.locator(".item-manage .itemicon").evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(symbol.match(/\d+/g).every((n) => n < 120), `Artikelsymbol ${symbol}`);
    await d.bild("dunkel-artikel");
    await d.platz("R01", "Regal");
    const linie = await d.vis.locator(".loc").evaluate((e) => getComputedStyle(e).borderBottomColor).catch(() => "");
    expect(!linie || linie.match(/\d+/g).every((n) => n < 120), `Trennlinie ${linie}`);
    await d.ctx.close();
  });

  const A = await iphone({ installed: true });
  let datei1;
  await check("Eigenes Lager anlegen, Sicherung speichern, Kachel zeigt sie an", async () => {
    await A.bild("start");
    const breite = await A.page.evaluate(() => Math.max(...[...document.querySelectorAll(".tab-page:not([hidden]) button")].map((b) => b.getBoundingClientRect().right)));
    expect(breite <= 393, `Knöpfe ragen bis ${Math.round(breite)} px über den Rand`);
    expect(/Letzte Sicherung\s+Noch nie/.test(await A.tile()), await A.tile());
    await A.platz("K1", "Keller");
    await A.artikel("Cola", "A-1", "4006381333931");
    await A.artikel("Tee", "A-2");
    await A.einlagern("Cola", 3);
    await A.einlagern("Tee", 4);
    await A.tab("Sicherung");
    await A.vis.locator(".homeserver-option").waitFor();
    await A.bild("sicherung");
    const [download] = await Promise.all([A.page.waitForEvent("download"), A.vis.getByRole("button", { name: "Sicherung speichern" }).click()]);
    datei1 = await download.path();
    expect(JSON.parse(readFileSync(datei1, "utf8")).movements.length === 2, "Buchungen fehlen in der Sicherung");
    expect(/heute/.test(await A.tile()), await A.tile());
  });

  await check("Umzug auf ein neues Gerät mit der Sicherungsdatei", async () => {
    const n = await iphone({ installed: true });
    await n.tab("Sicherung");
    await n.page.locator('input[type="file"]').setInputFiles(datei1);
    await n.page.getByRole("button", { name: "Einspielen" }).click();
    await n.page.waitForFunction(() => document.querySelectorAll(".statusbar strong")[1]?.textContent === "2");
    expect((await n.bestand("Tee")).join() === "4", "Bestand fehlt");
    await n.ctx.close();
  });

  await check("Erinnerung an die Sicherung nach 30 Tagen, „Später“ blendet sie aus", async () => {
    const n = await iphone({ installed: true });
    await n.tab("Sicherung");
    await n.page.locator('input[type="file"]').setInputFiles(BACKUP);
    await n.page.getByRole("button", { name: "Einspielen" }).click();
    await n.page.waitForFunction(() => Number(document.querySelectorAll(".statusbar strong")[1]?.textContent) > 0);
    await n.page.waitForTimeout(300);
    const hinweis = n.page.locator(".update-banner", { hasText: "Noch keine Sicherung" });
    expect((await n.page.locator(".update-banner").count()) === 0, "Erinnerung direkt nach dem Einspielen einer Sicherung");
    await n.page.evaluate(() => localStorage.removeItem("mb-logistics-last-backup"));
    await n.page.reload();
    await hinweis.waitFor();
    await n.bild("erinnerung");
    await hinweis.getByRole("button", { name: "Später" }).click();
    await n.page.reload();
    await n.page.locator("nav.tabs").waitFor();
    await n.page.waitForTimeout(500);
    expect((await hinweis.count()) === 0, "Hinweis noch da");
    await n.ctx.close();
  });

  const B = await iphone({ installed: true });
  await check("Ein anderes Gerät bringt sein Lager auf den leeren Heimserver", async () => {
    await B.platz("K1", "Keller");
    await B.artikel("Limo", "A-1", "4006381333931");
    await B.einlagern("Limo", 10);
    await B.verbinden();
    const text = await B.fertig();
    expect(text.includes("Synchronisiert"), text);
  });

  await check("Zusammenführen: Abbrechen ändert nichts, danach zählen beide Bestände zusammen", async () => {
    await A.verbinden();
    await A.page.getByRole("button", { name: "Zusammenführen" }).waitFor();
    await A.page.waitForTimeout(300);
    await A.bild("zusammenfuehren");
    await A.page.locator(".confirm-actions").getByRole("button", { name: "Abbrechen" }).click();
    expect((await A.bestand("Cola")).join() === "3", "Abbrechen hat Daten verändert");
    await A.verbinden();
    await A.page.getByRole("button", { name: "Zusammenführen" }).click();
    await A.page.locator(".confirm-actions").waitFor({ state: "detached" });
    const text = await A.fertig();
    expect(/Synchronisiert/.test(text) && !/nicht übernommen/.test(text), text);
    await A.bild("verbunden");
    expect((await A.bestand("Limo")).join() === "13", `Limo: ${await A.bestand("Limo")}`);
    expect((await A.bestand("Tee")).join() === "4", `Tee: ${await A.bestand("Tee")}`);
    expect((await A.bestand("Cola")).length === 0, "Cola ist noch ein eigener Artikel");
    expect(/Letzter Abgleich/.test(await A.tile()), await A.tile());
    await B.verbinden();
    await B.fertig();
    await B.page.waitForFunction(() => document.querySelectorAll(".statusbar strong")[1]?.textContent === "2");
    expect((await B.bestand("Limo")).join() === "13", `Gerät B, Limo: ${await B.bestand("Limo")}`);
    expect((await B.bestand("Tee")).join() === "4", "Gerät B, Tee fehlt");
  });

  await check("Nur Heimserver: ersetzt das Lager dieses Geräts", async () => {
    const n = await iphone({ installed: true });
    await n.artikel("Fremd", "X");
    await n.verbinden();
    await n.page.getByRole("button", { name: "Nur Heimserver" }).click();
    await n.fertig();
    expect((await n.bestand("Limo")).join() === "13", "Stand des Heimservers fehlt");
    expect((await n.bestand("Fremd")).length === 0, "Eigener Artikel noch da");
    await n.ctx.close();
  });
  const film = async (von, nach) => nach.page.evaluate((svg) => window.__filmen(svg), await von.page.locator(".peer-qr").evaluate((e) => e.outerHTML));
  /** erstes zeigt, zweites scannt, erstes scannt zurück */
  async function koppeln(erstes, zweites) {
    for (const d of [erstes, zweites]) {
      await d.page.evaluate(() => window.__filmen(null));
      await d.tab("Sicherung");
    }
    await erstes.vis.getByRole("button", { name: "Code anzeigen" }).click();
    await erstes.page.locator(".peer-qr").waitFor();
    await zweites.vis.getByRole("button", { name: "Code scannen" }).click();
    await film(erstes, zweites);
    await zweites.page.locator(".peer-qr").waitFor();
    await erstes.page.getByRole("button", { name: "Weiter: Code des anderen Geräts scannen" }).click();
    await film(zweites, erstes);
  }
  const verbunden = (...ds) => Promise.all(ds.map((d) => d.vis.locator(".peerbox .homesync-status.ok", { hasText: "Verbunden mit" }).waitFor()));
  const warteBestand = async (d, name, menge) => {
    await d.tab("Bestand");
    await d.vis.locator(".search input").first().fill(name);
    await d.vis.locator("article.item .qty strong", { hasText: new RegExp(`^${menge}$`) }).waitFor();
  };
  const P = await iphone({ installed: true }), Q = await iphone({ installed: true });
  await check("QR-Code: neues Gerät übernimmt das Lager, danach gehen Buchungen in beide Richtungen sofort mit", async () => {
    for (const [d, name] of [[P, "Max iPhone"], [Q, "iPad"]]) {
      await d.tab("Sicherung");
      await d.vis.getByPlaceholder("z. B. Max (iPhone)").fill(name);
    }
    await P.platz("K1", "Keller");
    await P.artikel("Milch", "M-1");
    await P.einlagern("Milch", 4);
    await P.tab("Sicherung");
    await P.vis.locator(".peerbox").scrollIntoViewIfNeeded();
    await P.bild("qr-start");
    await koppeln(P, Q);
    await verbunden(P, Q);
    await Q.vis.getByText("Verbunden mit „Max iPhone“").waitFor();
    await Q.bild("qr-verbunden");
    expect((await Q.bestand("Milch")).join() === "4", "Bestand fehlt auf dem zweiten Gerät");
    await Q.einlagern("Milch", 2);
    await warteBestand(P, "Milch", 6);
    await P.einlagern("Milch", 1);
    await warteBestand(Q, "Milch", 7);
  });

  await check("QR-Code: Trennen, ohne Verbindung weiterarbeiten, mit vertauschten Rollen neu scannen", async () => {
    await Q.tab("Sicherung");
    await Q.vis.getByRole("button", { name: "Verbindung trennen" }).click();
    await P.page.locator(".notice", { hasText: "„iPad“ hat die Verbindung beendet" }).waitFor();
    await P.einlagern("Milch", 1);
    await Q.einlagern("Milch", 2);
    await Q.artikel("Brot", "B-1");
    await Q.page.waitForTimeout(700);
    expect((await P.bestand("Milch")).join() === "8", "Trennen hat nicht gewirkt");
    await koppeln(Q, P);
    await verbunden(P, Q);
    await warteBestand(P, "Milch", 10);
    await warteBestand(Q, "Milch", 10);
    expect((await P.page.locator(".statusbar strong").nth(1).innerText()) === "2", "Neuer Artikel fehlt");
  });

  await check("QR-Code: Schließt ein Gerät die App, sagt das andere es und behält alles", async () => {
    await Q.page.close();
    await P.page.locator(".notice", { hasText: "Verbindung zu „iPad“ beendet" }).waitFor({ timeout: 45000 });
    expect((await P.bestand("Milch")).join() === "10", "Bestand hat sich geändert");
  });

  const N = await iphone({ installed: true });
  await check("QR-Code: falscher Code wird erklärt, zwei fremde Lager abbrechen oder zusammenführen", async () => {
    const n = N;
    await n.platz("K1", "Keller");
    await n.artikel("Milch", "Z-9");
    await n.einlagern("Milch", 5);
    await n.tab("Sicherung");
    await n.vis.getByRole("button", { name: "Code anzeigen" }).click();
    await n.page.locator(".peer-qr").waitFor();
    await n.bild("qr-anzeigen");
    await n.page.getByRole("button", { name: "Weiter: Code des anderen Geräts scannen" }).click();
    await n.page.getByText("Scannen klappt nicht?").click();
    await n.page.getByLabel("Kopierten Code einfügen").fill("4006381333931");
    await n.page.getByRole("button", { name: "Übernehmen" }).click();
    await n.page.getByText("Das ist kein Code für den Abgleich.").waitFor();
    await n.page.getByRole("button", { name: "Schließen" }).click();

    await koppeln(P, n);
    await n.page.getByRole("heading", { name: "Zwei verschiedene Lager" }).waitFor();
    await P.page.getByText("Warte auf das andere Gerät").waitFor();
    await n.bild("qr-frage");
    await n.page.getByRole("button", { name: "Abbrechen", exact: true }).click();
    await P.page.locator(".notice", { hasText: "wurde nichts verändert" }).waitFor();
    expect((await n.bestand("Milch")).join() === "5" && (await P.bestand("Milch")).join() === "10", "Abbrechen hat Daten verändert");

    await koppeln(P, n);
    await n.page.getByRole("button", { name: "Zusammenführen" }).click();
    await verbunden(P, n);
    await warteBestand(P, "Milch", 15);
    await warteBestand(n, "Milch", 15);
    expect((await n.page.locator(".statusbar strong").nth(1).innerText()) === "2", "Artikel doppelt");
  });

  await check("QR-Code: Wechselt ein Gerät zum Heimserver, endet die offene Verbindung und das andere bleibt unberührt", async () => {
    const vorher = [await P.bestand("Limo"), await N.bestand("Limo")].flat();
    await P.verbinden();
    const wahl = P.page.locator(".confirm-actions").getByRole("button", { name: "Zusammenführen" });
    await wahl.or(P.vis.locator(".homesync-status.ok", { hasText: "Synchronisiert" })).first().waitFor();
    if (await wahl.isVisible()) await wahl.click();
    await P.fertig();
    await N.page.locator(".notice", { hasText: "nutzt den Heimserver" }).waitFor();
    await P.tab("Sicherung");
    expect((await P.vis.locator(".peerbox").count()) === 0, "QR-Abgleich wird trotz Heimserver angeboten");
    expect((await P.bestand("Milch")).join() === "15", `Milch: ${await P.bestand("Milch")}`);
    await N.einlagern("Milch", 1);
    await P.einlagern("Milch", 4);
    await P.verbinden();
    await P.fertig();
    expect((await P.bestand("Milch")).join() === "19" && (await N.bestand("Milch")).join() === "16", "QR-Code hat trotz Heimserver etwas verändert");
    expect((await N.bestand("Limo")).join() === vorher.slice(1).join(), "Stand des Heimservers ist über den QR-Code gewandert");
  });

  await check("QR-Code: Sperre hält auch in der Datenbank, das andere Gerät erfährt den Grund", async () => {
    // Merker im Browser weg, die Oberfläche bietet den QR-Abgleich also wieder an. Der Datenbank ist das egal.
    const ok = await P.page.evaluate(() => { const v = localStorage.getItem("mb-logistics-last-ok-sync"); localStorage.removeItem("mb-logistics-last-ok-sync"); return v; });
    await P.page.reload();
    await koppeln(P, N);
    await N.page.locator(".notice", { hasText: "nutzt den Heimserver" }).waitFor();
    expect((await P.bestand("Milch")).join() === "19" && (await N.bestand("Milch")).join() === "16", "Bestand verändert");
    await P.page.evaluate((v) => localStorage.setItem("mb-logistics-last-ok-sync", v), ok);
    await P.page.reload();
  });

  await check("QR-Code: Wechselt auch das zweite Gerät zum Heimserver, zählt keine Buchung doppelt", async () => {
    await N.verbinden();
    await N.page.locator(".confirm-actions").getByRole("button", { name: "Zusammenführen" }).click();
    await N.page.locator(".confirm-actions").waitFor({ state: "detached" });
    await N.fertig();
    // 15 gemeinsam + 4 von P + 1 von N
    await warteBestand(N, "Milch", 20);
    await P.verbinden();
    await warteBestand(P, "Milch", 20);
    for (const d of [P, N]) expect((await d.bestand("Limo")).join() === "13", `Limo: ${await d.bestand("Limo")}`);
  });

  await check("Heimserver aus: QR-Abgleich bleibt gesperrt, Buchen geht weiter und kommt später an", async () => {
    hs.proc.kill();
    await P.page.reload();
    await P.einlagern("Milch", 5);
    await P.verbinden();
    await P.vis.locator(".homesync-status.error").waitFor();
    expect((await P.vis.locator(".peerbox").count()) === 0, "QR-Abgleich wird angeboten, wenn der Heimserver aus ist");
    hs = await startHeimserver(dataDir);
    await P.verbinden();
    await P.vis.locator(".homesync-status.ok").waitFor();
    await N.verbinden();
    await warteBestand(N, "Milch", 25);
  });
  await check("Keine Skriptfehler, keine fehlenden Dateien", async () => expect(!errors.length, errors.join("; ")));
} finally {
  await browser.close();
  hs.proc.kill();
  web.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen.` : "\nAlles bestanden.");
process.exit(failures ? 1 : 0);
