// Dieses Gerät als Hauptgerät: Es verwaltet den gemeinsamen Stand und beantwortet die anderen Android-Geräte im WLAN.
// Dieselbe Schnittstelle und dieselben Regeln wie beim Heimserver am PC (heimserver/heimserver.mjs). Der gemeinsame Stand
// liegt in einer eigenen Datei neben lager.json; auch das Hauptgerät selbst gleicht sein Lager damit ab, wie jedes andere.
import { emptyStore, mergeChanges, storeState, SYNC_TABLES } from '../../../heimserver/syncCore.mjs';

const answer = (status, data) => ({ status, data });
const copy = (x) => JSON.parse(JSON.stringify(x));

/** Eine Anfrage beantworten: { status, data, store }. `store` fehlt, wenn sich nichts geändert hat. */
export function respond(store, path, body, now = new Date().toISOString()) {
  if (path === '/api/status') {
    const counts = Object.fromEntries(SYNC_TABLES.map((t) => [t, Object.keys(store.tables[t]).length]));
    return answer(200, { ok: true, serverVersion: 'android', inventoryId: store.inventoryId, counts, updatedAt: store.updatedAt });
  }
  if (path !== '/api/sync') return answer(404, { ok: false, error: 'Unbekannte Adresse.' });
  const { deviceId, deviceName, inventoryId, localHasData, replaceLocal, changes, epoch } = body || {};
  if (typeof deviceId !== 'string' || !deviceId || !Array.isArray(changes)) return answer(400, { ok: false, error: 'Ungültige Anfrage.' });
  const filled = SYNC_TABLES.some((t) => Object.keys(store.tables[t]).length);
  if (filled && inventoryId && inventoryId !== store.inventoryId && localHasData && !replaceLocal) {
    return answer(409, { ok: false, conflict: 'inventory', error: 'Auf diesem Gerät ist ein anderes Lager gespeichert als auf dem Hauptgerät.' });
  }
  if (epoch && epoch !== store.epoch && localHasData && !replaceLocal) return answer(409, { ok: false, conflict: 'epoch', epoch: store.epoch });
  const next = copy(store);
  const { applied, rejected } = replaceLocal ? { applied: 0, rejected: [] } : mergeChanges(next, changes);
  next.devices[deviceId] = { name: String(deviceName || 'Unbekanntes Gerät').slice(0, 80), lastSync: now };
  if (applied) next.updatedAt = now;
  return {
    ...answer(200, { ok: true, inventoryId: next.inventoryId, epoch: next.epoch, serverTime: now, applied, rejected, state: storeState(next) }),
    store: next, applied,
  };
}

/** Neuer gemeinsamer Stand. Die neue Kennung (epoch) lässt jedes Gerät einmal alles senden, was es hat. */
export function newStore(inventoryId) { return { ...emptyStore(), inventoryId }; }

/** Gespeicherten Stand lesen. Fehlt er oder ist er unlesbar, füllen ihn die Geräte beim nächsten Abgleich neu. */
export function readStore(text, inventoryId) {
  try {
    const s = JSON.parse(text);
    if (s.epoch && s.inventoryId && SYNC_TABLES.every((t) => s.tables[t])) return { devices: {}, deleted: { items: {}, locations: {} }, ...s };
  } catch { /* neu beginnen */ }
  return newStore(inventoryId);
}

// ------------------------------------------------------------------ Verbindungscode

const CODE = 'MBLAGER1';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Sync-Schlüssel wie beim Heimserver, 80 Bit */
export function newKey(random = crypto.getRandomValues(new Uint8Array(16))) {
  return [...random].map((n) => ALPHABET[n % 32]).join('').match(/.{4}/g).join('-');
}

export const isConnectCode = (text) => String(text).startsWith(`${CODE}*`);
export const connectCode = ({ host, port, key, fingerprint }) => [CODE, host, port, key, fingerprint.replaceAll(' ', '')].join('*');

export function parseConnectCode(text) {
  const m = String(text || '').trim().match(/^MBLAGER1\*(\d{1,3}(?:\.\d{1,3}){3})\*(\d{4,5})\*([A-Z0-9-]{12,40})\*([0-9A-F]{64})$/);
  return m && { host: m[1], port: Number(m[2]), key: m[3], fingerprint: m[4].match(/../g).join(' ') };
}
