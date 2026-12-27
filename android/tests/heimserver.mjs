// Zwei Android-Oberflächen und ein „PC“ teilen sich einen echten Heimserver.   node tests/heimserver.mjs [--shots]
// Nur die Java-Schicht ist nachgebildet; sie wird auf dem Emulator geprüft (tests/update.mjs).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { heimserverStarten } from './server-starten.mjs';

const root = new URL('..', import.meta.url).pathname;
const shots = process.argv.includes('--shots');
if (shots) mkdirSync(`${root}tests/shots`, { recursive: true });

// Prüfregeln und Bestandsberechnung der PC- und iPhone-App: Was Android schickt, muss dort gültig sein.
const pcQuelle = await build({
  stdin: { contents: 'export { validateSnapshot } from "./snapshotValidation"; export { buildStockIndex } from "./domain/stock";', resolveDir: `${root}../src`, loader: 'ts' },
  bundle: true, format: 'esm', write: false, logLevel: 'error',
});
const pc = await import(`data:text/javascript;base64,${Buffer.from(pcQuelle.outputFiles[0].contents).toString('base64')}`);

const server = await heimserverStarten();
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const fehler = [];

async function geraet(viewport) {
  const context = await browser.newContext({ viewport, locale: 'de-DE' });
  await context.exposeFunction('__cert', () => ({ ca: server.ca, fingerprint: server.fingerabdruck }));
  await context.exposeFunction('__call', async (r) => {
    if (r.host === 'falsch.local') return { problem: 'name' };
    try { return await server.anfrage(r); } catch { return { problem: 'netz' }; }
  });
  await context.addInitScript(() => {
    const ls = window.localStorage;
    const antwort = (id, p) => p.then((a) => window.mblHeimserver(JSON.stringify({ id, ...a })));
    window.MBL = {
      appVersion: () => '1.3.0-test', loadDb: () => ls.getItem('native-db') || '', loadPrevious: () => ls.getItem('native-prev') || '',
      saveDb: (json) => { ls.setItem('native-prev', ls.getItem('native-db') || ''); ls.setItem('native-db', json); return ''; },
      preserveDb: () => '', listBackups: () => (ls.getItem('native-kopie') ? JSON.stringify([{ name: 'vor-verbinden-2026-12-27-101500.json', size: 2048 }]) : '[]'),
      readBackup: () => ls.getItem('native-kopie') || '', backupBefore: () => { ls.setItem('native-kopie', ls.getItem('native-db')); return ''; },
      heimserverCert: (id, host) => antwort(id, host === 'falsch.local' ? Promise.resolve({ problem: 'name' }) : window.__cert()),
      heimserverPresented: (id) => antwort(id, Promise.resolve({ problem: 'netz' })),
      heimserverCall: (id, r) => antwort(id, window.__call(JSON.parse(r))),
      vibrate: () => {}, keepScreenOn: () => {},
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.goto(`file://${root}dist/www/index.html`);
  return page;
}
const nav = (page, t) => page.locator('.nav-btn', { hasText: t }).click();
const text = (page, t) => page.getByText(t).first().waitFor({ timeout: 8000 });
const db = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('native-db')));
const panel = (page) => page.locator('.heimserver');
async function eintragen(page, adresse, name, schluessel = server.schluessel) {
  await nav(page, 'Verwaltung');
  const wahl = page.getByRole('button', { name: 'Mit Heimserver am PC' });
  if (await wahl.isVisible()) await wahl.click();
  await page.getByLabel('App-Adresse').fill(adresse);
  await page.getByLabel('Sync-Schlüssel').fill(schluessel);
  await page.getByLabel('Dein Name').fill(name);
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click();
}
/** Bis nichts mehr offen ist */
async function abgeglichen(page) {
  await nav(page, 'Verwaltung');
  await panel(page).getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await panel(page).getByText('nichts, alles abgeglichen').waitFor({ timeout: 8000 });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('mb-lager-heimserver-zuletzt') || '{}').ok);
}
async function artikel(page, name, menge) {
  await nav(page, 'Bestand');
  await page.getByRole('button', { name: 'Artikel', exact: true }).click();
  await page.locator('.dialog').getByLabel('Name').fill(name);
  await page.locator('.dialog').getByRole('button', { name: 'Speichern' }).click();
  await page.locator('.item-card', { hasText: name }).click();
  await buchen(page, 'Zugang', menge);
}
async function buchen(page, art, menge) {
  await page.locator('.dialog').first().getByRole('button', { name: art }).first().click();
  await page.locator('.dialog').last().locator('.qty input').fill(String(menge));
  await page.locator('.dialog').last().getByRole('button', { name: 'Buchen' }).click();
  await page.locator('.dialog').first().getByLabel('Schließen').click();
}
async function oeffnen(page, name) {
  await nav(page, 'Bestand');
  await page.getByLabel('Artikel suchen').fill(name);
  await page.locator('.item-card', { hasText: name }).click();
}
const menge = (page, name, soll) => page.waitForFunction(([n, m]) => {
  const d = JSON.parse(localStorage.getItem('native-db'));
  const i = d.items.find((x) => x.name === n);
  return i && [...document.querySelectorAll('.item-card')].some((c) => c.textContent.includes(n) && c.querySelector('.item-qty').textContent.includes(m));
}, [name, String(soll)], { timeout: 8000 });

const schritt = async (name, fn) => {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) {
    console.log(`✗ ${name}\n  ${e.message.split('\n').slice(0, 12).join('\n  ')}`);
    for (const c of browser.contexts()) await c.pages()[0].screenshot({ path: `${root}tests/fehler.png` });
    await browser.close(); await server.ende();
    process.exit(1);
  }
};

const a = await geraet({ width: 1280, height: 800 });
const b = await geraet({ width: 390, height: 800 });

await schritt('Verbinden: falsche Adresse und falscher Schlüssel werden verständlich gemeldet', async () => {
  await eintragen(a, 'falsch', 'Anna');
  await text(a, 'wurde unter diesem Namen nicht gefunden');
  await eintragen(a, 'https://localhost:8443/', 'Anna', 'AAAA-2222');
  await text(a, server.fingerabdruck);
  if (shots) await a.screenshot({ path: `${root}tests/shots/heim-1-zertifikat.png` });
  await a.getByRole('button', { name: 'Stimmt überein' }).click();
  await text(a, 'Der Sync-Schlüssel ist falsch');
});

await schritt('Leerer Heimserver: Das Gerät bringt sein Lager mit', async () => {
  await artikel(a, 'Nudeln', 5);
  await eintragen(a, 'localhost', 'Anna');
  await a.getByRole('button', { name: 'Stimmt überein' }).click();
  await text(a, 'nichts, alles abgeglichen');
  assert.deepEqual(Object.values(server.lager().movements).map((m) => [m.kind, m.quantityDelta, m.operatorName]), [['receipt', 5, 'Anna']]);
});

await schritt('Neues Gerät übernimmt das vorhandene Lager', async () => {
  await eintragen(b, 'localhost', 'Ben');
  await b.getByRole('button', { name: 'Stimmt überein' }).click();
  await text(b, 'nichts, alles abgeglichen');
  await oeffnen(b, 'Nudeln');
  await text(b, '· Anna');
  await b.locator('.dialog').getByLabel('Schließen').click();
  await menge(b, 'Nudeln', 5);
});

await schritt('Buchung geht ohne Zutun zum Server und erscheint auf dem anderen Gerät', async () => {
  await oeffnen(b, 'Nudeln');
  await buchen(b, 'Entnahme', 2);
  await b.waitForFunction(() => JSON.parse(localStorage.getItem('native-db')).bookings.every((x) => x.synced), null, { timeout: 8000 });
  await a.evaluate(() => window.mblResume()); // App wieder im Vordergrund
  await a.waitForFunction(() => JSON.parse(localStorage.getItem('native-db')).bookings.length === 2, null, { timeout: 8000 });
});

await schritt('„Rückgängig“ nach dem Abgleich wird ein Storno', async () => {
  await oeffnen(b, 'Nudeln');
  await buchen(b, 'Zugang', 4);
  await b.waitForFunction(() => JSON.parse(localStorage.getItem('native-db')).bookings.every((x) => x.synced), null, { timeout: 8000 });
  await b.getByRole('button', { name: 'Rückgängig' }).last().click();
  await abgeglichen(b);
  assert.equal(Object.values(server.lager().movements).filter((m) => m.reversalOf).length, 1);
  await nav(b, 'Bestand'); await menge(b, 'Nudeln', 3);
});

await schritt('Offline weiterarbeiten: beide entnehmen dieselbe Ware, danach Hinweis und Inventur', async () => {
  await abgeglichen(a);
  await server.aus();
  await oeffnen(a, 'Nudeln'); await buchen(a, 'Entnahme', 3);
  await oeffnen(b, 'Nudeln'); await buchen(b, 'Entnahme', 1);
  await nav(a, 'Übersicht');
  await text(a, 'Heimserver nicht abgeglichen');
  await text(a, '1 Änderung offen');
  await server.an();
  await abgeglichen(a); await abgeglichen(b);
  await nav(b, 'Übersicht');
  await text(b, 'Nudeln: Bestand rechnerisch -1');
  if (shots) await b.screenshot({ path: `${root}tests/shots/heim-2-negativ.png` });
  await b.getByRole('button', { name: 'Jetzt zählen' }).click();
  await b.locator('.dialog .qty input').fill('0');
  await b.locator('.dialog').getByRole('button', { name: 'Buchen' }).click();
  await b.getByText('Bestand rechnerisch').waitFor({ state: 'detached' });
  await abgeglichen(b);
});

await schritt('Artikel und Lagerplatz vom PC erscheinen, Bild bleibt beim Bearbeiten erhalten', async () => {
  const createdAt = '2026-12-27T08:00:00.000Z';
  await server.senden([
    { t: 'locations', id: 'pc-l', op: 'put', rec: { id: 'pc-l', code: 'R1-F2', name: 'Regal', notes: '' } },
    { t: 'items', id: 'pc-a', op: 'put', rec: { id: 'pc-a', sku: '100', name: 'Honig', unit: 'Glas', barcode: '4006381333931', minimumStock: 1, targetStock: 3, notes: '', category: 'Süßes', imageDataUrl: 'data:image/png;base64,AA', createdAt, updatedAt: createdAt } },
    { t: 'movements', id: 'pc-m', op: 'put', rec: { id: 'pc-m', itemId: 'pc-a', locationId: 'pc-l', kind: 'receipt', quantityDelta: 2, note: '', occurredAt: createdAt, operatorName: 'Max', expiryDate: '2028-01-01' } },
  ]);
  await abgeglichen(a);
  await oeffnen(a, 'Honig');
  await text(a, 'R1-F2 · Regal');
  await a.getByRole('button', { name: 'Bearbeiten' }).click();
  await a.locator('.dialog').last().getByLabel('Notiz').fill('vom Imker');
  await a.locator('.dialog').last().getByRole('button', { name: 'Speichern' }).click();
  await a.locator('.dialog').first().getByLabel('Schließen').click();
  await abgeglichen(a);
  const rec = server.lager().items['pc-a'];
  assert.deepEqual([rec.notes, rec.imageDataUrl, rec.targetStock, rec.updatedBy], ['vom Imker', 'data:image/png;base64,AA', 3, 'Anna']);
});

await schritt('Umlagern, Einkaufsliste: Die PC-App hält den Stand für gültig und rechnet denselben Bestand', async () => {
  await oeffnen(a, 'Honig');
  await a.locator('.dialog').first().getByRole('button', { name: 'Umlagern' }).click();
  await a.locator('.dialog').last().locator('select').selectOption({ label: 'Keller' });
  await a.locator('.dialog').last().getByRole('button', { name: 'Buchen' }).click();
  await a.locator('.dialog').first().getByLabel('Schließen').click();
  await nav(a, 'Kaufen');
  await a.getByPlaceholder('Artikel oder freier Text').fill('Blumen');
  await a.locator('.add-row button').click();
  await abgeglichen(a);
  const sicherung = await server.sicherung();
  pc.validateSnapshot(sicherung);
  const pcBestand = pc.buildStockIndex(sicherung.movements).byPosition;
  const { bookings, items } = await db(a);
  assert.equal(pcBestand.get('pc-a').get('pc-l'), 1);
  assert.equal(sicherung.shoppingList.find((s) => s.name === 'Blumen').checked, false);
  assert.equal(items.length, 2);
  assert.ok(bookings.every((x) => x.synced));
  await abgeglichen(b);
  assert.deepEqual((await db(b)).bookings.map((x) => x.id), bookings.map((x) => x.id));
});

await schritt('Gleicher Artikel an zwei Geräten geändert: Verworfenes wird gezeigt', async () => {
  await server.aus();
  for (const [seite, name] of [[a, 'Honig alt'], [b, 'Honig neu']]) {
    await oeffnen(seite, 'Honig');
    await seite.getByRole('button', { name: 'Bearbeiten' }).click();
    await seite.locator('.dialog').last().getByLabel('Name').fill(name);
    await seite.locator('.dialog').last().getByRole('button', { name: 'Speichern' }).click();
    await seite.locator('.dialog').first().getByLabel('Schließen').click();
  }
  await server.an();
  await abgeglichen(b); await abgeglichen(a);
  await panel(a).getByText('Artikel „Honig alt“').waitFor();
  await panel(a).getByText('Es gilt „Honig neu“ (Ben)').waitFor();
  if (shots) await panel(a).screenshot({ path: `${root}tests/shots/heim-3-verbunden.png` });
  await panel(a).getByRole('button', { name: 'Gelesen, Liste leeren' }).click();
});

await schritt('Trennen behält die Daten, erneutes Verbinden macht dort weiter', async () => {
  await panel(b).getByRole('button', { name: 'Trennen' }).click();
  await b.locator('.dialog').getByRole('button', { name: 'Trennen' }).click();
  await oeffnen(b, 'Honig neu'); await buchen(b, 'Entnahme', 1);
  await eintragen(b, 'localhost', 'Ben');
  await b.getByRole('button', { name: 'Stimmt überein' }).click();
  await text(b, 'nichts, alles abgeglichen');
  await abgeglichen(a);
  assert.deepEqual((await db(a)).bookings.map((x) => x.id), (await db(b)).bookings.map((x) => x.id));
});

await schritt('Anderes Lager auf dem Gerät: erst fragen, sichern, dann ersetzen', async () => {
  const c = await geraet({ width: 390, height: 800 });
  await artikel(c, 'Altbestand', 7);
  await eintragen(c, 'localhost', 'Cem');
  await c.getByRole('button', { name: 'Stimmt überein' }).click();
  await text(c, 'Auf dem Heimserver liegt schon ein Lager');
  if (shots) await c.screenshot({ path: `${root}tests/shots/heim-4-anderes.png` });
  assert.equal((await db(c)).items[0].name, 'Altbestand');
  await c.getByRole('button', { name: 'Gemeinsamen Stand übernehmen' }).click();
  await c.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
  await text(c, 'nichts, alles abgeglichen');
  assert.deepEqual((await db(c)).items.map((i) => i.name).sort(), ['Honig neu', 'Nudeln']);
  await nav(c, 'Übersicht'); await nav(c, 'Verwaltung');
  await text(c, '27.12.2026 vor dem Verbinden');
  assert.equal(await c.evaluate(() => JSON.parse(localStorage.getItem('native-kopie')).items[0].name), 'Altbestand');
  assert.ok(!Object.values(server.lager().items).some((i) => i.name === 'Altbestand'));
  for (const breite of await c.evaluate(() => [...document.querySelectorAll('main *')].map((e) => e.getBoundingClientRect().right))) assert.ok(breite <= 391);
});

await browser.close();
await server.ende();
if (fehler.length) { console.log(`Fehler im Browser:\n${fehler.join('\n')}`); process.exit(1); }
console.log('Heimserver-Test bestanden.');
