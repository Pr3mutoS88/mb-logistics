#!/usr/bin/env node
// Browser-Test der eigenständigen Web-App: Installationsseite, eigenes Lager ohne Netz, Sicherung,
// später mit dem Heimserver zusammenführen. Die Seite läuft dabei unter ihrer echten Adresse (github.io, nachgestellt),
// damit auch die Herkunftsprüfung des Heimservers mitgetestet wird.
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
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ✔ ${name}`);
  } catch (error) {
    failures++;
    console.log(`  ✖ ${name}\n      ${String(error?.message || error).split("\n").slice(0, 3).join("\n      ")}`);
  }
}
const expect = (cond, message) => { if (!cond) throw new Error(message); };

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks"] });
const dataDir = mkdtempSync(join(tmpdir(), "mb-e2e-app-"));
const hs = await startHeimserver(dataDir);

async function iphone({ installed, github = true }) {
  const ctx = await browser.newContext({
    viewport: { width: 393, height: 760 }, userAgent: IPHONE, hasTouch: true, deviceScaleFactor: BILDER ? 2 : 1, ignoreHTTPSErrors: true, locale: "de-DE",
    serviceWorkers: github ? "block" : "allow", acceptDownloads: true,
  });
  if (installed) await ctx.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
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
  await check("Keine Skriptfehler, keine fehlenden Dateien", async () => expect(!errors.length, errors.join("; ")));
} finally {
  await browser.close();
  hs.proc.kill();
  web.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen.` : "\nAlles bestanden.");
process.exit(failures ? 1 : 0);
