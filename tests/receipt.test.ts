import { test } from "node:test";
import assert from "node:assert/strict";
import { guessItems, parseReceipt, quantityFor } from "../src/domain/receipt";
import type { Item } from "../src/db";

const item = (id: string, name: string, unit = "Stück"): Item => ({
  id, sku: id, name, unit, barcode: "", minimumStock: 0, targetStock: 0, notes: "", createdAt: "2026-01-01T00:00:00.000Z",
});

const KASSENZETTEL = `REWE Markt GmbH
Musterstraße 1
UID Nr.: DE812706034
                         EUR
JA! H-MILCH 1,5%           1,98 B
2 Stk x 0,99
BIO GURKE                  0,79 B
LEERGUT                   -0,75 A
BANANEN                    1,02 B
0,512 kg x 1,99 EUR/kg
WÜRSTCHEN WIENER           2,49 B
KLOPAPIER 3LAG 10ER        3,95 A
JA! H-MILCH 1,5%           0,99 B
--------------------------------
SUMME                    EUR 10,47
Geg. EC-Cash             EUR 10,47
Steuer  %   Netto   Steuer  Brutto
A= 19,0%    2,69    0,51    3,20
B=  7,0%    6,79    0,48    7,27
Datum: 23.10.2026  Uhrzeit: 18:12:01
Vielen Dank für Ihren Einkauf`;

test("Kassenzettel: Positionen, Mengen, Gewicht; Summe/Pfand/Steuer werden übersprungen", () => {
  const lines = parseReceipt(KASSENZETTEL);
  assert.deepEqual(
    lines.map((l) => [l.text, l.quantity, l.weightKg ?? null]),
    [
      ["JA! H-MILCH 1,5%", 3, null],
      ["BIO GURKE", 1, null],
      ["BANANEN", 1, 0.512],
      ["WÜRSTCHEN WIENER", 1, null],
      ["KLOPAPIER 3LAG 10ER", 1, null],
    ],
  );
});

test("Lieferschein (kopierter PDF-Text): Menge vorne oder hinten", () => {
  const text = `Lieferschein Nr. 4711
Bestellnummer 123-456
Pos Menge Artikel
1 3 x Batterien AA 4er
2 2 Stück Spülmaschinentabs 40er 7,98
Kaffee Bohnen 1kg x2
Versandkosten 0,00`;
  assert.deepEqual(
    parseReceipt(text).map((l) => [l.text, l.quantity]),
    [
      ["Batterien AA 4er", 3],
      ["Spülmaschinentabs 40er", 2],
      ["Kaffee Bohnen 1kg", 2],
    ],
  );
});

test("Zuordnungsvorschlag erkennt Abkürzungen", () => {
  const items = [item("m", "Milch"), item("g", "Gurke"), item("k", "Klopapier"), item("w", "Wiener Würstchen"), item("b", "Bananen", "kg")];
  assert.equal(guessItems("JA! H-MILCH 1,5%", items)[0].item.id, "m");
  assert.equal(guessItems("WÜRSTCHEN WIENER", items)[0].item.id, "w");
  assert.equal(guessItems("KLOPAPIER 3LAG", items)[0].item.id, "k");
  const banana = parseReceipt(KASSENZETTEL).find((l) => l.text === "BANANEN")!;
  assert.equal(quantityFor(banana, items[4]), 0.512);
  assert.equal(quantityFor(banana, item("x", "Bananen", "Stück")), 1);
});
