// Prüft den Scan mit nachgebildeter Geräte-Erkennung (BarcodeDetector): Treffer, Fehler, keine Antwort, nie ein Treffer.
// Das Kamerabild zeigt dabei den echten Barcode aus tests/fixtures.   node tests/scan.mjs
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const fx = `${root}tests/fixtures`;
if (!existsSync(`${fx}/barcode.y4m`)) {
  execSync(`ffmpeg -loglevel error -y -loop 1 -i ${fx}/ean.png -t 2 -r 10 -pix_fmt yuv420p ${fx}/barcode.y4m`);
}
const CODE = readFileSync(`${fx}/code.txt`, 'utf8').trim();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${fx}/barcode.y4m`, '--allow-file-access-from-files'],
});

let fehler = 0;
const pruefe = (name, ok, info = '') => { if (!ok) fehler++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` ${info}`}`); };

async function oeffnen(art) {
  const context = await browser.newContext({ viewport: { width: 800, height: 1280 }, locale: 'de-DE' });
  await context.addInitScript(([mode, code]) => {
    window.__art = mode;
    window.__meldungen = 0;
    navigator.vibrate = () => { window.__meldungen++; return true; };
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['ean_13']; }
      async detect() {
        if (window.__art === 'fehler') throw new DOMException('Barcode detection service unavailable.', 'NotSupportedError');
        if (window.__art === 'haengt') return new Promise(() => {});
        return window.__art === 'treffer' ? [{ rawValue: code }] : [];
      }
    };
  }, [art, CODE]);
  const page = await context.newPage();
  page.on('pageerror', (e) => pruefe('kein Fehler im Browser', false, e.message));
  await page.goto(`file://${root}dist/www/index.html`);
  return page;
}
const nav = (page, t) => page.locator('.nav-btn', { hasText: t }).click();
const dialog = (page) => page.locator('.dialog').last();
const neuerArtikel = async (page, name) => {
  await nav(page, 'Bestand');
  await page.getByRole('button', { name: 'Artikel' }).first().click();
  await dialog(page).locator('label:has-text("Name") input').first().fill(name);
};

async function treffer() {
  const page = await oeffnen('treffer');
  await nav(page, 'Scannen');
  const knopf = page.getByRole('button', { name: 'Neuer Artikel' });
  await knopf.waitFor();
  await page.waitForTimeout(3000);
  const n = await page.evaluate(() => window.__meldungen);
  pruefe('Barcode bleibt im Bild → nur eine Meldung', n === 1, `(${n})`);
  const b = await knopf.boundingBox();
  await page.mouse.move(b.x + 20, b.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(200);
  pruefe('„Neuer Artikel“ reagiert, während der Barcode im Bild ist', await page.locator('.dialog').count() === 1);
  await page.evaluate(() => window.mblBack());

  await neuerArtikel(page, 'Cola');
  await dialog(page).getByPlaceholder('Barcode eintippen').fill(CODE);
  await dialog(page).getByRole('button', { name: 'Speichern' }).click();
  await nav(page, 'Scannen');
  const gefunden = await page.locator('.scan-result h2', { hasText: 'Cola' }).waitFor({ timeout: 4000 }).then(() => true, () => false);
  pruefe('Eingetippter Barcode ohne „Hinzufügen“ wird gespeichert und beim Scannen gefunden', gefunden);

  await neuerArtikel(page, 'Limo');
  await dialog(page).getByPlaceholder('Barcode eintippen').fill(CODE);
  await dialog(page).getByRole('button', { name: 'Speichern' }).click();
  await page.waitForTimeout(200);
  pruefe('Schon vergebener Barcode wird beim Speichern gemeldet', await dialog(page).getByText('Barcode gehört schon zu „Cola“').count() === 1);
  await page.evaluate(() => window.mblBack());

  await nav(page, 'Scannen');
  await page.locator('.scan-result h2', { hasText: 'Cola' }).waitFor();
  const vorher = await page.evaluate(() => { window.__art = 'leer'; return window.__meldungen; });
  await nav(page, 'Bestand');
  await nav(page, 'Scannen');
  await page.evaluate(() => { window.__art = 'treffer'; });
  await page.locator('.scan-result h2', { hasText: 'Cola' }).waitFor();
  pruefe('Erneutes Scannen meldet den Barcode wieder', await page.evaluate(() => window.__meldungen) > vorher);
}

async function ersatz(art, name, engine, timeout) {
  const page = await oeffnen(art);
  await nav(page, 'Scannen');
  const ok = await page.getByText(`Unbekannter Barcode ${CODE}`).waitFor({ timeout }).then(() => true, () => false);
  const status = await page.locator('.scan-status').textContent();
  pruefe(name, ok && status.includes(engine), `(${ok}, ${status})`);
}

await Promise.all([
  treffer(),
  ersatz('fehler', 'Geräte-Erkennung liefert Fehler → ZXing übernimmt', 'ZXing', 8000),
  ersatz('haengt', 'Geräte-Erkennung antwortet nicht → ZXing übernimmt', 'ZXing', 15000),
  ersatz('leer', 'Geräte-Erkennung findet nichts → ZXing hilft mit', 'Geräte-Erkennung', 10000),
]);
await browser.close();
if (fehler) process.exit(1);
console.log('Alle Scan-Tests bestanden.');
