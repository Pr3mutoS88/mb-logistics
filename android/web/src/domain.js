// Fachlogik der Android-App – ohne Oberfläche, damit sie mit `node --test` geprüft werden kann.
//
// Grundsatz wie in der PC-App: Der Bestand wird ausschließlich aus Buchungen berechnet.
// Buchungen werden nie geändert; Fehler werden durch eine Storno-Buchung aufgehoben.

export const SCHEMA = 1;
export const APP_ID = 'mb-logistics-tablet';

export const BOOKING_TYPES = {
  in: 'Zugang',
  out: 'Entnahme',
  move: 'Umlagerung',
  adjust: 'Inventur',
  storno: 'Storno',
};

export const DEFAULT_UNITS = ['Stück', 'Packung', 'Flasche', 'Dose', 'Glas', 'Tüte', 'Beutel', 'Rolle', 'Tube', 'kg', 'g', 'l', 'ml'];

export function uid() {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `${t}-${r}`;
}

/** MHD-Warnung in Tagen, gleich wie in der App für PC und iPhone */
export const WARN_DAYS = 30;
const defaultSettings = () => ({ expiryWarnDays: WARN_DAYS, rules: 2 });

/** Bis 1.0.1 warnte die App ab 7 Tagen. Dieser alte Vorgabewert wird einmal auf 30 gesetzt, eigene Werte bleiben. */
function upgradeSettings(settings) {
  if (!isObj(settings)) return defaultSettings();
  if (settings.rules >= 2) return settings;
  const days = settings.expiryWarnDays;
  return { ...settings, expiryWarnDays: !days || days === 7 ? WARN_DAYS : days, rules: 2 };
}

export function emptyDb() {
  const now = new Date().toISOString();
  const cat = (name) => ({ id: uid(), name });
  return {
    app: APP_ID,
    schema: SCHEMA,
    createdAt: now,
    items: [],
    categories: ['Konserven', 'Nudeln & Reis', 'Backen', 'Gewürze', 'Getränke', 'Frühstück', 'Snacks', 'Tiefkühl', 'Kühlware', 'Drogerie', 'Haushalt'].map(cat),
    locations: ['Vorratsschrank', 'Kühlschrank', 'Gefrierschrank', 'Keller'].map(cat),
    bookings: [],
    shopping: [],
    settings: defaultSettings(),
  };
}

// ------------------------------------------------------------------ Zahlen, Datum, Text

export function round3(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

/** "1,5" → 1.5; leere/ungültige Eingabe → NaN */
export function parseQty(v) {
  if (typeof v === 'number') return v;
  const text = String(v ?? '').trim().replace(/\s/g, '');
  // „1.500“ ist 1500, genau wie die App selbst es anzeigt
  const grouped = /^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(text);
  const s = (grouped ? text.replace(/\./g, '') : text).replace(',', '.');
  if (!/^-?\d*(\.\d+)?$/.test(s) || s === '' || s === '-' || s === '.') return NaN;
  return Number(s);
}

const qtyFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
export function fmtQty(n) {
  return qtyFmt.format(round3(n || 0));
}

const qtyInputFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3, useGrouping: false });
/** Für Eingabefelder: Dezimalkomma, aber ohne Tausenderpunkt */
export function fmtQtyInput(n) {
  return qtyInputFmt.format(round3(n || 0));
}

export function todayIso(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayIso(dt);
}

export function daysBetween(fromIso, toIso) {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Für die Suche: klein, Umlaute vereinheitlicht */
export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function matchesSearch(item, query, extra = '') {
  const q = norm(query);
  if (!q) return true;
  const hay = norm(`${item.name} ${(item.barcodes || []).join(' ')} ${item.note || ''} ${extra}`);
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** Anzeige eines Lagerplatzes. Einen Code gibt es nur bei Plätzen, die am PC angelegt wurden. */
export function locName(l) {
  if (!l) return '?';
  return l.code && norm(l.code) !== norm(l.name) ? `${l.code} · ${l.name}` : l.name;
}

const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
export function byName(a, b) {
  return collator.compare(a.name || '', b.name || '');
}

// ------------------------------------------------------------------ Bestand

export function cancelledIds(db) {
  const s = new Set();
  for (const b of db.bookings) if (b.type === 'storno' && b.refId) s.add(b.refId);
  return s;
}

const posKey = (itemId, locationId, expiry) => `${itemId}|${locationId}|${expiry || ''}`;

/**
 * Berechnet den Bestand.
 * @returns {{positions: Map<string,{itemId,locationId,expiry,qty}>, totals: Map<string,number>, cancelled: Set<string>}}
 */
export function computeStock(db, { skipId = null } = {}) {
  const cancelled = cancelledIds(db);
  const positions = new Map();
  const add = (itemId, locationId, expiry, delta) => {
    const k = posKey(itemId, locationId, expiry);
    const p = positions.get(k) || { itemId, locationId, expiry: expiry || null, qty: 0 };
    p.qty = round3(p.qty + delta);
    positions.set(k, p);
  };
  for (const b of db.bookings) {
    if (b.type === 'storno' || cancelled.has(b.id) || b.id === skipId) continue;
    switch (b.type) {
      case 'in': add(b.itemId, b.locationId, b.expiry, b.qty); break;
      case 'out': add(b.itemId, b.locationId, b.expiry, -b.qty); break;
      case 'move':
        add(b.itemId, b.locationId, b.expiry, -b.qty);
        add(b.itemId, b.toLocationId, b.expiry, b.qty);
        break;
      case 'adjust': add(b.itemId, b.locationId, b.expiry, b.delta); break;
      default: break;
    }
  }
  const totals = new Map();
  for (const [k, p] of positions) {
    if (Math.abs(p.qty) < 0.0005) { positions.delete(k); continue; }
    totals.set(p.itemId, round3((totals.get(p.itemId) || 0) + p.qty));
  }
  return { positions, totals, cancelled };
}

export function positionsOf(stock, itemId) {
  const list = [];
  for (const p of stock.positions.values()) if (p.itemId === itemId && p.qty > 0) list.push(p);
  // Älteste MHD zuerst (FEFO), ohne MHD am Ende
  return list.sort((a, b) => (a.expiry || '9999') .localeCompare(b.expiry || '9999') || a.locationId.localeCompare(b.locationId));
}

/** Positionen unter null: Zwei Geräte haben ohne Verbindung dieselbe Ware entnommen. */
export function negativePositions(stock) {
  return [...stock.positions.values()].filter((p) => p.qty < -0.0005);
}

export function available(stock, itemId, locationId, expiry) {
  const p = stock.positions.get(posKey(itemId, locationId, expiry));
  return p ? p.qty : 0;
}

// ------------------------------------------------------------------ Buchungen

/** Prüft eine neue Buchung. Rückgabe: Fehlermeldung oder null. */
export function validateBooking(db, b, stock = computeStock(db)) {
  const item = db.items.find((i) => i.id === b.itemId);
  if (!item) return 'Artikel nicht gefunden.';
  if (!BOOKING_TYPES[b.type] || b.type === 'storno') return 'Unbekannte Buchungsart.';
  if (!db.locations.some((l) => l.id === b.locationId)) return 'Bitte einen Lagerplatz wählen.';
  if (b.expiry && !isValidIsoDate(b.expiry)) return 'Ungültiges MHD.';
  if (b.type === 'adjust') {
    if (!Number.isFinite(b.counted) || b.counted < 0) return 'Bitte die gezählte Menge eingeben (0 oder mehr).';
    if (Math.abs(b.delta) < 0.0005) return 'Gezählte Menge entspricht dem Bestand – keine Korrektur nötig.';
    return null;
  }
  if (!Number.isFinite(b.qty) || b.qty <= 0) return 'Bitte eine Menge größer 0 eingeben.';
  if (b.type === 'in' && item.hasExpiry && !b.expiry) return `Für „${item.name}“ ist ein MHD Pflicht.`;
  if (b.type === 'out' || b.type === 'move') {
    const avail = available(stock, b.itemId, b.locationId, b.expiry);
    if (b.qty > avail + 0.0005) {
      return `Nicht genug Bestand an diesem Lagerplatz${b.expiry ? ' mit diesem MHD' : ''}: verfügbar ${fmtQty(avail)} ${item.unit}.`;
    }
  }
  if (b.type === 'move') {
    if (!db.locations.some((l) => l.id === b.toLocationId)) return 'Bitte einen Ziel-Lagerplatz wählen.';
    if (b.toLocationId === b.locationId) return 'Ziel-Lagerplatz muss sich vom Ausgangsplatz unterscheiden.';
  }
  return null;
}

export function makeBooking(fields) {
  const b = {
    id: uid(),
    ts: new Date().toISOString(),
    type: fields.type,
    itemId: fields.itemId,
    locationId: fields.locationId,
    expiry: fields.expiry || null,
  };
  if (fields.type === 'move') b.toLocationId = fields.toLocationId;
  if (fields.type === 'adjust') {
    b.counted = round3(fields.counted);
    b.delta = round3(fields.delta);
  } else {
    b.qty = round3(fields.qty);
  }
  if (fields.note) b.note = String(fields.note).trim();
  return b;
}

/** Inventur: aus gezählter Menge die Korrektur berechnen */
export function makeAdjust(db, { itemId, locationId, expiry, counted, note }, stock = computeStock(db)) {
  const cur = available(stock, itemId, locationId, expiry || null);
  return makeBooking({ type: 'adjust', itemId, locationId, expiry, counted, delta: round3(counted - cur), note });
}

/** Würde der Bestand ohne diese Buchung negativ? Fehlmengen, die es schon vorher gab (zwei Geräte ohne Verbindung), zählen nicht. */
export function neededLater(db, booking) {
  const now = computeStock(db);
  const without = computeStock(db, { skipId: booking.id });
  return [...without.positions.values()].some((p) => p.itemId === booking.itemId && p.qty < -0.0005
    && p.qty < available(now, p.itemId, p.locationId, p.expiry) - 0.0005);
}

/** Darf diese Buchung storniert werden? Rückgabe: Fehlermeldung oder null */
export function stornoProblem(db, booking) {
  if (booking.type === 'storno') return 'Ein Storno kann nicht storniert werden.';
  if (cancelledIds(db).has(booking.id)) return 'Diese Buchung ist bereits storniert.';
  if (neededLater(db, booking)) return 'Storno nicht möglich: Der Bestand würde negativ (die Ware wurde inzwischen schon entnommen oder umgelagert).';
  return null;
}

export function makeStorno(booking, note) {
  return { id: uid(), ts: new Date().toISOString(), type: 'storno', refId: booking.id, itemId: booking.itemId, note: note || '' };
}

// ------------------------------------------------------------------ Auswertungen

/** Niedrig ist ein Bestand, der den Mindestbestand erreicht oder unterschreitet (wie auf PC und iPhone). */
export function isLow(item, total) {
  return !item.archived && item.minStock > 0 && total <= item.minStock + 0.0005;
}

/** Menge, mit der der Bestand wieder über dem Mindestbestand liegt */
export function restockQty(item, total) {
  return round3(item.minStock - total + 1);
}

export function lowStock(db, stock) {
  return db.items
    .map((i) => ({ item: i, total: stock.totals.get(i.id) || 0 }))
    .filter((x) => isLow(x.item, x.total))
    .map((x) => ({ ...x, need: restockQty(x.item, x.total) }))
    .sort((a, b) => byName(a.item, b.item));
}

export function expiringPositions(db, stock, today = todayIso(), days = WARN_DAYS) {
  const limit = addDays(today, days);
  const items = new Map(db.items.map((i) => [i.id, i]));
  const list = [];
  for (const p of stock.positions.values()) {
    if (!p.expiry || p.qty <= 0 || p.expiry > limit) continue;
    const item = items.get(p.itemId);
    if (!item) continue;
    list.push({ ...p, item, days: daysBetween(today, p.expiry) });
  }
  return list.sort((a, b) => a.expiry.localeCompare(b.expiry) || byName(a.item, b.item));
}

const REMIND_AFTER = 30;
const REMIND_AGAIN = 7;

/**
 * Tage ohne Sicherung außerhalb der App, sobald eine Erinnerung fällig ist, sonst null.
 * Fällig nach 30 Tagen, wenn seitdem gebucht wurde; „Später“ verschiebt um 7 Tage.
 */
export function backupReminder(db, now = Date.now()) {
  if (!db.bookings.length) return null;
  const { lastExportAt, backupLaterAt } = db.settings;
  const since = (iso) => Math.floor((now - Date.parse(iso)) / 86400000);
  if (lastExportAt && db.bookings[db.bookings.length - 1].ts <= lastExportAt) return null;
  if (backupLaterAt && since(backupLaterAt) < REMIND_AGAIN) return null;
  const days = since(lastExportAt || db.bookings[0].ts);
  return days >= REMIND_AFTER ? days : null;
}

/** Jüngster bekannter Zeitpunkt einer Sicherung außerhalb der App, wenn ein Stand eingelesen wird */
export function latestExport(...dbs) {
  return dbs.flatMap((d) => [d.settings.lastExportAt, d.exportedAt]).filter(Boolean).sort().pop();
}

/** Gleicher Barcode? Zwölfstellige UPC-Codes melden manche Erkennungen mit, andere ohne führende Null. */
export function sameBarcode(a, b) {
  const full = (v) => { const c = String(v || '').trim(); return /^\d{12}$/.test(c) ? `0${c}` : c; };
  return full(a) !== '' && full(a) === full(b);
}

export function findByBarcode(db, code) {
  const c = String(code || '').trim();
  if (!c) return null;
  return db.items.find((i) => (i.barcodes || []).some((b) => sameBarcode(b, c))) || null;
}

// ------------------------------------------------------------------ Einkaufsliste

export function shoppingEntryFor(db, itemId) {
  return db.shopping.find((s) => s.itemId === itemId) || null;
}

export function makeShoppingEntry({ itemId = null, name, qty = null, unit = '', note = '' }) {
  return { id: uid(), itemId, name: String(name || '').trim(), qty: qty == null || Number.isNaN(qty) ? null : round3(qty), unit, note, done: false, createdAt: new Date().toISOString() };
}

/**
 * Text für „Teilen“. Nach Kategorie gruppiert, damit man im Laden gangweise einkaufen kann.
 * @param {object} opts { onlyOpen=true, grouped=true, date=new Date() }
 */
export function shoppingText(db, { onlyOpen = true, grouped = true, date = new Date() } = {}) {
  const items = new Map(db.items.map((i) => [i.id, i]));
  const cats = new Map(db.categories.map((c) => [c.id, c.name]));
  const entries = db.shopping.filter((s) => !onlyOpen || !s.done);
  const line = (s) => {
    const qty = s.qty != null ? ` – ${fmtQty(s.qty)}${s.unit ? ' ' + s.unit : ''}` : '';
    const note = s.note ? ` (${s.note})` : '';
    return `${s.done ? '☑' : '☐'} ${s.name}${qty}${note}`;
  };
  const head = `Einkaufsliste – ${fmtDate(todayIso(date))}`;
  if (!entries.length) return `${head}\n\n(keine offenen Einträge)`;
  if (!grouped) return `${head}\n\n${entries.slice().sort((a, b) => byName(a, b)).map(line).join('\n')}`;
  const groups = new Map();
  for (const s of entries) {
    const item = s.itemId ? items.get(s.itemId) : null;
    const g = (item && item.categoryId && cats.get(item.categoryId)) || 'Sonstiges';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  const names = [...groups.keys()].sort((a, b) => (a === 'Sonstiges') - (b === 'Sonstiges') || collator.compare(a, b));
  const parts = names.map((g) => `${g}:\n${groups.get(g).sort(byName).map(line).join('\n')}`);
  return `${head}\n\n${parts.join('\n\n')}\n\n${entries.length} ${entries.length === 1 ? 'Eintrag' : 'Einträge'}`;
}

// ------------------------------------------------------------------ Datensicherung / Prüfung

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

/**
 * Prüft einen eingelesenen Stand gründlich, bevor er den aktuellen ersetzt.
 * @returns {{ok:true, db}|{ok:false, error:string, newer?:boolean}} newer: unbeschädigt, aber für diese App-Version zu neu
 */
export function validateDb(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { return { ok: false, error: 'Die Datei ist keine gültige JSON-Datei.' }; }
  }
  if (!isObj(data)) return { ok: false, error: 'Unbekanntes Dateiformat.' };
  if (data.app !== APP_ID) {
    return { ok: false, error: 'Diese Datei stammt nicht aus der Android-App MB Logistics. (Sicherungen der PC-App haben ein anderes Format.)' };
  }
  if (typeof data.schema !== 'number' || data.schema > SCHEMA) {
    return { ok: false, newer: data.schema > SCHEMA, error: 'Die Daten stammen aus einer neueren App-Version. Bitte zuerst die App aktualisieren.' };
  }
  for (const key of ['items', 'categories', 'locations', 'bookings', 'shopping']) {
    if (!Array.isArray(data[key])) return { ok: false, error: `Teil „${key}“ fehlt oder ist beschädigt.` };
  }
  const ids = (arr, what) => {
    const s = new Set();
    for (const x of arr) {
      if (!isObj(x) || typeof x.id !== 'string' || !x.id) throw new Error(`${what}: Eintrag ohne ID.`);
      if (s.has(x.id)) throw new Error(`${what}: doppelte ID ${x.id}.`);
      s.add(x.id);
    }
    return s;
  };
  try {
    const itemIds = ids(data.items, 'Artikel');
    const catIds = ids(data.categories, 'Kategorien');
    const locIds = ids(data.locations, 'Lagerplätze');
    const bookingIds = ids(data.bookings, 'Buchungen');
    ids(data.shopping, 'Einkaufsliste');
    for (const i of data.items) {
      if (typeof i.name !== 'string' || !i.name.trim()) throw new Error('Artikel ohne Namen.');
      if (i.categoryId && !catIds.has(i.categoryId)) throw new Error(`Artikel „${i.name}“: unbekannte Kategorie.`);
      if (i.defaultLocationId && !locIds.has(i.defaultLocationId)) throw new Error(`Artikel „${i.name}“: unbekannter Lagerplatz.`);
      if (!Array.isArray(i.barcodes)) throw new Error(`Artikel „${i.name}“: Barcodes beschädigt.`);
    }
    for (const b of data.bookings) {
      if (!BOOKING_TYPES[b.type]) throw new Error(`Buchung ${b.id}: unbekannte Art.`);
      if (!itemIds.has(b.itemId)) throw new Error(`Buchung ${b.id}: unbekannter Artikel.`);
      if (b.type === 'storno') {
        if (!bookingIds.has(b.refId)) throw new Error(`Storno ${b.id}: Bezug fehlt.`);
        continue;
      }
      if (!locIds.has(b.locationId)) throw new Error(`Buchung ${b.id}: unbekannter Lagerplatz.`);
      if (b.type === 'move' && !locIds.has(b.toLocationId)) throw new Error(`Buchung ${b.id}: unbekannter Ziel-Lagerplatz.`);
      if (b.type === 'adjust' ? !Number.isFinite(b.delta) : !(Number.isFinite(b.qty) && b.qty > 0)) {
        throw new Error(`Buchung ${b.id}: ungültige Menge.`);
      }
    }
  } catch (e) {
    return { ok: false, error: `Sicherung beschädigt – ${e.message}` };
  }
  return { ok: true, db: { ...data, settings: upgradeSettings(data.settings) } };
}

export function backupFileName(date = new Date()) {
  return `MB-Logistics-Android-Sicherung-${todayIso(date)}.json`;
}

export function summary(db) {
  return `${db.items.length} Artikel, ${db.bookings.length} Buchungen, ${db.shopping.length} Einträge auf der Einkaufsliste`;
}
