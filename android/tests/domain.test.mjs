import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyDb, computeStock, makeBooking, makeAdjust, validateBooking, neededLater, stornoProblem, makeStorno, lowStock,
  backupReminder, isLow, latestExport, expiringPositions, shoppingText, makeShoppingEntry, validateDb, parseQty, fmtQty, fmtQtyInput, sameBarcode, positionsOf, findByBarcode,
  isValidIsoDate, addDays, daysBetween, norm, matchesSearch,
} from '../web/src/domain.js';

function setup() {
  const db = emptyDb();
  const [vorrat, kuehl] = db.locations;
  const konserven = db.categories.find((c) => c.name === 'Konserven');
  const getraenke = db.categories.find((c) => c.name === 'Getränke');
  const tomaten = { id: 't', name: 'Tomaten gehackt', categoryId: konserven.id, unit: 'Dose', minStock: 4, defaultLocationId: vorrat.id, hasExpiry: true, barcodes: ['4001234567890'], note: '', archived: false };
  const wasser = { id: 'w', name: 'Mineralwasser', categoryId: getraenke.id, unit: 'Flasche', minStock: 0, defaultLocationId: vorrat.id, hasExpiry: false, barcodes: [], note: '', archived: false };
  db.items.push(tomaten, wasser);
  return { db, vorrat, kuehl, tomaten, wasser };
}

test('Zahlen und Datum', () => {
  assert.equal(parseQty('1,5'), 1.5);
  assert.equal(parseQty(' 2 '), 2);
  assert.ok(Number.isNaN(parseQty('')));
  assert.ok(Number.isNaN(parseQty('abc')));
  assert.equal(fmtQty(1.5), '1,5');
  assert.equal(fmtQty(0.1 + 0.2), '0,3');
  assert.ok(isValidIsoDate('2026-02-28'));
  assert.ok(!isValidIsoDate('2026-02-30'));
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween('2026-11-16', '2026-11-20'), 4);
  assert.equal(norm('Größe Äpfel'), 'groesse aepfel');
});

test('Bestand aus Zugang, Entnahme, Umlagerung, Inventur', () => {
  const { db, vorrat, kuehl, tomaten } = setup();
  db.bookings.push(makeBooking({ type: 'in', itemId: 't', locationId: vorrat.id, qty: 6, expiry: '2027-01-01' }));
  db.bookings.push(makeBooking({ type: 'in', itemId: 't', locationId: vorrat.id, qty: 2, expiry: '2026-12-01' }));
  db.bookings.push(makeBooking({ type: 'out', itemId: 't', locationId: vorrat.id, qty: 1, expiry: '2026-12-01' }));
  db.bookings.push(makeBooking({ type: 'move', itemId: 't', locationId: vorrat.id, toLocationId: kuehl.id, qty: 2, expiry: '2027-01-01' }));
  let s = computeStock(db);
  assert.equal(s.totals.get('t'), 7);
  const pos = positionsOf(s, 't');
  assert.equal(pos[0].expiry, '2026-12-01', 'älteste MHD zuerst');
  assert.equal(pos.length, 3);
  const adj = makeAdjust(db, { itemId: 't', locationId: vorrat.id, expiry: '2027-01-01', counted: 3 }, s);
  assert.equal(adj.delta, -1);
  db.bookings.push(adj);
  s = computeStock(db);
  assert.equal(s.totals.get('t'), 6);
  assert.equal(tomaten.minStock, 4);
});

test('Prüfungen verhindern negativen Bestand und fehlendes MHD', () => {
  const { db, vorrat, kuehl } = setup();
  const noMhd = makeBooking({ type: 'in', itemId: 't', locationId: vorrat.id, qty: 1 });
  assert.match(validateBooking(db, noMhd), /MHD/);
  assert.equal(validateBooking(db, makeBooking({ type: 'in', itemId: 'w', locationId: vorrat.id, qty: 6 })), null);
  db.bookings.push(makeBooking({ type: 'in', itemId: 'w', locationId: vorrat.id, qty: 6 }));
  assert.match(validateBooking(db, makeBooking({ type: 'out', itemId: 'w', locationId: vorrat.id, qty: 7 })), /Nicht genug/);
  assert.match(validateBooking(db, makeBooking({ type: 'out', itemId: 'w', locationId: kuehl.id, qty: 1 })), /Nicht genug/);
  assert.match(validateBooking(db, makeBooking({ type: 'move', itemId: 'w', locationId: vorrat.id, toLocationId: vorrat.id, qty: 1 })), /unterscheiden/);
  assert.match(validateBooking(db, makeBooking({ type: 'in', itemId: 'w', locationId: vorrat.id, qty: 0 })), /größer 0/);
  assert.match(validateBooking(db, makeAdjust(db, { itemId: 'w', locationId: vorrat.id, counted: 6 })), /keine Korrektur/);
});

test('Storno nur, wenn der Bestand nicht negativ wird', () => {
  const { db, vorrat } = setup();
  const zugang = makeBooking({ type: 'in', itemId: 'w', locationId: vorrat.id, qty: 6 });
  db.bookings.push(zugang);
  const entnahme = makeBooking({ type: 'out', itemId: 'w', locationId: vorrat.id, qty: 4 });
  db.bookings.push(entnahme);
  assert.match(stornoProblem(db, zugang), /negativ/);
  assert.equal(stornoProblem(db, entnahme), null);
  db.bookings.push(makeStorno(entnahme));
  assert.equal(computeStock(db).totals.get('w'), 6);
  assert.match(stornoProblem(db, entnahme), /bereits/);
  assert.equal(stornoProblem(db, zugang), null);
});

test('Nachkaufbedarf, MHD-Warnung, Barcode', () => {
  const { db, vorrat } = setup();
  db.bookings.push(makeBooking({ type: 'in', itemId: 't', locationId: vorrat.id, qty: 1, expiry: '2026-11-18' }));
  db.bookings.push(makeBooking({ type: 'in', itemId: 't', locationId: vorrat.id, qty: 1, expiry: '2026-11-10' }));
  const s = computeStock(db);
  const low = lowStock(db, s);
  assert.equal(low.length, 1);
  assert.equal(low[0].need, 3); // 2 von 4: mit 3 weiteren liegt der Bestand wieder über dem Minimum
  const exp = expiringPositions(db, s, '2026-11-16', 7);
  assert.deepEqual(exp.map((e) => e.days), [-6, 2]);
  assert.equal(findByBarcode(db, '4001234567890').id, 't');
  assert.equal(findByBarcode(db, '123'), null);
  assert.ok(matchesSearch(db.items[0], 'tomat 40012'));
});

test('Text zum Teilen der Einkaufsliste', () => {
  const { db } = setup();
  db.shopping.push(makeShoppingEntry({ itemId: 't', name: 'Tomaten gehackt', qty: 3, unit: 'Dose' }));
  db.shopping.push(makeShoppingEntry({ itemId: 'w', name: 'Mineralwasser', qty: 1.5, unit: 'Flasche', note: 'still' }));
  db.shopping.push(makeShoppingEntry({ name: 'Blumen' }));
  db.shopping.push({ ...makeShoppingEntry({ name: 'Brot' }), done: true });
  const t = shoppingText(db, { date: new Date(2026, 10, 16) });
  assert.equal(t, [
    'Einkaufsliste – 16.11.2026', '',
    'Getränke:', '☐ Mineralwasser – 1,5 Flasche (still)', '',
    'Konserven:', '☐ Tomaten gehackt – 3 Dose', '',
    'Sonstiges:', '☐ Blumen', '',
    '3 Einträge',
  ].join('\n'));
  const all = shoppingText(db, { onlyOpen: false, grouped: false, date: new Date(2026, 10, 16) });
  assert.match(all, /☑ Brot/);
  db.shopping = [];
  assert.match(shoppingText(db), /keine offenen/);
});

test('Sicherung: Prüfung beim Einlesen', () => {
  const { db, vorrat } = setup();
  db.bookings.push(makeBooking({ type: 'in', itemId: 'w', locationId: vorrat.id, qty: 2 }));
  const ok = validateDb(JSON.stringify(db));
  assert.equal(ok.ok, true);
  assert.equal(ok.db.items.length, 2);
  assert.match(validateDb('kein json').error, /JSON/);
  assert.match(validateDb(JSON.stringify({ items: [] })).error, /Android-App/);
  assert.match(validateDb(JSON.stringify({ ...db, schema: 99 })).error, /neueren/);
  const broken = JSON.parse(JSON.stringify(db));
  broken.bookings[0].itemId = 'gibtsnicht';
  assert.match(validateDb(broken).error, /unbekannter Artikel/);
  const dup = JSON.parse(JSON.stringify(db));
  dup.items.push({ ...dup.items[0] });
  assert.match(validateDb(dup).error, /doppelte ID/);
});

test('Niedriger Bestand wie auf dem PC: erreichter Mindestbestand zählt', () => {
  const item = { minStock: 4, archived: false };
  assert.deepEqual([3, 4, 4.5, 5].map((n) => isLow(item, n)), [true, true, false, false]);
  assert.equal(isLow({ ...item, minStock: 0 }, 0), false);
  assert.equal(isLow({ ...item, archived: true }, 0), false);
});

test('MHD-Warnung: alter Vorgabewert 7 wird einmal zu 30, eigene Werte bleiben', () => {
  const load = (settings) => validateDb(JSON.stringify({ ...emptyDb(), settings })).db.settings;
  assert.equal(emptyDb().settings.expiryWarnDays, 30);
  assert.equal(load({ expiryWarnDays: 7 }).expiryWarnDays, 30);
  assert.equal(load(undefined).expiryWarnDays, 30);
  assert.equal(load({ expiryWarnDays: 14, updateCheck: false }).expiryWarnDays, 14);
  assert.equal(load({ expiryWarnDays: 14, updateCheck: false }).updateCheck, false);
  // Danach bewusst wieder auf 7 gestellt: bleibt
  assert.equal(load({ ...load({ expiryWarnDays: 7 }), expiryWarnDays: 7 }).expiryWarnDays, 7);
});

test('Erinnerung an die Sicherung außerhalb der App', () => {
  const { db } = setup();
  const day = (n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString();
  const at = (n) => backupReminder(db, Date.parse(day(n)));
  const book = (n) => ({ id: `b${n}`, ts: day(n), type: 'in', itemId: 'w', locationId: 'x', qty: 1, expiry: null });
  assert.equal(at(100), null); // nichts gebucht
  db.bookings.push(book(0));
  assert.deepEqual([at(29), at(30)], [null, 30]);
  db.settings.backupLaterAt = day(30);
  assert.deepEqual([at(36), at(37)], [null, 37]);
  db.settings.lastExportAt = day(40);
  assert.equal(at(200), null); // seit der Sicherung nichts geändert
  db.bookings.push(book(50));
  assert.deepEqual([at(69), at(70)], [null, 30]);
  assert.equal(latestExport(db, { settings: {}, exportedAt: day(45) }), day(45));
  assert.equal(latestExport({ settings: {} }, { settings: {} }), undefined);
});

test('Große Mengen: Anzeige und Eingabe passen zusammen', () => {
  for (const n of [1500, 1234.5, 1000000, 999, 0.125]) {
    assert.equal(parseQty(fmtQty(n)), n);
    assert.equal(parseQty(fmtQtyInput(n)), n);
  }
  assert.equal(fmtQtyInput(1500), '1500');
  assert.deepEqual(['1.5', '0.500', '1,5', '12.50'].map(parseQty), [1.5, 0.5, 1.5, 12.5]);
});

test('UPC-Code mit und ohne führende Null ist derselbe Barcode', () => {
  const { db } = setup();
  db.items[0].barcodes.push('012345678905');
  assert.equal(findByBarcode(db, '0012345678905').id, db.items[0].id);
  assert.equal(sameBarcode('', ''), false);
  assert.equal(sameBarcode('4001234567890', '4001234567891'), false);
});

test('Fehlmenge nach zwei gleichzeitigen Entnahmen: Storno einer Entnahme bleibt möglich', () => {
  const b = (id, type, itemId, qty) => ({ id, ts: '2026-12-01T08:00:00.000Z', type, itemId, locationId: 'l', expiry: null, qty });
  const db = { bookings: [b('a', 'in', 'reis', 1), b('b', 'out', 'reis', 1), b('c', 'out', 'reis', 1), b('d', 'out', 'reis', 1), b('e', 'in', 'milch', 1)] };
  assert.equal(stornoProblem(db, db.bookings[3]), null);
  assert.match(stornoProblem(db, db.bookings[0]), /negativ/);
  assert.equal(neededLater(db, db.bookings[4]), false); // ein anderer Artikel mit Fehlmenge stört nicht
});
