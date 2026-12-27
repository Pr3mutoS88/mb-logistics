// Datenhaltung: ein kompletter Stand im Speicher, nach jeder Änderung sofort dauerhaft gesichert.

import { emptyDb, validateDb } from './domain.js';
import { loadDbText, loadPreviousText, preserveDb, saveDbText, listBackups, readBackup } from './platform.js';

let db = null;
let status = { saveError: '', recovery: null }; // recovery: { reason } wenn der gespeicherte Stand nicht lesbar war
const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  for (const fn of listeners) fn();
}

export function getDb() { return db; }
export function getStatus() { return status; }

/** Lädt den Stand beim Start. Ist die Hauptdatei beschädigt oder leer, wird der vorherige Stand bzw. die neueste
 *  automatische Sicherung genommen; die beschädigte Datei bleibt als Kopie erhalten. Gelingt nichts davon oder stammen
 *  die Daten aus einer neueren App-Version, startet die App im Wiederherstellungsmodus und überschreibt nichts, bis der
 *  Nutzer entscheidet. Ein leeres Lager entsteht nur, wenn es wirklich noch keine Daten gibt. */
export function load() {
  const main = loadDbText();
  const prev = loadPreviousText();
  const backups = listBackups();
  if (!main && !prev && !backups.length) {
    db = emptyDb();
    persist();
    return { fresh: true };
  }
  const first = validateDb(main);
  if (first.ok) { db = first.db; return {}; }
  if (first.newer) return recover(first.error, 'Diese App-Version ist älter als deine Daten. Es wurde nichts verändert – bitte unter „Verwaltung“ die App aktualisieren.');
  let r = prev ? validateDb(prev) : { ok: false };
  if (r.ok) {
    return useInstead(r.db, 'Der letzte Speicherstand war beschädigt. Der Stand davor wurde wiederhergestellt – bitte die letzte Buchung prüfen.');
  }
  for (const b of backups) {
    r = validateDb(readBackup(b.name));
    if (r.ok) return useInstead(r.db, `Der Speicherstand war beschädigt. Die automatische Sicherung ${b.name} wurde wiederhergestellt – Buchungen danach fehlen.`);
  }
  return recover(first.error, 'Der Speicherstand konnte nicht gelesen werden. Bitte unter „Verwaltung → Datensicherung“ eine Sicherung einlesen.');
}

function useInstead(good, notice) {
  db = good;
  preserveDb();
  persist();
  persist(); // zweimal, damit auch der Vorstand wieder ein guter Stand ist
  return { notice };
}

function recover(reason, notice) {
  db = emptyDb();
  status = { ...status, recovery: { reason } };
  return { notice };
}

function persist() {
  if (status.recovery) return; // nichts überschreiben, solange der Nutzer nicht entschieden hat
  const err = saveDbText(JSON.stringify(db));
  if (err !== status.saveError) status = { ...status, saveError: err };
}

/**
 * Ändert den Stand. `fn` bekommt eine flache Kopie, deren Listen ebenfalls kopiert sind,
 * und darf diese direkt verändern.
 */
export function commit(fn) {
  const next = {
    ...db,
    items: [...db.items],
    categories: [...db.categories],
    locations: [...db.locations],
    bookings: [...db.bookings],
    shopping: [...db.shopping],
    settings: { ...db.settings },
  };
  const result = fn(next);
  next.updatedAt = new Date().toISOString();
  for (const list of ['items', 'locations', 'shopping']) next[list] = stamp(db[list], next[list], next.updatedAt);
  db = next;
  persist();
  emit();
  return result;
}

/** Zeitpunkt der Änderung an jeder geänderten Zeile: Ändern zwei Geräte dasselbe, gilt beim Heimserver die jüngere Fassung. */
function stamp(before, after, updatedAt) {
  const known = new Set(before);
  return after.map((x) => (known.has(x) ? x : { ...x, updatedAt }));
}

/** Übernimmt einen abgeglichenen Stand. Rückgabe: Fehlermeldung oder '' */
export function applySynced(newDb) {
  const r = validateDb(newDb);
  if (!r.ok) return r.error;
  db = r.db;
  persist();
  emit();
  return '';
}

/** Ersetzt den kompletten Stand (Wiederherstellung). */
export function replaceDb(newDb) {
  if (status.recovery) preserveDb(); // der unlesbare Stand bleibt als Kopie erhalten
  db = newDb;
  status = { ...status, recovery: null };
  persist();
  emit();
}

export function startFresh() {
  replaceDb(emptyDb());
}

export function flush() {
  if (db) persist();
}

export function exportJson() {
  return JSON.stringify({ ...db, exportedAt: new Date().toISOString() }, null, 1);
}
