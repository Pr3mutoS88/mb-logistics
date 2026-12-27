// Zwei bestehende Lager zu einem machen: Das eigene kommt zum gemeinsamen dazu. Ohne Netz und Oberfläche, damit prüfbar.
import { norm, sameBarcode } from './domain.js';
import { applyState } from './syncmap.js';

const EMPTY = { items: [], categories: [], locations: [], bookings: [], shopping: [] };
const unit = (i) => norm(i.unit || 'Stück');
const has = (codes, code) => codes.some((c) => sameBarcode(c, code));
const place = (l) => norm(l.name);

/** Das gemeinsame Lager im Format dieser App */
const asDb = (db, answer) => applyState({ ...db, ...EMPTY }, EMPTY, answer, { replace: true });

/**
 * Welche Artikel und Lagerplätze gibt es auf beiden Seiten?
 * items: { mine, theirs, by: 'barcode' | 'name' }, Vorschläge, die der Nutzer abwählen kann
 */
export function compare(db, answer) {
  const theirs = asDb(db, answer);
  const taken = new Set();
  const free = (i) => !taken.has(i.id);
  const ids = new Set(theirs.items.map((i) => i.id));
  const items = [];
  const rest = [];
  for (const mine of db.items) {
    if (ids.has(mine.id)) { taken.add(mine.id); continue; } // derselbe Artikel, z. B. aus einer gemeinsamen Sicherung
    rest.push(mine);
  }
  const find = (by, test) => {
    for (const mine of rest) {
      if (items.some((m) => m.mine === mine)) continue;
      const hit = theirs.items.find((i) => free(i) && unit(i) === unit(mine) && !i.archived === !mine.archived && test(mine, i));
      if (hit) { taken.add(hit.id); items.push({ mine, theirs: hit, by }); }
    }
  };
  find('barcode', (a, b) => a.barcodes.some((c) => has(b.barcodes, c)));
  find('name', (a, b) => norm(a.name) === norm(b.name));
  const places = new Set(theirs.locations.flatMap((l) => [l.id, place(l)]));
  return {
    items,
    newItems: rest.length - items.length,
    newLocations: db.locations.filter((l) => !places.has(l.id) && !places.has(place(l))).length,
    theirs,
  };
}

/** Das zusammengeführte Lager. `separate`: Kennungen eigener Artikel, die trotz Vorschlag eigenständig bleiben. */
export function combine(db, answer, separate = new Set()) {
  const { items: matches, theirs } = compare(db, answer);
  const used = matches.filter((m) => !separate.has(m.mine.id));
  const itemOf = new Map(used.map((m) => [m.mine.id, m.theirs.id]));
  const locOf = new Map();
  for (const l of db.locations) {
    const hit = theirs.locations.find((x) => x.id === l.id) || theirs.locations.find((x) => place(x) === place(l));
    if (hit) locOf.set(l.id, hit.id);
  }
  const item = (id) => itemOf.get(id) || id;
  const loc = (id) => locOf.get(id) || id;
  const known = new Set(theirs.items.map((i) => i.id));
  const codes = theirs.items.flatMap((i) => i.barcodes);

  // Einkaufsliste: Steht derselbe Artikel auf beiden Listen, zählen beide Mengen
  const listed = new Map(theirs.shopping.map((s) => [s.itemId || norm(s.name), s]));
  const shopping = [];
  for (const s of db.shopping) {
    const mine = s.itemId ? { ...s, itemId: item(s.itemId) } : s;
    const other = listed.get(mine.itemId || norm(mine.name));
    if (!other || other.id === s.id) { if (!other) shopping.push(mine); continue; }
    if (s.done) continue;
    shopping.push({ ...mine, id: other.id, qty: other.done ? s.qty : (other.qty ?? 1) + (s.qty ?? 1), done: false });
  }

  const mine = {
    ...db,
    // Ein Barcode gehört nur zu einem Artikel, der vorhandene behält ihn
    items: db.items.filter((i) => !itemOf.has(i.id) && !known.has(i.id))
      .map((i) => ({ ...i, defaultLocationId: i.defaultLocationId ? loc(i.defaultLocationId) : null, barcodes: i.barcodes.filter((c) => !has(codes, c)) })),
    locations: db.locations.filter((l) => !locOf.has(l.id)),
    bookings: db.bookings.map(({ synced, ...b }) => ({
      ...b, itemId: item(b.itemId), ...(b.locationId ? { locationId: loc(b.locationId) } : {}), ...(b.toLocationId ? { toLocationId: loc(b.toLocationId) } : {}),
    })),
    shopping,
  };
  const db2 = applyState(mine, EMPTY, answer);
  // Was der eigene Artikel zusätzlich wusste, geht auf den gemeinsamen über
  const now = new Date().toISOString();
  const extra = new Map(used.map((m) => [m.theirs.id, m.mine]));
  return {
    ...db2,
    items: db2.items.map((i) => {
      const m = extra.get(i.id);
      if (!m) return i;
      const more = m.barcodes.filter((c) => !has(codes, c));
      if (!more.length && (!m.hasExpiry || i.hasExpiry)) return i;
      return { ...i, barcodes: [...i.barcodes, ...more], hasExpiry: i.hasExpiry || m.hasExpiry, updatedAt: now };
    }),
  };
}
