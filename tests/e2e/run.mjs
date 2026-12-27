#!/usr/bin/env node
// MB Logistics – Browser-Test der gebauten App (alle Reiter, Buchen, Inventur, Storno, Abgleich zweier Geräte).
//
//   npm run build && npm run test:e2e
//
// Startet die gebaute App (dist/) und einen Test-Heimserver mit eigenen Ports und einem Wegwerf-Datenordner
// – deine echten Daten und der laufende Heimserver werden nicht berührt.
// Benötigt Playwright; beim ersten Mal lädt das Skript es samt Testbrowser (ca. 150 MB) herunter.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = join(ROOT, "dist");
const BACKUP = join(ROOT, "tests/fixtures/backup.json");
const PW_VERSION = "1.49.1";
const APP_PORT = 5173; // vom Heimserver als Entwicklungs-Herkunft zugelassen
const HTTP_PORT = 18080, HTTPS_PORT = 18443;

// ---------- Playwright finden (lokal, global oder über npx) ----------
async function loadPlaywright() {
  const candidates = ["playwright"];
  try {
    candidates.push(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "playwright/index.mjs"));
  } catch {}
  for (const entry of (process.env.PATH || "").split(":"))
    if (entry.endsWith("/node_modules/.bin")) candidates.push(join(entry, "../playwright/index.mjs"));
  for (const c of candidates) {
    try {
      return await import(c.startsWith("/") ? pathToFileURL(c).href : c);
    } catch {}
  }
  if (process.env.MB_E2E_NPX) throw new Error("Playwright konnte nicht geladen werden.");
  console.log(`Playwright ${PW_VERSION} wird einmalig über npx geladen …`);
  const r = spawnSync("npx", ["--yes", `--package=playwright@${PW_VERSION}`, "--", "node", fileURLToPath(import.meta.url)], {
    stdio: "inherit",
    env: { ...process.env, MB_E2E_NPX: "1" },
  });
  process.exit(r.status ?? 1);
}

// ---------- Hilfen ----------
function serveDist() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".json": "application/json" };
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    let f = join(DIST, p);
    if (!f.startsWith(DIST) || !existsSync(f) || !statSync(f).isFile()) f = join(DIST, "index.html");
    res.writeHead(200, { "Content-Type": types[extname(f)] || "application/octet-stream" });
    res.end(readFileSync(f));
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(APP_PORT, "127.0.0.1", () => ok(server));
  });
}

function startHeimserver(dataDir) {
  const certs = join(dataDir, "zertifikate");
  mkdirSync(certs, { recursive: true });
  // Wegwerf-Zertifikat nur für den Test
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", join(certs, "server.key"), "-out", join(certs, "server.crt")], { stdio: "ignore" });
  writeFileSync(join(certs, "mb-logistics-ca.crt"), readFileSync(join(certs, "server.crt")));
  writeFileSync(join(dataDir, "einstellungen.json"), JSON.stringify({ syncKey: "TEST-SCHL", hostname: "localhost", httpPort: HTTP_PORT, httpsPort: HTTPS_PORT }));
  const proc = spawn(process.execPath, [join(ROOT, "heimserver/heimserver.mjs")], {
    env: { ...process.env, MB_DATEN: dataDir, MB_APP: DIST },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  return new Promise((ok, fail) => {
    const t = setInterval(() => {
      if (log.includes("läuft")) { clearInterval(t); ok({ proc, log: () => log }); }
    }, 100);
    proc.once("exit", () => { clearInterval(t); fail(new Error(`Heimserver beendet:\n${log}`)); });
  });
}


/** Kamera-Ersatz: kurzes Y4M-Video mit einem EAN-13-Barcode (Chromium spielt es als Kamerabild ab). */
function barcodeVideo(file, code) {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).reverse().join(""));
  const R = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).join(""));
  const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const d = code.split("").map(Number);
  let bits = "101";
  for (let k = 1; k <= 6; k++) bits += FIRST[d[0]][k - 1] === "L" ? L[d[k]] : G[d[k]];
  bits += "01010";
  for (let k = 7; k <= 12; k++) bits += R[d[k]];
  bits += "101";
  const w = 1280, h = 720, m = 7, start = Math.floor((w - bits.length * m) / 2);
  const y = Buffer.alloc(w * h);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const bi = Math.floor((c - start) / m);
      y[r * w + c] = r > h * 0.3 && r < h * 0.7 && bi >= 0 && bi < bits.length && bits[bi] === "1" ? 35 : 210;
    }
  const uv = Buffer.alloc((w / 2) * (h / 2), 128);
  const parts = [Buffer.from(`YUV4MPEG2 W${w} H${h} F15:1 Ip A1:1 C420jpeg\n`)];
  for (let f = 0; f < 5; f++) parts.push(Buffer.from("FRAME\n"), y, uv, uv);
  writeFileSync(file, Buffer.concat(parts));
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ✔ ${name}`);
  } catch (error) {
    failures++;
    console.log(`  ✖ ${name}\n      ${String(error?.message || error).split("\n")[0]}`);
  }
}
const expect = (cond, message) => { if (!cond) throw new Error(message); };

// ---------- Ablauf ----------
if (!existsSync(join(DIST, "index.html"))) {
  console.error("dist/ fehlt – bitte zuerst: npm run build");
  process.exit(1);
}
const { chromium } = await loadPlaywright();
let browser;
try {
  browser = await chromium.launch();
} catch {
  console.log("Testbrowser wird einmalig installiert …");
  spawnSync("npx", ["--yes", `playwright@${PW_VERSION}`, "install", "chromium"], { stdio: "inherit" });
  browser = await chromium.launch();
}
const dataDir = mkdtempSync(join(tmpdir(), "mb-e2e-"));
const web = await serveDist();
const hs = await startHeimserver(dataDir);
const APP = `http://localhost:${APP_PORT}/`;
const errors = [];

async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, serviceWorkers: "block" });
  await ctx.addInitScript((n) => localStorage.setItem("mb-logistics-operator", n), name);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(`${name}: ${e}`));
  await page.goto(APP);
  await page.waitForSelector("nav.tabs");
  const visible = () => page.locator(".tab-page:not([hidden])");
  const d = {
    page,
    tab: (t) => page.locator("nav.tabs button", { hasText: t }).first().click(),
    visible,
    notice: () => page.locator(".notice").innerText(),
    async write() {
      const b = page.locator(".modebuttons button", { hasText: "Schreiben" });
      if (await b.isEnabled()) await b.click();
    },
    async sync() {
      await d.tab("Synchronisieren");
      const box = page.locator(".homesync");
      await box.locator("input").nth(0).fill(`http://127.0.0.1:${HTTP_PORT}`);
      await box.locator("input").nth(1).fill("TEST-SCHL");
      await box.getByRole("button", { name: /synchronisieren/i }).click();
      await page.waitForFunction(() => !document.querySelector(".homesync .primary")?.textContent?.includes("Synchronisiere"));
      return box.locator(".homesync-status").innerText();
    },
    async qty(itemName) {
      await d.tab("Bestand");
      await visible().locator(".search input").first().fill(itemName);
      const t = await visible().locator("article.item").first().locator(".qty strong").innerText();
      await visible().locator(".search input").first().fill("");
      return t;
    },
    async book(itemName, kind, amount) {
      await d.tab("Bestand");
      await visible().locator(".search input").first().fill(itemName);
      await visible().locator("article.item").first().getByRole("button", { name: kind === "in" ? "Einlagern" : "Entnehmen" }).click();
      const sel = page.locator(".booking-modal select");
      if (!(await sel.nth(1).inputValue())) await sel.nth(1).selectOption({ index: 1 });
      if (kind === "out" && (await sel.count()) > 2 && !(await sel.nth(2).inputValue())) await sel.nth(2).selectOption({ index: 1 });
      await page.locator(".booking-modal input[inputmode=decimal]").fill(String(amount));
      await page.locator(".booking-modal .primary").click();
      await page.getByRole("button", { name: "OK", exact: true }).click();
      await visible().locator(".search input").first().fill("");
    },
  };
  return d;
}

console.log("MB Logistics – Browser-Test");
try {
  const A = await device("Gerät A");
  await check("Sicherung laden", async () => {
    await A.write();
    await A.tab("Synchronisieren");
    await A.page.locator('input[type="file"]').first().setInputFiles(BACKUP);
    await A.page.getByRole("button", { name: "Einspielen" }).click();
    await A.page.waitForFunction(() => Number(document.querySelectorAll(".statusbar strong")[1]?.textContent) > 0);
  });
  await check("Alle Reiter öffnen ohne Fehler", async () => {
    for (const t of ["Bestand", "Stammdaten", "Umlagern", "MHD", "Inventur", "Historie", "Kaufen", "Synchronisieren"]) {
      await A.tab(t);
      expect(await A.visible().count(), `Reiter ${t} fehlt`);
    }
    expect(!errors.length, errors.join("; "));
  });
  const itemName = await A.page.evaluate(async () => {
    const db = await new Promise((ok) => { const r = indexedDB.open("private-inventory-variante-a"); r.onsuccess = () => ok(r.result); });
    const items = await new Promise((ok) => { const r = db.transaction("items").objectStore("items").getAll(); r.onsuccess = () => ok(r.result); });
    return items.sort((a, b) => a.name.localeCompare(b.name))[0].name;
  });
  const parse = (t) => Number(String(t).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  let before = 0;
  await check("Buchen: MHD wandert nicht zum nächsten Artikel, Doppeltippen bucht einmal, ohne MHD richtig gemeldet", async () => {
    await A.tab("Bestand");
    const v = A.visible();
    const modal = A.page.locator(".booking-modal");
    const open = async (n, button) => {
      await v.locator("article.item").nth(n).getByRole("button", { name: button }).click();
    };
    const bookings = () => A.page.evaluate(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open("private-inventory-variante-a"); r.onsuccess = () => ok(r.result); });
      return new Promise((ok) => { const r = db.transaction("movements").objectStore("movements").count(); r.onsuccess = () => { db.close(); ok(r.result); }; });
    });
    await v.getByRole("button", { name: /Komplette Liste anzeigen/ }).click();
    await open(0, "Einlagern");
    await modal.locator("input[type=date]").fill("2027-12-24");
    await modal.getByRole("button", { name: "Abbrechen" }).click();
    await open(1, "Einlagern");
    expect((await modal.locator("input[type=date]").inputValue()) === "", "MHD des vorigen Artikels übernommen");
    const place = modal.locator("select").nth(1);
    if (!(await place.inputValue())) await place.selectOption({ index: 1 });
    const start = await bookings();
    await modal.getByRole("button", { name: /buchen/ }).evaluate((b) => { b.click(); b.click(); });
    await A.page.getByRole("button", { name: "OK", exact: true }).click();
    expect((await bookings()) === start + 1, `${(await bookings()) - start} Buchungen nach Doppeltippen`);
    await open(1, "Entnehmen");
    if (!(await place.inputValue())) await place.selectOption({ index: 1 });
    await modal.locator("select").nth(2).selectOption("__NO_EXPIRY__");
    await modal.getByRole("button", { name: /buchen/ }).click();
    const text = await A.page.locator(".result-message").innerText();
    expect(!/Invalid/.test(text), text);
    await A.page.getByRole("button", { name: "OK", exact: true }).click();
    await v.getByRole("button", { name: "Komplette Liste ausblenden" }).click();
  });
  await check("Bestand: aufgeräumter Start, Suche, komplette Liste und Filter ein- und ausblenden", async () => {
    await A.tab("Bestand");
    const v = A.visible();
    const cards = v.locator("article.item");
    const count = async (test, what) => {
      await A.page.waitForTimeout(200);
      const n = await cards.count();
      expect(test(n), `${what}: ${n} Artikel`);
      return n;
    };
    await count((n) => n === 0, "Start");
    await v.locator(".search input").fill(itemName);
    await count((n) => n >= 1, "Suche");
    await v.getByRole("button", { name: /Komplette Liste anzeigen/ }).click();
    const all = await count((n) => n > 5, "Komplette Liste");
    expect((await v.locator(".search input").inputValue()) === "", "Suche nicht geleert");
    await v.getByRole("button", { name: "Komplette Liste ausblenden" }).click();
    await count((n) => n === 0, "Ausgeblendet");
    expect(!(await v.locator(".stock-filters").isVisible()), "Filter schon sichtbar");
    await v.getByRole("button", { name: "Filter", exact: true }).click();
    await v.locator(".stock-filters select").first().selectOption({ index: 2 });
    await count((n) => n > 0 && n < all, "Kategorie");
    await v.getByRole("button", { name: "Filter zurücksetzen" }).click();
    await count((n) => n === 0, "Zurückgesetzt");
    await v.getByRole("button", { name: "Filter", exact: true }).click();
  });
  await check("Einlagern mit Komma-Menge", async () => {
    before = parse(await A.qty(itemName));
    await A.book(itemName, "in", "2,5");
    expect(parse(await A.qty(itemName)) === before + 2.5, `Bestand ${await A.qty(itemName)} statt ${before + 2.5}`);
  });
  await check("Buchung stornieren", async () => {
    await A.tab("Historie");
    await A.visible().locator(".hist-undo").first().click();
    await A.page.getByRole("button", { name: "Bestätigen" }).click();
    await A.page.waitForTimeout(300);
    expect(parse(await A.qty(itemName)) === before, "Storno hat den Bestand nicht zurückgesetzt");
  });
  await check("Gerät A gleicht mit dem Heimserver ab", async () => {
    const msg = await A.sync();
    expect(msg.includes("Synchronisiert"), msg);
  });
  const B = await device("Gerät B");
  await check("Gerät B übernimmt den Stand vom Heimserver", async () => {
    const msg = await B.sync();
    expect(msg.includes("Synchronisiert"), msg);
    expect(parse(await B.qty(itemName)) === before, "Bestand auf Gerät B stimmt nicht");
  });
  await check("Gleichzeitige Buchungen auf zwei Geräten gehen beide ein", async () => {
    await B.write();
    await A.book(itemName, "in", 4);
    await B.book(itemName, "in", 1);
    await A.sync();
    await B.sync();
    await A.sync();
    expect(parse(await A.qty(itemName)) === before + 5, `A: ${await A.qty(itemName)}`);
    expect(parse(await B.qty(itemName)) === before + 5, `B: ${await B.qty(itemName)}`);
  });
  await check("Kaufliste wird zwischen Geräten geteilt", async () => {
    await A.tab("Kaufen");
    await A.page.getByRole("button", { name: /Kaufliste erstellen/ }).click();
    await A.visible().locator(".shopping-row").first().waitFor();
    const rows = await A.visible().locator(".shopping-row").count();
    expect(rows > 0, "Kaufliste leer");
    await A.visible().locator(".shopping-row input[type=checkbox]").first().check();
    await A.page.waitForTimeout(300);
    await A.sync();
    await B.sync();
    await B.tab("Kaufen");
    await B.visible().locator(".shopping-row").first().waitFor();
    expect((await B.visible().locator(".shopping-row").count()) === rows, "Kaufliste fehlt auf Gerät B");
    expect(await B.visible().locator(".shopping-row input[type=checkbox]").first().isChecked(), "Abhaken fehlt auf Gerät B");
  });
  await check("Freier Kauflisten-Eintrag bleibt beim Aktualisieren stehen und wird geteilt, offene Änderung wird angezeigt", async () => {
    await A.tab("Kaufen");
    await A.visible().getByLabel("Eintrag hinzufügen").fill("Geschenkpapier");
    await A.visible().getByLabel("Menge des neuen Eintrags").fill("2");
    await A.visible().getByRole("button", { name: "Hinzufügen" }).click();
    const free = (d) => d.visible().locator(".shopping-row", { hasText: "Geschenkpapier" });
    await free(A).waitFor();
    await A.page.locator(".pending-changes", { hasText: "1 Änderung noch nicht abgeglichen" }).waitFor();
    await A.page.getByRole("button", { name: /Kaufliste erstellen/ }).click();
    await A.page.waitForTimeout(300);
    expect((await free(A).count()) === 1, "Eintrag nach dem Aktualisieren weg");
    await A.sync();
    await A.page.locator(".pending-changes").waitFor({ state: "detached" });
    await B.sync();
    await B.tab("Kaufen");
    await free(B).locator("input[type=checkbox]").check();
    await B.visible().getByRole("button", { name: /Abgehakte freie Einträge entfernen/ }).click();
    await free(B).waitFor({ state: "detached" });
    await B.sync();
    await A.sync();
    await A.tab("Kaufen");
    expect((await free(A).count()) === 0, "Entfernen kam nicht an");
  });
  await check("Artikel wird gelöscht, während ein anderes Gerät ihn offline bucht: Buchung und Artikel bleiben", async () => {
    await A.tab("Stammdaten");
    await A.visible().locator("summary", { hasText: "Artikel anlegen" }).click();
    await A.visible().locator("#addItemName").fill("Zzz Probe");
    await A.visible().locator("#addItemSku").fill("ZZZ-1");
    await A.visible().getByRole("button", { name: "Artikel speichern" }).click();
    await A.visible().locator("article", { hasText: "Zzz Probe" }).waitFor();
    expect(parse(await A.qty("Zzz Probe")) === 0, "Suche findet Artikel ohne Bestand nicht");
    await A.sync();
    await B.sync();
    await A.tab("Stammdaten");
    await A.visible().locator("article", { hasText: "Zzz Probe" }).getByTitle(/löschen/i).click();
    await A.page.getByRole("button", { name: "Bestätigen" }).click();
    await A.sync();
    await B.tab("Bestand");
    await B.visible().getByRole("button", { name: "Einlagern" }).first().click();
    const sel = B.page.locator(".booking-modal select");
    await sel.nth(0).selectOption({ label: "ZZZ-1 – Zzz Probe" });
    await sel.nth(1).selectOption({ index: 1 });
    await B.page.locator(".booking-modal .primary").click();
    await B.page.getByRole("button", { name: "OK", exact: true }).click();
    const message = await B.sync();
    expect(!message.includes("nicht übernommen"), message);
    await A.sync();
    expect(parse(await A.qty("Zzz Probe")) === 1, "Artikel fehlt auf Gerät A");
    expect(parse(await B.qty("Zzz Probe")) === 1, "Artikel fehlt auf Gerät B");
  });
  await check("Wareneingang aus Beleg: zuordnen, MHD-Pflicht, buchen, beim zweiten Mal automatisch", async () => {
    const bon = "MARKT\nJA! H-MILCH 1,5%  1,98 B\n2 Stk x 0,99\nKLOPAPIER 3LAG   3,95 A\nBIO GURKE  0,79 B\nSUMME  EUR 6,72";
    await A.tab("Bestand");
    const open = async () => {
      await A.visible().getByRole("button", { name: "Wareneingang" }).click();
      await A.page.locator(".receiving-modal").getByRole("button", { name: "Beleg einfügen" }).click();
      await A.page.locator(".receiving-modal textarea").fill(bon);
      await A.page.locator(".receiving-modal").getByRole("button", { name: "Beleg auswerten" }).click();
    };
    await open();
    const dlg = A.page.locator(".receiving-modal");
    for (let k = 0; k < 6 && (await dlg.locator(".receiving-pending-row").count()); k++) {
      const row = dlg.locator(".receiving-pending-row").first();
      if (!(await row.locator("select").inputValue())) await row.locator("select").selectOption({ index: 2 });
      await row.getByRole("button", { name: "Übernehmen" }).click();
    }
    const rows = dlg.locator(".receiving-row");
    expect((await rows.count()) >= 2, "zu wenige Positionen");
    for (let k = 0; k < (await rows.count()); k++) {
      const r = rows.nth(k);
      if (!(await r.locator("select").inputValue())) await r.locator("select").selectOption({ index: 1 });
      await r.locator("input[type=date]").fill("2027-01-31");
    }
    await dlg.getByRole("button", { name: "Wareneingang buchen" }).click();
    await A.page.getByRole("button", { name: "Bestätigen" }).click();
    await A.page.getByRole("button", { name: "OK", exact: true }).click();
    await open();
    expect((await dlg.locator(".receiving-pending-row").count()) === 0, "Zuordnung wurde nicht gemerkt");
    await dlg.getByRole("button", { name: "Verwerfen" }).click();
    await A.page.getByRole("button", { name: "Bestätigen" }).click();
    await dlg.locator(".iconbtn").first().click();
  });
  await check("Barcode mit der Kamera scannen, anlernen und buchen", async () => {
    const video = join(dataDir, "kamera.y4m");
    barcodeVideo(video, "4006381333931");
    const camBrowser = await chromium.launch({
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`],
    });
    try {
      const ctx = await camBrowser.newContext({ viewport: { width: 430, height: 900 }, serviceWorkers: "block", permissions: ["camera"] });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(`Kamera: ${e}`));
      await page.goto(APP);
      await page.waitForSelector("nav.tabs");
      await page.locator(".modebuttons button", { hasText: "Schreiben" }).click({ timeout: 1500 }).catch(() => {});
      await page.locator("nav.tabs button", { hasText: "Synchronisieren" }).click();
      await page.locator('input[type="file"]').first().setInputFiles(BACKUP);
      await page.getByRole("button", { name: "Einspielen" }).click();
      await page.waitForTimeout(500);
      await page.locator("nav.tabs button", { hasText: "Bestand" }).first().click();
      const vis = page.locator(".tab-page:not([hidden])");
      await vis.getByRole("button", { name: "Scannen" }).click();
      await page.waitForSelector(".scan-teach");
      await page.locator(".scan-teach-list button").first().click();
      await page.getByRole("button", { name: /zuordnen/ }).click();
      const stand = async () => parse((await page.locator(".scan-modal .confirm-heading p").innerText()).replace(/[^\d,.]/g, ""));
      await page.locator(".scan-take-one").waitFor();
      const vorher = await stand();
      await page.locator(".scan-take-one .primary").click();
      await page.locator(".scan-take-one", { hasText: "entnommen" }).waitFor();
      expect((await stand()) === vorher - 1, "„1 entnehmen“ hat nicht genau 1 gebucht");
      await page.getByRole("button", { name: "Rückgängig" }).click();
      await page.locator(".scan-take-one .linkbutton").waitFor({ state: "detached" });
      expect((await stand()) === vorher, "Rückgängig hat den Bestand nicht wiederhergestellt");
      await page.locator(".scan-item-actions").getByRole("button", { name: "Einlagern" }).click();
      await page.waitForSelector(".booking-modal");
      await page.getByRole("button", { name: "Abbrechen" }).click();
      await vis.getByRole("button", { name: "Scannen" }).click();
      await page.waitForSelector(".scan-item-actions");
    } finally {
      await camBrowser.close();
    }
  });
  await check("Keine Programmfehler", async () => expect(!errors.length, errors.join("; ")));
} finally {
  await browser.close();
  web.close();
  hs.proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen.` : "\nAlle Prüfungen bestanden.");
process.exit(failures ? 1 : 0);
