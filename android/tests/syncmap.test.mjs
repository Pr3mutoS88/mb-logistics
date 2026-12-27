// Umwandlung zwischen App und Heimserver, geprüft mit der echten Zusammenführung des Heimservers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyStore, mergeChanges, storeState } from '../../heimserver/syncCore.mjs';
import { applyState, buildChanges, describeRejected, fromMovements } from '../web/src/syncmap.js';
import { computeStock, emptyDb, makeAdjust, makeBooking, makeShoppingEntry, makeStorno, validateDb } from '../web/src/domain.js';

let tick = Date.parse('2026-12-01T08:00:00.000Z');
const jetzt = () => new Date(tick += 1000).toISOString();
const buchen = (db, felder) => { const b = { ...makeBooking(felder), ts: jetzt() }; return [{ ...db, bookings: [...db.bookings, b] }, b]; };
const aendern = (db, liste, id, neu) => ({ ...db, [liste]: db[liste].map((x) => (x.id === id ? { ...x, ...neu, updatedAt: jetzt() } : x)) });

/** Ein Heimserver mit Geräten: abgleichen(db) liefert den neuen Stand des Geräts. */
function heimserver() {
  const store = { ...emptyStore(), inventoryId: 'lager' };
  const srv = { store, letzte: null };
  srv.abgleichen = (db, { replace = false, waehrend = (x) => x, all = false, person = 'Tab' } = {}) => {
    const changes = replace ? [] : buildChanges(db, { person, all });
    const { rejected } = mergeChanges(store, structuredClone(changes));
    const state = structuredClone(storeState(store));
    srv.letzte = { changes, rejected, state };
    const neu = applyState(waehrend(db), db, { state, inventoryId: store.inventoryId, epoch: store.epoch, rejected }, { replace });
    const pruefung = validateDb(neu);
    assert.ok(pruefung.ok, pruefung.error);
    return neu;
  };
  return srv;
}

const bestandServer = (store) => {
  const m = {};
  for (const x of Object.values(store.tables.movements)) {
    const k = `${x.itemId}|${x.locationId}|${x.expiryDate || ''}`;
    m[k] = Math.round(((m[k] || 0) + x.quantityDelta) * 1000) / 1000;
    if (!m[k]) delete m[k];
  }
  return m;
};
const bestandApp = (db) => Object.fromEntries([...computeStock(db).positions].map(([k, p]) => [k, p.qty]));
const gleicherBestand = (db, store) => assert.deepEqual(bestandApp(db), bestandServer(store));

function lager() {
  let db = emptyDb();
  const [l1, l2] = db.locations;
  const neu = (name, extra = {}) => ({ id: `id-${name.toLowerCase()}`, name, categoryId: db.categories[0].id, unit: 'Stück', minStock: 0, defaultLocationId: l1.id, hasExpiry: false, barcodes: [], note: '', archived: false, createdAt: jetzt(), ...extra });
  db = { ...db, items: [neu('Reis', { barcodes: ['4001', '4002'], minStock: 2 }), neu('Milch', { hasExpiry: true, note: 'laktosefrei' }), neu('Alt', { archived: true, categoryId: null, defaultLocationId: null })] };
  return { db, l1: l1.id, l2: l2.id, reis: 'id-reis', milch: 'id-milch' };
}

test('Alle Buchungsarten: gleicher Bestand auf dem Server und auf einem zweiten Gerät, danach nichts mehr zu senden', () => {
  const srv = heimserver();
  let { db, l1, l2, reis, milch } = lager();
  let b;
  [db] = buchen(db, { type: 'in', itemId: reis, locationId: l1, qty: 5, note: 'Einkauf' });
  [db] = buchen(db, { type: 'in', itemId: milch, locationId: l2, qty: 3, expiry: '2027-01-05' });
  [db, b] = buchen(db, { type: 'out', itemId: reis, locationId: l1, qty: 1.5 });
  const b1 = b;
  [db, b] = buchen(db, { type: 'move', itemId: milch, locationId: l2, toLocationId: l1, qty: 2, expiry: '2027-01-05' });
  db = { ...db, bookings: [...db.bookings, { ...makeStorno(b1), ts: jetzt() }, { ...makeStorno(b), ts: jetzt() }] };
  db = { ...db, bookings: [...db.bookings, { ...makeAdjust(db, { itemId: reis, locationId: l1, expiry: null, counted: 4 }), ts: jetzt() }] };
  const vorher = bestandApp(db);
  db = srv.abgleichen(db);
  assert.deepEqual(srv.letzte.rejected, []);
  assert.deepEqual(bestandApp(db), vorher);
  gleicherBestand(db, srv.store);
  assert.deepEqual(buildChanges(db), []);
  assert.deepEqual(db.bookings.map((x) => x.type), ['in', 'in', 'out', 'move', 'storno', 'storno', 'adjust']);
  assert.equal(db.bookings.at(-1).counted, 4);

  const zweit = srv.abgleichen(emptyDb(), { replace: true });
  assert.deepEqual(bestandApp(zweit), vorher);
  assert.deepEqual(buildChanges(zweit), []);
  const ohneIds = (x) => x.items.map((i) => [i.name, x.categories.find((c) => c.id === i.categoryId)?.name, i.barcodes, i.minStock, i.archived, i.note, i.hasExpiry, i.defaultLocationId]);
  assert.deepEqual(ohneIds(zweit), ohneIds(db));
  assert.equal(zweit.categories.length, db.categories.length);
});

test('Buchungen vom PC: Umlagerung, Storno mit eigenen Kennungen, doppeltes Storno, unvollständige Umlagerung', () => {
  const srv = heimserver();
  let { db, l1, l2, reis } = lager();
  db = srv.abgleichen(db);
  const m = (id, kind, quantityDelta, extra = {}) => ({ t: 'movements', id, op: 'put', rec: { id, itemId: reis, locationId: l1, kind, quantityDelta, note: '', occurredAt: jetzt(), ...extra } });
  mergeChanges(srv.store, [m('pc1', 'receipt', 10)]);
  const zeit = jetzt();
  mergeChanges(srv.store, [
    m('pc2', 'transfer-out', -4, { transferId: 't', occurredAt: zeit }), m('pc3', 'transfer-in', 4, { transferId: 't', occurredAt: zeit, locationId: l2 }),
    m('pc4', 'issue', -1),
    m('r1', 'adjustment', 1, { reversalOf: 'pc4' }), m('r2', 'adjustment', 1, { reversalOf: 'pc4' }), // zwei Geräte stornieren gleichzeitig
    m('pc5', 'transfer-out', -2), // ohne Gegenbuchung
  ]);
  db = srv.abgleichen(db);
  gleicherBestand(db, srv.store);
  assert.deepEqual(db.bookings.map((b) => b.type), ['in', 'move', 'out', 'storno', 'adjust', 'adjust']);
  // Umlagerung vom PC hier stornieren: Die Gegenbuchungen müssen auf die Kennungen des PCs verweisen
  db = { ...db, bookings: [...db.bookings, { ...makeStorno(db.bookings[1]), ts: jetzt() }] };
  db = srv.abgleichen(db);
  gleicherBestand(db, srv.store);
  assert.deepEqual(Object.values(srv.store.tables.movements).filter((x) => x.transferId === 'storno-t').map((x) => x.reversalOf).sort(), ['pc2', 'pc3']);
  // Server aus Sicherung wiederhergestellt: alles noch einmal senden darf nichts doppelt zählen
  const vorher = bestandServer(srv.store);
  db = srv.abgleichen(db, { all: true });
  assert.deepEqual(bestandServer(srv.store), vorher);
  // Server hat alles verloren: Der Bestand kommt vollständig zurück
  const leer = heimserver();
  db = leer.abgleichen(db, { all: true });
  assert.deepEqual(leer.letzte.rejected, []);
  assert.deepEqual(bestandServer(leer.store), vorher);
  gleicherBestand(db, leer.store);
});

test('Zwei Geräte offline: Buchungen werden ergänzt, dieselbe Buchung zweimal storniert zählt einmal', () => {
  const srv = heimserver();
  let { db: a, l1, reis } = lager();
  let ein;
  [a, ein] = buchen(a, { type: 'in', itemId: reis, locationId: l1, qty: 5 });
  a = srv.abgleichen(a);
  let b = srv.abgleichen(emptyDb(), { replace: true });
  [a] = buchen(a, { type: 'out', itemId: reis, locationId: l1, qty: 1 });
  [b] = buchen(b, { type: 'in', itemId: reis, locationId: l1, qty: 2 });
  a = { ...a, bookings: [...a.bookings, { ...makeStorno(ein), ts: jetzt() }] };
  b = { ...b, bookings: [...b.bookings, { ...makeStorno(ein), ts: jetzt() }] };
  a = srv.abgleichen(a); b = srv.abgleichen(b); a = srv.abgleichen(a);
  assert.deepEqual(bestandApp(a), { [`${reis}|${l1}|`]: 1 });
  assert.deepEqual(bestandApp(b), bestandApp(a));
  gleicherBestand(a, srv.store);
});

test('Beide ändern denselben Artikel: Die jüngere Änderung gilt, die andere wird gemeldet', () => {
  const srv = heimserver();
  let a = srv.abgleichen(lager().db);
  let b = srv.abgleichen(emptyDb(), { replace: true });
  a = aendern(a, 'items', 'id-reis', { name: 'Reis alt' });
  b = aendern(b, 'items', 'id-reis', { name: 'Reis neu' });
  b = srv.abgleichen(b, { person: 'Berta' });
  a = srv.abgleichen(a);
  assert.equal(a.items.find((i) => i.id === 'id-reis').name, 'Reis neu');
  const [k] = describeRejected(srv.letzte.rejected, srv.letzte.changes, srv.letzte.state);
  assert.match(`${k.what} ${k.reason}`, /Artikel „Reis alt“.*Es gilt „Reis neu“ \(Berta\)/);
  assert.deepEqual(buildChanges(a), []);
});

test('Unbekannte Felder vom PC bleiben beim Bearbeiten erhalten, der Zielbestand bleibt mindestens der Mindestbestand', () => {
  const srv = heimserver();
  let db = srv.abgleichen(lager().db);
  Object.assign(srv.store.tables.items['id-reis'], { imageDataUrl: 'data:x', material: 'Papier', targetStock: 9 });
  delete srv.store.tables.items['id-reis'].hasExpiry;
  db = srv.abgleichen(db);
  assert.deepEqual(buildChanges(db), []);
  db = srv.abgleichen(aendern(db, 'items', 'id-reis', { note: 'neu', minStock: 12 }));
  const r = srv.store.tables.items['id-reis'];
  assert.deepEqual([r.imageDataUrl, r.material, r.notes, r.minimumStock, r.targetStock, 'hasExpiry' in r, r.barcode, r.barcodes], ['data:x', 'Papier', 'neu', 12, 12, false, '4001', ['4002']]);
});

test('Lagerplätze: Codes vom PC bleiben, eigene bekommen einen eindeutigen', () => {
  const srv = heimserver();
  let { db } = lager();
  db = { ...db, locations: [{ id: 'k1', name: 'Keller' }, { id: 'k2', name: 'Kellerregal' }], items: [] };
  db = srv.abgleichen(db);
  assert.deepEqual(Object.values(srv.store.tables.locations).map((l) => l.code), ['KEL', 'KEL2']);
  mergeChanges(srv.store, [{ t: 'locations', id: 'pc', op: 'put', rec: { id: 'pc', code: 'R1', name: 'Regal', notes: 'oben', isFull: true } }]);
  db = srv.abgleichen(db);
  assert.deepEqual(db.locations.map((l) => l.code), [undefined, undefined, 'R1']);
  db = srv.abgleichen(aendern(db, 'locations', 'pc', { name: 'Regal links' }));
  const { updatedAt, updatedBy, ...rec } = srv.store.tables.locations.pc;
  assert.deepEqual(rec, { id: 'pc', code: 'R1', name: 'Regal links', notes: 'oben', isFull: true });
});

test('Löschen und Umbenennen: Artikel, Lagerplatz, Kategorie', () => {
  const srv = heimserver();
  let a = srv.abgleichen(lager().db);
  let b = srv.abgleichen(emptyDb(), { replace: true });
  const kat = a.categories[0];
  a = { ...a, items: a.items.filter((i) => i.id !== 'id-alt'), locations: a.locations.filter((l) => l.name !== 'Keller'), categories: a.categories.map((c) => (c.id === kat.id ? { ...c, name: 'Vorrat' } : c)) };
  a = srv.abgleichen(a);
  assert.deepEqual(srv.letzte.rejected, []);
  b = srv.abgleichen(b);
  for (const db of [a, b]) {
    assert.equal(db.items.length, 2);
    assert.ok(!db.locations.some((l) => l.name === 'Keller'));
    assert.ok(!db.categories.some((c) => c.name === kat.name));
    assert.equal(db.categories.find((c) => c.id === db.items[0].categoryId).name, 'Vorrat');
    assert.deepEqual(buildChanges(db), []);
  }
});

test('Artikel hier gelöscht, dort inzwischen gebucht: Er kommt mit der Buchung zurück', () => {
  const srv = heimserver();
  let { db: a, l1, reis } = lager();
  a = srv.abgleichen(a);
  let b = srv.abgleichen(emptyDb(), { replace: true });
  a = srv.abgleichen({ ...a, items: a.items.filter((i) => i.id !== reis) });
  [b] = buchen(b, { type: 'in', itemId: reis, locationId: l1, qty: 2 });
  b = srv.abgleichen(b); a = srv.abgleichen(a);
  assert.deepEqual(bestandApp(a), bestandApp(b));
  assert.ok(a.items.some((i) => i.id === reis));
});

test('Einkaufsliste: freie Einträge, ohne Menge, Notiz bleibt hier, Abhaken auf dem PC', () => {
  const srv = heimserver();
  let { db, reis } = lager();
  db = { ...db, shopping: [makeShoppingEntry({ name: 'Blumen', note: 'rote' }), makeShoppingEntry({ itemId: reis, name: 'Reis', qty: 2, unit: 'Stück' })] };
  db = srv.abgleichen(db);
  assert.deepEqual(buildChanges(db), []);
  const frei = Object.values(srv.store.tables.shoppingList).find((r) => r.name === 'Blumen');
  assert.deepEqual([frei.id.startsWith('frei:'), frei.quantity, frei.manual], [true, 1, true]);
  frei.checked = true;
  db = srv.abgleichen(db);
  assert.deepEqual(db.shopping.map((s) => [s.name, s.qty, s.note, s.done]), [['Blumen', null, 'rote', true], ['Reis', 2, '', false]]);
  db = srv.abgleichen({ ...db, shopping: db.shopping.filter((s) => s.itemId) });
  assert.deepEqual(Object.keys(srv.store.tables.shoppingList), [reis]);
  const zweit = srv.abgleichen(emptyDb(), { replace: true });
  assert.deepEqual(zweit.shopping.map((s) => [s.itemId, s.name, s.qty, s.unit]), [[reis, 'Reis', 2, 'Stück']]);
});

test('Änderungen während des Abgleichs gehen nicht verloren', () => {
  const srv = heimserver();
  let { db, l1, reis, milch } = lager();
  let rueck; let neu;
  [db, rueck] = buchen(db, { type: 'in', itemId: reis, locationId: l1, qty: 5 });
  db = srv.abgleichen(db, { waehrend: (d) => {
    let x = { ...d, bookings: [] }; // „Rückgängig“ für eine gerade gesendete Buchung
    [x, neu] = buchen(x, { type: 'in', itemId: milch, locationId: l1, qty: 1 });
    x = aendern(x, 'items', milch, { name: 'Hafermilch' });
    return { ...x, items: x.items.filter((i) => i.id !== 'id-alt'), shopping: [makeShoppingEntry({ name: 'Eis' })] };
  } });
  assert.deepEqual(bestandApp(db), { [`${milch}|${l1}|`]: 1 });
  assert.deepEqual(db.bookings.map((b) => b.type).sort(), ['in', 'in', 'storno']);
  db = srv.abgleichen(db);
  gleicherBestand(db, srv.store);
  assert.equal(srv.store.tables.items[milch].name, 'Hafermilch');
  assert.ok(!srv.store.tables.items['id-alt']);
  assert.ok(srv.store.tables.movements[rueck.id] && srv.store.tables.movements[neu.id]);
  assert.deepEqual(db.shopping.map((s) => s.name), ['Eis']);
  assert.deepEqual(buildChanges(db), []);
});

test('Ältere Sicherung eingelesen: Der Abgleich löscht beim Server nichts und holt das Neuere zurück', () => {
  const srv = heimserver();
  let { db, l1, reis } = lager();
  db = srv.abgleichen(db);
  const sicherung = JSON.parse(JSON.stringify(db));
  db = { ...db, items: [...db.items, { ...db.items[0], id: 'spaeter', name: 'Später', barcodes: [] }] };
  [db] = buchen(db, { type: 'in', itemId: reis, locationId: l1, qty: 3 });
  db = srv.abgleichen(db);
  const zurueck = srv.abgleichen(sicherung);
  assert.deepEqual(srv.letzte.changes, []);
  assert.deepEqual(bestandApp(zurueck), bestandApp(db));
  assert.ok(zurueck.items.some((i) => i.id === 'spaeter'));
});

test('Zufallsprobe: drei Geräte, 400 Schritte, am Ende überall derselbe Bestand wie auf dem Server', () => {
  let saat = 7;
  const zufall = (n) => (saat = (saat * 48271) % 2147483647) % n;
  const srv = heimserver();
  const start = lager();
  const geraete = [srv.abgleichen(start.db)];
  geraete.push(srv.abgleichen(emptyDb(), { replace: true }), srv.abgleichen(emptyDb(), { replace: true }));
  const plaetze = [start.l1, start.l2];
  for (let i = 0; i < 400; i++) {
    const g = zufall(3);
    let db = geraete[g];
    const art = zufall(10);
    const pos = [...computeStock(db).positions.values()].filter((p) => p.qty > 0);
    const p = pos[zufall(Math.max(1, pos.length))];
    if (art < 3 || !p) [db] = buchen(db, { type: 'in', itemId: zufall(2) ? start.reis : start.milch, locationId: plaetze[zufall(2)], qty: 1 + zufall(5), expiry: zufall(2) ? '2027-03-01' : null });
    else if (art < 5) [db] = buchen(db, { type: 'out', itemId: p.itemId, locationId: p.locationId, expiry: p.expiry, qty: 1 });
    else if (art < 6) [db] = buchen(db, { type: 'move', itemId: p.itemId, locationId: p.locationId, toLocationId: plaetze.find((l) => l !== p.locationId), expiry: p.expiry, qty: 1 });
    else if (art < 7) db = { ...db, bookings: [...db.bookings, { ...makeAdjust(db, { itemId: p.itemId, locationId: p.locationId, expiry: p.expiry, counted: p.qty + 1 }), ts: jetzt() }] };
    else if (art < 8) {
      const storniert = computeStock(db).cancelled;
      const ziel = db.bookings.filter((b) => b.type !== 'storno' && !storniert.has(b.id));
      if (ziel.length) db = { ...db, bookings: [...db.bookings, { ...makeStorno(ziel[zufall(ziel.length)]), ts: jetzt() }] };
    } else db = srv.abgleichen(db);
    geraete[g] = db;
  }
  for (let r = 0; r < 2; r++) for (let g = 0; g < 3; g++) geraete[g] = srv.abgleichen(geraete[g]);
  for (const db of geraete) { gleicherBestand(db, srv.store); assert.deepEqual(buildChanges(db), []); assert.deepEqual(db.bookings.map((b) => b.id), geraete[0].bookings.map((b) => b.id)); }
  assert.ok(fromMovements(Object.values(srv.store.tables.movements)).length > 200);
});

test('Kategorie umbenannt, während ein anderes Gerät noch die alte benutzt: Der Abgleich läuft weiter', () => {
  const srv = heimserver();
  const start = lager();
  let a = srv.abgleichen(start.db);
  let b = srv.abgleichen(emptyDb(), { replace: true });
  const alt = b.categories.find((c) => c.id === b.items.find((i) => i.id === start.reis).categoryId);
  b = aendern(b, 'categories', alt.id, { name: 'Umbenannt' });
  a = aendern(a, 'items', start.reis, { name: 'Basmati' });
  a = srv.abgleichen(a);
  b = srv.abgleichen(b);
  a = srv.abgleichen(a);
  b = srv.abgleichen(b);
  const kategorie = (x) => x.categories.find((c) => c.id === x.items.find((i) => i.id === start.reis).categoryId).name;
  assert.equal(kategorie(a), kategorie(b));
  assert.deepEqual(buildChanges(b), []);
});

test('Artikel hier gelöscht, während im selben Abgleich eine Buchung darauf ankommt: Er bleibt', () => {
  const srv = heimserver();
  const { db, l1 } = lager();
  const a = srv.abgleichen(db);
  const [b] = buchen(srv.abgleichen(emptyDb(), { replace: true }), { type: 'in', itemId: 'id-reis', locationId: l1, qty: 2 });
  srv.abgleichen(b);
  const danach = srv.abgleichen(a, { waehrend: (x) => ({ ...x, items: x.items.filter((i) => i.id !== 'id-reis') }) });
  gleicherBestand(danach, srv.store);
});
