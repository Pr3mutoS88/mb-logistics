// Hauptgerät ohne Heimserver: Schnittstelle, Verbindungscode, Zusammenführen zweier Lager.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectCode, isConnectCode, newKey, newStore, parseConnectCode, readStore, respond } from '../web/src/hauptgeraet.js';
import { combine, compare } from '../web/src/zusammenfuehren.js';
import { applyState, buildChanges } from '../web/src/syncmap.js';
import { computeStock, emptyDb, makeBooking, makeShoppingEntry, makeStorno, validateDb } from '../web/src/domain.js';

/** Hauptgerät mit gemeinsamem Stand. abgleichen() verhält sich wie sync.js: bei neuer Kennung (epoch) noch einmal alles. */
function hauptgeraet(store = newStore('lager')) {
  const h = { store };
  h.fragen = (body) => {
    const a = respond(h.store, '/api/sync', JSON.parse(JSON.stringify(body)));
    if (a.store) h.store = a.store;
    return a;
  };
  h.abgleichen = (db, name, { all = false } = {}) => {
    const a = h.fragen({
      deviceId: name, deviceName: name, inventoryId: db.sync ? db.sync.inventoryId : h.store.inventoryId, localHasData: true,
      epoch: all || !db.sync ? '' : db.sync.epoch, changes: buildChanges(db, { person: name, all }),
    });
    if (a.status === 409 && a.data.conflict === 'epoch') return h.abgleichen(db, name, { all: true });
    assert.equal(a.status, 200);
    assert.deepEqual(a.data.rejected, []);
    return pruefen(applyState(db, db, structuredClone(a.data)));
  };
  h.antwort = () => h.fragen({ deviceId: 'neu', replaceLocal: true, changes: [] }).data;
  return h;
}
const pruefen = (db) => { const r = validateDb(db); assert.ok(r.ok, r.error); return r.db; };
const bestand = (db) => {
  const name = new Map(db.items.map((i) => [i.id, i.name]));
  const ort = new Map(db.locations.map((l) => [l.id, l.name]));
  return Object.fromEntries([...computeStock(db).positions].map(([k, p]) => { const [i, l] = k.split('|'); return [`${name.get(i)} ${ort.get(l)}`, p.qty]; }).sort());
};
function lager(prefix, waren) {
  const db = emptyDb();
  for (const [name, menge, extra] of waren) {
    const id = `${prefix}-${name}`;
    db.items.push({ id, name, categoryId: db.categories[0].id, unit: 'Stück', minStock: 0, defaultLocationId: db.locations[0].id, hasExpiry: false, barcodes: [], note: '', archived: false, createdAt: '2026-12-01T08:00:00.000Z', ...extra });
    if (menge) db.bookings.push(makeBooking({ type: 'in', itemId: id, locationId: db.locations[0].id, qty: menge }));
  }
  return db;
}

test('Verbindungscode: hin und zurück, alles andere wird abgelehnt', () => {
  const daten = { host: '192.168.2.5', port: 8443, key: newKey(), fingerprint: Array(32).fill('AB').join(' ') };
  assert.match(daten.key, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  assert.notEqual(newKey(), newKey());
  const code = connectCode(daten);
  assert.ok(isConnectCode(code));
  assert.deepEqual(parseConnectCode(code), daten);
  for (const falsch of ['', '4006381333931', code.slice(0, -1), code.replace('192.168.2.5', 'boese.example'), `${code}0`]) assert.equal(parseConnectCode(falsch), null);
});

test('Drei Geräte über ein Hauptgerät: gleicher Bestand, Gelöschtes bleibt gelöscht', () => {
  const h = hauptgeraet();
  let a = h.abgleichen(lager('a', [['Reis', 5], ['Rest', 0]]), 'A');
  let b = h.abgleichen({ ...emptyDb(), sync: { ...a.sync, records: {} } }, 'B', { all: true });
  let c = h.abgleichen({ ...emptyDb(), sync: { ...a.sync, records: {} } }, 'C', { all: true });
  a = { ...a, items: a.items.filter((i) => i.name !== 'Rest') };
  a = h.abgleichen(a, 'A');
  const reis = b.items.find((i) => i.name === 'Reis');
  b = { ...b, bookings: [...b.bookings, makeBooking({ type: 'out', itemId: reis.id, locationId: a.bookings[0].locationId, qty: 2 })] };
  b = h.abgleichen(b, 'B'); c = h.abgleichen(c, 'C'); a = h.abgleichen(a, 'A');
  for (const db of [a, b, c]) {
    assert.deepEqual(db.items.map((i) => i.name), ['Reis']);
    assert.equal(Object.values(bestand(db))[0], 3);
    assert.equal(buildChanges(db).length, 0);
  }
  assert.deepEqual(Object.keys(h.store.devices).sort(), ['A', 'B', 'C']);
});

test('Hauptgerät defekt: Ein anderes übernimmt, auch noch nicht Abgeglichenes geht nicht verloren', () => {
  const alt = hauptgeraet();
  let a = alt.abgleichen(lager('a', [['Reis', 5]]), 'A');
  let b = alt.abgleichen({ ...emptyDb(), sync: { ...a.sync, records: {} } }, 'B', { all: true });
  let c = alt.abgleichen({ ...emptyDb(), sync: { ...a.sync, records: {} } }, 'C', { all: true });
  const buchung = (db, qty) => ({ ...db, bookings: [...db.bookings, makeBooking({ type: 'in', itemId: 'a-Reis', locationId: a.bookings[0].locationId, qty })] });
  b = alt.abgleichen(buchung(b, 1), 'B'); // das kennt C noch nicht
  c = buchung(c, 10);
  const neu = hauptgeraet(newStore('lager'));
  c = neu.abgleichen(c, 'C'); b = neu.abgleichen(b, 'B'); c = neu.abgleichen(c, 'C');
  assert.equal(Object.values(bestand(c))[0], 16);
  assert.deepEqual(bestand(b), bestand(c));
});

test('Fremdes Lager und unbrauchbare Anfragen werden abgewiesen, der Stand bleibt', () => {
  const h = hauptgeraet();
  h.abgleichen(lager('a', [['Reis', 5]]), 'A');
  const vorher = h.store;
  assert.equal(h.fragen({ deviceId: 'X', inventoryId: 'anderes', localHasData: true, changes: [] }).data.conflict, 'inventory');
  assert.equal(h.fragen({ changes: [] }).status, 400);
  assert.equal(h.fragen({ deviceId: 'X' }).status, 400);
  assert.equal(respond(h.store, '/api/sicherung').status, 404);
  assert.equal(h.store, vorher);
  assert.equal(respond(h.store, '/api/status').data.counts.items, 1);
  assert.equal(readStore(JSON.stringify(h.store), 'x').epoch, h.store.epoch);
  for (const kaputt of ['', '{', '{"epoch":"1"}']) assert.equal(readStore(kaputt, 'lager').inventoryId, 'lager');
});

test('Zwei Lager zusammenführen: gleiche Artikel werden eins, Bestände zählen zusammen', () => {
  const h = hauptgeraet();
  let a = h.abgleichen(lager('a', [['Reis', 5, { barcodes: ['111'] }], ['Milch', 2]]), 'A');
  let b = lager('b', [['Basmati', 3, { barcodes: ['111', '222'], hasExpiry: true }], ['milch ', 4], ['Salz', 1], ['Reis', 7, { unit: 'kg', barcodes: ['111', '333'] }]]);
  b.bookings.push(makeStorno(b.bookings[1]));
  b.shopping.push(makeShoppingEntry({ itemId: 'b-Basmati', name: 'Basmati', qty: 2 }));
  b.locations.push({ id: 'garage', name: 'Garage' });
  b.bookings.push(makeBooking({ type: 'move', itemId: 'b-Salz', locationId: b.locations[0].id, toLocationId: 'garage', qty: 1 }));
  const antwort = h.antwort();
  const v = compare(b, antwort);
  assert.deepEqual(v.items.map((m) => [m.mine.name, m.theirs.name, m.by]), [['Basmati', 'Reis', 'barcode'], ['milch ', 'Milch', 'name']]);
  assert.deepEqual([v.newItems, v.newLocations], [2, 1]);
  b = pruefen(combine(b, antwort));
  b = h.abgleichen(b, 'B'); a = h.abgleichen(a, 'A');
  assert.deepEqual(bestand(a), bestand(b));
  const ort = a.locations.find((l) => l.id === a.bookings[0].locationId).name;
  assert.equal(a.items.length, 4);
  const reis = a.items.find((i) => i.id === 'a-Reis');
  assert.deepEqual([reis.barcodes, reis.hasExpiry], [['111', '222'], true]);
  assert.deepEqual(a.items.find((i) => i.id === 'b-Reis').barcodes, ['333']);
  const summe = (id) => [...computeStock(a).positions].filter(([k]) => k.startsWith(`${id}|`)).reduce((n, [, p]) => n + p.qty, 0);
  assert.deepEqual([summe('a-Reis'), summe('a-Milch'), summe('b-Salz'), summe('b-Reis')], [8, 2, 1, 7]);
  assert.ok(ort && bestand(a)['Salz Garage'] === 1);
  assert.deepEqual(a.shopping.map((s) => [s.itemId, s.qty]), [['a-Reis', 2]]);
  assert.equal(a.locations.length, emptyDb().locations.length + 1);
  assert.equal(buildChanges(b).length, 0);
});

test('Zusammenführen: abgewählter Vorschlag bleibt eigener Artikel, gemeinsame Herkunft zählt nicht doppelt', () => {
  const h = hauptgeraet();
  const start = lager('a', [['Reis', 5, { barcodes: ['111'] }]]);
  h.abgleichen(start, 'A');
  // Kopie über eine Sicherungsdatei, danach selbstständig weitergeführt
  const kopie = structuredClone(start);
  kopie.bookings.push(makeBooking({ type: 'out', itemId: 'a-Reis', locationId: kopie.locations[0].id, qty: 1 }));
  assert.equal(compare(kopie, h.antwort()).items.length, 0);
  let k = h.abgleichen(pruefen(combine(kopie, h.antwort())), 'K');
  assert.deepEqual(Object.values(bestand(k)), [4]);
  const c = lager('c', [['Reis', 2, { barcodes: ['111'] }]]);
  k = h.abgleichen(pruefen(combine(c, h.antwort(), new Set(['c-Reis']))), 'C');
  assert.equal(k.items.length, 2);
  assert.deepEqual(k.items.map((i) => i.barcodes.length).sort(), [0, 1]);
});

test('Zusammenführen nach Trennung von einem anderen Server: Bereits abgeglichene Buchungen gehen mit', () => {
  const erst = hauptgeraet(newStore('erstes'));
  const b = erst.abgleichen(lager('b', [['Salz', 3]]), 'B');
  assert.ok(b.bookings[0].synced);
  const h = hauptgeraet();
  h.abgleichen(lager('a', [['Reis', 5]]), 'A');
  const neu = h.abgleichen(pruefen(combine(b, h.antwort())), 'B');
  assert.deepEqual(Object.values(bestand(neu)).sort(), [3, 5]);
  assert.equal(Object.keys(h.store.tables.movements).length, 2);
});
