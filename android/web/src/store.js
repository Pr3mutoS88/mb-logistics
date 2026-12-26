// Datenhaltung: ein kompletter Stand im Speicher, nach jeder Änderung sofort dauerhaft gesichert.

import { emptyDb, validateDb } from './domain.js';
import { loadDbText, loadPreviousText, saveDbText, listBackups, readBackup } from './platform.js';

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

/** Lädt den Stand beim Start. Ist die Hauptdatei beschädigt, wird der vorherige Stand bzw. die neueste
 *  automatische Sicherung genommen. Gelingt nichts davon, startet die App im Wiederherstellungsmodus
 *  und überschreibt nichts, bis der Nutzer entscheidet. */
export function load() {
  const main = loadDbText();
  if (!main) {
    db = emptyDb();
    persist();
    return { fresh: true };
  }
  let r = validateDb(main);
  if (r.ok) { db = r.db; return {}; }
  const firstError = r.error;
  const prev = loadPreviousText();
  if (prev) {
    r = validateDb(prev);
    if (r.ok) { db = r.db; persist(); return { notice: 'Der letzte Speicherstand war beschädigt. Der Stand davor wurde wiederhergestellt – bitte die letzte Buchung prüfen.' }; }
  }
  for (const b of listBackups()) {
    r = validateDb(readBackup(b.name));
    if (r.ok) {
      db = r.db;
      persist();
      return { notice: `Der Speicherstand war beschädigt. Die automatische Sicherung ${b.name} wurde wiederhergestellt – Buchungen danach fehlen.` };
    }
  }
  db = emptyDb();
  status = { ...status, recovery: { reason: firstError } };
  return { notice: 'Der Speicherstand konnte nicht gelesen werden. Bitte unter „Verwaltung → Datensicherung“ eine Sicherung einlesen.' };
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
  db = next;
  persist();
  emit();
  return result;
}

/** Ersetzt den kompletten Stand (Wiederherstellung). */
export function replaceDb(newDb) {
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
