import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStockIndex, formatDateOnly, stockQueries } from "../src/domain/stock";
import type { Movement } from "../src/db";

const mv = (p: Partial<Movement>): Movement =>
  ({ id: Math.random().toString(36), itemId: "a", locationId: "L1", kind: "receipt", quantityDelta: 1, note: "", occurredAt: "2026-10-01T10:00:00.000Z", ...p }) as Movement;

test("Chargen je Lagerplatz, nach MHD sortiert; negative Charge wird gemeldet", () => {
  const index = buildStockIndex([
    mv({ quantityDelta: 2, expiryDate: "2027-03-01" }),
    mv({ quantityDelta: 1, expiryDate: "2026-12-01" }),
    mv({ quantityDelta: 3 }),
    mv({ locationId: "L2", quantityDelta: -1, kind: "issue", expiryDate: "2026-11-05" }),
  ]);
  const s = stockQueries(index);
  assert.deepEqual(s.availableLots("a", "L1").map((l) => l.expiryDate), ["2026-12-01", "2027-03-01"]);
  assert.equal(s.undatedBalance("a", "L1"), 3);
  assert.equal(s.lotIntegrityMessage("a", "L1"), "");
  assert.match(s.lotIntegrityMessage("a", "L2"), /2026-11-05 hat rechnerisch -1/);
  assert.equal(s.totalFor("a"), 5);
  assert.deepEqual(index.allExpiryLots.map((l) => l.expiryDate), ["2026-11-05", "2026-12-01", "2027-03-01"]);
});

test("Datum wie bisher mit toLocaleDateString", () => {
  for (const d of ["2026-01-05", "2026-11-30", "2027-03-01"])
    assert.equal(formatDateOnly(d), new Date(d + "T00:00:00").toLocaleDateString("de-DE"));
});
