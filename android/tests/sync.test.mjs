// Ablauf des Abgleichs (web/src/sync.js) mit nachgebildeter Android-Brücke. Die Gegenstelle ist ein echtes Hauptgerät (web/src/hauptgeraet.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDb, makeBooking, makeShoppingEntry } from '../web/src/domain.js';
import { newStore, respond } from '../web/src/hauptgeraet.js';
import { applyState, buildChanges } from '../web/src/syncmap.js';

const speicher = new Map();
globalThis.localStorage = { getItem: (k) => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, v), removeItem: (k) => speicher.delete(k) };
globalThis.document = { querySelector: () => null };
const datei = { main: '', kopien: [], haupt: '' };
/** Hauptgeräte im WLAN: Adresse → { store, key, anfragen, halt } */
const netz = new Map();
globalThis.window = { MBL: {
  loadDb: () => datei.main, loadPrevious: () => '', listBackups: () => '[]', readBackup: () => '', preserveDb: () => '',
  saveDb: (json) => { datei.main = json; return ''; },
  backupBefore: (grund) => { datei.kopien.push([grund, JSON.parse(datei.main)]); return ''; },
  heimserverSearch: (id) => setTimeout(() => window.mblHeimserver(JSON.stringify({ id, problem: 'netz' }))),
  heimserverCall: async (id, text) => {
    const r = JSON.parse(text);
    const h = netz.get(r.host);
    const fertig = (a) => window.mblHeimserver(JSON.stringify({ id, ...a }));
    await null;
    if (!h) return fertig({ problem: 'netz' });
    h.anfragen = (h.anfragen || 0) + 1;
    if (h.key !== r.key) return fertig({ status: 401, body: '{"ok":false}' });
    const a = respond(h.store, r.path, r.body ? JSON.parse(r.body) : null);
    if (a.store) h.store = a.store;
    if (h.halt && r.path === '/api/sync') await h.halt;
    return fertig({ status: a.status, body: JSON.stringify(a.data) });
  },
  mainAnswer: () => {}, mainStart: () => '', mainStop: () => {}, mainBackground: () => '', mainInfo: () => '{"port":8443}', mainLoad: () => datei.haupt, mainSave: (t) => { datei.haupt = t; return ''; },
} };

const store = await import('../web/src/store.js');
const sync = await import('../web/src/sync.js');
store.load();

const artikel = (name) => ({ id: `id-${name}`, name, categoryId: null, unit: 'Stück', minStock: 0, defaultLocationId: null, hasExpiry: false, barcodes: [], note: '', archived: false, createdAt: '2026-12-01T08:00:00.000Z' });
function lager(...namen) {
  const db = emptyDb();
  const items = namen.map(artikel);
  return { ...db, items, bookings: items.map((i) => makeBooking({ type: 'in', itemId: i.id, locationId: db.locations[0].id, qty: 5 })) };
}
/** Neues Hauptgerät im Netz mit diesem Lager */
function hauptgeraet(host, db) {
  const h = { store: newStore(`lager-${host}`), key: 'K'.repeat(16) };
  h.anderes = (d) => { // ein weiteres Gerät gleicht ab
    const a = respond(h.store, '/api/sync', { deviceId: 'anderes', changes: buildChanges(d) });
    h.store = a.store;
    return applyState(d, d, structuredClone(a.data));
  };
  h.db = h.anderes(db);
  netz.set(host, h);
  return { h, cfg: { art: 'geraet', host, port: 8443, ca: `CA-${host}`, key: h.key, person: 'Test' } };
}
const neu = async (db) => { await sync.disconnect(); datei.kopien = []; netz.clear(); store.replaceDb(db); };
const namen = () => store.getDb().items.map((i) => i.name).sort();

test('Ältere Sicherung eingelesen: Der nächste Abgleich holt den gemeinsamen Stand, auch wenn sich dort nichts geändert hat', async () => {
  await neu(emptyDb());
  const { h, cfg } = hauptgeraet('10.0.0.1', lager('Reis'));
  await sync.connect(cfg, { replace: true });
  const sicherung = JSON.parse(datei.main);
  h.anderes({ ...h.db, items: [...h.db.items, artikel('Milch')] });
  await sync.run();
  assert.deepEqual(namen(), ['Milch', 'Reis']);
  store.replaceDb(sicherung);
  assert.equal(await sync.run(), true);
  assert.deepEqual(namen(), ['Milch', 'Reis']);
});

test('Nur eine Einkaufsliste auf dem Gerät: Verbinden ersetzt sie nicht ungefragt', async () => {
  await neu({ ...emptyDb(), shopping: [makeShoppingEntry({ name: 'Blumen' })] });
  const { cfg } = hauptgeraet('10.0.0.1', lager('Reis'));
  assert.equal((await sync.checkServer(cfg)).mode, 'anderes');
});

test('Neu verbinden, während noch ein Abgleich mit dem alten Hauptgerät läuft', async () => {
  await neu(emptyDb());
  const alt = hauptgeraet('10.0.0.1', lager('Reis'));
  await sync.connect(alt.cfg, { replace: true });
  const zweites = hauptgeraet('10.0.0.2', lager('Milch'));
  let weiter;
  alt.h.halt = new Promise((ja) => { weiter = ja; });
  const laufend = sync.run();
  await new Promise((ja) => setTimeout(ja, 5));
  const verbinden = sync.connect(zweites.cfg, { merge: new Set() });
  setTimeout(weiter, 20);
  await verbinden;
  await laufend;
  await sync.run();
  assert.deepEqual(namen(), ['Milch', 'Reis']);
  assert.equal(store.getDb().sync.inventoryId, 'lager-10.0.0.2');
  assert.equal(sync.getSync().last.ok, true);
  assert.deepEqual(Object.values(zweites.h.store.tables.items).map((i) => i.name).sort(), ['Milch', 'Reis']);
});

test('Hauptgerät werden, während ein Abgleich mit dem defekten noch auf Antwort wartet', async () => {
  await neu(emptyDb());
  const alt = hauptgeraet('10.0.0.1', lager('Reis'));
  await sync.connect(alt.cfg, { replace: true });
  let weiter;
  alt.h.halt = new Promise((ja) => { weiter = ja; });
  const laufend = sync.run();
  await new Promise((ja) => setTimeout(ja, 5));
  setTimeout(weiter, 20);
  await sync.becomeMain('Test');
  await laufend;
  assert.equal(sync.isMain(), true);
  assert.deepEqual(Object.values(JSON.parse(datei.haupt).tables.items).map((i) => i.name), ['Reis']);
  assert.equal(store.getDb().sync.epoch, JSON.parse(datei.haupt).epoch);
});

test('Zugang erneuert: Das Gerät fragt nicht von selbst weiter an, sonst sperrt ihn das Hauptgerät für 15 Minuten', async () => {
  await neu(emptyDb());
  const { h, cfg } = hauptgeraet('10.0.0.1', lager('Reis'));
  await sync.connect(cfg, { replace: true });
  h.key = 'N'.repeat(16);
  assert.equal(await sync.run(), false);
  const vorher = h.anfragen;
  sync.resumeSync();
  await new Promise((ja) => setTimeout(ja, 500));
  assert.equal(h.anfragen, vorher);
  await sync.connect({ ...cfg, key: h.key });
  assert.equal(sync.getSync().last.ok, true);
});

test('Hauptgerät beenden: Zuletzt eingegangene Buchungen anderer Geräte bleiben in seinem Lager', async () => {
  await neu(lager('Reis'));
  await sync.becomeMain('Test');
  const db = { ...lager('Milch'), sync: undefined };
  await window.mblHauptgeraet(JSON.stringify({ id: '1', path: '/api/sync', body: JSON.stringify({ deviceId: 'b', changes: buildChanges(db) }) })).catch(() => {});
  await sync.disconnect();
  assert.deepEqual(namen(), ['Milch', 'Reis']);
});
