// Abgleich mit dem eigenen Heimserver. Die Verbindung selbst baut die Android-Seite auf (Heimserver.java).
import { applySynced, getDb, getStatus, subscribe } from './store.js';
import { uid } from './domain.js';
import { applyState, buildChanges, describeRejected, hasData } from './syncmap.js';
import { backupBefore, heimserverCall, heimserverCert } from './platform.js';

const CONFIG = 'mb-lager-heimserver'; // { host, port, ca, key, person, deviceId }
const LAST = 'mb-lager-heimserver-zuletzt'; // { at, ok, text, okAt }
const CONFLICTS = 'mb-lager-heimserver-verworfen';
const AFTER_CHANGE_MS = 2000;
const INTERVAL_MS = 2 * 60 * 1000;

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

let config = read(CONFIG, null);
let state = { running: false, last: read(LAST, null), conflicts: read(CONFLICTS, []), otherInventory: false };
let applying = false;
let paused = false;
let timer = 0;
let lastState = '';
const listeners = new Set();

export const getSync = () => ({ ...state, config });
export function subscribeSync(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function set(change) {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
}
function finish(ok, text) {
  const at = new Date().toISOString();
  const last = { at, ok, text, okAt: ok ? at : state.last && state.last.okAt };
  write(LAST, last);
  set({ running: false, last });
  return ok;
}

/** Noch nicht abgeglichene Änderungen, eine Umlagerung zählt als eine. */
export function pendingCount(db) {
  return new Set(buildChanges(db).map((c) => `${c.t}:${(c.rec && c.rec.transferId) || c.id}`)).size;
}

/** „mein-pc“, „192.168.2.5“ oder die ganze App-Adresse „https://mein-pc.local:8443/“ */
export function parseAddress(text) {
  const m = String(text || '').trim().toLowerCase().match(/^(?:https?:\/\/)?([a-z0-9äöüß.-]+)(?::(\d{1,5}))?(?:\/.*)?$/);
  if (!m) return null;
  const host = /[.]/.test(m[1]) || m[1] === 'localhost' ? m[1] : `${m[1]}.local`;
  return { host, port: Number(m[2]) && m[2] !== '8080' ? Number(m[2]) : 8443 };
}

const PROBLEM = {
  name: 'Der PC wurde unter diesem Namen nicht gefunden. Ist er eingeschaltet und das Gerät im selben WLAN? Sonst hilft die IP-Adresse des PCs.',
  netz: 'Heimserver nicht erreichbar. Ist der PC eingeschaltet und das Gerät im selben WLAN?',
  zertifikat: 'Das Zertifikat des Heimservers hat sich geändert. Bitte trennen, neu verbinden und den Fingerabdruck am PC prüfen.',
};
const problemText = (a) => {
  if (a.problem) return PROBLEM[a.problem] || PROBLEM.netz;
  if (a.status === 401) return 'Der Sync-Schlüssel ist falsch. Am PC zeigt ihn der Befehl: mb-logistics-heimserver --info';
  return (a.data && a.data.error) || `Unerwartete Antwort des Heimservers (${a.status}).`;
};

async function call(cfg, path, body) {
  const a = await heimserverCall({ host: cfg.host, port: cfg.port, ca: cfg.ca, key: cfg.key, path, body: body ? JSON.stringify(body) : '' });
  if (a.problem) return a;
  try { return { status: a.status, data: JSON.parse(a.body) }; } catch { return { status: a.status, data: null }; }
}

// ------------------------------------------------------------------ Verbinden

/** Schritt 1: Zertifikat holen. Den Fingerabdruck vergleicht der Nutzer mit der Anzeige am PC. */
export async function fetchCertificate(address) {
  const target = parseAddress(address);
  if (!target) throw new Error('Bitte die Adresse des PCs eingeben, z. B. mein-pc.local oder 192.168.2.5.');
  const a = await heimserverCert(target.host);
  if (a.problem) throw new Error(problemText(a));
  return { ...target, ca: a.ca, fingerprint: a.fingerprint };
}

/** Schritt 2: Schlüssel prüfen und feststellen, was auf beiden Seiten liegt: 'leer', 'gleich' oder 'anderes' (Lager). */
export async function checkServer(cfg) {
  const a = await call(cfg, '/api/status');
  if (a.status !== 200 || !a.data || !a.data.ok) throw new Error(problemText(a));
  const { counts, inventoryId } = a.data;
  const serverHasData = counts.items + counts.locations + counts.movements > 0;
  const db = getDb();
  const own = db.sync && db.sync.inventoryId;
  if (!serverHasData) return { mode: 'leer', inventoryId, counts };
  if (own && own === inventoryId) return { mode: 'gleich', inventoryId, counts };
  return { mode: hasData(db) ? 'anderes' : 'uebernehmen', inventoryId, counts };
}

/** Schritt 3: Verbindung merken und zum ersten Mal abgleichen. replace: Stand des Heimservers ersetzt den hiesigen. */
export async function connect(cfg, { replace = false, inventoryId = '' } = {}) {
  const before = config;
  config = { deviceId: uid(), ...before, ...cfg };
  if (!(await run({ replace, inventoryId }))) {
    const text = state.last.text;
    config = before;
    set({ last: null });
    localStorage.removeItem(LAST);
    throw new Error(text);
  }
  write(CONFIG, config);
  set({ otherInventory: false });
}

/** Lager und Kenntnis des letzten Abgleichs bleiben: Ein späteres Verbinden macht dort weiter. */
export function disconnect() {
  localStorage.removeItem(CONFIG);
  localStorage.removeItem(LAST);
  config = null;
  lastState = '';
  clearTimeout(timer);
  set({ last: null, otherInventory: false });
}

export function clearConflicts() {
  write(CONFLICTS, []);
  set({ conflicts: [] });
}

// ------------------------------------------------------------------ Abgleich

/** Einmal abgleichen. Rückgabe: true bei Erfolg. */
export async function run({ replace = false, all = false, inventoryId = '' } = {}) {
  if (!config || state.running || getStatus().recovery) return false;
  clearTimeout(timer);
  set({ running: true });
  try {
    if (replace) {
      const problem = hasData(getDb()) ? backupBefore('heimserver') : '';
      if (problem) return finish(false, `${problem} Es wurde nichts ersetzt.`);
    }
    const sent = getDb();
    const changes = replace ? [] : buildChanges(sent, { person: config.person, all });
    const a = await call(config, '/api/sync', {
      deviceId: config.deviceId, deviceName: `${config.person || 'MB Lager'} (Android)`,
      inventoryId: (sent.sync && sent.sync.inventoryId) || inventoryId || `android-${config.deviceId}`,
      localHasData: !!sent.sync || hasData(sent), replaceLocal: replace, epoch: all ? '' : (sent.sync && sent.sync.epoch) || '', changes,
    });
    if (!config) return finish(false, 'Getrennt.');
    if (a.status === 409 && a.data && a.data.conflict === 'epoch' && !all) {
      state = { ...state, running: false };
      return await run({ all: true });
    }
    if (a.status === 409 && a.data && a.data.conflict === 'inventory') {
      set({ otherInventory: true });
      return finish(false, 'Auf dem Heimserver liegt ein anderes Lager als auf diesem Gerät.');
    }
    if (a.status !== 200 || !a.data || !a.data.ok || !a.data.state) return finish(false, problemText(a));
    const stateText = JSON.stringify(a.data.state);
    if (changes.length || replace || stateText !== lastState || getDb() !== sent) {
      applying = true;
      const problem = applySynced(applyState(getDb(), sent, a.data, { replace }));
      applying = false;
      if (problem) return finish(false, `Der Stand des Heimservers passt nicht zu dieser App-Version, es wurde nichts geändert. ${problem}`);
      lastState = stateText;
    }
    if (a.data.rejected && a.data.rejected.length) {
      const fresh = describeRejected(a.data.rejected, changes, a.data.state);
      const keys = new Set(fresh.map((c) => c.key));
      const conflicts = [...fresh, ...state.conflicts.filter((c) => !keys.has(c.key))].slice(0, 40);
      write(CONFLICTS, conflicts);
      set({ conflicts });
    }
    set({ otherInventory: false });
    if (getDb() !== sent && pendingCount(getDb())) later();
    return finish(true, '');
  } catch (e) {
    applying = false;
    return finish(false, `Abgleich fehlgeschlagen: ${e.message}`);
  }
}

/** Bald abgleichen, aber nicht mitten in einer Eingabe. */
function later(ms = AFTER_CHANGE_MS) {
  if (!config) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (paused) return;
    if (state.running || document.querySelector('.dialog')) later();
    else run();
  }, ms);
}

/** Beim Start der Oberfläche: abgleichen, danach nach jeder Änderung und alle zwei Minuten, solange die App offen ist. */
export function startSync() {
  subscribe(() => { if (!applying) later(); });
  setInterval(() => { if (!paused) later(0); }, INTERVAL_MS);
  later(300);
}
export function pauseSync() { paused = true; }
export function resumeSync() { paused = false; later(300); }
