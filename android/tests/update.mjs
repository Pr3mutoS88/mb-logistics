// Update-Probe auf einem Wegwerf-Emulator: Daten müssen jedes Update unverändert überstehen.
//
//   ALT=alt.apk NEU=neu.apk NEUER_ORDNER=ordner WEGWERF_GERAET=ja node tests/update.mjs
//
// ALT           erste veröffentlichte Version (1.0.1), NEU die aktuelle Testfassung (TEST_BASIS=http://10.0.2.2:8000/)
// NEUER_ORDNER  MB-Lager-Tablet.apk und version.json einer noch höheren Version, wird auf Port 8000 angeboten
// Alle drei sind mit demselben Wegwerf-Schlüssel signiert.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { computeStock } from '../web/src/domain.js';
import { heimserverStarten } from './server-starten.mjs';

const { ALT, NEU, NEUER_ORDNER, WEGWERF_GERAET } = process.env;
if (WEGWERF_GERAET !== 'ja' || !ALT || !NEU || !NEUER_ORDNER) { console.log('Aufruf siehe Kopf der Datei. Löscht die App auf dem Gerät!'); process.exit(2); }
const APP = 'de.mblogistics.tablet';
const FILES = `/data/data/${APP}/files`;
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (befehl) => adb('shell', befehl).replace(/\r/g, '');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (text) => console.log(`✔ ${text}`);
async function warten(was, fn, s = 60) {
  for (let i = 0; i < s; i++) {
    try { const r = await fn(); if (r) return r; } catch { /* noch nicht so weit */ }
    await pause(1000);
  }
  throw new Error(`Zeit abgelaufen: ${was}`);
}
const version = () => (sh(`dumpsys package ${APP}`).match(/versionName=(\S+)/) || [])[1];
const start = () => sh(`am start -W -n ${APP}/.MainActivity`);
const stop = () => sh(`am force-stop ${APP}`);
const lager = () => JSON.parse(sh(`cat ${FILES}/lager.json`));
const inhalt = ({ items, categories, locations, bookings, shopping }) => ({ items, categories, locations, bookings, shopping });

// ein Lager mit allen Buchungsarten
const ts = (i) => new Date(Date.UTC(2026, 10, 1) + i * 6e5).toISOString();
const daten = {
  app: 'mb-logistics-tablet', schema: 1, createdAt: ts(0), settings: { expiryWarnDays: 14 },
  categories: [{ id: 'k1', name: 'Gewürze' }], locations: [{ id: 'l1', name: 'Vorratsschrank' }, { id: 'l2', name: 'Kühlschrank' }],
  items: Array.from({ length: 60 }, (_, i) => ({ id: `a${i}`, name: `Artikel „${i}“ äöüß`, unit: 'Stück', categoryId: 'k1', minStock: 1, defaultLocationId: 'l1', hasExpiry: false, barcodes: [`40000000${i}`], note: '', archived: i === 59, createdAt: ts(i) })),
  bookings: Array.from({ length: 60 }, (_, i) => [
    { id: `z${i}`, ts: ts(i), type: 'in', itemId: `a${i}`, locationId: 'l1', expiry: '2027-05-01', qty: 5 },
    { id: `e${i}`, ts: ts(i + 1), type: 'out', itemId: `a${i}`, locationId: 'l1', expiry: '2027-05-01', qty: 1.5 },
    { id: `u${i}`, ts: ts(i + 2), type: 'move', itemId: `a${i}`, locationId: 'l1', toLocationId: 'l2', expiry: '2027-05-01', qty: 1 },
    { id: `i${i}`, ts: ts(i + 3), type: 'adjust', itemId: `a${i}`, locationId: 'l2', expiry: '2027-05-01', counted: 2, delta: 1 },
    { id: `s${i}`, ts: ts(i + 4), type: 'storno', refId: `e${i}`, itemId: `a${i}`, note: '' },
  ]).flat(),
  shopping: [{ id: 'w1', itemId: null, name: 'Blumen', qty: null, unit: '', note: '', done: false, createdAt: ts(1) }],
};
const gleich = (wann) => { assert.deepEqual(inhalt(lager()), inhalt(daten)); ok(`Daten unverändert: ${wann}`); };

adb('root'); await pause(2000); adb('wait-for-device');
try { adb('uninstall', APP); } catch { /* nicht installiert */ }

adb('install', ALT);
start();
await warten('erster Start', () => lager());
stop();
writeFileSync('/tmp/lager.json', JSON.stringify(daten));
adb('push', '/tmp/lager.json', '/data/local/tmp/lager.json');
sh(`cat /data/local/tmp/lager.json > ${FILES}/lager.json`); // Besitzer und Rechte der Datei bleiben
start(); await pause(4000); stop();
gleich(`gestartet mit ${version()}`);

adb('install', '-r', NEU);
start(); await pause(4000);
gleich(`von Hand aktualisiert auf ${version()}`);

// Update aus der App heraus
let faelschen = true;
const info = JSON.parse(readFileSync(`${NEUER_ORDNER}/version.json`, 'utf8'));
const server = createServer((req, res) => {
  const datei = req.url.slice(1);
  if (datei === 'version.json') return res.end(JSON.stringify(faelschen ? { ...info, sha256: '0'.repeat(64) } : info));
  if (datei === 'MB-Lager-Tablet.apk') { const b = readFileSync(`${NEUER_ORDNER}/${datei}`); res.setHeader('Content-Length', b.length); return res.end(b); }
  res.statusCode = 404; return res.end();
}).listen(8000);

// Oberfläche über die Entwicklerschnittstelle der WebView bedienen (nur in Testfassungen offen). Bewusst ohne Playwright,
// dessen Skripte in der alten WebView von Android 11 nicht laufen.
let js;
async function verbinden() {
  js = await warten('Oberfläche', async () => {
    const pid = sh(`pidof ${APP}`).trim();
    adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
    const [ziel] = await (await fetch('http://127.0.0.1:9222/json')).json();
    const ws = new WebSocket(ziel.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]*/, 'ws://127.0.0.1:9222'));
    await new Promise((ja, nein) => { ws.onopen = ja; ws.onerror = nein; });
    let nr = 0;
    return (expression) => new Promise((ja, nein) => {
      const id = ++nr;
      const t = setTimeout(() => nein(new Error('keine Antwort der Oberfläche')), 5000);
      ws.addEventListener('message', function horcher(m) {
        const d = JSON.parse(m.data);
        if (d.id !== id) return;
        clearTimeout(t); ws.removeEventListener('message', horcher);
        if (d.result.exceptionDetails) nein(new Error(d.result.exceptionDetails.text)); else ja(d.result.result.value);
      });
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
  });
}
const sehen = (text, s = 15) => warten(`Text „${text}“`, () => js(`document.body.innerText.includes(${JSON.stringify(text)})`), s);
const tippen = (text) => warten(`Knopf „${text}“`, () => js(`(() => {
  const b = [...document.querySelectorAll('button')].find((e) => e.innerText.trim() === ${JSON.stringify(text)} && !e.disabled);
  if (b) b.click();
  return !!b;
})()`), 15);

await verbinden();
await tippen('Verwaltung');
await tippen('Nach Update suchen');
await sehen(`Version ${info.versionName} ist verfügbar`);
ok('Neue Version wird angezeigt');

await tippen('Installieren');
await warten('Android-Einstellung', () => /MANAGE_UNKNOWN_APP_SOURCES|ManageExternalSources|ManageAppExternalSources|settings/i.test(sh('dumpsys activity activities | grep -E "ResumedActivity"')));
ok('Ohne Erlaubnis öffnet sich die passende Android-Einstellung');
sh('input keyevent BACK');
sh(`appops set ${APP} REQUEST_INSTALL_PACKAGES allow`);
await pause(3000); // Android 11 beendet die App, wenn sich diese Erlaubnis ändert
start(); await verbinden();
await tippen('Verwaltung');

await tippen('Installieren');
await sehen('Prüfsumme stimmt nicht');
assert.notEqual(version(), info.versionName);
ok('Falsche Prüfsumme: nichts installiert');

faelschen = false;
await tippen('Nach Update suchen');
await pause(3000);
await tippen('Installieren');
let rueckfrage = false;
await warten('Installation', () => {
  if (version() === info.versionName) return true;
  const ui = sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml');
  const knopf = ui.match(/text="(?:Update|Install)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i);
  if (knopf && ui.includes('packageinstaller')) {
    const [x1, y1, x2, y2] = knopf.slice(1).map(Number);
    sh(`input tap ${(x1 + x2) / 2} ${(y1 + y2) / 2}`);
    rueckfrage = true;
  }
  return false;
}, 90);
ok(`Aus der App heraus aktualisiert auf ${version()} (${rueckfrage ? 'mit' : 'ohne'} Rückfrage von Android)`);

await pause(2000); start(); await verbinden();
await sehen(`Aktualisiert auf Version ${info.versionName}`);
gleich('nach dem Update aus der App');
const kopien = sh(`ls ${FILES}/aufbewahrt`).split('\n');
const kopie = kopien.filter((n) => n.startsWith(`vor-update-${info.versionName}-`)).at(-1);
assert.ok(kopie, `Sicherung vor dem Update fehlt: ${kopien}`);
assert.deepEqual(inhalt(JSON.parse(sh(`cat ${FILES}/aufbewahrt/${kopie}`))), inhalt(daten));
ok(`Sicherung vor dem Update vorhanden: ${kopie}`);

// leere Datenbankdatei darf nie zu einem leeren Lager führen
stop();
sh(`: > ${FILES}/lager.json`);
start(); await pause(5000);
gleich('nach leerer Datenbankdatei aus dem Vorstand wiederhergestellt');
assert.match(sh(`ls ${FILES}/aufbewahrt`), /beschaedigt-/);

server.close();

// Abgleich mit einem echten Heimserver über die Java-Schicht der App; 10.0.2.2 ist aus Sicht des Emulators dieser PC
const heim = await heimserverStarten();
const fuellen = (feld, wert) => js(`(() => {
  const e = [...document.querySelectorAll('.heimserver label')].find((l) => l.innerText.includes(${JSON.stringify(feld)})).querySelector('input');
  e.value = ${JSON.stringify(wert)}; e.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
const bestand = (db) => Object.fromEntries([...computeStock(db).positions].map(([k, p]) => [k, p.qty]).sort());
const vorher = bestand(lager());
await verbinden();
await tippen('Verwaltung');
await fuellen('App-Adresse', '10.0.2.2');
await fuellen('Sync-Schlüssel', heim.schluessel);
await fuellen('Dein Name', 'Probe');
await tippen('Verbinden');
await sehen(heim.fingerabdruck);
await tippen('Stimmt überein');
await sehen('nichts, alles abgeglichen', 40);
const tabellen = heim.lager();
assert.equal(Object.keys(tabellen.items).length, daten.items.length);
assert.deepEqual(bestand(lager()), vorher);
const summe = {};
for (const m of Object.values(tabellen.movements)) summe[`${m.itemId}|${m.locationId}|${m.expiryDate}`] = (summe[`${m.itemId}|${m.locationId}|${m.expiryDate}`] || 0) + m.quantityDelta;
assert.deepEqual(Object.fromEntries(Object.entries(summe).sort()), vorher);
ok('Heimserver verbunden, Zertifikat geprüft, Bestand auf beiden Seiten gleich');
await heim.senden([{ t: 'movements', id: 'vom-pc', op: 'put', rec: { id: 'vom-pc', itemId: 'a0', locationId: 'l1', kind: 'receipt', quantityDelta: 9, note: '', occurredAt: '2026-12-01T10:00:00.000Z', expiryDate: '2028-01-01' } }]);
sh('input keyevent HOME'); await pause(1500); start(); // zurück in die App: gleicht von selbst ab
await warten('Buchung vom PC', () => lager().bookings.some((b) => b.id === 'vom-pc'), 20);
ok('Buchung vom PC ist auf dem Gerät');
await heim.ende();

console.log('Update-Probe bestanden.');
process.exit(0);
