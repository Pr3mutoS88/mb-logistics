import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildStockIndex, stockQueries, movementKindLabel } from "../src/domain/stock";
import { validateSnapshot } from "../src/snapshotValidation";
import { resolveCategory, NO_CATEGORY, inferCategory } from "../src/catalog";
import { parseQuantity, formatQuantity } from "../src/quantity";
import type { Dataset, Movement } from "../src/db";

const backup = JSON.parse(
  readFileSync(new URL("./fixtures/backup.json", import.meta.url), "utf8"),
) as Dataset;

const mv = (p: Partial<Movement>): Movement => ({
  id: crypto.randomUUID(),
  itemId: "i1",
  locationId: "l1",
  kind: "receipt",
  quantityDelta: 1,
  note: "",
  occurredAt: "2026-10-01T10:00:00.000Z",
  ...p,
});

test("Beispiel-Backup besteht die Importprüfung", () => {
  assert.doesNotThrow(() => validateSnapshot(structuredClone(backup)));
});

test("Bestand: Summe aus Chargen + ohne MHD = Platzbestand (Beispiel-Backup)", () => {
  const index = buildStockIndex(backup.movements);
  const q = stockQueries(index);
  for (const item of backup.items)
    for (const loc of backup.locations) {
      const lots = index.allExpiryLots
        .filter((l) => l.itemId === item.id && l.locationId === loc.id)
        .reduce((s, l) => s + l.quantity, 0);
      const sum = Math.round((lots + q.undatedBalance(item.id, loc.id)) * 1e6) / 1e6;
      assert.equal(sum, q.byLocation(item.id, loc.id), `${item.name} @ ${loc.code}`);
    }
  for (const item of backup.items) {
    const perLoc = backup.locations.reduce((s, l) => s + q.byLocation(item.id, l.id), 0);
    assert.equal(Math.round(perLoc * 1e6) / 1e6, q.totalFor(item.id), item.name);
  }
});

test("Bestand: keine negativen Chargen im Beispiel-Backup", () => {
  const q = stockQueries(buildStockIndex(backup.movements));
  for (const item of backup.items)
    for (const loc of backup.locations) assert.equal(q.lotIntegrityMessage(item.id, loc.id), "");
});

test("Bestand: Charge, Entnahme und Umlagerung", () => {
  const ms = [
    mv({ quantityDelta: 5, expiryDate: "2026-12-01" }),
    mv({ quantityDelta: 2 }),
    mv({ kind: "issue", quantityDelta: -1, expiryDate: "2026-12-01" }),
    mv({ kind: "transfer-out", quantityDelta: -2, expiryDate: "2026-12-01", transferId: "t" }),
    mv({
      kind: "transfer-in",
      locationId: "l2",
      quantityDelta: 2,
      expiryDate: "2026-12-01",
      transferId: "t",
    }),
  ];
  const q = stockQueries(buildStockIndex(ms));
  assert.equal(q.totalFor("i1"), 6);
  assert.equal(q.byLocation("i1", "l1"), 4);
  assert.equal(q.byLocation("i1", "l2"), 2);
  assert.equal(q.undatedBalance("i1", "l1"), 2);
  assert.deepEqual(
    q.availableLots("i1", "l1").map((l) => l.quantity),
    [2],
  );
});

test("Bestand: negative Charge wird als Datenfehler gemeldet", () => {
  const q = stockQueries(
    buildStockIndex([mv({ kind: "issue", quantityDelta: -1, expiryDate: "2026-01-01" })]),
  );
  assert.match(q.lotIntegrityMessage("i1", "l1"), /Datenfehler/);
});

test("Dezimalmengen mit Komma und Punkt", () => {
  assert.equal(parseQuantity("1,5"), 1.5);
  assert.equal(parseQuantity("2.25"), 2.25);
  assert.ok(Number.isNaN(parseQuantity("abc")));
  // Tausenderpunkt wie in der Anzeige
  assert.equal(parseQuantity("1.500"), 1500);
  assert.equal(parseQuantity("1.234.500,5"), 1234500.5);
  assert.equal(parseQuantity("0.125"), 0.125);
  assert.equal(parseQuantity("12.50"), 12.5);
  assert.equal(formatQuantity(1.5), "1,5");
});

test("Kategorie: bestehende Kategorien werden genutzt, keine neuen erfunden", () => {
  const cats = backup.categories!;
  assert.equal(resolveCategory("Salami", "", cats), "Wurst");
  assert.equal(resolveCategory("Hackfleisch", "", cats), "Fleisch");
  assert.equal(resolveCategory("Thunfisch", "", cats), "Fisch");
  assert.equal(resolveCategory("Blumenkohl", "", cats), "Gemüse");
  assert.equal(resolveCategory("Schokolade", "", cats), "Süßigkeiten");
  assert.equal(resolveCategory("Duschgel", "", cats), "Hygiene");
  // Unbekannt → ohne Kategorie statt neuer Kategorie „Sonstiges“
  assert.equal(resolveCategory("Airfryer", "", cats), "");
  for (const name of ["Spaghetti", "Kabelbinder", "Airfryer", "Lachs", "Gouda"]) {
    const c = resolveCategory(name, "", cats);
    assert.ok(c === "" || cats.includes(c), `${name} → ${c}`);
  }
  // Ausdrückliche Wahl hat Vorrang, auch „Ohne Kategorie“
  assert.equal(resolveCategory("Salami", "Käse", cats), "Käse");
  assert.equal(resolveCategory("Salami", NO_CATEGORY, cats), "");
  // Ohne eigene Kategorien: altes Verhalten
  assert.equal(resolveCategory("Salami", "", []), "Fleisch & Wurst");
  assert.equal(inferCategory("Airfryer"), "Sonstiges");
});

test("Buchungsarten haben deutsche Bezeichnungen", () => {
  assert.equal(movementKindLabel("receipt"), "Wareneingang");
  assert.equal(movementKindLabel("adjustment"), "Inventurkorrektur");
});

import { mergeBackup } from "../src/domain/backupMerge";

test("Sicherung einspielen: nichts geht verloren, ältere Datei überschreibt nichts", () => {
  const local = {
    items: structuredClone(backup.items),
    locations: structuredClone(backup.locations),
    movements: structuredClone(backup.movements),
    categories: [...backup.categories!],
    inventoryChecks: structuredClone(backup.inventoryChecks!),
    shoppingList: [],
    receiptAliases: [],
  };
  // Auf dem Gerät: ein neuer Artikel, eine neue Buchung, ein geänderter Artikel (neuer als die Sicherung)
  local.items.push({
    ...backup.items[0],
    id: "neu",
    sku: "NEU",
    name: "Neu",
    updatedAt: "2026-10-18T10:00:00Z",
  });
  local.items[1] = { ...local.items[1], name: "Lokal geändert", updatedAt: "2026-10-18T10:00:00Z" };
  local.movements.push(mv({ id: "m-neu", itemId: "neu", locationId: backup.locations[0].id }));
  // Sicherung ist älter und kennt diese Änderungen nicht
  const r = mergeBackup(local, structuredClone(backup));
  assert.equal(r.items.length, backup.items.length + 1);
  assert.equal(r.items.find((i) => i.id === local.items[1].id)?.name, "Lokal geändert");
  assert.ok(r.movements.some((m) => m.id === "m-neu"));
  assert.equal(r.added.movements, 0);
  // Umgekehrt: leeres Gerät bekommt alles
  const empty = mergeBackup(
    { items: [], locations: [], movements: [], categories: [], inventoryChecks: [], shoppingList: [], receiptAliases: [] },
    backup,
  );
  assert.equal(empty.items.length, backup.items.length);
  assert.equal(empty.movements.length, backup.movements.length);
  assert.equal(empty.added.movements, backup.movements.length);
  // Gerät mit gelöschten Buchungen (z. B. alter Stand) bekommt sie zurück
  const partial = mergeBackup({ ...local, movements: local.movements.slice(0, 10) }, backup);
  assert.equal(partial.movements.length, backup.movements.length);
});
