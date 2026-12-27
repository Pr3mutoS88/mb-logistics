// Drei Android-Oberflächen ohne Heimserver: eine ist das Hauptgerät.   node tests/hauptgeraet.mjs [--shots]
// Nur die Java-Schicht (Netz, Dateien, Kamera) ist nachgebildet; sie wird auf dem Emulator geprüft (tests/update.mjs).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { computeStock } from '../web/src/domain.js';

const root = new URL('..', import.meta.url).pathname;
const shots = process.argv.includes('--shots');
if (shots) mkdirSync(`${root}tests/shots`, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const fehler = [];

// Das WLAN: Adresse → Gerät, das dort als Hauptgerät antwortet
const netz = new Map();
const fingerabdruck = (n) => Array(32).fill(String(n).padStart(2, '0')).join(' ');
let nummer = 0;

async function geraet(name, viewport = { width: 390, height: 800 }) {
  const g = { nr: ++nummer, ip: `192.168.2.${nummer + 10}`, dienst: null };
  const context = await browser.newContext({ viewport, locale: 'de-DE' });
  await context.exposeFunction('__start', (key) => { g.dienst = { key }; netz.set(g.ip, g); });
  await context.exposeFunction('__stop', () => { g.dienst = null; netz.delete(g.ip); });
  await context.exposeFunction('__zeigt', (host) => {
    const z = netz.get(host);
    return z ? { ca: `CA${z.nr}`, fingerprint: fingerabdruck(z.nr) } : { problem: 'netz' };
  });
  await context.exposeFunction('__suche', ({ ca }) => {
    const z = [...netz.values()].find((x) => `CA${x.nr}` === ca);
    return z ? { host: z.ip } : { problem: 'netz' };
  });
  await context.exposeFunction('__call', async (r) => {
    const z = netz.get(r.host);
    if (!z) return { problem: 'netz' };
    if (`CA${z.nr}` !== r.ca) return { problem: 'zertifikat' };
    if (z.dienst.key !== r.key) return { status: 401, body: '{"ok":false}' };
    return z.page.evaluate(({ path, body }) => new Promise((ja) => {
      const id = Math.random().toString(36);
      window.__antworten.set(id, (status, text) => ja({ status, body: text }));
      window.mblHauptgeraet(JSON.stringify({ id, path, body }));
    }), r);
  });
  await context.addInitScript(({ nr }) => {
    const ls = window.localStorage;
    window.__antworten = new Map();
    window.__netz = { ip: `192.168.2.${nr + 10}` };
    let laeuft = false;
    const antwort = (id, p) => p.then((a) => window.mblHeimserver(JSON.stringify({ id, ...a })));
    window.MBL = {
      appVersion: () => '1.3.0-test', loadDb: () => ls.getItem('native-db') || '', loadPrevious: () => '',
      saveDb: (json) => { ls.setItem('native-db', json); return ''; },
      preserveDb: () => '', listBackups: () => '[]', readBackup: () => '',
      backupBefore: (grund) => { ls.setItem(`native-kopie-${grund}`, ls.getItem('native-db')); return ''; },
      heimserverCert: (id) => antwort(id, Promise.resolve({ problem: 'netz' })),
      heimserverPresented: (id, host) => antwort(id, window.__zeigt(host)),
      heimserverSearch: (id, r) => antwort(id, window.__suche(JSON.parse(r))),
      heimserverCall: (id, r) => antwort(id, window.__call(JSON.parse(r))),
      mainStart: (key) => { laeuft = true; window.__start(key); return ''; },
      mainBackground: (an) => { window.__hintergrund = an; return ''; },
      mainStop: () => { laeuft = false; window.__stop(); },
      mainInfo: () => JSON.stringify(laeuft ? { host: window.__netz.ip, port: 8443, fingerprint: Array(32).fill(String(nr).padStart(2, '0')).join(' ') } : {}),
      mainLoad: () => ls.getItem('native-haupt') || '', mainSave: (json) => { ls.setItem('native-haupt', json); return ''; },
      mainAnswer: (id, status, body) => { window.__antworten.get(id)(status, body); window.__antworten.delete(id); },
      vibrate: () => {}, keepScreenOn: () => {},
    };
    // Kamera: zeigt das Bild, das der Test vorgibt
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(10);
    window.__kamera = async (src) => {
      const img = new Image(); img.src = src; await img.decode();
      let n = 0; // wie von Hand gehalten: der Abstand schwankt etwas
      const malen = () => { const c = canvas.getContext('2d'); c.fillStyle = '#444'; c.fillRect(0, 0, 1280, 720); const g = 340 + (n++ * 17) % 80; c.drawImage(img, 640 - g / 2, 360 - g / 2, g, g); };
      malen(); clearInterval(window.__malen); window.__malen = setInterval(malen, 100);
    };
  }, { nr: g.nr });
  const page = await context.newPage();
  page.on('pageerror', (e) => fehler.push(`${name}: ${e.message}`));
  await page.goto(`file://${root}dist/www/index.html`);
  g.page = page;
  g.name = name;
  return g;
}
const nav = (page, t) => page.locator('.nav-btn', { hasText: t }).click();
const text = (page, t) => page.getByText(t).first().waitFor({ timeout: 8000 });
const panel = (page) => page.locator('.heimserver');
const knopf = (page, name) => page.getByRole('button', { name, exact: true });
const db = ({ page }) => page.evaluate(() => JSON.parse(localStorage.getItem('native-db')));
const bestand = (d) => {
  const summe = {};
  for (const [k, p] of computeStock(d).positions) { const n = d.items.find((i) => i.id === k.split('|')[0]).name; summe[n] = (summe[n] || 0) + p.qty; }
  return summe;
};
async function buchen(page, art, menge) {
  await page.locator('.dialog').first().getByRole('button', { name: art }).first().click();
  await page.locator('.dialog').last().locator('.qty input').fill(String(menge));
  await page.locator('.dialog').last().getByRole('button', { name: 'Buchen' }).click();
  await page.locator('.dialog').first().getByLabel('Schließen').click();
}
async function artikel({ page }, name, menge, barcode) {
  await nav(page, 'Bestand');
  await knopf(page, 'Artikel').click();
  await page.locator('.dialog').getByLabel('Name').fill(name);
  if (barcode) { await page.locator('.dialog').getByPlaceholder(/arcode/).fill(barcode); await page.keyboard.press('Enter'); }
  await page.locator('.dialog').getByRole('button', { name: 'Speichern' }).click();
  await page.locator('.item-card', { hasText: name }).click();
  await buchen(page, 'Zugang', menge);
}
async function zugang({ page }, name, menge) {
  await nav(page, 'Bestand');
  await page.getByLabel('Artikel suchen').fill(name);
  await page.locator('.item-card', { hasText: name }).click();
  await buchen(page, 'Zugang', menge);
}
async function scannen(g, von, { neu = false } = {}) {
  await nav(von.page, 'Verwaltung');
  if (!await von.page.locator('.qr').isVisible()) await knopf(von.page, 'Gerät verbinden').click();
  const bild = `data:image/png;base64,${(await von.page.locator('.qr').screenshot()).toString('base64')}`;
  await nav(g.page, 'Verwaltung');
  await g.page.evaluate((src) => window.__kamera(src), bild);
  if (neu) await knopf(g.page, 'Neuen QR-Code scannen').click();
  else {
    await panel(g.page).getByRole('button', { name: 'QR-Code scannen' }).click();
    await g.page.getByLabel('Dein Name').fill(g.name);
  }
  await knopf(g.page, 'QR-Code scannen').click();
}
async function abgeglichen({ page }) {
  await nav(page, 'Verwaltung');
  await knopf(page, 'Jetzt abgleichen').click();
  await page.waitForFunction(() => { const l = JSON.parse(localStorage.getItem('mb-lager-heimserver-zuletzt') || '{}'); return l.ok && Date.now() - Date.parse(l.at) < 3000; }, null, { timeout: 8000 });
  await panel(page).getByText('nichts, alles abgeglichen').waitFor({ timeout: 8000 });
}
const bis = async (was, fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Nicht eingetreten: ${was}`); };
const schritt = async (name, fn) => {
  try { await fn(); console.log(`✔ ${name}`); } catch (e) {
    console.log(`✘ ${name}\n${e.stack}`);
    for (const g of alle) await g.page.screenshot({ path: `${root}tests/fehler-${g.name}.png` }).catch(() => {});
    process.exit(1);
  }
};
const bild = async (g, name) => { if (shots) await g.page.screenshot({ path: `${root}tests/shots/${name}.png`, fullPage: true }); };

const a = await geraet('Anna', { width: 1280, height: 850 });
const b = await geraet('Ben');
const c = await geraet('Cem');
const alle = [a, b, c];

await schritt('Hauptgerät einrichten, QR-Code erscheint', async () => {
  await artikel(a, 'Nudeln', 5, '4006381333931');
  await nav(a.page, 'Verwaltung');
  await bild(a, 'haupt-0-wahl');
  await a.page.getByRole('button', { name: 'Dieses Gerät als Hauptgerät' }).click();
  await a.page.getByLabel('Dein Name').fill('Anna');
  await knopf(a.page, 'Hauptgerät einrichten').click();
  await a.page.locator('.qr').waitFor();
  await bild(a, 'haupt-1-code');
  await a.page.reload(); // nach einem Neustart läuft es wieder
  await nav(a.page, 'Verwaltung');
  await a.page.locator('.qr').waitFor();
});

await schritt('Leeres Smartphone scannt den Code mit der Kamera und hat das Lager', async () => {
  await scannen(b, a);
  await text(b.page, 'nichts, alles abgeglichen');
  assert.deepEqual(bestand(await db(b)), { Nudeln: 5 });
  await nav(a.page, 'Übersicht');
  await text(a.page, /zuletzt abgeglichen mit Ben/);
});

await schritt('Buchung am Smartphone erscheint von selbst am Hauptgerät und umgekehrt', async () => {
  await zugang(b, 'Nudeln', 2);
  await bis('Buchung am Hauptgerät', async () => bestand(await db(a)).Nudeln === 7);
  await zugang(a, 'Nudeln', 1);
  await abgeglichen(b);
  assert.equal(bestand(await db(b)).Nudeln, 8);
});

await schritt('Drittes Gerät mit eigenem Lager: Vorschau, dann zusammenführen', async () => {
  await artikel(c, 'Spaghetti', 3, '4006381333931');
  await artikel(c, 'Salz', 4);
  const vorher = await db(c);
  await scannen(c, a);
  await text(c.page, 'Auf dem Hauptgerät liegt schon ein Lager');
  await bild(c, 'haupt-2-anderes');
  await c.page.getByRole('button', { name: 'Beide zusammenführen' }).click();
  await text(c.page, 'Spaghetti wird zu Nudeln');
  await bild(c, 'haupt-3-vorschau');
  await knopf(c.page, 'Zusammenführen').click();
  await text(c.page, 'nichts, alles abgeglichen');
  assert.deepEqual(bestand(await db(c)), { Nudeln: 11, Salz: 4 });
  assert.deepEqual(await c.page.evaluate(() => JSON.parse(localStorage.getItem('native-kopie-zusammenfuehren'))), vorher);
  await abgeglichen(b);
  assert.deepEqual(bestand(await db(b)), { Nudeln: 11, Salz: 4 });
  await bis('Salz am Hauptgerät', async () => bestand(await db(a)).Salz === 4);
});

await schritt('Der Router vergibt neue Adressen: Das Hauptgerät wird wiedergefunden', async () => {
  netz.delete(a.ip); a.ip = '192.168.2.77'; netz.set(a.ip, a);
  await a.page.evaluate(() => { window.__netz.ip = '192.168.2.77'; });
  await abgeglichen(b);
  await panel(b.page).getByText('192.168.2.77').waitFor();
});

await schritt('Zugang erneuern sperrt alle aus, bis sie neu scannen', async () => {
  await nav(a.page, 'Verwaltung');
  await knopf(a.page, 'Zugang erneuern').click();
  await a.page.locator('.dialog').getByRole('button', { name: 'Erneuern' }).click();
  await nav(b.page, 'Verwaltung');
  await knopf(b.page, 'Jetzt abgleichen').click();
  await text(b.page, 'Der Zugang wurde am Hauptgerät erneuert');
  await scannen(b, a, { neu: true });
  await text(b.page, 'nichts, alles abgeglichen');
});

await schritt('Hauptgerät defekt: Ben übernimmt, Cem bringt seine offene Buchung mit', async () => {
  await a.page.close(); netz.clear();
  await zugang(c, 'Salz', 10);
  await nav(b.page, 'Verwaltung');
  await b.page.getByRole('button', { name: /Hauptgerät defekt/ }).click();
  await b.page.locator('.dialog').getByRole('button', { name: 'Hauptgerät werden' }).click();
  await b.page.locator('.qr').waitFor();
  await bild(b, 'haupt-4-smartphone');
  await scannen(c, b, { neu: true });
  await text(c.page, 'nichts, alles abgeglichen');
  await bis('Salz bei Ben', async () => bestand(await db(b)).Salz === 14);
  assert.deepEqual(bestand(await db(c)), { Nudeln: 11, Salz: 14 });
});

await schritt('Falscher Code, Hintergrund-Schalter, Beenden; nichts ragt aus dem Bild', async () => {
  await b.page.getByLabel(/Auch im Hintergrund/).check();
  assert.equal(await b.page.evaluate(() => window.__hintergrund), true);
  for (const g of [b, c]) {
    await nav(g.page, 'Verwaltung');
    for (const rechts of await g.page.evaluate(() => [...document.querySelectorAll('main *')].map((e) => e.getBoundingClientRect().right))) assert.ok(rechts <= 391, `${g.name}: ${rechts}`);
  }
  await knopf(b.page, 'Beenden').click();
  await b.page.locator('.dialog').getByRole('button', { name: 'Beenden' }).click();
  await b.page.getByRole('button', { name: 'Dieses Gerät als Hauptgerät' }).waitFor();
  assert.equal(netz.size, 0);
  assert.deepEqual(bestand(await db(b)), { Nudeln: 11, Salz: 14 });
  await knopf(c.page, 'Jetzt abgleichen').click();
  await text(c.page, 'Hauptgerät nicht erreichbar');
});

await browser.close();
if (fehler.length) { console.log(`Fehler im Browser:\n${fehler.join('\n')}`); process.exit(1); }
console.log('Hauptgerät-Test bestanden.');
