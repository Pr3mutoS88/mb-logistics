import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { datasetToStore, emptyStore, mergeChanges, recordHash, storeToDataset } from "../heimserver/syncCore.mjs";
import { needsRenewal } from "../heimserver/zertifikat.mjs";
import type { Item, Movement, ShoppingEntry } from "../src/db";
import { mergeBackup } from "../src/domain/backupMerge";
import { buildStockIndex, nextIssue } from "../src/domain/stock";
import { barcodeFields, findItemByBarcode, itemBarcodes, parseBarcodes } from "../src/scan/labels";
import { validateSnapshot } from "../src/snapshotValidation";
import { addShoppingEntry, parseShoppingList, refreshFromNeeds } from "../src/state/shoppingList";
import { countPending } from "../src/sync/homeSync";

const now = "2026-12-27T08:00:00.000Z";
const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id, sku: id, name: `Artikel ${id}`, unit: "Stück", barcode: "", minimumStock: 0, targetStock: 0, notes: "", createdAt: now, ...extra,
});
const loc = (id: string) => ({ id, code: id, name: "Keller", notes: "" });
const mv = (id: string, extra: Partial<Movement> = {}): Movement => ({
  id, itemId: "a", locationId: "l1", kind: "receipt", quantityDelta: 1, note: "", occurredAt: now, ...extra,
});
const put = (t: string, rec: any, base: string | null = null) => ({ t, id: rec.id, op: "put", rec, base }) as any;
const del = (t: string, rec: any) => ({ t, id: rec.id, op: "del", base: recordHash(rec) }) as any;
const server = (...items: Item[]) => {
  const store = emptyStore();
  store.inventoryId = "inv";
  mergeChanges(store, [put("locations", loc("l1")), ...items.map((i) => put("items", i))]);
  return store;
};

test("Offline-Buchung auf gelöschten Artikel und Lagerplatz stellt beide wieder her", () => {
  const store = server(item("a"));
  mergeChanges(store, [del("items", item("a")), del("locations", loc("l1"))]);
  assert.equal(store.tables.items.a, undefined);
  const r = mergeChanges(store, [put("movements", mv("m1"))]);
  assert.deepEqual(r.rejected, []);
  assert.ok(store.tables.items.a && store.tables.locations.l1 && store.tables.movements.m1);
  assert.deepEqual(store.deleted, { items: {}, locations: {} });
  assert.doesNotThrow(() => validateSnapshot(storeToDataset(store)));
});

test("Wurde der gelöschte Artikel neu angelegt, bleiben Nummer und Barcodes eindeutig", () => {
  const old = item("a", { sku: "ART-1", barcode: "4006381333931", barcodes: ["96385074"] });
  const store = server(old);
  mergeChanges(store, [del("items", old), put("items", item("neu", { sku: "art-1", barcode: "4006381333931" }))]);
  mergeChanges(store, [put("movements", mv("m1"))]);
  assert.equal(store.tables.items.a.sku, "ART-1 (2)");
  assert.equal(store.tables.items.a.barcode, "96385074");
  assert.doesNotThrow(() => validateSnapshot(storeToDataset(store)));
});

test("Eine ungültige Buchung stellt nichts wieder her", () => {
  const store = server(item("a"));
  mergeChanges(store, [del("items", item("a"))]);
  const r = mergeChanges(store, [put("movements", mv("m1", { quantityDelta: 0 }))]);
  assert.equal(r.rejected.length, 1);
  assert.equal(store.tables.items.a, undefined);
});

test("Sicherung enthält Kaufliste und Belegzuordnungen", () => {
  const store = server(item("a"));
  mergeChanges(store, [
    put("shoppingList", { id: "frei:1", itemId: "frei:1", name: "Geschenkpapier", quantity: 2, checked: false, manual: true }),
    put("receiptAliases", { id: "MILCH", text: "MILCH", itemId: "a" }),
  ]);
  const dataset = JSON.parse(JSON.stringify(storeToDataset(store)));
  assert.doesNotThrow(() => validateSnapshot(dataset));
  const restored = datasetToStore(dataset);
  assert.deepEqual(restored.tables.shoppingList, store.tables.shoppingList);
  assert.deepEqual(restored.tables.receiptAliases, store.tables.receiptAliases);
  const { shoppingList, receiptAliases, ...old } = dataset;
  assert.doesNotThrow(() => validateSnapshot(old), "Sicherungen vor 2.10 bleiben ladbar");

  const empty = { items: [], locations: [], movements: [], categories: [], inventoryChecks: [], shoppingList: [], receiptAliases: [] };
  const merged = mergeBackup(empty, dataset);
  assert.equal(merged.shoppingList.length, 1);
  assert.equal(merged.receiptAliases.length, 1);
  const own: ShoppingEntry[] = [{ id: "a", itemId: "a", quantity: 1, checked: false }];
  assert.deepEqual(mergeBackup({ ...empty, shoppingList: own }, dataset).shoppingList, own, "vorhandene Kaufliste bleibt");
  assert.doesNotThrow(() => mergeBackup({ ...empty, shoppingList: own }, old as any));
});

test("Kaufliste: freie Einträge und Einträge von Hand überstehen das Aktualisieren", () => {
  const items = [item("a", { name: "Milch" }), item("b", { name: "Brot" })];
  let rows = addShoppingEntry([], { name: " Geschenkpapier ", quantity: 2 }, items, () => "x1");
  rows = addShoppingEntry(rows, { name: "milch" }, items, () => "x2");
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.quantity]), [["frei:x1", "Geschenkpapier", 2], ["a", undefined, 1]]);
  assert.equal(addShoppingEntry(rows, { name: "GESCHENKPAPIER", quantity: 3 }, items, () => "x3").length, 2, "kein Doppel");
  const next = refreshFromNeeds(rows, [{ itemId: "b", quantity: 4 }, { itemId: "a", quantity: 6 }]);
  assert.deepEqual(next.map((r) => [r.id, r.quantity]), [["b", 4], ["a", 6], ["frei:x1", 2]]);
  assert.deepEqual(refreshFromNeeds(next, []).map((r) => r.id), ["a", "frei:x1"], "nur Einträge von Hand bleiben");
  assert.deepEqual(parseShoppingList(JSON.stringify(rows)), rows);
});

test("Ein Gerät mit älterer App löscht Text und Merkmal eines freien Eintrags nicht", () => {
  const store = server(item("a"));
  const row = { id: "frei:1", itemId: "frei:1", name: "Kerzen", quantity: 1, checked: false, manual: true };
  mergeChanges(store, [put("shoppingList", row)]);
  const { name, manual, ...stripped } = row;
  const r = mergeChanges(store, [put("shoppingList", stripped, recordHash(row))]);
  assert.deepEqual(r, { applied: 0, rejected: [] });
  assert.deepEqual(store.tables.shoppingList["frei:1"], row);
  assert.equal(mergeChanges(store, [put("shoppingList", { ...stripped, id: "frei:2", itemId: "frei:2" })]).rejected.length, 1);
});

test("Mehrere Barcodes je Artikel", () => {
  assert.deepEqual(parseBarcodes("4006381333931\n 96385074 , 4006381333931;ABC"), ["4006381333931", "96385074", "ABC"]);
  const a = item("a", barcodeFields(["4006381333931", "96385074"]));
  assert.deepEqual(itemBarcodes(a), ["4006381333931", "96385074"]);
  assert.equal(findItemByBarcode("96385074", [item("b"), a])?.id, "a");
  assert.deepEqual(barcodeFields([]), { barcode: "", barcodes: undefined });
  const store = emptyStore();
  assert.equal(mergeChanges(store, [put("items", a), put("items", item("b", { barcodes: "x" as any }))]).rejected.length, 1);
});

test("„1 entnehmen“: ältestes MHD zuerst, über alle Lagerplätze", () => {
  const index = buildStockIndex([
    mv("1", { quantityDelta: 5 }),
    mv("2", { quantityDelta: 2, expiryDate: "2027-03-01" }),
    mv("3", { quantityDelta: 0.5, expiryDate: "2027-01-10", locationId: "l2" }),
  ]);
  assert.deepEqual(nextIssue(index, "a", ["l1", "l2"]), { locationId: "l2", expiryDate: "2027-01-10", quantity: 0.5 });
  assert.deepEqual(nextIssue(index, "a", ["l1"]), { locationId: "l1", expiryDate: "2027-03-01", quantity: 1 });
  assert.deepEqual(nextIssue(buildStockIndex([mv("1")]), "a", ["l1"]), { locationId: "l1", quantity: 1 });
  assert.equal(nextIssue(index, "b", ["l1", "l2"]), undefined);
  const conflict = buildStockIndex([mv("1", { quantityDelta: 5 }), mv("2", { kind: "issue", quantityDelta: -1, expiryDate: "2027-01-01" })]);
  assert.equal(nextIssue(conflict, "a", ["l1"]), undefined, "widersprüchlicher Platz muss erst gezählt werden");
});

test("Offene Änderungen werden gezählt", () => {
  const a = item("a");
  const map = (rows: any[]) => new Map(rows.map((r) => [r.id, r]));
  const local = {
    items: map([{ ...a, name: "neu" }]), locations: map([]), categories: map([]), movements: map([mv("m1"), mv("m2")]),
    inventoryChecks: map([]), shoppingList: map([]), receiptAliases: map([]),
  } as any;
  const synced = new Map([["items:a", recordHash(a)], ["movements:m1", "x"], ["locations:weg", "y"]]);
  assert.equal(countPending(local, synced), 3); // geänderter Artikel, neue Buchung, gelöschter Lagerplatz
});

test("Zertifikat wird 90 Tage vor Ablauf erneuert", () => {
  const at = Date.parse("2029-01-01T00:00:00Z");
  assert.equal(needsRenewal("Mar  1 00:00:00 2029 GMT", at), true);
  assert.equal(needsRenewal("Jun  1 00:00:00 2029 GMT", at), false);
  assert.equal(needsRenewal("Dec  1 00:00:00 2028 GMT", at), true);
});

test("Heimserver erneuert ein ablaufendes Zertifikat im laufenden Betrieb", { timeout: 40_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "mb-zert-"));
  const certs = join(dir, "daten/zertifikate");
  let proc: ReturnType<typeof spawn> | undefined;
  try {
    execFileSync("bash", ["heimserver/einrichten.sh", "--ohne-autostart", `--ordner=${dir}`], { stdio: "ignore" });
    const configFile = join(dir, "daten/einstellungen.json");
    writeFileSync(configFile, JSON.stringify({ ...JSON.parse(readFileSync(configFile, "utf8")), httpPort: 18090, httpsPort: 18453 }));
    // Bisheriges Zertifikat durch eines ersetzen, das in 10 Tagen abläuft
    const f = (name: string) => join(certs, name);
    execFileSync("openssl", ["req", "-new", "-key", f("server.key"), "-subj", "/CN=alt", "-out", f("alt.csr")], { stdio: "ignore" });
    execFileSync("openssl", ["x509", "-req", "-in", f("alt.csr"), "-CA", f("mb-logistics-ca.crt"), "-CAkey", f("mb-logistics-ca.key"), "-CAcreateserial", "-days", "10", "-extfile", f("server.ext"), "-out", f("server.crt")], { stdio: "ignore" });
    const ca = readFileSync(f("mb-logistics-ca.crt"), "utf8");
    proc = spawn(process.execPath, ["heimserver/heimserver.mjs"], {
      env: { ...process.env, MB_DATEN: join(dir, "daten"), MB_ZERTIFIKAT_PRUEFUNG_MS: "300" },
    });
    let log = "";
    proc.stdout!.on("data", (d) => (log += d));
    proc.stderr!.on("data", (d) => (log += d));
    for (let i = 0; i < 200 && !/Serverzertifikat erneuert|fehlgeschlagen|nicht verwendbar/.test(log); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(log, /Serverzertifikat erneuert/);
    const { connect } = await import("node:tls");
    const served = await new Promise<string>((ok, fail) => {
      const s = connect({ host: "127.0.0.1", port: 18453, servername: "localhost", ca }, () => {
        ok(s.getPeerCertificate().valid_to);
        s.end();
      }).on("error", fail);
    });
    assert.equal(needsRenewal(served), false, `ausgeliefert: gültig bis ${served}`);
    assert.equal(readFileSync(f("mb-logistics-ca.crt"), "utf8"), ca, "Zertifizierungsstelle unverändert");
    assert.ok(new X509Certificate(readFileSync(f("server.crt"))).checkIssued(new X509Certificate(ca)));
  } finally {
    proc?.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
