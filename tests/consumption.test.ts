import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeConsumption, buildBuckets, isoWeek, suggestMinimum } from "../src/domain/consumption";
import type { Item, Movement } from "../src/db";

const item = (id: string, minimumStock = 0): Item => ({
  id, sku: id, name: id, unit: "Stück", barcode: "", minimumStock, targetStock: 0, notes: "", createdAt: "2026-01-01T00:00:00.000Z",
});
let n = 0;
const mv = (itemId: string, kind: Movement["kind"], q: number, when: string, extra: Partial<Movement> = {}): Movement => ({
  id: `m${++n}`, itemId, locationId: "l", kind, quantityDelta: q, note: "", occurredAt: when, ...extra,
});

test("Kalenderwochen nach ISO", () => {
  assert.deepEqual(isoWeek(new Date(2026, 9, 20)), { year: 2026, week: 43 });
  assert.deepEqual(isoWeek(new Date(2027, 0, 1)), { year: 2026, week: 53 });
  assert.deepEqual(isoWeek(new Date(2026, 0, 1)), { year: 2026, week: 1 });
  const b = buildBuckets("week", 4, new Date(2026, 9, 20));
  assert.deepEqual(b.map((x) => x.label), ["KW 40", "KW 41", "KW 42", "KW 43"]);
  assert.equal(b[3].start.getDay(), 1);
  assert.deepEqual(buildBuckets("month", 3, new Date(2026, 0, 15)).map((x) => x.label), ["Nov 25", "Dez 25", "Jan 26"]);
});

test("Verbrauch je Woche, Durchschnitt, Storno zählt nicht, Vorschlag", () => {
  const now = new Date(2026, 9, 20, 12);
  const list: Movement[] = [mv("milch", "receipt", 50, "2026-07-01T08:00:00Z")];
  // 8 Wochen lang 3 Liter pro Woche
  for (let w = 0; w < 8; w++) list.push(mv("milch", "issue", -3, new Date(2026, 9, 20 - 7 * w - 1, 10).toISOString()));
  const wrong = mv("milch", "issue", -10, "2026-10-19T09:00:00Z");
  list.push(wrong, mv("milch", "adjustment", 10, "2026-10-19T09:05:00Z", { reversalOf: wrong.id }));
  list.push(mv("milch", "transfer-out", -5, "2026-10-18T09:00:00Z", { transferId: "t" }));
  const r = analyzeConsumption(list, [item("milch", 2), item("salz", 1)], { kind: "week", count: 8, coverWeeks: 2, now });
  const row = r.rows[0];
  assert.equal(row.total, 24);
  assert.equal(row.count, 8);
  assert.ok(Math.abs(row.perWeek - 3) < 0.5, `pro Woche ${row.perWeek}`);
  assert.equal(row.suggestion, Math.ceil(row.perWeek * 2));
  assert.deepEqual(r.idle, []); // Salz hat keine Buchungen vor dem Zeitraum → nicht als „ohne Verbrauch“ melden
});

test("Neuer Artikel wird nicht unterschätzt", () => {
  const now = new Date(2026, 9, 20, 12);
  const list = [mv("neu", "receipt", 10, "2026-10-12T08:00:00Z"), mv("neu", "issue", -4, "2026-10-15T08:00:00Z")];
  const r = analyzeConsumption(list, [item("neu")], { kind: "week", count: 12, coverWeeks: 1, now });
  assert.ok(r.rows[0].perWeek > 3, `pro Woche ${r.rows[0].perWeek}`);
});

test("Vorschlag rundet auf", () => {
  assert.equal(suggestMinimum(0.2, 2, false), 1);
  assert.equal(suggestMinimum(2.1, 2, false), 5);
  assert.equal(suggestMinimum(0.3, 2, true), 1);
  assert.equal(suggestMinimum(0, 2, false), 0);
});

test("Wenig Daten: kein Vorschlag, Trend nur seit es den Artikel gibt", () => {
  const now = new Date(2026, 9, 20, 12);
  const list = [mv("lim", "receipt", 10, "2026-10-14T08:00:00Z"), mv("lim", "issue", -3, "2026-10-16T08:00:00Z")];
  const r = analyzeConsumption(list, [item("lim")], { kind: "month", count: 6, coverWeeks: 2, now });
  assert.equal(r.rows[0].reliable, false);
  assert.equal(r.rows[0].trend, "gleich");
});
