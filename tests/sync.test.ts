import { test } from "node:test";
import assert from "node:assert/strict";
import {
  datasetToStore,
  emptyStore,
  mergeChanges,
  storeState,
  recordHash,
  stableStringify,
  storeToDataset,
} from "../heimserver/syncCore.mjs";
import { computeChanges } from "../src/sync/homeSync";
import { validateSnapshot } from "../src/snapshotValidation";

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  sku: id,
  name: `Artikel ${id}`,
  unit: "Stück",
  barcode: "",
  minimumStock: 0,
  targetStock: 0,
  notes: "",
  createdAt: "2026-10-01T00:00:00.000Z",
  ...extra,
});
/** Leerer Serverstand mit Lagerplatz l1 und Artikel a (Buchungen brauchen gültige Bezüge). */
const seededStore = () => {
  const store = emptyStore();
  store.tables.locations.l1 = { id: "l1", code: "K1", name: "Keller", notes: "" };
  return store;
};
const move = (id: string, itemId = "a", locationId = "l1") => ({
  id,
  itemId,
  locationId,
  kind: "receipt",
  quantityDelta: 1,
  note: "",
  occurredAt: "2026-10-02T00:00:00.000Z",
});

test("Fingerabdruck ist unabhängig von der Schlüsselreihenfolge und ignoriert undefined", () => {
  assert.equal(recordHash({ a: 1, b: { c: 2, d: undefined } }), recordHash({ b: { c: 2 }, a: 1 }));
  assert.notEqual(recordHash({ a: 1 }), recordHash({ a: 2 }));
  assert.equal(stableStringify({ b: 1, a: [1, { y: 2, x: 1 }] }), '{"a":[1,{"x":1,"y":2}],"b":1}');
});

test("Buchungen zweier Geräte werden zusammengeführt, nichts geht verloren", () => {
  const store = seededStore();
  mergeChanges(store, [
    { t: "items", id: "a", op: "put", rec: item("a"), base: null },
    { t: "movements", id: "m1", op: "put", rec: move("m1") },
  ]);
  mergeChanges(store, [{ t: "movements", id: "m2", op: "put", rec: move("m2") }]);
  mergeChanges(store, [{ t: "movements", id: "m1", op: "put", rec: { ...move("m1"), quantityDelta: 99 } }]);
  assert.deepEqual(Object.keys(store.tables.movements).sort(), ["m1", "m2"]);
  assert.equal(store.tables.movements.m1.quantityDelta, 1, "bestehende Buchung bleibt unverändert");
  mergeChanges(store, [{ t: "movements", id: "m1", op: "del" }]);
  assert.ok(store.tables.movements.m1, "Buchungen werden nie gelöscht");
});

test("Artikeländerung: ohne Konflikt übernommen, bei Konflikt gewinnt die jüngere", () => {
  const store = emptyStore();
  const v1 = item("a", { updatedAt: "2026-10-01T10:00:00Z" });
  mergeChanges(store, [{ t: "items", id: "a", op: "put", rec: v1, base: null }]);
  // Gerät A ändert auf Basis v1
  const vA = { ...v1, name: "A", updatedAt: "2026-10-01T11:00:00Z" };
  assert.equal(
    mergeChanges(store, [{ t: "items", id: "a", op: "put", rec: vA, base: recordHash(v1) }]).applied,
    1,
  );
  // Gerät B ändert ebenfalls auf Basis v1, aber früher → abgelehnt
  const vB = { ...v1, name: "B", updatedAt: "2026-10-01T10:30:00Z" };
  const r = mergeChanges(store, [{ t: "items", id: "a", op: "put", rec: vB, base: recordHash(v1) }]);
  assert.equal(r.rejected.length, 1);
  assert.equal(store.tables.items.a.name, "A");
  // Gerät C ändert später → gewinnt
  const vC = { ...v1, name: "C", updatedAt: "2026-10-01T12:00:00Z" };
  mergeChanges(store, [{ t: "items", id: "a", op: "put", rec: vC, base: recordHash(v1) }]);
  assert.equal(store.tables.items.a.name, "C");
});

test("Artikel mit Buchungen eines anderen Geräts wird nicht gelöscht", () => {
  const store = seededStore();
  const a = item("a");
  mergeChanges(store, [{ t: "items", id: "a", op: "put", rec: a, base: null }]);
  const r = mergeChanges(store, [
    { t: "items", id: "a", op: "del", base: recordHash(a) },
    { t: "movements", id: "m1", op: "put", rec: move("m1") },
  ]);
  assert.equal(r.rejected[0]?.reason, "Hat inzwischen Buchungen");
  assert.ok(store.tables.items.a);
  // ohne Buchungen darf gelöscht werden
  mergeChanges(store, [{ t: "items", id: "b", op: "put", rec: item("b"), base: null }]);
  mergeChanges(store, [{ t: "items", id: "b", op: "del", base: recordHash(item("b")) }]);
  assert.equal(store.tables.items.b, undefined);
});

test("Änderungen erkennen: neu, geändert, gelöscht; Buchungen nie als Löschung", () => {
  const a = item("a"),
    b = item("b");
  const synced = new Map([
    ["items:a", recordHash(a)],
    ["items:b", recordHash(b)],
    ["movements:m0", "x"],
  ]);
  const local = {
    items: new Map([
      ["a", a],
      ["c", item("c")],
    ]),
    locations: new Map(),
    categories: new Map(),
    movements: new Map([["m1", move("m1")]]),
    inventoryChecks: new Map(),
    shoppingList: new Map(),
    receiptAliases: new Map(),
  } as any;
  const changes = computeChanges(local, synced)
    .map((c) => `${c.op}:${c.t}:${c.id}`)
    .sort();
  assert.deepEqual(changes, ["del:items:b", "put:items:c", "put:movements:m1"]);
});

test("Server-Sicherung ist als JSON in der App importierbar", () => {
  const store = emptyStore();
  store.inventoryId = "inv";
  mergeChanges(store, [
    { t: "items", id: "a", op: "put", rec: item("a"), base: null },
    {
      t: "locations",
      id: "l1",
      op: "put",
      rec: { id: "l1", code: "K1", name: "Keller", notes: "" },
      base: null,
    },
    { t: "categories", id: "gemüse", op: "put", rec: { id: "gemüse", name: "Gemüse" }, base: null },
    { t: "movements", id: "m1", op: "put", rec: move("m1") },
  ]);
  assert.doesNotThrow(() => validateSnapshot(storeToDataset(store)));
});

test("Selbstheilung: Tagessicherung ergibt wieder denselben Serverstand", () => {
  const store = emptyStore();
  store.inventoryId = "inv";
  mergeChanges(store, [
    { t: "items", id: "a", op: "put", rec: item("a", { updatedAt: "2026-10-02T00:00:00.000Z", updatedBy: "Max" }), base: null },
    { t: "locations", id: "l1", op: "put", rec: { id: "l1", code: "K1", name: "Keller", notes: "" }, base: null },
    { t: "categories", id: "gemüse", op: "put", rec: { id: "gemüse", name: "Gemüse" }, base: null },
    { t: "movements", id: "m1", op: "put", rec: move("m1") },
  ]);
  const restored = datasetToStore(JSON.parse(JSON.stringify(storeToDataset(store))));
  assert.equal(restored.inventoryId, "inv");
  assert.notEqual(restored.epoch, store.epoch);
  const hashes = (s: ReturnType<typeof emptyStore>) =>
    Object.fromEntries(Object.entries(storeState(s)).map(([t, rows]) => [t, rows.map(recordHash).sort()]));
  assert.deepEqual(hashes(restored), hashes(store));
});

test("Nach einer Wiederherstellung sendet ein Gerät alles erneut – fehlende Buchungen kommen zurück", () => {
  const server = seededStore();
  server.tables.items.a = item("a");
  mergeChanges(server, [{ t: "movements", id: "m1", op: "put", rec: move("m1") }]);
  // Gerät hatte m1 und m2 schon synchronisiert; der Server fiel auf einen Stand nur mit m1 zurück.
  const local = {
    items: new Map(),
    locations: new Map(),
    categories: new Map(),
    movements: new Map([
      ["m1", move("m1")],
      ["m2", move("m2")],
    ]),
    inventoryChecks: new Map(),
    shoppingList: new Map(),
    receiptAliases: new Map(),
  };
  const resend = computeChanges(local as never, new Map());
  mergeChanges(server, resend);
  assert.deepEqual(Object.keys(server.tables.movements).sort(), ["m1", "m2"]);
});

test("Heimserver weist ungültige Datensätze ab und meldet sie", () => {
  const store = seededStore();
  const r = mergeChanges(store, [
    { t: "items", id: "a", op: "put", rec: item("a"), base: null },
    { t: "items", id: "x", op: "put", rec: { ...item("x"), minimumStock: -1 }, base: null },
    { t: "movements", id: "m1", op: "put", rec: move("m1") },
    { t: "movements", id: "m2", op: "put", rec: { ...move("m2"), itemId: "unbekannt" } },
    { t: "movements", id: "m3", op: "put", rec: { ...move("m3"), kind: "issue" } },
  ]);
  assert.deepEqual(Object.keys(store.tables.movements), ["m1"]);
  assert.equal(store.tables.items.x, undefined);
  assert.deepEqual(r.rejected.map((x) => x.id).sort(), ["m2", "m3", "x"]);
  assert.ok(r.rejected.every((x) => x.invalid));
});

test("Kaufliste: Abhaken auf zwei Geräten – die jüngere Änderung gilt, Löschen geht", () => {
  const store = seededStore();
  const row = { id: "a", itemId: "a", quantity: 2, checked: false, updatedAt: "2026-10-20T08:00:00.000Z" };
  mergeChanges(store, [{ t: "shoppingList", id: "a", op: "put", rec: row, base: null }]);
  const base = recordHash(row);
  const r = mergeChanges(store, [
    { t: "shoppingList", id: "a", op: "put", rec: { ...row, checked: true, updatedAt: "2026-10-20T09:00:00.000Z" }, base },
  ]);
  assert.equal(r.applied, 1);
  assert.equal(store.tables.shoppingList.a.checked, true);
  mergeChanges(store, [{ t: "shoppingList", id: "a", op: "del", base: recordHash(store.tables.shoppingList.a) }]);
  assert.equal(store.tables.shoppingList.a, undefined);
});

test("Belegzuordnungen werden geprüft und abgeglichen", () => {
  const store = seededStore();
  const r = mergeChanges(store, [
    { t: "receiptAliases", id: "JA! H-MILCH 1,5%", op: "put", rec: { id: "JA! H-MILCH 1,5%", text: "JA! H-MILCH 1,5%", itemId: "a" }, base: null },
    { t: "receiptAliases", id: "LEERGUT", op: "put", rec: { id: "LEERGUT", text: "LEERGUT", ignore: true }, base: null },
    { t: "receiptAliases", id: "X", op: "put", rec: { id: "X", text: "X" }, base: null },
  ]);
  assert.deepEqual(Object.keys(store.tables.receiptAliases).sort(), ["JA! H-MILCH 1,5%", "LEERGUT"]);
  assert.equal(r.rejected[0]?.id, "X");
});
