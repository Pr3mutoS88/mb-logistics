// Browser-Test der Oberfläche in Chrome (wie die Android-WebView: file://, eingebaute Android-Brücke nachgebildet).
// Aufruf: node tests/e2e.mjs [--shots]   (Bildschirmfotos nach tests/shots/)
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const shots = process.argv.includes('--shots');
const fx = `${root}tests/fixtures`;
if (!existsSync(`${fx}/ean.png`)) execSync(`python3 ${fx}/make-barcode.py`);
if (!existsSync(`${fx}/barcode.y4m`)) {
  execSync(`ffmpeg -loglevel error -y -loop 1 -i ${fx}/ean.png -t 2 -r 10 -pix_fmt yuv420p ${fx}/barcode.y4m`);
}
const CODE = readFileSync(`${fx}/code.txt`, 'utf8').trim();
if (shots) mkdirSync(`${root}tests/shots`, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${fx}/barcode.y4m`, '--allow-file-access-from-files'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'de-DE' });

// Nachbildung der Android-Brücke (MainActivity.Bridge)
await context.addInitScript(() => {
  const ls = window.localStorage;
  window.__shared = [];
  window.__saves = 0;
  window.MBL = {
    appVersion: () => '1.0.0-test',
    loadDb: () => ls.getItem('native-db') || '',
    loadPrevious: () => ls.getItem('native-prev') || '',
    saveDb: (json) => { const c = ls.getItem('native-db'); if (c) ls.setItem('native-prev', c); ls.setItem('native-db', json); window.__saves++; return ''; },
    preserveDb: () => { ls.setItem('native-kopie', ls.getItem('native-db') || ''); return ''; },
    appVersionCode: () => 10000,
    checkUpdate: () => { setTimeout(() => window.mblUpdate(JSON.stringify(window.__update || { state: 'fehler', text: 'Keine Verbindung' })), 10); },
    installUpdate: (code, name, sha) => { window.__install = { code, name, sha }; window.mblUpdate(JSON.stringify({ state: 'laden', percent: 40 })); },
    listBackups: () => '[]',
    readBackup: () => '',
    shareText: (subject, text) => { window.__shared.push({ subject, text }); },
    saveFile: (name, mime, content) => { window.__savedFile = { name, content }; setTimeout(() => window.mblFileSaved(name), 10); },
    openFile: () => { setTimeout(() => window.mblFileOpened(window.__fileToOpen || ''), 10); },
    vibrate: () => {},
    keepScreenOn: () => {},
  };
});

const page = await context.newPage();
// Feste Uhrzeit: die Testdaten enthalten feste MHD-Angaben
await page.clock.install({ time: new Date('2026-11-16T10:00:00') });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const url = `file://${root}dist/www/index.html`;
const step = async (name, fn) => {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) {
    console.log(`✗ ${name}\n  ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: `${root}tests/fehler.png` });
    await browser.close();
    process.exit(1);
  }
};
const shot = async (name) => { if (shots) await page.screenshot({ path: `${root}tests/shots/${name}.png` }); };
const expectText = async (text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });
const dialog = () => page.locator('.dialog').last();
const suchen = async (name) => { await page.locator('.nav-btn', { hasText: 'Bestand' }).click(); await page.getByLabel('Artikel suchen').fill(name); };

await page.goto(url);

await step('Start: Willkommen bei leerem Lager', async () => {
  await expectText('eigenes Lager');
  await shot('01-willkommen');
});

await step('Artikel anlegen (mit Barcode und MHD-Pflicht)', async () => {
  await page.getByRole('button', { name: 'Artikel anlegen' }).click();
  const d = dialog();
  await d.locator('label:has-text("Name") input').fill('Tomaten gehackt');
  await d.locator('label:has-text("Kategorie") select').selectOption({ label: 'Konserven' });
  await d.locator('label:has-text("Einheit") input').fill('Dose');
  await d.locator('label:has-text("Mindestbestand") input').fill('4');
  await d.getByText('MHD bei jedem Zugang verlangen').click();
  await d.getByPlaceholder('Barcode eintippen').fill(CODE);
  await d.getByRole('button', { name: 'Hinzufügen' }).click();
  await shot('02-artikel-anlegen');
  await d.getByRole('button', { name: 'Speichern' }).click();
  await expectText('Artikel „Tomaten gehackt“ angelegt');
});

await step('Zweiter Artikel ohne MHD', async () => {
  await page.locator('.nav-btn', { hasText: 'Bestand' }).click();
  await page.getByRole('button', { name: 'Artikel' }).first().click();
  const d = dialog();
  await d.locator('label:has-text("Name") input').fill('Mineralwasser');
  await d.locator('label:has-text("Kategorie") select').selectOption({ label: 'Getränke' });
  await d.locator('label:has-text("Einheit") input').fill('Flasche');
  await d.locator('label:has-text("Mindestbestand") input').fill('6');
  await d.getByRole('button', { name: 'Speichern' }).click();
  await page.locator('.item-card', { hasText: 'Mineralwasser' }).waitFor(); // neuer Artikel erscheint sofort
});

await step('Bestand: aufgeräumt, Suche, komplette Liste und Filter', async () => {
  const cards = page.locator('.item-card');
  const anzahl = async (n) => { await page.waitForTimeout(150); if (await cards.count() !== n) throw new Error(`${await cards.count()} statt ${n} Artikel`); };
  await page.getByLabel('Suche leeren').click();
  await expectText('Suche einen Artikel');
  await anzahl(0);
  await shot('18-bestand-aufgeraeumt');
  await suchen('tomaten');
  await expectText('1 Artikel gefunden');
  await anzahl(1);
  await page.getByRole('button', { name: 'Komplette Liste anzeigen (2)' }).click();
  await anzahl(2);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'Niedrig', exact: true }).click();
  await page.getByRole('button', { name: 'Filter (1 aktiv)' }).waitFor();
  await page.getByRole('button', { name: 'Mit Bestand', exact: true }).click();
  await anzahl(0);
  await page.getByRole('button', { name: 'Mit Bestand', exact: true }).click();
  await anzahl(2);
  await page.getByRole('button', { name: 'Komplette Liste ausblenden' }).click();
  await anzahl(0);
  await page.getByRole('button', { name: 'Filter' }).click();
});

await step('Zugang ohne MHD wird abgelehnt, mit MHD gebucht', async () => {
  await suchen('Tomaten gehackt');
  await page.locator('.item-card', { hasText: 'Tomaten gehackt' }).click();
  await dialog().getByRole('button', { name: 'Zugang' }).click();
  const d = dialog();
  await d.locator('.qty input').fill('5');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await d.getByText('MHD Pflicht').waitFor();
  await d.locator('input[type=date]').fill('2026-11-18');
  await shot('03-zugang');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await expectText('Zugang: 5 Dose Tomaten gehackt');
  await dialog().locator('.big-number', { hasText: '5' }).waitFor();
});

await step('Zweite Charge, Entnahme nach ältestem MHD', async () => {
  await dialog().getByRole('button', { name: 'Zugang' }).click();
  let d = dialog();
  await d.locator('.qty input').fill('2');
  await d.locator('input[type=date]').fill('2027-03-01');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await dialog().locator('.big-number', { hasText: '7' }).waitFor();
  await dialog().getByRole('button', { name: 'Entnahme' }).first().click();
  d = dialog();
  await d.locator('.pos.on', { hasText: '18.11.2026' }).waitFor();
  await d.locator('.qty input').fill('9');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await d.getByText('Nicht genug Bestand').waitFor();
  await d.locator('.qty input').fill('3');
  await shot('04-entnahme');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await dialog().locator('.big-number', { hasText: '4' }).waitFor();
});

await step('Rückgängig nimmt die letzte Buchung zurück', async () => {
  await page.locator('.toast', { hasText: 'Entnahme' }).getByRole('button', { name: 'Rückgängig' }).click();
  await dialog().locator('.big-number', { hasText: '7' }).waitFor();
  await dialog().getByRole('button', { name: 'Entnahme' }).first().click();
  const d = dialog();
  await d.locator('.qty input').fill('3');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await dialog().locator('.big-number', { hasText: '4' }).waitFor();
  await shot('05-artikel-details');
  await dialog().getByLabel('Schließen').click();
});

await step('Übersicht: Kacheln und MHD-Liste', async () => {
  await page.locator('.nav-btn', { hasText: 'Übersicht' }).click();
  await expectText('Bald ablaufend');
  await page.locator('.tile', { hasText: 'Niedrige Bestände' }).locator('.tile-num', { hasText: '2' }).waitFor();
  await shot('06-uebersicht');
  await page.locator('.tile', { hasText: 'MHD in' }).click(); // Kachel öffnet die passende Auswahl
  await page.locator('.item-card', { hasText: 'Tomaten gehackt' }).waitFor();
});

await step('Kaufen: Nachkaufbedarf übernehmen, freien Eintrag, teilen', async () => {
  await page.locator('.nav-btn', { hasText: 'Kaufen' }).click();
  await page.locator('.low-list li', { hasText: 'Mineralwasser' }).getByRole('button').last().click();
  await page.getByPlaceholder('Artikel oder freier Text …').fill('Brot');
  await page.locator('.add-row button[type=submit]').click();
  await page.getByPlaceholder('Artikel oder freier Text …').fill('Tomaten gehackt');
  await page.getByPlaceholder('Menge').fill('2');
  await page.locator('.add-row button[type=submit]').click();
  await page.locator('.shop-list li', { hasText: 'Tomaten gehackt' }).waitFor();
  await shot('07-kaufen');
  await page.getByRole('button', { name: 'Liste teilen' }).click();
  await dialog().locator('.share-preview', { hasText: 'Getränke:' }).waitFor();
  await shot('08-teilen');
  await dialog().getByRole('button', { name: 'Teilen …' }).click();
  const shared = await page.evaluate(() => window.__shared);
  if (shared.length !== 1) throw new Error('shareText nicht aufgerufen');
  const t = shared[0].text;
  for (const s of ['Einkaufsliste – ', 'Getränke:\n☐ Mineralwasser – 7 Flasche', 'Konserven:\n☐ Tomaten gehackt – 2 Dose', 'Sonstiges:\n☐ Brot', '3 Einträge']) {
    if (!t.includes(s)) throw new Error(`Teilen-Text ohne „${s}“:\n${t}`);
  }
});

await step('Abhaken und einbuchen (MHD-Pflicht wird geprüft)', async () => {
  await page.locator('.shop-list li', { hasText: 'Tomaten gehackt' }).locator('.checkbox').click();
  await page.locator('.shop-list li', { hasText: 'Mineralwasser' }).locator('.checkbox').click();
  await page.locator('.shop-list li', { hasText: 'Brot' }).locator('.checkbox').click();
  await page.getByRole('button', { name: /Abgehakte einbuchen \(2\)/ }).click();
  const d = dialog();
  await d.getByRole('button', { name: 'Einbuchen' }).click();
  await d.getByText('MHD Pflicht').first().waitFor();
  await d.locator('.receive-row', { hasText: 'Tomaten' }).locator('input[type=date]').fill('2027-05-01');
  await shot('09-einbuchen');
  await d.getByRole('button', { name: 'Einbuchen' }).click();
  await expectText('2 Artikel eingebucht');
  await page.locator('.shop-list li', { hasText: 'Brot' }).waitFor();
  if (await page.locator('.shop-list li', { hasText: 'Mineralwasser' }).count()) throw new Error('Eingebuchter Eintrag noch auf der Liste');
});

await step('Scannen mit Kamera erkennt den Artikel', async () => {
  await page.locator('.nav-btn', { hasText: 'Scannen' }).click();
  await page.locator('.scan-result h2', { hasText: 'Tomaten gehackt' }).waitFor({ timeout: 15000 });
  await shot('10-scannen');
  await page.getByRole('button', { name: /1 entnehmen/ }).click();
  await expectText('Entnahme: 1 Dose Tomaten gehackt');
});

await step('Unbekannter Barcode (eingetippt) → einem Artikel zuordnen', async () => {
  await page.getByPlaceholder('Barcode eintippen').fill('12345670');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expectText('Unbekannter Barcode 12345670');
  await page.getByRole('button', { name: 'Vorhandenem Artikel zuordnen' }).click();
  await dialog().getByRole('button', { name: /Mineralwasser/ }).click();
  await page.locator('.scan-result h2', { hasText: 'Mineralwasser' }).waitFor();
});

await step('Verlauf und Storno', async () => {
  await page.locator('.nav-btn', { hasText: 'Verlauf' }).click();
  await page.locator('.booking').first().waitFor();
  await page.locator('.booking', { hasText: 'Entnahme' }).first().getByRole('button', { name: 'Storno' }).click();
  await dialog().getByRole('button', { name: 'Stornieren' }).click();
  await expectText('Buchung storniert');
  await page.locator('.booking.cancelled').first().waitFor();
  await shot('11-verlauf');
});

await step('Inventur', async () => {
  await suchen('Mineralwasser');
  await page.locator('.item-card', { hasText: 'Mineralwasser' }).click();
  await dialog().getByRole('button', { name: 'Inventur' }).click();
  const d = dialog();
  // Große Menge: der vorgeschlagene Wert muss unverändert buchbar sein (1.500 ist nicht 1,5)
  await d.locator('.qty input').fill('1500');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await expectText('Inventur: Mineralwasser → 1.500 Flasche');
  await dialog().getByRole('button', { name: 'Inventur' }).click();
  await d.locator('.pos').first().click();
  if ((await d.locator('.qty input').inputValue()) !== '1500') throw new Error('Vorschlag bei großer Menge falsch');
  await d.locator('.qty button').last().click();
  if ((await d.locator('.qty input').inputValue()) !== '1501') throw new Error('Plus-Knopf bei großer Menge falsch');
  await d.locator('.qty input').fill('5');
  await d.getByRole('button', { name: 'Buchen' }).click();
  await expectText('Inventur: Mineralwasser → 5 Flasche');
  await dialog().getByLabel('Schließen').click();
  await shot('12-bestand');
});

await step('Verwaltung: Lagerplatz anlegen, Sicherung speichern', async () => {
  await page.locator('.nav-btn', { hasText: 'Verwaltung' }).click();
  await page.getByPlaceholder('Neuer Lagerplatz …').fill('Garage');
  await page.locator('.panel', { hasText: 'Lagerplätze' }).getByRole('button', { name: 'Anlegen' }).click();
  await page.locator('.name-list li', { hasText: 'Garage' }).waitFor();
  await page.getByRole('button', { name: 'Sicherung speichern' }).click();
  await expectText('Sicherung gespeichert');
  const f = await page.evaluate(() => window.__savedFile);
  await page.locator('.facts', { hasText: 'Letzte Sicherung' }).getByText('16.11.2026').waitFor();
  if (!/^MB-Logistics-Android-Sicherung-\d{4}-\d{2}-\d{2}\.json$/.test(f.name)) throw new Error(f.name);
  await shot('13-verwaltung');
});

await step('Neu laden: Daten bleiben erhalten', async () => {
  await page.reload();
  await suchen('Mineralwasser');
  await page.locator('.item-card', { hasText: 'Mineralwasser' }).locator('.item-qty', { hasText: '5' }).waitFor();
});

await step('Sicherung einlesen ersetzt den Stand', async () => {
  const saved = await page.evaluate(() => window.__savedFile && window.__savedFile.content);
  const backup = saved || await page.evaluate(() => localStorage.getItem('native-db'));
  await page.evaluate((b) => { const d = JSON.parse(b); d.items = d.items.filter((i) => i.name !== 'Brot'); window.__fileToOpen = JSON.stringify(d); }, backup);
  await page.locator('.nav-btn', { hasText: 'Verwaltung' }).click();
  await page.getByRole('button', { name: 'Sicherung einlesen' }).click();
  await dialog().getByText('wird dadurch ERSETZT').waitFor();
  await dialog().getByRole('button', { name: 'Ersetzen' }).click();
  await expectText('Sicherung eingelesen');
  await page.evaluate(() => { window.__fileToOpen = '{"kaputt": true}'; });
  await page.getByRole('button', { name: 'Sicherung einlesen' }).click();
  await expectText('stammt nicht aus der Android-App MB Logistics');
});

await step('Beschädigter Speicherstand → vorheriger Stand wird genommen', async () => {
  await page.evaluate(() => localStorage.setItem('native-db', '{kaputt'));
  await page.reload();
  await expectText('Stand davor wurde wiederhergestellt');
});

await step('Leere Datenbankdatei → kein leeres Lager', async () => {
  await page.evaluate(() => localStorage.setItem('native-db', ''));
  await page.reload();
  await expectText('Stand davor wurde wiederhergestellt');
  await suchen('Mineralwasser');
  await page.locator('.item-card', { hasText: 'Mineralwasser' }).waitFor();
});

await step('Erinnerung an die Sicherung: Später, Speichern', async () => {
  const altern = (settings) => page.evaluate((s) => {
    const d = JSON.parse(localStorage.getItem('native-db'));
    d.bookings[0].ts = '2026-09-01T10:00:00.000Z';
    d.settings = { ...d.settings, lastExportAt: undefined, backupLaterAt: undefined, ...s };
    localStorage.setItem('native-db', JSON.stringify(d));
  }, settings);
  const hinweis = page.locator('.backup-reminder');
  await altern({});
  await page.reload();
  await hinweis.getByText('Noch keine Sicherung außerhalb der App').waitFor();
  await shot('17-erinnerung');
  await hinweis.getByRole('button', { name: 'Später' }).click();
  await hinweis.waitFor({ state: 'detached' });
  await altern({ lastExportAt: '2026-10-01T10:00:00.000Z' });
  await page.reload();
  await hinweis.getByText('Letzte Sicherung vor 46 Tagen').waitFor();
  await hinweis.getByRole('button', { name: 'Sicherung speichern' }).click();
  await expectText('Sicherung gespeichert');
  await hinweis.waitFor({ state: 'detached' });
});

await step('Update: Hinweis, Neuigkeiten, Installieren, Meldung', async () => {
  if (await page.getByText('Keine Verbindung').count()) throw new Error('automatische Suche darf offline nicht stören');
  await page.locator('.nav-btn', { hasText: 'Verwaltung' }).click();
  await page.getByRole('button', { name: 'Nach Update suchen' }).click();
  await expectText('Keine Verbindung');
  await page.evaluate(() => { window.__update = { state: 'info', info: { versionCode: 10200, versionName: '1.2.0', sha256: 'ab'.repeat(32), notes: ['Fehler beim Scannen behoben'] } }; });
  await page.getByRole('button', { name: 'Nach Update suchen' }).click();
  await expectText('Fehler beim Scannen behoben');
  await page.locator('main').evaluate((m) => { m.scrollTop = 0; });
  await shot('16-update');
  await page.reload(); // Hinweis bleibt nach einem Neustart
  await page.locator('.banner', { hasText: 'Version 1.2.0 ist verfügbar' }).click();
  await page.getByRole('button', { name: 'Installieren', exact: true }).click();
  await expectText('40 %');
  const i = await page.evaluate(() => window.__install);
  if (i.code !== 10200 || i.name !== '1.2.0' || i.sha.length !== 64) throw new Error(JSON.stringify(i));
});

await step('Hochformat / Handy-Breite', async () => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.locator('.nav-btn', { hasText: 'Kaufen' }).click();
  await shot('14-hochformat');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.nav-btn', { hasText: 'Verwaltung' }).click();
  await page.getByRole('button', { name: 'Anleitung' }).click();
  await expectText('Quick Share');
  await shot('15-anleitung');
});

await step('Zurück-Taste (mblBack)', async () => {
  const r1 = await page.evaluate(() => window.mblBack());
  const r2 = await page.evaluate(() => window.mblBack());
  const r3 = await page.evaluate(() => window.mblBack());
  if (!(r1 && r2 && r3 === false)) throw new Error(`${r1} ${r2} ${r3}`);
});

await browser.close();
if (errors.length) { console.log('Fehler im Browser:\n' + errors.join('\n')); process.exit(1); }
console.log('Alle Browser-Tests bestanden.');
