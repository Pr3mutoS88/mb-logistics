#!/usr/bin/env node
// Bildschirmfoto der Android-App für die Produktseite (docs/img/tablet.png) mit den Beispieldaten.
//   cd android && npm ci && npm run build:web && cd .. && node scripts/tablet-bild.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import("playwright").catch(() => createRequire(import.meta.url)("playwright"));
const src = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/backup.json"), "utf8"));
const names = [...new Set(src.items.map((i) => i.category))];
const type = { receipt: "in", issue: "out" };
const db = {
  app: "mb-logistics-tablet", schema: 1, createdAt: src.publishedAt, settings: { expiryWarnDays: 14 }, shopping: [],
  categories: names.map((name, i) => ({ id: `k${i}`, name })),
  locations: src.locations.map((l) => ({ id: l.id, name: `${l.code}, ${l.name}` })),
  items: src.items.map((i) => ({ id: i.id, name: i.name, categoryId: `k${names.indexOf(i.category)}`, unit: i.unit, minStock: i.minimumStock, defaultLocationId: null, hasExpiry: !!i.hasExpiry, barcodes: [], note: "", archived: false })),
  bookings: src.movements.filter((m) => type[m.kind]).map((m) => ({ id: m.id, ts: m.occurredAt, type: type[m.kind], itemId: m.itemId, locationId: m.locationId, expiry: m.expiryDate || null, qty: Math.abs(m.quantityDelta) })),
};
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1180, height: 740 }, deviceScaleFactor: 2, locale: "de-DE", timezoneId: "Europe/Berlin" });
await page.clock.setFixedTime(new Date("2026-12-26T10:00:00+01:00"));
await page.addInitScript((json) => localStorage.setItem("mb-lager-tablet-db", json), JSON.stringify(db));
await page.goto(pathToFileURL(join(ROOT, "android/dist/www/index.html")).href);
await page.locator(".tiles").waitFor();
await page.locator(".nav-btn", { hasText: "Bestand" }).click();
await page.getByRole("button", { name: /Komplette Liste/ }).click();
await page.locator(".item-card").first().waitFor();
await page.screenshot({ path: join(ROOT, "docs/img/tablet.png") });
await browser.close();
