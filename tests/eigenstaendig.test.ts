import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyStore, mergeChanges } from "../heimserver/syncCore.mjs";
import type { Dataset, Item, Location, Movement } from "../src/db";
import type { LocalData } from "../src/domain/backupMerge";
import { combineInventories } from "../src/domain/combineInventories";
import { buildStockIndex, stockQueries } from "../src/domain/stock";
import { validateSnapshot } from "../src/snapshotValidation";
import { backupReminder } from "../src/state/backupFile";

const t0 = "2026-12-01T08:00:00.000Z";
const now = "2026-12-28T08:00:00.000Z";
const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id, sku: id, name: `Artikel ${id}`, unit: "Stück", barcode: "", minimumStock: 0, targetStock: 0, notes: "", createdAt: t0, ...extra,
});
const loc = (id: string, code = id, name = "Keller"): Location => ({ id, code, name, notes: "" });
const mv = (id: string, itemId: string, locationId: string, quantityDelta: number, extra: Partial<Movement> = {}): Movement => ({
  id, itemId, locationId, kind: "receipt", quantityDelta, note: "", occurredAt: t0, ...extra,
});
const data = (extra: Partial<LocalData>): LocalData => ({
  items: [], locations: [], movements: [], categories: [], inventoryChecks: [], shoppingList: [], receiptAliases: [], ...extra,
});
const total = (d: LocalData, id: string) => stockQueries(buildStockIndex(d.movements)).totalFor(id);
/** Das Ergebnis muss als Sicherung ladbar sein und vom Heimserver vollständig angenommen werden. */
const accepted = (d: LocalData) => {
  validateSnapshot({ format: "private-inventory-snapshot", schemaVersion: 1, inventoryId: "x", version: 0, publicationId: "p", publishedAt: now, publishedBy: "", ...d } as Dataset);
  const changes = (["items", "locations", "movements", "shoppingList", "receiptAliases", "inventoryChecks"] as const).flatMap((t) =>
    d[t].map((rec) => ({ t, id: rec.id, op: "put", rec }) as any),
  );
  assert.deepEqual(mergeChanges(emptyStore(), changes).rejected, []);
};

test("Zwei Lager zusammenführen: gleiche Artikel und Plätze werden eins, Bestände zählen zusammen", () => {
  const mine = data({
    items: [
      item("m1", { sku: "A-1", name: "Cola", barcode: "012345678905", barcodes: ["4006381333931"], hasExpiry: true }),
      item("m2", { sku: "A-2", name: " reis " }),
      item("m3", { sku: "A-3", name: "Mehl", unit: "kg" }),
    ],
    locations: [loc("p1", "K1", "Keller"), loc("p2", "K2", "Küche"), loc("p3", "K3", "Bad")],
    movements: [
      mv("b1", "m1", "p1", 2),
      mv("b2", "m2", "p2", 3),
      mv("b3", "m3", "p3", 4),
      mv("b4", "m3", "p3", -1, { kind: "transfer-out", transferId: "u" }),
      mv("b5", "m3", "p1", 1, { kind: "transfer-in", transferId: "u" }),
    ],
    shoppingList: [
      { id: "m1", itemId: "m1", quantity: 9, checked: false },
      { id: "m3", itemId: "m3", quantity: 1, checked: false },
      { id: "frei:1", itemId: "frei:1", quantity: 1, checked: false, name: "Kerzen" },
    ],
    receiptAliases: [{ id: "reis", text: "REIS", itemId: "m2" }],
    categories: ["Getränke", "Backen"],
  });
  const shared = data({
    items: [
      item("s1", { sku: "A-1", name: "Limo", barcode: "0012345678905" }),
      item("s2", { sku: "A-2", name: "Reis" }),
      item("s3", { sku: "A-3", name: "Mehl", unit: "Packung" }),
    ],
    locations: [loc("q1", "k1", "keller"), loc("q2", "K2", "Garage")],
    movements: [mv("c1", "s1", "q1", 5), mv("c2", "s2", "q2", 1)],
    shoppingList: [
      { id: "s1", itemId: "s1", quantity: 2, checked: false },
      { id: "frei:2", itemId: "frei:2", quantity: 4, checked: false, name: "kerzen" },
    ],
    categories: ["getränke"],
  });
  const r = combineInventories(mine, shared, now);
  accepted(r);
  assert.deepEqual(r.items.map((i) => i.id).sort(), ["m3", "s1", "s2", "s3"], "Mehl in kg bleibt neben Mehl in Packungen");
  assert.equal(total(r, "s1"), 7);
  assert.equal(total(r, "s2"), 4);
  assert.equal(total(r, "m3"), 4);
  assert.equal(r.movements.length, 7);
  const cola = r.items.find((i) => i.id === "s1")!;
  assert.deepEqual([cola.name, cola.barcode, cola.barcodes, cola.hasExpiry, cola.updatedAt], ["Limo", "0012345678905", ["4006381333931"], true, now]);
  assert.equal(r.items.find((i) => i.id === "m3")!.sku, "A-3 (2)");
  assert.deepEqual(r.locations.map((l) => `${l.id}:${l.code}`).sort(), ["p2:K2 (2)", "p3:K3", "q1:k1", "q2:K2"]);
  assert.deepEqual(r.shoppingList.map((e) => `${e.itemId}=${e.quantity}`), ["s1=2", "frei:2=4", "m3=1"]);
  assert.equal(r.receiptAliases[0].itemId, "s2");
  assert.equal(r.categories.length, 2);
  // Unveränderte gemeinsame Artikel bleiben dieselben, sonst würde jeder Abgleich sie neu senden
  assert.equal(r.items.find((i) => i.id === "s2"), shared.items[1]);
});

test("Zusammenführen: ein Barcode bleibt nur bei einem Artikel, zwei eigene Artikel fallen nicht zusammen", () => {
  const mine = data({
    items: [item("m1", { barcode: "111" }), item("m2", { barcode: "222" }), item("m3", { barcode: "111", unit: "Kasten" })],
    movements: [mv("b1", "m1", "p", 1), mv("b2", "m2", "p", 10)],
    locations: [loc("p")],
  });
  const shared = data({ items: [item("s1", { barcode: "111", barcodes: ["222"] })] });
  const r = combineInventories(mine, shared, now);
  accepted(r);
  assert.deepEqual([total(r, "s1"), total(r, "m2")], [1, 10]);
  assert.deepEqual(r.items.filter((i) => i.id !== "s1").map((i) => i.barcode), ["", ""]);
});

test("Zusammenführen mit gemeinsamer Herkunft verdoppelt nichts", () => {
  const d = data({ items: [item("a")], locations: [loc("l")], movements: [mv("b", "a", "l", 2)] });
  const r = combineInventories({ ...d, items: [item("a", { name: "Neu", updatedAt: now })] }, d, now);
  assert.equal(r.movements.length, 1);
  assert.equal(r.items[0].name, "Neu");
  assert.equal(r.items.length, 1);
});

test("Erinnerung an die Sicherung: nach 30 Tagen mit neuen Buchungen, „Später“ verschiebt um 7 Tage", () => {
  const at = Date.parse("2026-12-31T09:00:00.000Z");
  const booked = [{ occurredAt: "2026-12-20T08:00:00.000Z" }, { occurredAt: t0 }];
  assert.equal(backupReminder([], { now: at }), null);
  assert.equal(backupReminder(booked, { now: at }), 30);
  assert.equal(backupReminder(booked, { now: at - 2 * 86400000 }), null);
  assert.equal(backupReminder(booked, { now: at, saved: "2026-12-21T08:00:00.000Z" }), null, "seitdem nichts gebucht");
  assert.equal(backupReminder(booked, { now: at, saved: "2026-11-20T08:00:00.000Z" }), 41);
  assert.equal(backupReminder(booked, { now: at, later: "2026-12-26T08:00:00.000Z" }), null);
  assert.equal(backupReminder(booked, { now: at, later: "2026-12-20T08:00:00.000Z" }), 30);
});
