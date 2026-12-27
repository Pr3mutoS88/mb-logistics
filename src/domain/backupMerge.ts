import type { Dataset, InventoryCheck, Item, Location, Movement, ShoppingEntry } from "../db";
import type { ReceiptAlias } from "./receipt";
import { mergeCategories } from "../state/categories";

export type LocalData = {
  items: Item[];
  locations: Location[];
  movements: Movement[];
  categories: string[];
  inventoryChecks: InventoryCheck[];
  shoppingList: ShoppingEntry[];
  receiptAliases: ReceiptAlias[];
};

export type MergeResult = LocalData & {
  added: { items: number; locations: number; movements: number; inventoryChecks: number; categories: number };
  updated: { items: number; locations: number };
};

/** Ist der Datensatz aus der Sicherung neuer als der vorhandene? Ohne Zeitstempel gewinnt der vorhandene. */
const isNewer = (candidate: { updatedAt?: string }, existing: { updatedAt?: string }) =>
  String(candidate.updatedAt || "") > String(existing.updatedAt || "");

function mergeRecords<T extends { id: string; updatedAt?: string }>(local: T[], incoming: T[]) {
  const byId = new Map(local.map((r) => [r.id, r]));
  let added = 0;
  let updated = 0;
  for (const record of incoming) {
    const existing = byId.get(record.id);
    if (!existing) {
      byId.set(record.id, record);
      added++;
    } else if (isNewer(record, existing)) {
      byId.set(record.id, record);
      updated++;
    }
  }
  return { records: [...byId.values()], added, updated };
}

function appendMissing<T extends { id: string }>(local: T[], incoming: T[]) {
  const ids = new Set(local.map((r) => r.id));
  const missing = incoming.filter((r) => !ids.has(r.id));
  return { records: [...local, ...missing], added: missing.length };
}

/**
 * Sicherung in den vorhandenen Stand einspielen, ohne etwas zu verlieren:
 * - Buchungen und Inventuren: fehlende werden ergänzt, nichts wird geändert oder gelöscht.
 * - Artikel und Lagerplätze: fehlende werden ergänzt; vorhandene nur ersetzt, wenn die Sicherung neuer ist.
 * - Kategorien: Vereinigung.
 * - Belegzuordnungen: wie Artikel.
 * - Kaufliste: nur, wenn das Gerät keine hat. Sonst stünde längst Gekauftes wieder auf der aktuellen Liste.
 */
export function mergeBackup(local: LocalData, backup: Dataset): MergeResult {
  const items = mergeRecords(local.items, backup.items);
  const locations = mergeRecords(local.locations, backup.locations);
  const movements = appendMissing(local.movements, backup.movements);
  const inventoryChecks = appendMissing(local.inventoryChecks, backup.inventoryChecks || []);
  const categories = mergeCategories(
    local.categories,
    backup.categories || [],
    items.records.map((i) => i.category),
  );
  return {
    items: items.records,
    locations: locations.records,
    movements: movements.records,
    inventoryChecks: [...inventoryChecks.records].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    categories,
    shoppingList: local.shoppingList.length ? local.shoppingList : backup.shoppingList || [],
    receiptAliases: mergeRecords(local.receiptAliases, backup.receiptAliases || []).records,
    added: {
      items: items.added,
      locations: locations.added,
      movements: movements.added,
      inventoryChecks: inventoryChecks.added,
      categories:
        categories.length -
        mergeCategories(
          local.categories,
          local.items.map((i) => i.category),
        ).length,
    },
    updated: { items: items.updated, locations: locations.updated },
  };
}
