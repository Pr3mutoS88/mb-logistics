// Prüft jede Ansicht in Smartphone-Größe: Nichts darf über den Rand ragen.   node tests/smartphone.mjs [--shots]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const shots = process.argv.includes('--shots');
if (shots) mkdirSync(`${root}tests/shots`, { recursive: true });
const ts = '2026-12-20T10:00:00.000Z';
const namen = ['Tomaten gehackt in Stücken 400 g', 'Mineralwasser', 'Basmatireis', 'Vollkornnudeln', 'Geschirrspültabs'];
const items = namen.map((name, i) => ({ id: `a${i}`, name, unit: i === 1 ? 'Flasche' : 'Packung', categoryId: 'k', minStock: i * 2, defaultLocationId: 'l', hasExpiry: i < 2, barcodes: [`400638133393${i}`], note: '', archived: false, createdAt: ts }));
const db = {
  app: 'mb-logistics-tablet', schema: 1, settings: { expiryWarnDays: 7 }, items,
  categories: [{ id: 'k', name: 'Konserven' }], locations: [{ id: 'l', name: 'Vorratsschrank' }, { id: 'm', name: 'Kühlschrank' }],
  bookings: items.map((x, i) => ({ id: `b${i}`, ts: i ? ts : '2026-10-01T10:00:00.000Z', type: 'in', itemId: x.id, locationId: 'l', expiry: i < 2 ? '2026-12-29' : null, qty: 3 })),
  shopping: [{ id: 's', itemId: 'a2', name: 'Basmatireis', qty: 2, unit: 'Packung', note: '', done: true, createdAt: ts }, { id: 't', itemId: null, name: 'Blumen', qty: null, unit: '', note: '', done: false, createdAt: ts }],
};

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, locale: 'de-DE' });
await context.addInitScript((json) => localStorage.setItem('mb-lager-tablet-db', json), JSON.stringify(db));
const page = await context.newPage();
await page.goto(`file://${root}dist/www/index.html`);
let fehler = 0;
await page.addStyleTag({ content: '* { letter-spacing: .6px !important; }' }); // breitere Schrift als hier: andere Geräte, größere Systemschrift
async function pruefen(name) {
  await page.waitForTimeout(250);
  const raus = await page.evaluate(() => [...document.querySelectorAll('main *, .dialog *, .nav *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('.scanner') && (r.right > innerWidth + 1 || r.left < -1); })
    .slice(0, 3).map((e) => `${e.tagName}.${e.getAttribute('class')}`));
  if (raus.length) fehler++;
  console.log(`${raus.length ? '✗' : '✓'} ${name} ${raus.join(', ')}`);
  if (shots) await page.screenshot({ path: `${root}tests/shots/handy-${name}.png` });
}
const nav = (t) => page.locator('.nav-btn', { hasText: t }).click();
const zurueck = () => page.evaluate(() => { window.mblBack(); });
await pruefen('Übersicht');
await nav('Bestand'); await pruefen('Bestand');
await page.getByRole('button', { name: 'Filter' }).click(); await pruefen('Bestand-Filter');
await page.getByRole('button', { name: 'Filter' }).click(); await page.getByRole('button', { name: /Komplette Liste/ }).click(); await pruefen('Bestand-Liste');
await page.locator('.item-card').first().click(); await pruefen('Artikel');
for (const art of ['Zugang', 'Entnahme', 'Umlagern', 'Inventur']) {
  await page.locator('.dialog').first().getByRole('button', { name: art }).first().click();
  await pruefen(art); await zurueck(); await page.waitForTimeout(100);
}
await page.getByRole('button', { name: 'Bearbeiten' }).click(); await pruefen('Bearbeiten'); await zurueck(); await page.waitForTimeout(100); await zurueck();
await nav('Scannen'); await pruefen('Scannen');
await nav('Kaufen'); await pruefen('Kaufen');
await page.getByRole('button', { name: /Abgehakte einbuchen/ }).click(); await pruefen('Einbuchen'); await zurueck();
await nav('Verlauf'); await pruefen('Verlauf');
await nav('Verwaltung'); await pruefen('Verwaltung');
await page.setViewportSize({ width: 740, height: 360 });
await nav('Bestand'); await pruefen('Querformat');
await browser.close();
process.exit(fehler ? 1 : 0);
