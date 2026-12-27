#!/usr/bin/env node
// Erzeugt alle Bildschirmfotos des Handbuchs und der Produktseite mit erfundenen Beispieldaten.
//   npm run build && npm run bilder
// Die Bilder der Produktseite (docs/img/*.png) danach in .webp umwandeln.
// Voraussetzung: Playwright mit Chromium (wie beim Browser-Test).
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "public/handbuch/bilder");
const SITE = join(ROOT, "docs/img");
mkdirSync(OUT, { recursive: true });
mkdirSync(SITE, { recursive: true });
const { chromium } = await import("playwright").catch(() => createRequire(import.meta.url)("playwright"));

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  let f = join(DIST, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!existsSync(f) || !statSync(f).isFile()) f = join(DIST, "index.html");
  res.writeHead(200, { "Content-Type": types[extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const APP = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ["--lang=de-DE"], env: { ...process.env, LANG: "de_DE.UTF-8", LANGUAGE: "de" } });
let failed = 0;

async function open({ width = 430, height = 900, dark = false, write = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "de-DE", timezoneId: "Europe/Berlin", permissions: [] });
  await ctx.addInitScript(() => localStorage.setItem("mb-logistics-operator", "Anna"));
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date("2026-12-26T10:00:00+01:00"));
  await page.goto(APP);
  await page.waitForSelector("nav.tabs");
  await page.addStyleTag({ content: "nav.tabs{position:static!important}*{caret-color:transparent!important}" });
  const g = {
    page,
    vis: page.locator(".tab-page:not([hidden])"),
    tab: async (t) => { await page.locator("nav.tabs button", { hasText: t }).first().click(); await page.waitForTimeout(350); },
    find: async (name) => { await g.tab("Bestand"); await g.vis.locator(".search input").first().fill(name); return g.vis.locator("article.item").first(); },
  };
  await page.locator(".modebuttons button", { hasText: "Schreiben" }).click({ timeout: 1500 }).catch(() => {});
  await g.tab("Synchronisieren");
  await page.locator('input[type="file"]').first().setInputFiles(join(ROOT, "tests/fixtures/backup.json"));
  await page.getByRole("button", { name: "Einspielen" }).click();
  await page.waitForFunction(() => Number(document.querySelectorAll(".statusbar strong")[1]?.textContent) > 0);
  if (dark) await page.getByRole("button", { name: "Dunkel" }).first().click();
  if (!write) await page.locator(".modebuttons button", { hasText: "Lesen" }).click();
  await g.tab("Bestand");
  return g;
}
async function shot(name, fn) {
  try { await fn(join(OUT, `${name}.jpg`)); } catch (e) { failed++; console.log(`✖ ${name}: ${e.message.split("\n")[0]}`); }
}
const jpg = (path) => ({ path, type: "jpeg", quality: 76 });
// Element mit höchstens max CSS-Pixeln Höhe
async function part(page, loc, path, max = 760, pad = 0) {
  await loc.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 8));
  await page.waitForTimeout(200);
  const b = await loc.boundingBox();
  const vw = page.viewportSize();
  const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
  await page.screenshot({ ...jpg(path), clip: { x, y, width: Math.min(vw.width - x, b.width + 2 * pad), height: Math.min(max, b.height + 2 * pad, vw.height - y) } });
}
const top = (page) => page.evaluate(() => window.scrollTo(0, 0));

// ---------- Übersicht ----------
{
  const g = await open({ write: false });
  await shot("kopfbereich", async (f) => { await top(g.page); await g.page.screenshot({ ...jpg(f), clip: { x: 0, y: 0, width: 430, height: 470 } }); });
  await shot("modus-lesen", (f) => part(g.page, g.page.locator(".modebuttons"), f, 200, 8));
  await g.page.context().close();
  const d = await open({ write: false, dark: true });
  await shot("dunkelmodus", async (f) => { await top(d.page); await d.page.screenshot(jpg(f)); await d.page.screenshot({ path: join(SITE, "handy-dunkel.png") }); });
  await d.tab("MHD");
  await shot("site-mhd", async () => { await top(d.page); await d.vis.first().evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top - 12)); await d.page.waitForTimeout(200); await d.page.screenshot({ path: join(SITE, "handy-mhd.png") }); });
  await d.tab("Kaufen");
  await d.page.getByRole("button", { name: /Kaufliste erstellen/ }).click().catch(() => {});
  await shot("site-kaufen", async () => { await d.page.waitForTimeout(400); await d.vis.first().evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 12)); await d.page.waitForTimeout(200); await d.page.screenshot({ path: join(SITE, "handy-kaufen.png") }); });
  await d.page.context().close();
  const w = await open({ width: 1000, height: 680 });
  await shot("desktop", async (f) => { await top(w.page); await w.page.screenshot(jpg(f)); });
  await w.page.context().close();
  const wd = await open({ width: 1000, height: 700, dark: true });
  await shot("site-desktop", async () => { await wd.find("Tomaten"); await wd.page.waitForTimeout(300); await top(wd.page); await wd.page.screenshot({ path: join(SITE, "desktop-dunkel.png") }); });
  await wd.tab("Historie");
  await shot("site-analyse", async () => {
    await wd.vis.getByRole("button", { name: "Analyse", exact: true }).click();
    await wd.page.waitForTimeout(400);
    const c = wd.vis.locator(".consumption");
    if (await c.evaluate((e) => e.tagName === "DETAILS" && !e.open)) await c.locator("summary").click();
    await c.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 12));
    await wd.page.waitForTimeout(300);
    await wd.page.screenshot({ path: join(SITE, "analyse-dunkel.png") });
  });
  await wd.page.context().close();
}

// ---------- Bestand und Buchen ----------
{
  const g = await open();
  const p = g.page;
  await shot("bestand", async (f) => { await g.find("Tomaten"); await p.waitForTimeout(300); await part(p, g.vis.locator(".panel").first(), f, 780); await g.vis.getByLabel("Suche leeren").click(); });
  await shot("zuletzt-gebucht", (f) => part(p, g.vis.locator(".recent-items"), f, 300, 6));
  await shot("bestand-filter", async (f) => {
    const filter = g.vis.getByRole("button", { name: "Filter", exact: true });
    await filter.click();
    await part(p, g.vis.locator("#stock-filter-panel"), f, 300, 6);
    await filter.click();
  });
  await shot("buchung-einlagern", async (f) => {
    await (await g.find("Spaghetti")).getByRole("button", { name: "Einlagern" }).click();
    await p.locator(".booking-modal input[inputmode=decimal]").fill("3");
    await p.locator(".booking-modal input[type=date]").fill("2028-05-31").catch(() => {});
    await p.locator(".booking-modal").screenshot(jpg(f));
  });
  await shot("buchung-ergebnis", async (f) => {
    await p.locator(".booking-modal .primary").click();
    await p.getByRole("button", { name: "OK", exact: true }).waitFor();
    await p.locator(".confirm-modal").first().screenshot(jpg(f));
    await p.getByRole("button", { name: "OK", exact: true }).click();
  });
  await shot("buchung-entnehmen", async (f) => {
    await (await g.find("Tomaten, gehackt")).getByRole("button", { name: "Entnehmen" }).click();
    await p.locator(".booking-modal input[inputmode=decimal]").fill("1");
    await p.locator(".booking-modal").screenshot(jpg(f));
    await p.getByRole("button", { name: "Abbrechen" }).click();
  });
  await g.vis.locator(".search input").first().fill("");

  // ---------- Scannen (Barcode von Hand, da ohne Kamera) ----------
  const scan = async () => {
    await g.tab("Bestand");
    await g.vis.getByRole("button", { name: "Scannen" }).click();
    await p.locator(".scan-manual input").fill("4006381333931");
    await p.locator(".scan-manual button[type=submit]").click();
  };
  await shot("scan-anlernen", async (f) => { await scan(); await p.waitForSelector(".scan-teach"); await p.waitForTimeout(300); await p.locator(".confirm-modal, .scan-teach").first().screenshot(jpg(f)); });
  await shot("scan-aktion", async (f) => {
    await p.locator(".scan-teach-list button").first().click();
    await p.getByRole("button", { name: /zuordnen/ }).click();
    await p.waitForSelector(".scan-item-actions");
    await p.locator(".confirm-modal").first().screenshot(jpg(f));
  });
  await p.locator(".confirm-modal .iconbtn").first().click().catch(() => {});

  // ---------- Wareneingang ----------
  const dlg = p.locator(".receiving-modal");
  await shot("wareneingang-beleg", async (f) => {
    await g.vis.getByRole("button", { name: "Wareneingang" }).click();
    await dlg.getByRole("button", { name: "Beleg einfügen" }).click();
    await dlg.locator("textarea").fill("SUPERMARKT\nH-MILCH 1,5%      1,98 B\n2 Stk x 0,99\nSPAGHETTI 500G     0,89 B\nTOILETTENP. 3LAG   3,95 A\nTRAGETASCHE        0,25 A\nSUMME  EUR         7,07");
    await dlg.screenshot(jpg(f));
  });
  await shot("wareneingang-zuordnen", async (f) => { await dlg.getByRole("button", { name: "Beleg auswerten" }).click(); await p.waitForTimeout(400); await dlg.screenshot(jpg(f)); });
  await shot("wareneingang-positionen", async (f) => {
    for (let k = 0; k < 8 && (await dlg.locator(".receiving-pending-row").count()); k++) {
      const row = dlg.locator(".receiving-pending-row").first();
      if (/TRAGE/.test(await row.innerText())) { await row.getByRole("button", { name: "Ignorieren" }).click(); continue; }
      if (/TOILETTEN/.test(await row.innerText())) await row.locator("select").selectOption({ label: await row.locator("option", { hasText: "Klopapier" }).first().innerText() });
      else if (!(await row.locator("select").inputValue())) await row.locator("select").selectOption({ index: 2 });
      await row.getByRole("button", { name: "Übernehmen" }).click();
    }
    const rows = dlg.locator(".receiving-row");
    for (let k = 0; k < (await rows.count()); k++) {
      const r = rows.nth(k);
      if (!(await r.locator("select").inputValue())) await r.locator("select").selectOption({ index: 1 });
      if (!/Klopapier/.test(await r.innerText())) await r.locator("input[type=date]").fill("2027-04-30");
    }
    await dlg.evaluate((e) => (e.scrollTop = 0));
    await dlg.screenshot(jpg(f));
  });
  await shot("wareneingang-ergebnis", async (f) => {
    await dlg.getByRole("button", { name: "Wareneingang buchen" }).click();
    await p.getByRole("button", { name: "Bestätigen" }).click();
    await p.getByRole("button", { name: "OK", exact: true }).waitFor();
    await p.locator(".confirm-modal", { has: p.getByRole("button", { name: "OK", exact: true }) }).last().screenshot(jpg(f));
    await p.getByRole("button", { name: "OK", exact: true }).click();
  });
  await dlg.locator(".iconbtn").first().click({ timeout: 1500 }).catch(() => {});

  // ---------- Stammdaten ----------
  await g.tab("Stammdaten");
  await shot("stammdaten-artikel", (f) => part(p, g.vis.locator(".panel").first(), f, 780));
  await shot("artikel-bearbeiten", async (f) => {
    await g.vis.locator(".item-manage", { hasText: "H-Milch" }).locator(".item-actions button").first().click();
    await part(p, g.vis.locator(".item-manage", { has: p.locator(".item-edit") }), f, 780);
    await g.vis.locator(".item-edit .secondary", { hasText: "Abbrechen" }).click();
  });
  await shot("stammdaten-lagerplaetze", async (f) => { await g.vis.locator(".master-data-switch button").nth(1).click(); await p.waitForTimeout(300); await part(p, g.vis.locator(".panel", { has: p.locator(".loclist") }).first(), f, 780); });
  await shot("etiketten", async (f) => { await g.vis.getByRole("button", { name: "Etiketten" }).click(); await p.waitForTimeout(500); await p.locator('[role="dialog"]').first().screenshot(jpg(f)); });
  await p.locator('[role="dialog"] .iconbtn').first().click().catch(() => {});

  // ---------- Umlagern, MHD, Inventur ----------
  await g.tab("Umlagern");
  await shot("umlagern", async (f) => {
    const s = g.vis.locator("select");
    await s.nth(0).selectOption({ label: await s.nth(0).locator("option", { hasText: "Spaghetti" }).first().innerText() });
    await p.waitForTimeout(150);
    if (!(await s.nth(1).inputValue())) await s.nth(1).selectOption({ index: 1 });
    await s.nth(2).selectOption({ index: 3 });
    if ((await s.count()) > 3 && !(await s.nth(3).inputValue())) await s.nth(3).selectOption({ index: 1 });
    await g.vis.locator("input[inputmode=decimal]").first().fill("1");
    await part(p, g.vis.locator(".panel").first(), f, 780);
  });
  await g.tab("MHD");
  await shot("mhd", (f) => part(p, g.vis.locator(".panel").first(), f, 780));
  await g.tab("Inventur");
  await shot("inventur", async (f) => { await g.vis.locator("select").first().selectOption({ label: await g.vis.locator("select").first().locator("option", { hasText: "unten" }).innerText() }); await p.waitForTimeout(300); await g.vis.locator(".search input, input[placeholder*=\"Materialnummer\"]").first().fill("Tomaten"); await p.waitForTimeout(400); await g.vis.locator("input[inputmode=decimal]").nth(1).fill("6").catch(() => {}); await part(p, g.vis.locator(".panel").first(), f, 800); });

  // ---------- Historie und Analyse ----------
  await g.tab("Historie");
  await shot("historie", (f) => part(p, g.vis.first(), f, 800));
  await shot("storno-frage", async (f) => { await g.vis.locator(".hist-undo").first().click(); await p.locator(".confirm-modal").first().screenshot(jpg(f)); await p.getByRole("button", { name: "Abbrechen" }).click(); });
  const openDetails = async (loc) => { if (await loc.evaluate((e) => e.tagName === "DETAILS" && !e.open)) await loc.locator("summary").first().click(); await p.waitForTimeout(300); };
  await shot("analyse-verbrauch", async (f) => { await g.vis.getByRole("button", { name: "Analyse", exact: true }).click(); await p.waitForTimeout(400); const c = g.vis.locator(".consumption"); await openDetails(c); await part(p, c, f, 860); });
  await shot("analyse-verbrauch-artikel", async (f) => { const c = g.vis.locator(".consumption"); await c.locator(".consumption-row").first().click(); await p.waitForTimeout(300); await part(p, c.locator(".analysis-chart").first(), f, 460); });
  await shot("analyse-kategorien", async (f) => { const c = g.vis.locator(".analysis-collapsible", { has: p.locator(".category-analysis") }); await openDetails(c); await part(p, c, f, 860); });

  // ---------- Kaufen und Synchronisieren ----------
  await g.tab("Kaufen");
  await shot("kaufen", async (f) => {
    await p.getByRole("button", { name: /Kaufliste erstellen/ }).click();
    await g.vis.locator(".shopping-row").first().waitFor();
    await g.vis.getByLabel("Eintrag hinzufügen").fill("Geschenkpapier");
    await g.vis.getByLabel("Menge des neuen Eintrags").fill("2");
    await g.vis.getByRole("button", { name: "Hinzufügen" }).click();
    await g.vis.locator(".shopping-row", { hasText: "Geschenkpapier" }).waitFor();
    for (const k of [0, 2]) await g.vis.locator(".shopping-row input[type=checkbox]").nth(k).check();
    await part(p, g.vis.locator(".panel").first(), f, 800);
  });
  await shot("kaufen-nachkaufbedarf", async (f) => {
    const s = g.vis.locator("details", { hasText: "Nachkaufbedarf" }).last();
    if (await s.count()) { await openDetails(s); await part(p, s, f, 780); }
    else { const b = g.vis.getByRole("button", { name: /Nachkaufbedarf/ }).first(); await b.click(); await p.waitForTimeout(300); await part(p, b, f, 780); }
  });
  await g.tab("Synchronisieren");
  await shot("sync-heimserver", (f) => part(p, g.vis.locator(".homesync").first(), f, 500));
  await shot("sicherung-laden", async (f) => {
    await p.locator('input[type="file"]').first().setInputFiles(join(ROOT, "tests/fixtures/backup.json"));
    await p.getByRole("button", { name: "Einspielen" }).waitFor();
    const box = p.getByRole("button", { name: "Einspielen" }).locator("xpath=ancestor::*[self::section or self::div][2]");
    await part(p, box, f, 560);
  });
  await g.page.context().close();
}
await browser.close();
server.close();
console.log(failed ? `${failed} Bild(er) fehlgeschlagen` : "Alle Bilder erzeugt.");
process.exit(failed ? 1 : 0);
