import assert from "node:assert/strict";
import { test } from "node:test";
import { SYNC_TABLES, categoryId, emptyStore, mergeChanges, recordHash, storeState, stableStringify, type SyncRecord } from "../heimserver/syncCore.mjs";
import type { PeerRow } from "../src/db";
import { combineInventories } from "../src/domain/combineInventories";
import { computeChanges, stateKey, toLocalData, type LocalState } from "../src/sync/homeSync";
import { codeFromSdp, kindOfCode, parseCode, sdpFromCode } from "../src/sync/peerCode";
import { answerRequest, applyReply, buildRequest, isFilled, rowsOf, type PeerInfo, type PeerMode } from "../src/sync/peerCore";

let clock = Date.parse("2026-12-28T08:00:00.000Z");
const now = () => new Date((clock += 1000)).toISOString();
let counter = 0;
const next = (prefix: string) => `${prefix}${++counter}`;

/** Ein nachgestelltes Gerät: gleiche Reihenfolge der Schritte wie in peerStore.ts, nur ohne Datenbank. */
class Device {
  local = Object.fromEntries(SYNC_TABLES.map((t) => [t, new Map()])) as LocalState;
  peers = new Map<string, PeerRow>();
  lineage = next("lager-");
  inventoryId = next("inv-");
  constructor(public id: string) {}
  info = (): PeerInfo => ({ v: 1, id: this.id, name: this.id, lineage: this.lineage, inventoryId: this.inventoryId, filled: isFilled(this.local) });
  set(t: keyof LocalState, rec: SyncRecord) { this.local[t].set(rec.id, rec); return rec.id; }
  item(name: string, id = next("i")) {
    return this.set("items", { id, sku: `S-${id}`, name, unit: "Stück", barcode: "", minimumStock: 0, targetStock: 0, notes: "", createdAt: now(), updatedAt: now() });
  }
  place(name = "Keller", id = next("p")) { return this.set("locations", { id, code: name, name, notes: "", updatedAt: now() }); }
  book(itemId: string, locationId: string, quantityDelta = 1) {
    return this.set("movements", { id: next("b"), itemId, locationId, kind: "receipt", quantityDelta, note: "", occurredAt: now() });
  }
  rename(id: string, name: string) { this.set("items", { ...this.local.items.get(id)!, name, updatedAt: now() }); }
  take(rows: ReturnType<typeof rowsOf>) {
    for (const t of SYNC_TABLES) this.local[t] = new Map(rows[t].map((r) => [r.id, structuredClone(r)]));
  }
  remember(peer: PeerInfo, rev: string, hashes: Record<string, string>) {
    this.peers.set(peer.id, { id: peer.id, lineage: peer.lineage, name: "", at: "", rev, hashes });
  }
  renew() { this.peers.clear(); this.lineage = next("lager-"); }
}

type Options = { mode?: PeerMode; loseReply?: boolean; loseAck?: boolean; meanwhile?: () => void };
/** `a` fragt, `b` antwortet. */
function sync(a: Device, b: Device, { mode = "sync", loseReply, loseAck, meanwhile }: Options = {}) {
  const request = structuredClone(buildRequest(a.local, a.info(), b.info(), a.peers.get(b.id), mode));
  const sent = new Map(SYNC_TABLES.flatMap((t) => [...a.local[t]].map(([id, r]) => [stateKey(t, id), recordHash(r)] as const)));
  meanwhile?.();
  const res = answerRequest(b.local, b.info(), request, b.peers.get(a.id), next("rev"));
  if (res.rows) b.take(res.rows);
  if (res.inventoryId) b.inventoryId = res.inventoryId;
  if (res.reply.type !== "state") return { status: res.reply.type, sent: 0, received: 0, rejected: [], delta: false };
  const reply = structuredClone({ ...res.reply, from: b.info() });
  const outcome = { status: "ok", sent: request.changes.length, received: 0, rejected: reply.rejected, delta: reply.delta };
  if (loseReply) return outcome;
  const applied = applyReply(a.local, sent, a.peers.get(b.id), reply);
  a.take(applied.rows);
  if (reply.renumbered) a.renew();
  a.inventoryId = reply.inventoryId;
  a.remember(reply.from, reply.rev, applied.hashes);
  if (!loseAck) b.remember(a.info(), reply.rev, res.hashes!);
  return { ...outcome, received: applied.received };
}
const picture = (d: Device) => stableStringify(SYNC_TABLES.map((t) => [...d.local[t].values()].sort((x, y) => (x.id < y.id ? -1 : 1))));
const same = (a: Device, b: Device, note = "") => assert.equal(picture(a), picture(b), note);

test("Neues Gerät übernimmt alles, danach gehen nur noch Änderungen hin und her", () => {
  for (const newAsks of [true, false]) {
    const a = new Device("a"), b = new Device("b");
    const cola = a.item("Cola"), keller = a.place();
    a.book(cola, keller, 3);
    const run = () => (newAsks ? sync(b, a) : sync(a, b));
    assert.equal(run().status, "ok");
    same(a, b);
    assert.equal(b.inventoryId, a.inventoryId);
    b.book(cola, keller, 2);
    a.rename(cola, "Cola Zero");
    const second = run();
    assert.ok(second.delta && second.sent === 1 && second.rejected.length === 0);
    same(a, b);
    assert.equal(b.local.movements.size, 2);
    assert.deepEqual([run().sent, run().received], [0, 0], "ohne Änderungen kehrt Ruhe ein");
  }
});

test("Gelöschtes bleibt gelöscht, egal wer fragt; mit neuer Buchung kommt es zurück", () => {
  const a = new Device("a"), b = new Device("b");
  const x = a.item("X"), y = a.item("Y"), z = a.item("Z"), p = a.place();
  sync(b, a);
  a.local.items.delete(x);
  b.local.items.delete(y);
  sync(a, b);
  same(a, b);
  assert.deepEqual([...a.local.items.keys()], [z]);
  a.local.items.delete(z);
  b.book(z, p);
  assert.deepEqual(sync(b, a).rejected, []);
  same(a, b);
  assert.ok(a.local.items.has(z) && a.local.movements.size === 1);
  // Umgekehrt: Das fragende Gerät hat gelöscht, das andere gebucht
  const w = a.item("W");
  sync(b, a);
  b.local.items.delete(w);
  a.book(w, p);
  assert.equal(sync(b, a).rejected.length, 1);
  same(a, b);
  assert.ok(b.local.items.has(w));
});

test("Beide ändern denselben Artikel: die jüngere Fassung gilt", () => {
  const a = new Device("a"), b = new Device("b");
  const x = a.item("X");
  sync(b, a);
  b.rename(x, "älter");
  a.rename(x, "jünger");
  assert.equal(sync(b, a).rejected.length, 1);
  same(a, b);
  assert.equal(b.local.items.get(x)!.name, "jünger");
  a.rename(x, "wieder älter");
  b.rename(x, "wieder jünger");
  assert.equal(sync(b, a).rejected.length, 0);
  assert.equal(a.local.items.get(x)!.name, "wieder jünger");
});

test("Was während des Abgleichs gebucht wird, bleibt und geht beim nächsten Mal mit", () => {
  const a = new Device("a"), b = new Device("b");
  const x = a.item("X"), p = a.place();
  sync(b, a);
  sync(b, a, { meanwhile: () => { b.book(x, p); b.rename(x, "neu"); } });
  assert.ok(b.local.movements.size === 1 && b.local.items.get(x)!.name === "neu" && a.local.movements.size === 0);
  sync(b, a);
  same(a, b);
  assert.equal(a.local.movements.size, 1);
});

test("Zwei fremde Lager: erst fragen, dann zusammenführen oder ersetzen", () => {
  const make = () => {
    const a = new Device("a"), b = new Device("b");
    for (const [d, menge] of [[a, 3], [b, 10]] as const) d.book(d.item("Cola"), d.place(), menge);
    b.item("Tee");
    return { a, b };
  };
  const first = make();
  {
    const { a, b } = first;
    const id = b.inventoryId, itemId = [...b.local.items.values()].find((i) => i.name === "Cola")!.id;
    const before = [picture(a), picture(b)];
    assert.equal(sync(a, b).status, "conflict");
    assert.deepEqual([picture(a), picture(b)], before, "die Rückfrage ändert nichts");
    sync(a, b, { mode: "combine" });
    same(a, b);
    assert.equal(a.local.items.size, 2);
    assert.deepEqual([...a.local.movements.values()].map((m) => m.itemId), [itemId, itemId], "das antwortende Gerät behält seine Kennungen");
    assert.deepEqual([a.inventoryId, b.inventoryId], [id, id]);
    for (const r of [sync(a, b), sync(b, a)]) assert.deepEqual([r.status, r.sent, r.received], ["ok", 0, 0]);
  }
  const { a, b } = make();
  const stand = picture(b);
  sync(a, b, { mode: "replace" });
  assert.deepEqual([picture(a), picture(b)], [stand, stand]);
});

test("Drittes Gerät nach dem Zusammenführen: nichts doppelt, neue Buchungen landen beim gemeinsamen Artikel", () => {
  const a = new Device("a"), b = new Device("b"), c = new Device("c");
  const own = a.item("Cola"), p = a.place();
  a.book(own, p, 3);
  sync(c, a);
  const shared = b.item("Cola");
  b.book(shared, b.place(), 10);
  sync(a, b, { mode: "combine" });
  c.book(own, p, 1);
  assert.equal(sync(c, a).status, "conflict");
  sync(c, a, { mode: "combine" });
  same(a, c);
  sync(b, a);
  same(a, b);
  assert.deepEqual([...b.local.movements.values()].map((m) => m.itemId), [shared, shared, shared]);
});

test("Neu aufgesetztes Gerät löscht beim anderen nichts", () => {
  const a = new Device("a"), b = new Device("b");
  a.book(a.item("X"), a.place());
  sync(b, a);
  const stand = picture(a);
  for (const t of SYNC_TABLES) b.local[t].clear();
  b.renew();
  sync(a, b);
  assert.deepEqual([picture(a), picture(b)], [stand, stand]);
});

test("Zufällige Abläufe mit drei Geräten und Abbrüchen: keine Buchung geht verloren, alle enden gleich", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let run = 0; run < 150; run++) {
    const hub = new Device("a"), devices = [hub, new Device("b"), new Device("c")];
    hub.item("Start");
    hub.place();
    for (const d of devices.slice(1)) sync(d, hub);
    const booked = new Set<string>();
    const pair = (d: Device, o: Options = {}) => (rnd(2) ? sync(d, hub, o) : sync(hub, d, o));
    for (let step = 0; step < 40; step++) {
      const d = devices[rnd(3)], items = [...d.local.items.keys()], places = [...d.local.locations.keys()];
      const some = items[rnd(items.length || 1)];
      switch (rnd(8)) {
        case 0: d.item("Neu"); break;
        case 1: if (some) d.rename(some, `Name ${step}`); break;
        case 2: case 3: if (some && places.length) booked.add(d.book(some, places[rnd(places.length)])); break;
        case 4: if (some && ![...d.local.movements.values()].some((m) => m.itemId === some)) d.local.items.delete(some); break;
        case 5: {
          const id = categoryId(`Gruppe ${rnd(3)}`);
          if (!d.local.categories.delete(id)) d.set("categories", { id, name: id });
          break;
        }
        default: pair(devices[1 + rnd(2)], { loseReply: rnd(6) === 0, loseAck: rnd(6) === 0 });
      }
    }
    for (let round = 0; round < 2; round++) for (const d of devices.slice(1)) assert.equal(pair(d).status, "ok");
    for (const d of devices) {
      same(hub, d, `Lauf ${run}`);
      for (const id of booked) assert.ok(d.local.movements.has(id), `Buchung ${id} fehlt, Lauf ${run}`);
      for (const m of d.local.movements.values()) assert.ok(d.local.items.has(String(m.itemId)) && d.local.locations.has(String(m.locationId)));
    }
  }
});

/** Heimserver mit den echten Regeln. Ein fremdes Lager wird wie in der App zusammengeführt. */
class Server {
  store = { ...emptyStore(), inventoryId: "" };
  known = new Map<string, Map<string, string>>();
  sync(d: Device) {
    const run = () => {
      const { rejected } = mergeChanges(this.store, structuredClone(computeChanges(d.local, this.known.get(d.id) || new Map())));
      this.store.inventoryId ||= d.inventoryId;
      const state = structuredClone(storeState(this.store));
      d.take(state);
      this.known.set(d.id, new Map(SYNC_TABLES.flatMap((t) => state[t].map((r) => [stateKey(t, r.id), recordHash(r)] as const))));
      return rejected;
    };
    if (this.store.inventoryId && this.store.inventoryId !== d.inventoryId) {
      const state = structuredClone(storeState(this.store));
      const merged = combineInventories(toLocalData((t) => [...d.local[t].values()]), toLocalData((t) => state[t]));
      d.take({ ...merged, categories: merged.categories.map((name) => ({ id: categoryId(name), name })) } as unknown as ReturnType<typeof rowsOf>);
      this.known.set(d.id, new Map(SYNC_TABLES.flatMap((t) => state[t].map((r) => [stateKey(t, r.id), recordHash(r)] as const))));
      d.inventoryId = this.store.inventoryId;
    }
    return run();
  }
}
const stock = (d: Device, itemId: string) => [...d.local.movements.values()].filter((m) => m.itemId === itemId).reduce((n, m) => n + Number(m.quantityDelta), 0);

test("Nach dem QR-Abgleich wechseln beide zum Heimserver: gemeinsame Buchungen zählen einmal", () => {
  for (const foreign of [false, true]) {
    const server = new Server();
    const other = new Device("pc");
    let cola = "";
    if (foreign) {
      cola = other.item("Cola");
      other.book(cola, other.place(), 100);
      server.sync(other);
    }
    const a = new Device("a"), b = new Device("b");
    const own = a.item("Cola"), p = a.place();
    a.book(own, p, 3);
    sync(b, a);
    b.book(own, p, 2);
    sync(b, a);
    assert.deepEqual(server.sync(a), []);
    // b arbeitet noch ohne Heimserver weiter und benennt sogar um, bevor es ebenfalls wechselt
    b.rename(own, "Zuckerwasser");
    b.set("locations", { ...b.local.locations.get(p)!, code: "R9", name: "Regal", updatedAt: now() });
    b.book(own, p, 1);
    assert.deepEqual(server.sync(b), []);
    server.sync(a);
    same(a, b);
    const id = foreign ? cola : own;
    assert.equal(stock(a, id), foreign ? 106 : 6);
    assert.deepEqual([a.local.items.size, a.local.locations.size], [1, 1], "nichts doppelt");
    for (const d of [a, b, a]) assert.deepEqual(server.sync(d), []);
    assert.equal(stock(b, id), foreign ? 106 : 6, "bleibt so");
  }
});

test("Verbindungscode: Adressen, verdeckte Safari-Namen, Unsinn wird abgelehnt", () => {
  const print = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, "0").toUpperCase()).join(":");
  const sdp = (...hosts: string[]) =>
    [
      "v=0", "a=ice-ufrag:Ab+/", "a=ice-pwd:0123456789abcdefghijkl+/", `a=fingerprint:sha-256 ${print}`,
      ...hosts.map((h, i) => `a=candidate:${i} 1 udp 2113937151 ${h} ${50000 + i} typ host generation 0`),
      "a=candidate:9 1 tcp 1518280447 192.168.1.5 9 typ host tcptype active", "",
    ].join("\r\n");
  const hidden = "1f4712db-ea17-4bcf-a596-105139dfd8bf.local";
  const text = codeFromSdp(sdp("127.0.0.1", "fe80::1", "fd00::5", "192.168.1.5", hidden));
  assert.ok(text.length < 200);
  const code = parseCode(text)!;
  assert.deepEqual([code.kind, code.ufrag, code.fingerprint], ["offer", "Ab+/", print]);
  assert.deepEqual(code.addresses.map((a) => a.host), ["192.168.1.5", hidden, "fd00::5"]);
  assert.match(sdpFromCode(code), /a=candidate:1 1 udp \d+ 192\.168\.1\.5 50003 typ host\r\n/);
  const answer = parseCode(codeFromSdp(sdp("10.0.0.2"), "Ab+/"))!;
  assert.deepEqual([answer.kind, answer.offer], ["answer", "Ab+/"]);
  assert.throws(() => codeFromSdp(sdp("127.0.0.1")), /keinem WLAN/);
  for (const bad of ["", "4006381333931", "MBQR1A*", text.slice(0, -6), text.replace("192.168.1.5", "boese.example"), `${text}\r\na=x`, text.replace("Ab+/", "a\r\nb")])
    assert.equal(parseCode(bad), null, bad);
  assert.deepEqual(["MBLAGER1*x", "MBQR1B*x", "123"].map(kindOfCode), ["other-app", "answer", "unknown"]);
});
