// Abgleich mit dem eigenen Heimserver oder mit einem Android-Gerät als Hauptgerät.
// Die Verbindung selbst baut die Android-Seite auf (Heimserver.java, Hauptgeraet.java).
import { applySynced, getDb, getStatus, subscribe } from './store.js';
import { uid } from './domain.js';
import { applyState, buildChanges, describeRejected, hasData } from './syncmap.js';
import { newKey, newStore, parseConnectCode, readStore, respond } from './hauptgeraet.js';
import { combine, compare } from './zusammenfuehren.js';
import {
  backupBefore, heimserverCall, heimserverCert, heimserverPresented, heimserverSearch,
  mainBackground, mainInfo, mainLoad, mainSave, mainStart, mainStop, onMainRequest,
} from './platform.js';

// { art, host, port, ca, key, person, deviceId }
// art: ohne Angabe = Heimserver am PC, 'geraet' = anderes Android-Gerät ist Hauptgerät, 'haupt' = dieses Gerät ist es
const CONFIG = 'mb-lager-heimserver';
const LAST = 'mb-lager-heimserver-zuletzt'; // { at, ok, text, okAt }
const CONFLICTS = 'mb-lager-heimserver-verworfen';
const AFTER_CHANGE_MS = 2000;
const INTERVAL_MS = 2 * 60 * 1000;
const SEARCH_MS = 10 * 60 * 1000;
const IDLE_SAVE_MS = 10 * 60 * 1000;

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

let config = read(CONFIG, null);
let state = { running: false, last: read(LAST, null), conflicts: read(CONFLICTS, []), otherInventory: false };
let shared = null; // gemeinsamer Stand, nur auf dem Hauptgerät
let sharedSavedAt = 0;
let mainProblem = '';
let searchedAt = 0;
let applying = false;
let paused = false;
let timer = 0;
let lastState = { text: '', sync: null }; // zuletzt übernommener Stand
let session = 0; // ändert sich mit der Verbindung: Eine Antwort auf eine frühere wird verworfen
let denied = false; // Schlüssel abgelehnt: nicht von selbst weiter versuchen, sonst sperrt die Gegenstelle dieses Gerät
const listeners = new Set();

export const getSync = () => ({ ...state, config });
export const isMain = () => !!config && config.art === 'haupt';
/** Gegenstelle in Texten: „Heimserver“ oder „Hauptgerät“ */
export const peer = (cfg = config) => (cfg && cfg.art ? { der: 'das Hauptgerät', des: 'des Hauptgeräts', dem: 'dem Hauptgerät' } : { der: 'der Heimserver', des: 'des Heimservers', dem: 'dem Heimserver' });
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
const PROBLEM_GERAET = {
  netz: 'Hauptgerät nicht erreichbar. Sind beide Geräte im selben WLAN und ist MB Logistics dort geöffnet?',
  zertifikat: 'Unter dieser Adresse antwortet ein anderes Gerät. Bitte den QR-Code am Hauptgerät neu scannen.',
};
const problemText = (a, cfg) => {
  if (cfg && cfg.art) {
    if (a.problem) return PROBLEM_GERAET[a.problem] || PROBLEM_GERAET.netz;
    if (a.status === 401) return 'Der Zugang wurde am Hauptgerät erneuert. Bitte dort den neuen QR-Code scannen.';
  }
  if (a.problem) return PROBLEM[a.problem] || PROBLEM.netz;
  if (a.status === 401) return 'Der Sync-Schlüssel ist falsch. Am PC zeigt ihn der Befehl: mb-logistics-heimserver --info';
  return (a.data && a.data.error) || `Unerwartete Antwort (${a.status}).`;
};

async function call(cfg, path, body) {
  if (cfg.art === 'haupt') return answerShared(path, body);
  const send = () => heimserverCall({ host: cfg.host, port: cfg.port, ca: cfg.ca, key: cfg.key, path, body: body ? JSON.stringify(body) : '' });
  let a = await send();
  if (a.problem && cfg.art === 'geraet' && Date.now() - searchedAt > SEARCH_MS) {
    // Der Router vergibt Adressen neu. Das Hauptgerät wird an seinem Zertifikat wiedererkannt.
    searchedAt = Date.now();
    const found = await heimserverSearch({ port: cfg.port, ca: cfg.ca });
    if (found.host && found.host !== cfg.host) {
      cfg.host = found.host;
      const saved = read(CONFIG, null);
      if (saved && saved.ca === cfg.ca) write(CONFIG, { ...saved, host: found.host });
      a = await send();
    }
  }
  if (a.problem) return a;
  try { return { status: a.status, data: JSON.parse(a.body) }; } catch { return { status: a.status, data: null }; }
}

// ------------------------------------------------------------------ Verbinden

/** Schritt 1: Zertifikat holen. Den Fingerabdruck vergleicht der Nutzer mit der Anzeige am PC. */
export async function fetchCertificate(address) {
  const target = parseAddress(address);
  if (!target) throw new Error('Bitte die Adresse des PCs eingeben, z. B. mein-pc.local oder 192.168.2.5.');
  const a = await heimserverCert(target.host);
  if (!a.problem) return { ...target, ca: a.ca, fingerprint: a.fingerprint };
  // Kein Heimserver am PC: vielleicht ein Hauptgerät, dessen Angaben ohne Kamera eingetippt wurden
  const b = a.problem === 'netz' ? await heimserverPresented(target.host, target.port) : a;
  if (b.problem) throw new Error(problemText(a));
  return { ...target, art: 'geraet', ca: b.ca, fingerprint: b.fingerprint };
}

/** Schritt 1 mit QR-Code: Das Gerät muss sich mit dem Zertifikat melden, dessen Fingerabdruck im Code steht. */
export async function readCode(text) {
  const code = parseConnectCode(text);
  if (!code) throw new Error('Das ist kein Verbindungscode. Er steht am Hauptgerät unter „Verwaltung“.');
  const a = await heimserverPresented(code.host, code.port);
  if (a.problem) throw new Error(problemText(a, { art: 'geraet' }));
  if (a.fingerprint !== code.fingerprint) throw new Error('Unter dieser Adresse antwortet ein anderes Gerät als das Hauptgerät. Es wurde nichts verbunden.');
  return { art: 'geraet', host: code.host, port: code.port, ca: a.ca, key: code.key };
}

/** Schritt 2: Schlüssel prüfen und feststellen, was auf beiden Seiten liegt: 'leer', 'gleich' oder 'anderes' (Lager). */
export async function checkServer(cfg) {
  const a = await call(cfg, '/api/status');
  if (a.status !== 200 || !a.data || !a.data.ok) throw new Error(problemText(a, cfg));
  const { counts, inventoryId } = a.data;
  const serverHasData = counts.items + counts.locations + counts.movements > 0;
  const db = getDb();
  const own = db.sync && db.sync.inventoryId;
  if (!serverHasData) return { mode: 'leer', inventoryId, counts };
  if (own && own === inventoryId) return { mode: 'gleich', inventoryId, counts };
  return { mode: hasData(db) ? 'anderes' : 'uebernehmen', inventoryId, counts };
}

/** Noch laufenden Abgleich mit der bisherigen Gegenstelle aufgeben. Was er schon gesendet hat, geht später noch einmal mit und zählt nur einmal. */
function newSession() {
  session++;
  denied = false;
  clearTimeout(timer);
  set({ running: false });
}

/** Neue Verbindung, gleiches Gerät: Die Kennung bleibt, alles andere kommt aus cfg. */
const joined = (before, cfg) => ({ deviceId: before ? before.deviceId : uid(), ...cfg });

/** Gemeinsamen Stand lesen, ohne etwas zu senden. */
async function fetchShared(cfg, deviceId) {
  const a = await call(cfg, '/api/sync', { deviceId, deviceName: `${cfg.person || 'MB Logistics'} (Android)`, localHasData: true, replaceLocal: true, changes: [] });
  if (a.status !== 200 || !a.data || !a.data.ok || !a.data.state) throw new Error(problemText(a, cfg));
  return a.data;
}

/** Vorschau für das Zusammenführen. Danach mit connect(cfg, { merge: Kennungen, die getrennt bleiben }) verbinden. */
export async function previewMerge(cfg) {
  cfg.deviceId = cfg.deviceId || uid();
  return compare(getDb(), await fetchShared(cfg, cfg.deviceId));
}

/** Schritt 3: Verbindung merken und zum ersten Mal abgleichen. replace: Stand des Heimservers ersetzt den hiesigen. */
export async function connect(cfg, { replace = false, inventoryId = '', merge = null } = {}) {
  const before = config;
  const next = joined(before, cfg);
  if (merge) {
    // Erst sichern, dann hier zusammenführen; gesendet wird danach wie bei jedem Abgleich nur das Neue.
    const answer = await fetchShared(next, next.deviceId);
    newSession();
    const problem = backupBefore('zusammenfuehren') || applyQuietly(combine(getDb(), answer, merge));
    if (problem) throw new Error(`${problem} Es wurde nichts zusammengeführt.`);
    config = next;
    write(CONFIG, config);
    set({ otherInventory: false, last: null });
    await run();
    return;
  }
  newSession();
  config = next;
  if (!(await run({ replace, inventoryId }))) {
    const text = (state.last && state.last.text) || 'Bitte noch einmal versuchen.';
    config = before;
    set({ last: null });
    localStorage.removeItem(LAST);
    throw new Error(text);
  }
  write(CONFIG, config);
  set({ otherInventory: false });
}

/** Lager und Kenntnis des letzten Abgleichs bleiben: Ein späteres Verbinden macht dort weiter. */
export async function disconnect() {
  newSession();
  if (isMain()) {
    await run(); // zuletzt Empfangenes von anderen Geräten noch in das eigene Lager übernehmen
    mainStop();
    shared = null;
    mainProblem = '';
  }
  localStorage.removeItem(CONFIG);
  localStorage.removeItem(LAST);
  config = null;
  clearTimeout(timer);
  set({ last: null, otherInventory: false });
}

// ------------------------------------------------------------------ Dieses Gerät als Hauptgerät

/** Anfrage an den gemeinsamen Stand, vom eigenen Lager oder von einem anderen Gerät. */
function answerShared(path, body) {
  const a = respond(shared, path, body);
  if (!a.store) return a;
  if (a.applied || !shared.devices[body.deviceId] || Date.now() - sharedSavedAt > IDLE_SAVE_MS) {
    const problem = mainSave(JSON.stringify(a.store));
    if (problem) return { status: 500, data: { ok: false, error: problem } };
    sharedSavedAt = Date.now();
  }
  shared = a.store;
  return a;
}

function serve() {
  onMainRequest(async (path, body) => {
    // Eigene Buchungen der letzten Sekunden zuerst, damit das andere Gerät sie gleich mitbekommt
    if (isMain() && !busy() && pendingCount(getDb())) await run();
    if (!isMain() || !shared) return { status: 503, data: { ok: false, error: 'Dieses Gerät ist nicht mehr das Hauptgerät.' } };
    const a = answerShared(path, body);
    if (a.applied) later(300);
    set({});
    return a;
  });
  const problem = mainStart(config.key, config.port, config.background);
  const { port } = mainInfo();
  mainProblem = problem;
  if (port && port !== config.port) { config = { ...config, port }; write(CONFIG, config); }
  return port ? '' : problem;
}

/** Dieses Gerät wird Hauptgerät, auch als Ersatz für ein defektes: Alles, was es kennt, ist der neue gemeinsame Stand. */
export async function becomeMain(person) {
  const before = config;
  const db = getDb();
  newSession();
  config = { ...joined(before, { art: 'haupt', person, key: newKey(), port: 8443, background: false }) };
  shared = newStore((db.sync && db.sync.inventoryId) || `android-${config.deviceId}`);
  const problem = mainSave(JSON.stringify(shared)) || serve();
  if (problem || !(await run())) {
    const text = problem || (state.last && state.last.text) || 'Bitte noch einmal versuchen.';
    mainStop();
    shared = null;
    config = before;
    set({ last: read(LAST, null) });
    throw new Error(text);
  }
  write(CONFIG, config);
  set({ otherInventory: false });
}

/** Stand für die Anzeige: Adresse und Zertifikat, dazu die anderen Geräte, zuletzt gesehene zuerst */
export function mainStatus() {
  const devices = Object.entries(shared ? shared.devices : {}).filter(([id]) => id !== config.deviceId).map(([id, d]) => ({ id, ...d }));
  return { ...mainInfo(), key: config.key, problem: mainProblem, devices: devices.sort((a, b) => (a.lastSync < b.lastSync ? 1 : -1)) };
}

export function setBackground(on) {
  mainProblem = mainBackground(on);
  config = { ...config, background: on && !mainProblem };
  write(CONFIG, config);
  set({});
}

/** Neuer Schlüssel: Alle anderen Geräte müssen den QR-Code neu scannen, ein verlorenes bleibt draußen. */
export function renewAccess() {
  config = { ...config, key: newKey() };
  write(CONFIG, config);
  shared = { ...shared, devices: { [config.deviceId]: shared.devices[config.deviceId] } };
  mainSave(JSON.stringify(shared));
  serve();
  set({});
}

export function clearConflicts() {
  write(CONFLICTS, []);
  set({ conflicts: [] });
}

// ------------------------------------------------------------------ Abgleich

/** Einmal abgleichen. Rückgabe: true bei Erfolg. */
export async function run({ replace = false, all = false, inventoryId = '', manual = false } = {}) {
  if (!config || state.running || getStatus().recovery) return false;
  if (manual) searchedAt = 0;
  clearTimeout(timer);
  set({ running: true });
  const mine = session;
  try {
    if (replace) {
      const problem = backupBefore('verbinden');
      if (problem) return finish(false, `${problem} Es wurde nichts ersetzt.`);
    }
    const sent = getDb();
    const changes = replace ? [] : buildChanges(sent, { person: config.person, all });
    const a = await call(config, '/api/sync', {
      deviceId: config.deviceId, deviceName: `${config.person || 'MB Logistics'} (Android)`,
      inventoryId: (sent.sync && sent.sync.inventoryId) || inventoryId || `android-${config.deviceId}`,
      localHasData: !!sent.sync || hasData(sent), replaceLocal: replace, epoch: all ? '' : (sent.sync && sent.sync.epoch) || '', changes,
    });
    if (mine !== session) return false;
    denied = a.status === 401;
    if (a.status === 409 && a.data && a.data.conflict === 'epoch' && !all) {
      state = { ...state, running: false };
      return await run({ all: true });
    }
    if (a.status === 409 && a.data && a.data.conflict === 'inventory') {
      set({ otherInventory: true });
      return finish(false, `Auf ${peer().dem} liegt ein anderes Lager als auf diesem Gerät.`);
    }
    if (a.status !== 200 || !a.data || !a.data.ok || !a.data.state) return finish(false, problemText(a, config));
    const stateText = JSON.stringify(a.data.state);
    if (changes.length || replace || stateText !== lastState.text || getDb().sync !== lastState.sync || getDb() !== sent) {
      const problem = applyQuietly(applyState(getDb(), sent, a.data, { replace }));
      if (problem) return finish(false, `Der Stand ${peer().des} passt nicht zu dieser App-Version, es wurde nichts geändert. ${problem}`);
      lastState = { text: stateText, sync: getDb().sync };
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
    if (mine !== session) return false;
    return finish(false, `Abgleich fehlgeschlagen: ${e.message}`);
  }
}

/** Abgeglichenen Stand speichern, ohne dass die Änderung gleich den nächsten Abgleich auslöst. */
function applyQuietly(db) {
  applying = true;
  try { return applySynced(db); } finally { applying = false; }
}

const busy = () => state.running || !!document.querySelector('.dialog');

/** Bald abgleichen, aber nicht mitten in einer Eingabe. */
function later(ms = AFTER_CHANGE_MS) {
  if (!config || denied) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (paused) return;
    if (busy()) later();
    else run();
  }, ms);
}

/** Beim Start der Oberfläche: abgleichen, danach nach jeder Änderung und alle zwei Minuten, solange die App offen ist. */
export function startSync() {
  if (isMain()) {
    const { sync } = getDb();
    shared = readStore(mainLoad(), (sync && sync.inventoryId) || `android-${config.deviceId}`);
    serve();
  }
  subscribe(() => { if (!applying) later(); });
  setInterval(() => { if (!paused) later(0); }, INTERVAL_MS);
  later(300);
}
export function pauseSync() { paused = true; }
export function resumeSync() { paused = false; later(300); }
