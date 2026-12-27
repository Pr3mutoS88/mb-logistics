// Übersetzt zwischen dem Datenmodell der Android-App und dem des Heimservers (heimserver/syncCore.mjs).
// Ohne Netz und ohne Oberfläche, damit es mit `node --test` geprüft werden kann.
//
// db.sync = { inventoryId, epoch, records } hält den zuletzt abgeglichenen Serverstand der änderbaren Tabellen.
// Nur was davon abweicht, wird gesendet. Felder, die diese App nicht kennt (z. B. Artikelbilder), bleiben darin erhalten.
// Der Stand liegt in lager.json neben den Daten: Auch nach dem Einlesen einer Sicherung passt beides zusammen.

import { categoryId, recordHash, FREE_ENTRY_PREFIX } from '../../../heimserver/syncCore.mjs';
import { makeStorno, round3, uid } from './domain.js';

const TABLES = ['items', 'locations', 'categories', 'shoppingList'];
const byId = (rows) => new Map((rows || []).map((r) => [r.id, r]));
const recordsOf = (db) => (db.sync && db.sync.records) || {};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const hasData = (db) => db.items.length > 0 || db.bookings.length > 0 || db.shopping.length > 0;

// ------------------------------------------------------------------ Buchungen

/** Eine Buchung der App als Bewegungen des Heimservers. `bookings`: Map aller Buchungen (für Stornos). */
export function toMovements(b, bookings, person) {
  const base = { note: b.note || '', occurredAt: b.ts, ...((b.by || person) ? { operatorName: b.by || person } : {}) };
  if (b.type === 'storno') {
    const target = bookings.get(b.refId);
    if (!target || target.type === 'storno') return [];
    // Feste Kennung: Stornieren zwei Android-Geräte dieselbe Buchung, zählt das Storno trotzdem nur einmal.
    return toMovements(target, bookings, person).map(({ counted, operatorName, ...m }, i) => ({
      ...m, ...base,
      id: b.legs ? b.legs[i] : `storno-${m.id}`,
      kind: { 'transfer-in': 'transfer-out', 'transfer-out': 'transfer-in' }[m.kind] || 'adjustment',
      quantityDelta: -m.quantityDelta,
      note: b.note || 'Storno',
      ...(m.transferId ? { transferId: `storno-${m.transferId}` } : {}),
      reversalOf: m.id,
    }));
  }
  const pos = { itemId: b.itemId, locationId: b.locationId, ...(b.expiry ? { expiryDate: b.expiry } : {}), ...base };
  switch (b.type) {
    case 'in': return [{ id: b.id, kind: 'receipt', quantityDelta: b.qty, ...pos }];
    case 'out': return [{ id: b.id, kind: 'issue', quantityDelta: -b.qty, ...pos }];
    case 'adjust': return [{ id: b.id, kind: 'adjustment', quantityDelta: b.delta, ...pos, ...(b.counted != null ? { counted: b.counted } : {}) }];
    case 'move': return [
      { id: b.legs ? b.legs[0] : `${b.id}-ab`, kind: 'transfer-out', quantityDelta: -b.qty, ...pos, transferId: b.id },
      { id: b.legs ? b.legs[1] : `${b.id}-zu`, kind: 'transfer-in', quantityDelta: b.qty, ...pos, locationId: b.toLocationId, transferId: b.id },
    ];
    default: return [];
  }
}

const samePosition = (a, b) => a.itemId === b.itemId && a.locationId === b.locationId && (a.expiryDate || '') === (b.expiryDate || '');
const inverse = (a, b) => samePosition(a, b) && a.quantityDelta === -b.quantityDelta;

/** Bewegungen des Heimservers als Buchungen der App; `legs` merkt sich deren Kennungen. Der Bestand ist danach in jedem Fall derselbe wie auf dem PC. */
export function fromMovements(movements) {
  const sorted = [...movements].sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : 1));
  const groups = new Map();
  for (const m of sorted) if (m.transferId) groups.set(m.transferId, [...(groups.get(m.transferId) || []), m]);
  const units = [];
  const done = new Set();
  for (const m of sorted) {
    if (done.has(m.id)) continue;
    const group = m.transferId ? groups.get(m.transferId) : [];
    const from = group.find((x) => x.kind === 'transfer-out');
    const to = group.find((x) => x.kind === 'transfer-in');
    const pair = group.length === 2 && from && to && from.locationId !== to.locationId
      && inverse({ ...from, locationId: '' }, { ...to, locationId: '' });
    const legs = pair ? [from, to] : [m];
    for (const leg of legs) done.add(leg.id);
    units.push({ id: pair ? m.transferId : m.id, legs });
  }
  const unitOf = new Map();
  for (const u of units) for (const leg of u.legs) unitOf.set(leg.id, u);
  const cancelled = new Set();
  return units.map(({ id, legs }) => {
    const m = legs[0];
    const base = { id, ts: m.occurredAt, itemId: m.itemId, synced: true, ...(m.note ? { note: m.note } : {}), ...(m.operatorName ? { by: m.operatorName } : {}) };
    // Nur ein vollständiges Storno hebt die Buchung auf. Alles andere zählt als gewöhnliche Buchung mit derselben Menge.
    const target = m.reversalOf && unitOf.get(m.reversalOf);
    if (target && target.id !== id && !target.storno && !cancelled.has(target.id) && target.legs.length === legs.length
      && legs.every((leg) => target.legs.some((t) => t.id === leg.reversalOf && inverse(leg, t)))) {
      cancelled.add(target.id);
      unitOf.get(m.id).storno = true;
      return { ...base, type: 'storno', refId: target.id, legs: target.legs.map((t) => legs.find((leg) => leg.reversalOf === t.id).id) };
    }
    const pos = { ...base, locationId: m.locationId, expiry: m.expiryDate || null };
    if (legs.length === 2) return { ...pos, type: 'move', toLocationId: legs[1].locationId, qty: Math.abs(m.quantityDelta), legs: legs.map((leg) => leg.id) };
    if (m.kind === 'receipt') return { ...pos, type: 'in', qty: m.quantityDelta };
    if (m.kind === 'issue') return { ...pos, type: 'out', qty: -m.quantityDelta };
    return { ...pos, type: 'adjust', delta: m.quantityDelta, ...(m.counted != null ? { counted: m.counted } : {}) };
  });
}

// ------------------------------------------------------------------ Artikel, Lagerplätze, Einkaufsliste

/** `cats`: Kennung nach Kategorieschlüssel, `locs`: vorhandene Lagerplätze */
function itemFrom(rec, cats, locs) {
  return {
    id: rec.id, name: rec.name, categoryId: cats.get(categoryId(rec.category || '')) || null, unit: rec.unit,
    minStock: rec.minimumStock, defaultLocationId: locs.has(rec.defaultLocationId) ? rec.defaultLocationId : null,
    hasExpiry: !!rec.hasExpiry, barcodes: [rec.barcode, ...(rec.barcodes || [])].filter(Boolean), note: rec.notes || '',
    archived: !!rec.archived, createdAt: rec.createdAt, ...(rec.updatedAt ? { updatedAt: rec.updatedAt } : {}),
  };
}

const itemFields = (i) => [i.name, i.categoryId || null, i.unit, i.minStock || 0, i.defaultLocationId || null, !!i.hasExpiry, i.barcodes, i.note || '', !!i.archived];

function itemTo(item, rec, categoryName, sku, stamp) {
  const [barcode = '', ...barcodes] = item.barcodes;
  const min = item.minStock || 0;
  const next = {
    ...rec, id: item.id, sku, name: item.name, unit: item.unit || 'Stück', barcode, barcodes,
    minimumStock: min, targetStock: Math.max(rec ? rec.targetStock : 0, min), notes: item.note || '',
    createdAt: (rec && rec.createdAt) || item.createdAt || stamp.updatedAt, category: categoryName, hasExpiry: !!item.hasExpiry,
    defaultLocationId: item.defaultLocationId || undefined, archived: item.archived || undefined, ...stamp,
  };
  if (!barcodes.length) delete next.barcodes;
  if (!item.hasExpiry && rec && rec.hasExpiry === undefined) delete next.hasExpiry; // der PC leitet die Angabe dann selbst ab
  return next;
}

const locationFrom = (rec) => ({ id: rec.id, name: rec.name, ...(rec.autoCode ? {} : { code: rec.code }), ...(rec.updatedAt ? { updatedAt: rec.updatedAt } : {}) });

const isFree = (rec) => rec.itemId.startsWith(FREE_ENTRY_PREFIX);
const shoppingKey = (s) => s.itemId || (s.id.startsWith(FREE_ENTRY_PREFIX) ? s.id : `${FREE_ENTRY_PREFIX}${s.id}`);
// Ohne Mengenangabe zählt ein Eintrag beim Heimserver als 1.
const shoppingFields = (name, quantity, checked) => [name, quantity, !!checked];

/** Einkaufsliste nach Kennung des Heimservers; doppelte Einträge zum selben Artikel werden zusammengezählt. */
function shoppingByKey(db) {
  const map = new Map();
  for (const s of db.shopping) {
    const key = shoppingKey(s);
    const old = map.get(key);
    map.set(key, old ? { ...old, qty: round3((old.qty ?? 1) + (s.qty ?? 1)), done: old.done && s.done } : s);
  }
  return map;
}

function uniqueCode(wanted, taken) {
  let code = wanted;
  for (let n = 2; taken.has(code.toLocaleLowerCase('de-DE')); n++) code = `${wanted}${n}`;
  taken.add(code.toLocaleLowerCase('de-DE'));
  return code;
}

// ------------------------------------------------------------------ Senden

/**
 * Änderungen seit dem letzten Abgleich.
 * all: alles senden, z. B. weil der Heimserver aus einer Sicherung wiederhergestellt wurde.
 */
export function buildChanges(db, { person = '', all = false } = {}) {
  const old = recordsOf(db);
  const changes = [];
  const put = (t, rec, before) => changes.push({ t, id: rec.id, op: 'put', rec: JSON.parse(JSON.stringify(rec)), base: before && !all ? recordHash(before) : null });
  const stampOf = (x) => ({ updatedAt: x.updatedAt || x.createdAt || new Date().toISOString(), ...(person ? { updatedBy: person } : {}) });

  const recs = Object.fromEntries(TABLES.map((t) => [t, byId(old[t])]));
  const present = Object.fromEntries(TABLES.map((t) => [t, new Set()]));

  const catName = new Map(db.categories.map((c) => [c.id, c.name]));
  const catIds = new Map(db.categories.map((c) => [categoryId(c.name), c.id]));
  for (const c of db.categories) {
    const rec = { id: categoryId(c.name), name: c.name.trim() };
    if (present.categories.has(rec.id)) continue;
    present.categories.add(rec.id);
    const before = recs.categories.get(rec.id);
    if (all || !before || before.name !== rec.name) put('categories', rec, before);
  }

  const locs = new Set(db.locations.map((l) => l.id));
  const codes = new Set((old.locations || []).map((r) => r.code.toLocaleLowerCase('de-DE')));
  for (const l of db.locations) {
    present.locations.add(l.id);
    const before = recs.locations.get(l.id);
    if (before && before.name === l.name) { if (all) put('locations', before); continue; }
    const code = before ? before.code : uniqueCode(l.name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toLocaleUpperCase('de-DE') || 'LP', codes);
    put('locations', { notes: '', ...(before ? {} : { autoCode: true }), ...before, id: l.id, code, name: l.name, ...stampOf(l) }, before);
  }

  const skus = new Set((old.items || []).map((r) => r.sku.toLocaleLowerCase('de-DE')));
  for (const i of db.items) {
    present.items.add(i.id);
    const before = recs.items.get(i.id);
    if (before && same(itemFields(itemFrom(before, catIds, locs)), itemFields(i))) { if (all) put('items', before); continue; }
    const sku = before ? before.sku : uniqueCode(`A-${i.id.slice(-6).toUpperCase()}`, skus);
    put('items', itemTo(i, before, catName.get(i.categoryId), sku, stampOf(i)), before);
  }

  for (const [id, s] of shoppingByKey(db)) {
    present.shoppingList.add(id);
    const before = recs.shoppingList.get(id);
    const name = s.itemId ? '' : s.name;
    const quantity = s.qty ?? 1;
    if (before && same(shoppingFields(isFree(before) ? before.name : '', before.quantity, before.checked), shoppingFields(name, quantity, s.done))) {
      if (all) put('shoppingList', before);
      continue;
    }
    put('shoppingList', { ...(before || { manual: true }), id, itemId: id, quantity, checked: !!s.done, ...(name ? { name } : {}), ...stampOf(s) }, before);
  }

  if (!all) {
    for (const t of TABLES) {
      for (const [id, rec] of recs[t]) {
        if (present[t].has(id)) continue;
        if (t === 'shoppingList' && !isFree(rec) && !present.items.has(rec.itemId)) continue; // Artikel fehlt hier, der Eintrag war nie zu sehen
        changes.push({ t, id, op: 'del', base: recordHash(rec) });
      }
    }
  }

  const bookings = new Map(db.bookings.map((b) => [b.id, b]));
  for (const b of db.bookings) {
    if (b.synced && !all) continue;
    for (const m of toMovements(b, bookings, b.synced ? '' : person)) put('movements', m);
  }
  return changes;
}

// ------------------------------------------------------------------ Empfangen

/**
 * Serverstand übernehmen. `sent` ist der Stand, aus dem gesendet wurde, `cur` der jetzige: Was in der Zwischenzeit auf diesem
 * Gerät geändert wurde, bleibt und geht beim nächsten Abgleich mit. replace: die Daten dieses Geräts werden ersetzt.
 */
export function applyState(cur, sent, answer, { replace = false } = {}) {
  const { state, inventoryId, epoch } = answer;
  const rejected = new Set((answer.rejected || []).filter((r) => r.invalid).map((r) => `${r.t}:${r.id}`));

  /** Zeilen einer Liste zusammenführen: Serverstand, außer das Gerät hat die Zeile inzwischen geändert. */
  const merge = (list, key, t, fromServer, keepAlso = () => false) => {
    const mine = replace ? new Map() : new Map(cur[list].map((x) => [key(x), x]));
    const before = replace ? new Map() : new Map(sent[list].map((x) => [key(x), x]));
    const out = [];
    const seen = new Set();
    for (const rec of state[t] || []) {
      seen.add(rec.id);
      const now = mine.get(rec.id);
      if (now && now !== before.get(rec.id)) { out.push(now); continue; }
      if (!now && before.has(rec.id) && !keepAlso(rec.id)) continue; // gerade hier gelöscht, und niemand hat inzwischen darauf gebucht
      const next = fromServer(rec, now);
      if (next) out.push(next);
    }
    for (const [id, x] of mine) {
      if (!seen.has(id) && (x !== before.get(id) || rejected.has(`${t}:${id}`) || keepAlso(id))) out.push(x);
    }
    return out;
  };

  // Buchungen zuerst: Sie bestimmen, welche Artikel und Lagerplätze bleiben müssen.
  const onServer = new Set((state.movements || []).map((m) => m.id));
  const bookings = fromMovements(state.movements || []);
  if (!replace) {
    const all = new Map([...sent.bookings, ...cur.bookings].map((b) => [b.id, b]));
    const known = new Set(bookings.map((b) => b.id));
    const cancelled = new Set(bookings.filter((b) => b.type === 'storno').map((b) => b.refId));
    const keep = cur.bookings.filter((b) => !b.synced && !toMovements(b, all).some((m) => onServer.has(m.id)));
    for (const b of keep) {
      if (b.type !== 'storno') { bookings.push(b); known.add(b.id); }
    }
    for (const b of keep) if (b.type === 'storno' && known.has(b.refId) && !cancelled.has(b.refId)) bookings.push(b);
    // Während des Abgleichs mit „Rückgängig“ zurückgenommen, aber schon gesendet: als Storno nachholen.
    const now = new Set(cur.bookings.map((b) => b.id));
    for (const b of sent.bookings) if (!now.has(b.id) && b.type !== 'storno' && known.has(b.id) && !cancelled.has(b.id)) bookings.push(makeStorno(b));
    bookings.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  }
  const usedItems = new Set(bookings.map((b) => b.itemId));
  const usedLocs = new Set(bookings.flatMap((b) => [b.locationId, b.toLocationId]));

  // Kategorien haben beim Heimserver keine eigene Kennung, dort zählt der Name. Die hiesige Kennung bleibt bestehen.
  const catKey = (c) => categoryId(c.name);
  const mineByName = new Map(cur.categories.map((c) => [catKey(c), c]));
  const names = byId(state.categories);
  for (const rec of state.items || []) if (rec.category && rec.category.trim() && !names.has(categoryId(rec.category))) names.set(categoryId(rec.category), { name: rec.category.trim() });
  const sentCats = new Set(sent.categories.map(catKey));
  // „snacks“ kann hier schon die Kennung einer inzwischen umbenannten Kategorie sein
  const takenIds = new Set(cur.categories.map((c) => c.id));
  const categories = [];
  for (const [id, rec] of names) {
    const mine = mineByName.get(id);
    if (!replace && !mine && sentCats.has(id)) continue; // gerade hier gelöscht oder umbenannt
    categories.push({ id: mine ? mine.id : takenIds.has(id) ? uid() : id, name: rec.name });
  }
  if (!replace) for (const c of cur.categories) if (!names.has(catKey(c)) && !sentCats.has(catKey(c))) categories.push(c);

  const locations = merge('locations', (x) => x.id, 'locations', locationFrom, (id) => usedLocs.has(id));
  const locIds = new Set(locations.map((l) => l.id));
  const cats = new Map(categories.map((c) => [catKey(c), c.id]));
  const catIds = new Set(cats.values());
  const oldCatName = new Map(cur.categories.map((c) => [c.id, categoryId(c.name)]));
  const items = merge('items', (x) => x.id, 'items', (rec) => itemFrom(rec, cats, locIds), (id) => usedItems.has(id)).map((i) => {
    const category = catIds.has(i.categoryId) ? i.categoryId : cats.get(oldCatName.get(i.categoryId)) || null;
    const place = locIds.has(i.defaultLocationId) ? i.defaultLocationId : null;
    return category === (i.categoryId || null) && place === (i.defaultLocationId || null) ? i : { ...i, categoryId: category, defaultLocationId: place };
  });

  const itemsById = byId(items);
  const collapsed = (db) => ({ ...db, shopping: [...shoppingByKey(db).values()] });
  const lists = [cur, sent].map(collapsed);
  const unchanged = same(cur.shopping, sent.shopping);
  const shopping = [];
  {
    const mine = replace ? new Map() : new Map(lists[0].shopping.map((s) => [shoppingKey(s), s]));
    const before = replace ? new Map() : new Map(lists[1].shopping.map((s) => [shoppingKey(s), s]));
    const seen = new Set();
    for (const rec of state.shoppingList || []) {
      seen.add(rec.id);
      const now = mine.get(rec.id);
      if (!unchanged && !same(now, before.get(rec.id))) { if (now) shopping.push(now); continue; }
      const item = itemsById.get(rec.itemId);
      if (!isFree(rec) && !item) continue;
      shopping.push({
        id: now ? now.id : rec.id, itemId: item ? item.id : null, name: item ? (now ? now.name : item.name) : rec.name,
        // Notiz, Einheit und „ohne Menge“ kennt der Heimserver nicht, sie bleiben auf diesem Gerät
        qty: now && now.qty == null && rec.quantity === 1 ? null : rec.quantity, unit: now ? now.unit : item ? item.unit : '', note: now ? now.note : '',
        done: !!rec.checked, createdAt: (now && now.createdAt) || rec.updatedAt || new Date().toISOString(), ...(rec.updatedAt ? { updatedAt: rec.updatedAt } : {}),
      });
    }
    for (const [id, s] of mine) if (!seen.has(id) && (!same(s, before.get(id)) || rejected.has(`shoppingList:${id}`))) shopping.push(s);
  }

  return {
    ...cur, items, categories, locations, bookings, shopping,
    sync: { inventoryId, epoch, records: Object.fromEntries(TABLES.map((t) => [t, state[t] || []])) },
  };
}

// ------------------------------------------------------------------ Nicht übernommene Änderungen

const LABEL = { items: 'Artikel', locations: 'Lagerplatz', categories: 'Kategorie', movements: 'Buchung', shoppingList: 'Einkaufsliste' };

/** Verständliche Angaben zu Änderungen, die der Heimserver abgelehnt hat. */
export function describeRejected(rejected, changes, state, at = new Date().toISOString()) {
  const mine = new Map(changes.map((c) => [`${c.t}:${c.id}`, c.rec]));
  const items = byId(state.items);
  return (rejected || []).map((r) => {
    const theirs = (state[r.t] || []).find((x) => x.id === r.id);
    const rec = mine.get(`${r.t}:${r.id}`) || theirs || {};
    const name = rec.name || (items.get(rec.itemId) || {}).name || '';
    const now = theirs && theirs.name && theirs.name !== rec.name ? ` Es gilt „${theirs.name}“` : theirs ? ' Es gilt der gemeinsame Stand' : '';
    return { key: `${r.t}:${r.id}`, at, what: `${LABEL[r.t] || r.t}${name ? ` „${name}“` : ''}`, reason: `${r.reason}.${now ? `${now}${theirs.updatedBy ? ` (${theirs.updatedBy})` : ''}.` : ''}` };
  });
}
