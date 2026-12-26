import { test } from "node:test";
import assert from "node:assert/strict";
import { planReversal, reversedIds } from "../src/domain/reversal";
import { buildStockIndex, stockQueries } from "../src/domain/stock";
import type { Movement } from "../src/db";

let n = 0;
const opts = { now: "2026-10-20T10:00:00.000Z", operatorName: "Max", newId: () => `r${++n}` };
const mv = (id: string, kind: Movement["kind"], quantityDelta: number, extra: Partial<Movement> = {}): Movement => ({
  id, itemId: "a", locationId: "l1", kind, quantityDelta, note: "", occurredAt: "2026-10-19T08:00:00.000Z", ...extra,
});

test("Wareneingang stornieren hebt den Bestand auf und ist nur einmal möglich", () => {
  const list = [mv("m1", "receipt", 5)];
  const plan = planReversal(list[0], list, opts);
  assert.ok(plan.ok);
  const all = [...list, ...plan.movements];
  assert.equal(stockQueries(buildStockIndex(all)).totalFor("a"), 0);
  assert.equal(plan.movements[0].reversalOf, "m1");
  assert.ok(reversedIds(all).has("m1"));
  assert.equal(planReversal(list[0], all, opts).ok, false);
  assert.equal(planReversal(plan.movements[0], all, opts).ok, false);
});

test("Storno wird abgelehnt, wenn die Ware schon entnommen wurde", () => {
  const list = [mv("m1", "receipt", 5, { expiryDate: "2026-12-01" }), mv("m2", "issue", -4, { expiryDate: "2026-12-01" })];
  const plan = planReversal(list[0], list, opts);
  assert.equal(plan.ok, false);
  // Entnahme stornieren geht (Bestand steigt)
  assert.ok(planReversal(list[1], list, opts).ok);
});

test("Umlagerung wird als Ganzes zurückgebucht", () => {
  const list = [
    mv("m1", "receipt", 3),
    mv("t1", "transfer-out", -3, { transferId: "T" }),
    mv("t2", "transfer-in", 3, { transferId: "T", locationId: "l2" }),
  ];
  const plan = planReversal(list[2], list, opts);
  assert.ok(plan.ok);
  assert.equal(plan.movements.length, 2);
  const q = stockQueries(buildStockIndex([...list, ...plan.movements]));
  assert.equal(q.byLocation("a", "l1"), 3);
  assert.equal(q.byLocation("a", "l2"), 0);
  assert.equal(new Set(plan.movements.map((m) => m.transferId)).size, 1);
});
