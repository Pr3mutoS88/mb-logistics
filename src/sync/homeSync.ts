import { db, type InventoryCheck, type Item, type Location, type Movement } from "../db";
import {
  SYNC_TABLES,
  IMMUTABLE_TABLES,
  categoryId,
  recordHash,
  type SyncChange,
  type SyncRecord,
  type SyncRejection,
  type SyncState,
  type SyncTable,
} from "../../heimserver/syncCore.mjs";
import type { LocalData } from "../domain/backupMerge";
import { combineInventories } from "../domain/combineInventories";
import { mergeCategories } from "../state/categories";
import { parseShoppingList } from "../state/shoppingList";
import { readText, writeText } from "../state/storage";
import { EIGENSTAENDIG } from "../variante";

// ---------- Einstellungen je Gerät ----------

const SERVER_KEY = "mb-logistics-sync-server";
const SECRET_KEY = "mb-logistics-sync-key";
const DEVICE_KEY = "mb-logistics-device-id";
const LAST_KEY = "mb-logistics-last-sync";
const LAST_OK_KEY = "mb-logistics-last-ok-sync";
const EPOCH_KEY = "mb-logistics-server-epoch";
const CONFLICTS_KEY = "mb-logistics-sync-conflicts";

/** Eine beim Abgleich nicht übernommene Änderung – verständlich aufbereitet für die Anzeige. */
export type SyncConflict = {
  at: string;
  table: string;
  id: string;
  what: string;
  reason: string;
  /** Was jetzt gilt (Stand des Heimservers), z. B. „geändert am … von Max“. */
  now: string;
};

export function loadConflicts(): SyncConflict[] {
  try {
    const parsed = JSON.parse(readText(CONFLICTS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
export function clearConflicts() {
  writeText(CONFLICTS_KEY, "[]");
}

const TABLE_LABEL: Record<string, string> = {
  items: "Artikel",
  locations: "Lagerplatz",
  categories: "Kategorie",
  movements: "Buchung",
  inventoryChecks: "Inventur",
  shoppingList: "Kaufliste",
  receiptAliases: "Belegzuordnung",
};

export function describeConflicts(
  rejected: SyncRejection[],
  state: SyncState,
  local: LocalState,
  other: { on: string; of: string } = { on: "auf dem Heimserver", of: "des Heimservers" },
): SyncConflict[] {
  const at = new Date().toISOString();
  const itemName = (id: string) =>
    String((state.items || []).find((r) => r.id === id)?.name || local.items.get(id)?.name || "unbekannter Artikel");
  return rejected.map((r) => {
    const table = String(r.t || "");
    const theirs = (state[table as SyncTable] || []).find((x) => x.id === r.id);
    const mine = local[table as SyncTable]?.get(r.id);
    const rec = (theirs || mine || {}) as Record<string, unknown>;
    const name =
      table === "items"
        ? String(rec.name || "")
        : table === "locations"
          ? `${rec.code || ""} ${rec.name || ""}`.trim()
          : table === "movements" || table === "shoppingList"
            ? itemName(String(rec.itemId || ""))
            : String(rec.name || r.id);
    const changed = theirs?.updatedAt
      ? `Es gilt der Stand vom ${new Date(String(theirs.updatedAt)).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}${theirs.updatedBy ? ` von ${theirs.updatedBy}` : ""}.`
      : r.invalid
        ? `Die Änderung wurde verworfen; ${other.on} gilt der bisherige Stand.`
        : `Es gilt der Stand ${other.of}.`;
    const mineRec = (mine || {}) as Record<string, unknown>;
    const mineName =
      table === "items" ? String(mineRec.name || "") : table === "locations" ? `${mineRec.code || ""} ${mineRec.name || ""}`.trim() : "";
    const yours = mineName && mineName !== name ? ` Deine Fassung: „${mineName}“.` : "";
    return { at, table, id: r.id, what: `${TABLE_LABEL[table] || table}: ${name || r.id}`, reason: r.reason, now: changed + yours };
  });
}

export function saveConflicts(entries: SyncConflict[]) {
  if (!entries.length) return;
  writeText(CONFLICTS_KEY, JSON.stringify([...entries, ...loadConflicts()].slice(0, 40)));
}

export type SyncSettings = { server: string; key: string };
export type LastSync = { at: string; ok: boolean; message: string };

/** Läuft in der installierten Desktop-App (Tauri) statt im Browser. */
export const isDesktopApp = () =>
  typeof window !== "undefined" &&
  ("__TAURI_INTERNALS__" in window ||
    location.protocol === "tauri:" ||
    location.hostname === "tauri.localhost");

/** Vorschlag für die Serveradresse: Desktop-App → Heimserver auf demselben PC; vom Heimserver geladen → dieselbe Adresse. */
export function defaultServerAddress(): string {
  if (isDesktopApp()) return "http://127.0.0.1:8080";
  if (typeof location !== "undefined" && location.protocol === "https:" && location.port === "8443")
    return location.origin;
  return "";
}

export function loadSyncSettings(): SyncSettings {
  return { server: readText(SERVER_KEY) || defaultServerAddress(), key: readText(SECRET_KEY) };
}
export function saveSyncSettings(settings: SyncSettings) {
  writeText(SERVER_KEY, settings.server.trim());
  writeText(SECRET_KEY, settings.key.trim().toUpperCase());
}
export function loadLastSync(): LastSync | null {
  try {
    const parsed = JSON.parse(readText(LAST_KEY) || "null");
    return parsed && typeof parsed.at === "string" ? parsed : null;
  } catch {
    return null;
  }
}
function saveLastSync(value: LastSync) {
  writeText(LAST_KEY, JSON.stringify(value));
  if (value.ok) writeText(LAST_OK_KEY, value.at);
}
/**
 * Dieses Gerät gleicht mit einem Heimserver ab (mindestens einmal erfolgreich), auch wenn er gerade aus ist.
 * Ab dann ist der Abgleich per QR-Code auf diesem Gerät gesperrt: Es darf nur einen Weg geben, der die Bestände ändert.
 */
export const usesHomeServer = (settings = loadSyncSettings(), lastOk = loadLastOkSync()) => Boolean(settings.key && lastOk);
/** Dieselbe Sperre in der Datenbank, gesetzt in derselben Transaktion wie der Stand des Heimservers. */
export const HOME_SERVER_META = "homeServer";

/** Zeitpunkt des letzten erfolgreichen Abgleichs (oder ""). */
export function loadLastOkSync(): string {
  return readText(LAST_OK_KEY);
}
export function deviceId(): string {
  let id = readText(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    writeText(DEVICE_KEY, id);
  }
  return id;
}

export function normalizeServer(address: string): string {
  let value = address.trim().replace(/\/+$/, "");
  if (value && !/^https?:\/\//i.test(value)) value = `https://${value}`;
  return value;
}

// ---------- Lokalen Stand lesen ----------

export type LocalState = Record<SyncTable, Map<string, SyncRecord>>;

function parseJsonArray(value: unknown): unknown[] {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function readLocal(): Promise<LocalState> {
  const [items, locations, movements, categoriesEntry, checksEntry, shoppingEntry, aliasEntry] = await Promise.all([
    db.items.toArray(),
    db.locations.toArray(),
    db.movements.toArray(),
    db.meta.get("categories"),
    db.meta.get("inventoryChecks"),
    db.meta.get("shoppingList"),
    db.meta.get("receiptAliases"),
  ]);
  const categoryNames = mergeCategories(
    parseJsonArray(categoriesEntry?.value),
    items.map((i) => i.category),
  );
  const checks = parseJsonArray(checksEntry?.value) as InventoryCheck[];
  const toMap = (rows: SyncRecord[]) => new Map(rows.map((r) => [r.id, r]));
  return {
    items: toMap(items as unknown as SyncRecord[]),
    locations: toMap(locations as unknown as SyncRecord[]),
    movements: toMap(movements as unknown as SyncRecord[]),
    categories: toMap(categoryNames.map((name) => ({ id: categoryId(name), name }))),
    inventoryChecks: toMap(checks.filter((c) => c && typeof c.id === "string") as unknown as SyncRecord[]),
    shoppingList: toMap(parseShoppingList(shoppingEntry?.value) as unknown as SyncRecord[]),
    receiptAliases: toMap(parseJsonArray(aliasEntry?.value).filter((r): r is SyncRecord => Boolean(r && typeof (r as SyncRecord).id === "string"))),
  };
}

export const stateKey = (t: SyncTable, id: string) => `${t}:${id}`;

async function hasLocalData() {
  const counts = await Promise.all([db.items.count(), db.locations.count(), db.movements.count()]);
  return counts.some((n) => n > 0);
}

/** Änderungen gegenüber dem zuletzt synchronisierten Stand bestimmen. */
export function computeChanges(local: LocalState, synced: Map<string, string>): SyncChange[] {
  const changes: SyncChange[] = [];
  for (const t of SYNC_TABLES) {
    for (const [id, rec] of local[t]) {
      const base = synced.get(stateKey(t, id)) ?? null;
      if (base !== recordHash(rec)) changes.push({ t, id, op: "put", rec, base });
    }
    if (IMMUTABLE_TABLES.has(t)) continue;
    for (const [key, base] of synced) {
      if (!key.startsWith(`${t}:`)) continue;
      const id = key.slice(t.length + 1);
      if (!local[t].has(id)) changes.push({ t, id, op: "del", base });
    }
  }
  return changes;
}

/**
 * Anzahl der Änderungen, die noch nicht beim Heimserver sind. Buchungen und Inventuren werden nie geändert,
 * deshalb genügt bei ihnen ein Blick auf die Kennung (schnell auch bei vielen tausend Buchungen).
 */
export function countPending(local: LocalState, synced: Map<string, string>): number {
  const editable: LocalState = { ...local };
  let added = 0;
  for (const t of IMMUTABLE_TABLES as Set<SyncTable>) {
    for (const id of local[t].keys()) if (!synced.has(stateKey(t, id))) added++;
    editable[t] = new Map();
  }
  return added + computeChanges(editable, synced).length;
}

export async function readPending(): Promise<number> {
  const [local, rows] = await db.transaction("r", [db.items, db.locations, db.movements, db.meta, db.syncState], () =>
    Promise.all([readLocal(), db.syncState.toArray()]),
  );
  return countPending(local, new Map(rows.map((r) => [r.key, r.hash])));
}

// ---------- Abgleich ----------

export type SyncResult =
  | { status: "ok"; pushed: number; received: number; rejected: SyncRejection[]; message: string }
  | { status: "conflict"; message: string }
  | { status: "error"; message: string };

async function request(settings: SyncSettings, body: unknown, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${normalizeServer(settings.server)}/api/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sync-Key": settings.key },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function unreachableMessage(settings: SyncSettings) {
  return `Heimserver nicht erreichbar (${normalizeServer(settings.server)}). Ist der PC eingeschaltet, der Heimserver gestartet und dieses Gerät im selben WLAN?${
    EIGENSTAENDIG
      ? " Beim ersten Verbinden außerdem prüfen: Heimserver ab Version 1.8.0, Zertifikat auf diesem Gerät installiert und vertraut."
      : ""
  }`;
}

/**
 * Einmal synchronisieren: lokale Änderungen senden, zusammengeführten Stand übernehmen.
 * Änderungen, die während des Abgleichs auf diesem Gerät entstehen, bleiben erhalten und gehen beim nächsten Mal mit.
 *
 * Liegt auf diesem Gerät ein anderes Lager als auf dem Heimserver, entscheidet der Nutzer: replaceLocal übernimmt
 * nur den Stand des Heimservers, combineLocal führt beide Lager zusammen. Beim Zusammenführen bleibt der Heimserver
 * zunächst unverändert; was von diesem Gerät dazukommt, sendet der nächste Abgleich.
 */
export async function synchronize(
  settings: SyncSettings,
  options: { deviceName: string; replaceLocal?: boolean; combineLocal?: boolean; resendAll?: boolean },
): Promise<SyncResult> {
  if (!normalizeServer(settings.server))
    return { status: "error", message: "Bitte die Adresse des Heimservers eingeben." };
  if (!settings.key.trim()) return { status: "error", message: "Bitte den Sync-Schlüssel eingeben." };
  const takeServerState = Boolean(options.replaceLocal || options.combineLocal);
  const local = await readLocal();
  const syncedRows = await db.syncState.toArray();
  const synced = new Map(syncedRows.map((r) => [r.key, r.hash]));
  const pushedHashes = new Map<string, string>();
  for (const t of SYNC_TABLES)
    for (const [id, rec] of local[t]) pushedHashes.set(stateKey(t, id), recordHash(rec));
  // resendAll: nach einer Wiederherstellung des Heimservers alles senden, was dem Server fehlen könnte.
  const changes = takeServerState ? [] : computeChanges(local, options.resendAll ? new Map() : synced);
  const inventoryId = String((await db.meta.get("inventoryId"))?.value || "");

  let response;
  try {
    response = await request(settings, {
      deviceId: deviceId(),
      deviceName: options.deviceName,
      inventoryId,
      localHasData: await hasLocalData(),
      replaceLocal: takeServerState,
      epoch: options.resendAll ? "" : readText(EPOCH_KEY),
      changes,
    });
  } catch {
    const result = { status: "error" as const, message: unreachableMessage(settings) };
    saveLastSync({ at: new Date().toISOString(), ok: false, message: result.message });
    return result;
  }
  const { status, data } = response;
  if (status === 409 && data?.conflict === "inventory")
    return {
      status: "conflict",
      message:
        "Auf diesem Gerät ist ein anderes Lager gespeichert als auf dem Heimserver. Sollen die Daten dieses Geräts durch den Stand des Heimservers ersetzt werden?",
    };
  if (status === 409 && data?.conflict === "epoch" && !options.resendAll)
    return synchronize(settings, { ...options, resendAll: true });
  if (status === 401)
    return fail(
      "Der Sync-Schlüssel ist falsch. Am PC zeigt ihn: mb-logistics-heimserver --info (im Terminal).",
    );
  if (status !== 200 || !data?.ok || !data.state)
    return fail(data?.error || `Unerwartete Antwort des Heimservers (${status}).`);

  const state = data.state as SyncState;
  const received = await applyServerState(
    state,
    String(data.inventoryId || ""),
    pushedHashes,
    options.combineLocal ? "combine" : options.replaceLocal ? "replace" : "sync",
  );
  if (typeof data.epoch === "string") writeText(EPOCH_KEY, data.epoch);
  const rejected = (data.rejected || []) as SyncRejection[];
  saveConflicts(describeConflicts(rejected, state, local));
  const message =
    `Synchronisiert: ${changes.length} Änderung(en) gesendet, ${received} übernommen.` +
    (rejected.length
      ? ` ${rejected.length} Änderung(en) wurden nicht übernommen – Einzelheiten unter „Nicht übernommene Änderungen“.`
      : "");
  saveLastSync({ at: new Date().toISOString(), ok: true, message });
  return { status: "ok", pushed: changes.length, received, rejected, message };

  function fail(message: string): SyncResult {
    saveLastSync({ at: new Date().toISOString(), ok: false, message });
    return { status: "error", message };
  }
}

export const toLocalData = (rows: (t: SyncTable) => SyncRecord[]): LocalData =>
  ({
    items: rows("items"),
    locations: rows("locations"),
    movements: rows("movements"),
    categories: rows("categories").map((c) => String(c.name)),
    inventoryChecks: rows("inventoryChecks"),
    shoppingList: rows("shoppingList"),
    receiptAliases: rows("receiptAliases"),
  }) as unknown as LocalData;

/** Alle Tabellen schreiben (innerhalb einer Transaktion). Buchungen nur ergänzen oder ersetzen, wie angegeben. */
export async function writeTables(
  result: Record<SyncTable, SyncRecord[]>,
  { movements, clearMovements }: { movements: SyncRecord[]; clearMovements: boolean },
) {
  await db.items.clear();
  await db.items.bulkPut(result.items as unknown as Item[]);
  await db.locations.clear();
  await db.locations.bulkPut(result.locations as unknown as Location[]);
  if (clearMovements) await db.movements.clear();
  await db.movements.bulkPut(movements as unknown as Movement[]);
  const categories = mergeCategories(
    result.categories.map((c) => c.name),
    [],
  );
  const checks = [...result.inventoryChecks].sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
  await db.meta.bulkPut([
    { key: "categories", value: JSON.stringify(categories) },
    { key: "inventoryChecks", value: JSON.stringify(checks) },
    { key: "shoppingList", value: JSON.stringify(result.shoppingList) },
    { key: "receiptAliases", value: JSON.stringify(result.receiptAliases) },
  ]);
}

/** Serverstand lokal übernehmen. Gibt die Anzahl lokal geänderter Datensätze zurück. */
async function applyServerState(
  state: SyncState,
  inventoryId: string,
  pushedHashes: Map<string, string>,
  mode: "sync" | "replace" | "combine",
): Promise<number> {
  const replaceLocal = mode !== "sync";
  let changed = 0;
  await db.transaction("rw", [db.items, db.locations, db.movements, db.meta, db.syncState, db.peers], async () => {
    const current = await readLocal();
    const nextState: Array<{ key: string; hash: string }> = [];
    const result: Record<SyncTable, SyncRecord[]> = {
      items: [],
      locations: [],
      categories: [],
      movements: [],
      inventoryChecks: [],
      shoppingList: [],
      receiptAliases: [],
    };
    for (const t of SYNC_TABLES) {
      const server = new Map((state[t] || []).map((r) => [r.id, r]));
      const ids = new Set([...server.keys(), ...(replaceLocal ? [] : current[t].keys())]);
      for (const id of ids) {
        const key = stateKey(t, id);
        const mine = replaceLocal ? undefined : current[t].get(id);
        const theirs = server.get(id);
        const mineHash = mine ? recordHash(mine) : undefined;
        const changedDuringSync = !replaceLocal && mineHash !== pushedHashes.get(key);
        if (theirs) nextState.push({ key, hash: recordHash(theirs) });
        if (changedDuringSync || (!theirs && IMMUTABLE_TABLES.has(t))) {
          if (mine) result[t].push(mine);
          continue;
        }
        if (theirs) {
          result[t].push(theirs);
          if (mineHash !== recordHash(theirs)) changed++;
        } else if (mine) changed++;
      }
    }
    if (mode === "combine") {
      const combined = combineInventories(
        toLocalData((t) => [...current[t].values()]),
        toLocalData((t) => result[t]),
      );
      Object.assign(result, combined, {
        categories: combined.categories.map((name) => ({ id: categoryId(name), name })),
      });
    }
    const existingMovements = new Set(await db.movements.toCollection().primaryKeys());
    await writeTables(result, {
      movements: replaceLocal ? result.movements : result.movements.filter((m) => !existingMovements.has(m.id)),
      clearMovements: replaceLocal,
    });
    // Ab jetzt zählt nur noch der Heimserver, siehe usesHomeServer.
    await db.peers.clear();
    await db.meta.put({ key: HOME_SERVER_META, value: "1" });
    if (inventoryId) await db.meta.put({ key: "inventoryId", value: inventoryId });
    await db.syncState.clear();
    await db.syncState.bulkPut(nextState);
  });
  return changed;
}

/** Nach einem JSON-Import ist der lokale Stand neu: alles wird beim nächsten Abgleich ohne Löschungen gesendet. */
export async function resetSyncState() {
  await db.syncState.clear();
}
