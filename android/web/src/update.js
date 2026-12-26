// Suche nach neuen Versionen. Laden, prüfen und installieren übernimmt die Android-Seite (Updater.java).
import { flush } from './store.js';
import { appVersion, appVersionCode, canUpdate, checkUpdate, installUpdate, onUpdate } from './platform.js';

const LAST_CHECK = 'mb-lager-update-suche';
const LAST_INFO = 'mb-lager-update-info';
const LAST_VERSION = 'mb-lager-version';
const PAUSE_MS = 20 * 60 * 60 * 1000;

let update = { state: 'ruhe', text: '', available: remembered() };
let quiet = false; // automatische Suche: Fehler (z. B. offline) nicht anzeigen
const listeners = new Set();

export const getUpdate = () => update;
export function subscribeUpdate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function set(change) {
  update = { ...update, ...change };
  for (const fn of listeners) fn();
}

/** Versionsdatei prüfen. Ergebnis: neue Version oder null, wenn keine neuere da ist. Wirft bei unbrauchbarem Inhalt. */
export function parseVersionInfo(info, ownCode) {
  const ok = info && Number.isSafeInteger(info.versionCode) && /^\d+\.\d+\.\d+$/.test(info.versionName) && /^[0-9a-f]{64}$/i.test(info.sha256);
  if (!ok) throw new Error('Die Versionsangaben sind unlesbar.');
  if (info.versionCode <= ownCode) return null;
  const notes = Array.isArray(info.notes) ? info.notes.filter((n) => typeof n === 'string').slice(0, 12) : [];
  return { versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256, notes };
}

/** Ergebnis der letzten Suche, damit der Hinweis auch nach einem Neustart der App noch da ist. */
function remembered() {
  if (!canUpdate) return null;
  try { return parseVersionInfo(JSON.parse(localStorage.getItem(LAST_INFO)), appVersionCode()); } catch { return null; }
}

export function handle(m) {
  switch (m.state) {
    case 'info':
      try {
        const available = parseVersionInfo(m.info, appVersionCode());
        localStorage.setItem(LAST_CHECK, String(Date.now()));
        localStorage.setItem(LAST_INFO, JSON.stringify(m.info));
        set({ state: 'ruhe', available, text: available ? '' : 'Du hast die neueste Version.' });
      } catch (e) { set({ state: quiet ? 'ruhe' : 'fehler', text: quiet ? '' : e.message }); }
      break;
    case 'laden': set({ state: 'laden', text: `Wird geladen … ${m.percent} %` }); break;
    case 'installieren': set({ state: 'installieren', text: 'Wird installiert. Falls Android nachfragt, bitte bestätigen.' }); break;
    case 'erlaubnis': set({ state: 'ruhe', text: 'Bitte „Dieser Quelle vertrauen“ einschalten, zurückgehen und noch einmal auf Installieren tippen.' }); break;
    case 'fehler': set(quiet ? { state: 'ruhe', text: '' } : { state: 'fehler', text: m.text }); break;
    default:
  }
  quiet = false;
}

export function search() {
  quiet = false;
  set({ state: 'suchen', text: 'Suche nach neuer Version …' });
  checkUpdate();
}

/** Höchstens einmal am Tag, ohne Meldung bei fehlender Verbindung. */
export function autoCheck() {
  if (!canUpdate) return;
  const age = Date.now() - Number(localStorage.getItem(LAST_CHECK) || 0);
  if (age >= 0 && age < PAUSE_MS) return;
  quiet = true;
  checkUpdate();
}

export function install() {
  flush(); // letzter Stand muss auf der Platte sein, bevor die Sicherung entsteht
  set({ state: 'laden', text: 'Daten werden gesichert …' });
  installUpdate(update.available);
}

/** Vorherige Version, wenn die App seit dem letzten Start aktualisiert wurde, sonst ''. */
export function updatedFrom() {
  const now = appVersion();
  const before = localStorage.getItem(LAST_VERSION);
  if (before !== now) localStorage.setItem(LAST_VERSION, now);
  return before && before !== now ? before : '';
}

if (canUpdate) onUpdate(handle);
