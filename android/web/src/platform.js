// Verbindung zur Android-Hülle (Objekt window.MBL). Im normalen Browser (Entwicklung/Tests)
// gibt es Ersatzlösungen, damit die Oberfläche auch dort vollständig läuft.

const native = typeof window !== 'undefined' && window.MBL ? window.MBL : null;
export const isNative = !!native;

const LS_KEY = 'mb-lager-tablet-db';
const LS_PREV = 'mb-lager-tablet-db-prev';

export function appVersion() {
  return native ? native.appVersion() : (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev');
}

export function loadDbText() {
  if (native) return native.loadDb() || '';
  return localStorage.getItem(LS_KEY) || '';
}

export function loadPreviousText() {
  if (native) return native.loadPrevious() || '';
  return localStorage.getItem(LS_PREV) || '';
}

/** Rückgabe: '' bei Erfolg, sonst Fehlermeldung */
export function saveDbText(json) {
  if (native) return native.saveDb(json) || '';
  try {
    const cur = localStorage.getItem(LS_KEY);
    if (cur) localStorage.setItem(LS_PREV, cur);
    localStorage.setItem(LS_KEY, json);
    return '';
  } catch (e) {
    return `Speichern fehlgeschlagen: ${e.message}`;
  }
}

/** Legt den gespeicherten Stand als Kopie beiseite. Rückgabe: '' bei Erfolg, sonst Fehlermeldung */
export function preserveDb() {
  if (native) return native.preserveDb() || '';
  const cur = localStorage.getItem(LS_KEY);
  if (cur) localStorage.setItem(`${LS_KEY}-beschaedigt`, cur);
  return '';
}

export function listBackups() {
  if (!native) return [];
  try { return JSON.parse(native.listBackups()); } catch { return []; }
}

export function readBackup(name) {
  return native ? native.readBackup(name) || '' : '';
}

export function vibrate(ms = 40) {
  if (native) native.vibrate(ms);
  else if (navigator.vibrate) navigator.vibrate(ms);
}

export function keepScreenOn(on) {
  if (native) native.keepScreenOn(!!on);
}

// ------------------------------------------------------------------ Teilen

export async function shareText(subject, text) {
  if (native) { native.shareText(subject, text); return 'shared'; }
  if (navigator.share) {
    try { await navigator.share({ title: subject, text }); return 'shared'; } catch { return 'cancelled'; }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}

// ------------------------------------------------------------------ Dateien

let pending = null; // { resolve, reject }

function settle(kind, value) {
  const p = pending;
  pending = null;
  if (!p) return;
  if (kind === 'error') p.reject(new Error(value));
  else p.resolve(value || null);
}

if (typeof window !== 'undefined') {
  window.mblFileSaved = (name) => settle('ok', name);
  window.mblFileOpened = (text) => settle('ok', text);
  window.mblFileError = (msg) => settle('error', msg);
}

/** Speichert eine Datei über den Android-Dateidialog. Ergebnis: Dateiname oder null (abgebrochen) */
export function saveFile(fileName, mime, content) {
  if (native) {
    if (pending) settle('ok', null);
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      native.saveFile(fileName, mime, content);
    });
  }
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return Promise.resolve(fileName);
}

/** Öffnet eine Datei. Ergebnis: Inhalt als Text oder null (abgebrochen) */
export function openFile() {
  if (native) {
    if (pending) settle('ok', null);
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      native.openFile();
    });
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,text/plain';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      resolve(f ? await f.text() : null);
    };
    input.click();
  });
}

// ------------------------------------------------------------------ Heimserver

export const canSync = !!(native && native.heimserverCall);

/** Legt eine Kopie des Stands ab, bevor er ersetzt wird. Rückgabe: '' bei Erfolg, sonst Fehlermeldung */
export function backupBefore(reason) { return native.backupBefore(reason) || ''; }

const waiting = new Map();
let calls = 0;
function ask(start) {
  window.mblHeimserver = (json) => {
    const a = JSON.parse(json);
    const done = waiting.get(a.id);
    waiting.delete(a.id);
    if (done) done(a);
  };
  return new Promise((resolve) => {
    const id = String(++calls);
    waiting.set(id, resolve);
    start(id);
  });
}

/** Ergebnis: { ca, fingerprint } oder { problem: 'name'|'netz' } */
export function heimserverCert(host) { return ask((id) => native.heimserverCert(id, host)); }

/** request: { host, port, ca, key, path, body }. Ergebnis: { status, body } oder { problem: 'name'|'netz'|'zertifikat' } */
export function heimserverCall(request) { return ask((id) => native.heimserverCall(id, JSON.stringify(request))); }

/** Zertifikat eines Hauptgeräts. Ergebnis: { ca, fingerprint } oder { problem } */
export function heimserverPresented(host, port) { return ask((id) => native.heimserverPresented(id, host, port)); }

/** Hauptgerät unter einer neuen Adresse im WLAN suchen, request: { port, ca }. Ergebnis: { host } oder { problem } */
export function heimserverSearch(request) { return ask((id) => native.heimserverSearch(id, JSON.stringify(request))); }

// ------------------------------------------------------------------ Dieses Gerät als Hauptgerät

export const canBeMain = !!(native && native.mainStart);

/** Rückgabe: '' bei Erfolg, sonst Fehlermeldung */
export function mainStart(key, port, background) { return native.mainStart(key, port, !!background) || ''; }
export function mainBackground(on) { return native.mainBackground(!!on) || ''; }
export function mainStop() { native.mainStop(); }
/** { host, port, fingerprint }, ohne WLAN fehlt host */
export function mainInfo() { return JSON.parse(native.mainInfo()); }
export function mainLoad() { return native.mainLoad() || ''; }
export function mainSave(json) { return native.mainSave(json) || ''; }

/** fn(path, body) liefert, auch verzögert, { status, data } für eine Anfrage eines anderen Geräts */
export function onMainRequest(fn) {
  window.mblHauptgeraet = async (json) => {
    const { id, path, body } = JSON.parse(json);
    let a;
    try { a = await fn(path, body ? JSON.parse(body) : null); } catch { a = { status: 400, data: { ok: false, error: 'Ungültige Anfrage.' } }; }
    native.mainAnswer(id, a.status, JSON.stringify(a.data));
  };
}

// ------------------------------------------------------------------ Update

export const canUpdate = !!(native && native.checkUpdate);

export function appVersionCode() { return canUpdate ? native.appVersionCode() : 0; }

/** Meldungen der Android-Seite: { state: 'info'|'laden'|'installieren'|'erlaubnis'|'fehler', … } */
export function onUpdate(fn) {
  window.mblUpdate = (json) => { try { fn(JSON.parse(json)); } catch { /* unlesbare Meldung */ } };
}

export function checkUpdate() { native.checkUpdate(); }

export function installUpdate(u) { native.installUpdate(u.versionCode, u.versionName, u.sha256); }
