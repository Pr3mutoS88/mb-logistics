import { db, type PeerRow } from "../db";
import { SYNC_TABLES, recordHash, type SyncState } from "../../heimserver/syncCore.mjs";
import { readText } from "../state/storage";
import {
  describeConflicts,
  deviceId,
  loadSyncSettings,
  readLocal,
  saveConflicts,
  stateKey,
  writeTables,
  type LocalState,
} from "./homeSync";
import {
  PROTOCOL,
  answerRequest,
  applyReply,
  buildRequest,
  isFilled,
  type PeerInfo,
  type PeerMode,
  type PeerReply,
  type PeerRequest,
} from "./peerCore";

// Abgleich zweier Geräte: Lesen und Speichern. Die Regeln stehen in peerCore.ts.

const SELF = "selbst";
const TABLES = [db.items, db.locations, db.movements, db.meta, db.peers];

async function readInventoryId() {
  return String((await db.meta.get("inventoryId"))?.value || "");
}
/** Kennung des Lagers auf diesem Gerät. Fehlt sie (neu oder ersetzt), gelten gemerkte Stände anderer Geräte nicht mehr. */
async function readLineage() {
  const row = await db.peers.get(SELF);
  if (row) return row.lineage;
  const lineage = crypto.randomUUID();
  await db.peers.put({ id: SELF, lineage, name: "", at: "", rev: "", hashes: {} });
  return lineage;
}
async function info(local: LocalState, name: string): Promise<PeerInfo> {
  return {
    v: PROTOCOL,
    id: deviceId(),
    name,
    lineage: await readLineage(),
    inventoryId: await readInventoryId(),
    filled: isFilled(local),
    homeServer: Boolean(loadSyncSettings().key),
  };
}
export const deviceLabel = (person: string) => person.trim() || readText("mb-logistics-operator") || "Anderes Gerät";

export const readInfo = (name: string) => db.transaction("rw", TABLES, async () => info(await readLocal(), name));

/** Zuletzt per QR-Code abgeglichenes Gerät. */
export async function lastPeer(): Promise<PeerRow | undefined> {
  const rows = (await db.peers.toArray()).filter((r) => r.id !== SELF);
  return rows.sort((a, b) => b.at.localeCompare(a.at))[0];
}

// ---------- Fragendes Gerät ----------

export type Prepared = { request: PeerRequest; sent: Map<string, string>; local: LocalState };

export function prepareRequest(name: string, peer: PeerInfo, mode: PeerMode): Promise<Prepared> {
  return db.transaction("rw", TABLES, async () => {
    const local = await readLocal();
    const request = buildRequest(local, await info(local, name), peer, await db.peers.get(peer.id), mode);
    const sent = new Map<string, string>();
    for (const t of SYNC_TABLES) for (const [id, rec] of local[t]) sent.set(stateKey(t, id), recordHash(rec));
    return { request, sent, local };
  });
}

/** Antwort speichern. Ergibt die Anzahl der Änderungen auf diesem Gerät und die Bestätigung für das andere. */
export async function saveReply(prepared: Prepared, reply: Extract<PeerReply, { type: "state" }>) {
  const result = await db.transaction("rw", TABLES, async () => {
    const known = await db.peers.get(reply.from.id);
    const before = await readLocal();
    const { rows, hashes, received } = applyReply(before, prepared.sent, known, reply);
    if (received || reply.mode !== "sync")
      await writeTables(rows, {
        movements:
          reply.mode === "sync"
            ? rows.movements.filter((m) => before.movements.get(m.id) !== m)
            : rows.movements,
        clearMovements: reply.mode !== "sync",
      });
    if (reply.renumbered) await db.peers.clear();
    if (reply.renumbered || !prepared.request.from.homeServer)
      await db.meta.put({ key: "inventoryId", value: reply.inventoryId });
    const lineage = await readLineage();
    await db.peers.put({
      id: reply.from.id,
      lineage: reply.from.lineage,
      name: reply.from.name,
      at: new Date().toISOString(),
      rev: reply.rev,
      hashes,
    });
    return { received, ack: { type: "saved" as const, rev: reply.rev, lineage } };
  });
  return result;
}

/** Nicht übernommene Änderungen für die Anzeige merken, jede nur einmal je Verbindung. */
export function noteRejected(prepared: Prepared, reply: Extract<PeerReply, { type: "state" }>, seen: Set<string>) {
  const fresh = reply.rejected.filter((r) => {
    const key = `${r.t}:${r.id}:${prepared.sent.get(`${r.t}:${r.id}`)}`;
    return !seen.has(key) && seen.add(key);
  });
  const state = reply.put as SyncState;
  saveConflicts(describeConflicts(fresh, state, prepared.local, { on: "auf dem anderen Gerät", of: "des anderen Geräts" }));
  return fresh.length;
}

// ---------- Antwortendes Gerät ----------

export type Answered = { reply: PeerReply; changed: boolean; confirm: (ack: { rev: string; lineage: string }) => Promise<void> };

export function answer(name: string, request: PeerRequest): Promise<Answered> {
  return db.transaction("rw", TABLES, async () => {
    const local = await readLocal();
    const me = await info(local, name);
    const known = await db.peers.get(request.from.id);
    const { reply, rows, hashes, inventoryId, renumbered } = answerRequest(local, me, request, known, crypto.randomUUID());
    if (rows)
      await writeTables(rows, {
        movements: renumbered ? rows.movements : rows.movements.filter((m) => !local.movements.has(m.id)),
        clearMovements: Boolean(renumbered),
      });
    if (renumbered) {
      await db.peers.clear();
      reply.from = { ...me, lineage: await readLineage() };
    }
    if (inventoryId && (renumbered || !me.homeServer)) await db.meta.put({ key: "inventoryId", value: inventoryId });
    const rev = reply.type === "state" ? reply.rev : "";
    return {
      reply,
      changed: Boolean(rows),
      confirm: async (ack) => {
        if (!hashes || ack.rev !== rev) return;
        await db.peers.put({
          id: request.from.id,
          lineage: ack.lineage,
          name: request.from.name,
          at: new Date().toISOString(),
          rev,
          hashes,
        });
      },
    };
  });
}
