import {
  IMMUTABLE_TABLES,
  SYNC_TABLES,
  categoryId,
  emptyStore,
  mergeChanges,
  recordHash,
  storeState,
  type SyncChange,
  type SyncRecord,
  type SyncRejection,
  type SyncState,
  type SyncTable,
} from "../../heimserver/syncCore.mjs";
import type { PeerRow } from "../db";
import type { LocalData } from "../domain/backupMerge";
import { combineInventories } from "../domain/combineInventories";
import { computeChanges, stateKey, toLocalData, type LocalState } from "./homeSync";

// Abgleich zweier Geräte ohne Heimserver – nur die Regeln, ohne Datenbank und ohne Verbindung.
//
// Ein Gerät fragt (das den Code gescannt hat), das andere antwortet. Das antwortende verhält sich wie ein Heimserver,
// dessen Stand sein eigenes Lager ist; es gelten also dieselben Regeln (mergeChanges). Beide merken sich danach den
// gemeinsamen Stand als Fingerabdrücke. Damit erkennt das fragende Gerät beim nächsten Mal, was geändert oder gelöscht
// wurde. Ein gemerkter Stand zählt nur, solange das andere Gerät noch dasselbe Lager hat (lineage).
//
// Wichtig für die Reihenfolge: Das antwortende Gerät merkt sich den Stand erst, wenn das fragende ihn gespeichert hat.
// Bricht die Verbindung dazwischen ab, wird beim nächsten Mal nur etwas doppelt gesendet, aber nie etwas gelöscht.

export const PROTOCOL = 1;

/** Was ein Gerät über sich sagt. */
export type PeerInfo = {
  v: number;
  id: string;
  name: string;
  lineage: string;
  inventoryId: string;
  /** Hat Artikel, Lagerplätze oder Buchungen. */
  filled: boolean;
  /** Gleicht auch mit einem Heimserver ab. */
  homeServer: boolean;
};
export type PeerMode = "sync" | "combine" | "replace";
export type PeerRequest = {
  type: "sync";
  from: PeerInfo;
  /** Kennung des Lagers, für das diese Anfrage gedacht ist. */
  to: string;
  mode: PeerMode;
  /** Gemerkter gemeinsamer Stand des fragenden Geräts, "" wenn es keinen gibt. */
  rev: string;
  changes: SyncChange[];
  /** Artikel und Lagerplätze zu neuen Buchungen, falls das andere Gerät sie inzwischen gelöscht hat. */
  refs: { items: SyncRecord[]; locations: SyncRecord[] };
  /** Nur beim Zusammenführen: alles, was das fragende Gerät hat. */
  all?: LocalData;
};
export type PeerReply =
  | { type: "moved"; from: PeerInfo }
  | { type: "conflict"; from: PeerInfo }
  | {
      type: "state";
      from: PeerInfo;
      mode: PeerMode;
      rev: string;
      inventoryId: string;
      /** true: put/del beziehen sich auf den gemerkten Stand; false: put ist der ganze Stand. */
      delta: boolean;
      put: SyncState;
      del: string[];
      rejected: SyncRejection[];
      /** Die Kennungen der Datensätze des fragenden Geräts haben sich geändert. */
      renumbered: boolean;
    };
type Rows = Record<SyncTable, SyncRecord[]>;

const emptyRows = (): Rows => ({ items: [], locations: [], categories: [], movements: [], inventoryChecks: [], shoppingList: [], receiptAliases: [] });
const toRows = (data: LocalData): Rows =>
  ({ ...data, categories: data.categories.map((name) => ({ id: categoryId(name), name })) }) as unknown as Rows;
export const rowsOf = (local: LocalState): Rows =>
  Object.fromEntries(SYNC_TABLES.map((t) => [t, [...local[t].values()]])) as unknown as Rows;
export const isFilled = (local: LocalState) => local.items.size + local.locations.size + local.movements.size > 0;

const hashesOf = (rows: Rows) => {
  const hashes: Record<string, string> = {};
  for (const t of SYNC_TABLES) for (const r of rows[t]) hashes[stateKey(t, r.id)] = recordHash(r);
  return hashes;
};
const validBase = (base: PeerRow | undefined, peer: PeerInfo) => (base && base.lineage === peer.lineage ? base : undefined);

// ---------- Fragendes Gerät ----------

export function buildRequest(local: LocalState, me: PeerInfo, peer: PeerInfo, known: PeerRow | undefined, mode: PeerMode = "sync"): PeerRequest {
  const base = mode === "sync" ? validBase(known, peer) : undefined;
  const request: PeerRequest = { type: "sync", from: me, to: peer.lineage, mode, rev: base?.rev || "", changes: [], refs: { items: [], locations: [] } };
  if (mode === "combine") request.all = toLocalData((t) => [...local[t].values()]);
  if (mode !== "sync") return request;
  request.changes = computeChanges(local, new Map(Object.entries(base?.hashes || {})));
  const sent = new Set(request.changes.map((c) => stateKey(c.t, c.id)));
  const add = (t: "items" | "locations", id: unknown) => {
    const rec = local[t].get(String(id));
    if (!rec || sent.has(stateKey(t, rec.id))) return;
    sent.add(stateKey(t, rec.id));
    request.refs[t].push(rec);
  };
  for (const c of request.changes)
    if (c.t === "movements" && c.rec) {
      add("items", c.rec.itemId);
      add("locations", c.rec.locationId);
    }
  return request;
}

/**
 * Antwort übernehmen. `current` ist der Stand jetzt, `sent` der Stand beim Senden: Was in der Zwischenzeit auf diesem
 * Gerät geändert wurde, bleibt und geht beim nächsten Mal mit.
 */
export function applyReply(
  current: LocalState,
  sent: Map<string, string>,
  known: PeerRow | undefined,
  reply: Extract<PeerReply, { type: "state" }>,
): { rows: Rows; hashes: Record<string, string>; received: number } {
  const replace = reply.mode !== "sync";
  const removed = new Set(reply.del);
  const rows = emptyRows();
  const hashes: Record<string, string> = reply.delta ? { ...known?.hashes } : {};
  let received = 0;
  for (const key of removed) delete hashes[key];
  for (const t of SYNC_TABLES) {
    const theirs = new Map((reply.put[t] || []).map((r) => [r.id, r]));
    for (const [id, rec] of theirs) hashes[stateKey(t, id)] = recordHash(rec);
    for (const id of new Set([...theirs.keys(), ...(replace ? [] : current[t].keys())])) {
      const key = stateKey(t, id);
      const mine = replace ? undefined : current[t].get(id);
      const their = theirs.get(id);
      const mineHash = mine && recordHash(mine);
      const unmentioned = reply.delta && !their && !removed.has(key);
      if (!replace && (mineHash !== sent.get(key) || unmentioned || (!their && IMMUTABLE_TABLES.has(t)))) {
        if (mine) rows[t].push(mine);
        continue;
      }
      if (their) rows[t].push(their);
      if (!their || mineHash !== hashes[key]) received++;
    }
  }
  return { rows, hashes, received };
}

// ---------- Antwortendes Gerät ----------

export type PeerAnswer = {
  reply: PeerReply;
  /** Neuer Stand dieses Geräts, falls sich etwas geändert hat. */
  rows?: Rows;
  /** Wird gemerkt, sobald das andere Gerät den Empfang bestätigt. */
  hashes?: Record<string, string>;
  inventoryId?: string;
  /** Die Kennungen der Datensätze dieses Geräts haben sich geändert. */
  renumbered?: boolean;
};

export function answerRequest(local: LocalState, me: PeerInfo, request: PeerRequest, known: PeerRow | undefined, newRev: string): PeerAnswer {
  const from = request.from;
  if (request.to !== me.lineage) return { reply: { type: "moved", from: me } };
  if (request.mode === "sync" && !request.rev && me.filled && from.filled && me.inventoryId !== from.inventoryId)
    return { reply: { type: "conflict", from: me } };

  // Das Lager mit Heimserver behält seine Kennungen, sonst das antwortende Gerät (sofern es Daten hat).
  const theirsLeads = (from.homeServer && !me.homeServer) || (!me.filled && from.filled && !me.homeServer);
  const inventoryId = (request.mode !== "replace" && theirsLeads ? from.inventoryId : me.inventoryId) || me.inventoryId;

  let rows: Rows = rowsOf(local);
  let applied = 0;
  let rejected: SyncRejection[] = [];
  let renumbered = false;
  if (request.mode === "combine" && request.all) {
    const mine = toLocalData((t) => rows[t]);
    renumbered = theirsLeads;
    rows = toRows(theirsLeads ? combineInventories(mine, request.all) : combineInventories(request.all, mine));
    applied = 1;
  } else if (request.mode === "sync") {
    const store = emptyStore();
    for (const t of SYNC_TABLES) store.tables[t] = Object.fromEntries(rows[t].map((r) => [r.id, r]));
    for (const t of ["items", "locations"] as const)
      for (const r of request.refs?.[t] || []) if (!store.tables[t][r.id]) store.deleted![t][r.id] = r;
    ({ applied, rejected } = mergeChanges(store, request.changes));
    rows = storeState(store);
  }

  const hashes = hashesOf(rows);
  const base = request.mode === "sync" ? validBase(known, from) : undefined;
  const delta = Boolean(base && request.rev && base.rev === request.rev);
  const touched = new Set(request.changes.map((c) => stateKey(c.t, c.id)));
  const put = delta ? emptyRows() : rows;
  if (delta)
    for (const t of SYNC_TABLES)
      put[t] = rows[t].filter((r) => {
        const key = stateKey(t, r.id);
        return touched.has(key) || base!.hashes[key] !== hashes[key];
      });
  const del = delta ? [...new Set([...Object.keys(base!.hashes), ...touched])].filter((key) => !hashes[key]) : [];
  return {
    reply: {
      type: "state",
      from: me,
      mode: request.mode,
      rev: newRev,
      inventoryId,
      delta,
      put,
      del,
      rejected,
      renumbered: request.mode === "replace" || (request.mode === "combine" && !renumbered),
    },
    rows: applied ? rows : undefined,
    hashes,
    inventoryId,
    renumbered,
  };
}
