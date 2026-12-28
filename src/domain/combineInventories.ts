import type { InventoryCheck, Item, Location, Movement, ShoppingEntry } from "../db";
import { FREE_ENTRY_PREFIX } from "../../heimserver/syncCore.mjs";
import { sameBarcode } from "../scan/barcode";
import { barcodeFields, itemBarcodes } from "../scan/labels";
import { normalizeIdentifier } from "../snapshotValidation";
import { mergeCategories } from "../state/categories";
import type { LocalData } from "./backupMerge";

const same = (a: string, b: string) => normalizeIdentifier(a) === normalizeIdentifier(b);
const newer = (a: { updatedAt?: string }, b: { updatedAt?: string }) =>
  String(a.updatedAt || "") > String(b.updatedAt || "");
const hasCode = (codes: readonly string[], code: string) => codes.some((c) => sameBarcode(c, code));

/** „A-1“ → „A-1 (2)“, falls der Wert schon vergeben ist. */
function unused(value: string, taken: Set<string>): string {
  let next = value;
  for (let n = 2; taken.has(normalizeIdentifier(next)); n++) next = `${value} (${n})`;
  taken.add(normalizeIdentifier(next));
  return next;
}

/**
 * Zwei getrennt entstandene Lager zu einem machen: `mine` (dieses Gerät) kommt zu `shared` (Heimserver) dazu.
 * - Artikel gelten als gleich bei gleicher Einheit und gleichem Barcode, sonst bei gleicher Einheit und gleichem Namen.
 * - Lagerplätze gelten als gleich, wenn Code und Bezeichnung übereinstimmen.
 * - Alles andere bleibt getrennt; doppelte Artikelnummern und Lagerplatz-Codes bekommen einen Zusatz.
 * - Gibt es dieselbe Buchung auf beiden Seiten (z. B. nach einem Abgleich per QR-Code), zählt sie einmal, und ihr Artikel
 *   und Lagerplatz sind dieselben wie dort, auch wenn sie inzwischen anders heißen.
 * - Alle Buchungen beider Seiten bleiben erhalten, die Bestände zählen also zusammen.
 */
export function combineInventories(
  mine: LocalData,
  shared: LocalData,
  now = new Date().toISOString(),
): LocalData {
  const items = new Map(shared.items.map((i) => [i.id, i]));
  const locations = new Map(shared.locations.map((l) => [l.id, l]));
  const itemOf = new Map<string, string>();
  const locationOf = new Map<string, string>();

  const known = new Map(shared.movements.map((m) => [m.id, m]));
  for (const m of mine.movements) {
    const same = known.get(m.id);
    if (!same) continue;
    if (!items.has(m.itemId) && items.has(same.itemId)) itemOf.set(m.itemId, same.itemId);
    if (!locations.has(m.locationId) && locations.has(same.locationId)) locationOf.set(m.locationId, same.locationId);
  }

  // ---------- Artikel ----------
  const takenItems = new Set<string>(itemOf.values());
  const openItems: Item[] = [];
  for (const m of mine.items) {
    const existing = items.get(m.id);
    if (!existing) {
      openItems.push(m);
      continue;
    }
    takenItems.add(m.id);
    if (newer(m, existing)) items.set(m.id, m);
  }
  const match = (test: (a: Item, b: Item) => boolean) => {
    for (const m of openItems) {
      if (itemOf.has(m.id)) continue;
      const hit = shared.items.find((s) => !takenItems.has(s.id) && same(s.unit, m.unit) && test(m, s));
      if (!hit) continue;
      takenItems.add(hit.id);
      itemOf.set(m.id, hit.id);
    }
  };
  match((a, b) => itemBarcodes(a).some((c) => hasCode(itemBarcodes(b), c)));
  match((a, b) => same(a.name, b.name));

  const codes = [...items.values()].flatMap(itemBarcodes);
  const skus = new Set([...items.values()].map((i) => normalizeIdentifier(i.sku)));
  /** Ein Barcode gehört nur zu einem Artikel, der vorhandene behält ihn. */
  const freeCodes = (item: Item) => {
    const free = itemBarcodes(item).filter((c) => !hasCode(codes, c));
    codes.push(...free);
    return free;
  };
  for (const m of openItems) {
    const target = itemOf.get(m.id);
    const free = freeCodes(m);
    if (!target) {
      items.set(m.id, { ...m, sku: unused(m.sku, skus), ...barcodeFields(free) });
      continue;
    }
    const s = items.get(target)!;
    const learnsExpiry = Boolean(m.hasExpiry && !s.hasExpiry);
    if (!free.length && !learnsExpiry) continue;
    items.set(target, {
      ...s,
      ...barcodeFields([...itemBarcodes(s), ...free]),
      ...(learnsExpiry ? { hasExpiry: true } : {}),
      updatedAt: now,
    });
  }

  // ---------- Lagerplätze ----------
  const takenLocations = new Set([...mine.locations.filter((l) => locations.has(l.id)).map((l) => l.id), ...locationOf.values()]);
  const locationCodes = new Set(shared.locations.map((l) => normalizeIdentifier(l.code)));
  for (const m of mine.locations) {
    const existing: Location | undefined = locations.get(m.id);
    if (existing) {
      if (newer(m, existing)) locations.set(m.id, m);
      continue;
    }
    if (locationOf.has(m.id)) continue;
    const hit = shared.locations.find(
      (s) => !takenLocations.has(s.id) && same(s.code, m.code) && same(s.name, m.name),
    );
    if (hit) {
      takenLocations.add(hit.id);
      locationOf.set(m.id, hit.id);
    } else locations.set(m.id, { ...m, code: unused(m.code, locationCodes) });
  }

  const item = (id: string) => itemOf.get(id) || id;
  const location = (id: string) => locationOf.get(id) || id;
  const missing = <T extends { id: string }>(own: T[], theirs: T[]) => {
    const ids = new Set(theirs.map((r) => r.id));
    return own.filter((r) => !ids.has(r.id));
  };

  // ---------- Kaufliste: Steht etwas auf beiden Listen, bleibt der gemeinsame Eintrag ----------
  const shoppingKey = (r: ShoppingEntry) =>
    r.itemId.startsWith(FREE_ENTRY_PREFIX) ? `frei:${normalizeIdentifier(r.name || "")}` : r.itemId;
  const listed = new Set(shared.shoppingList.map(shoppingKey));
  const shoppingList = [...shared.shoppingList];
  for (const r of mine.shoppingList) {
    const free = r.itemId.startsWith(FREE_ENTRY_PREFIX);
    const next = free ? r : { ...r, id: item(r.itemId), itemId: item(r.itemId) };
    if (listed.has(shoppingKey(next))) continue;
    listed.add(shoppingKey(next));
    shoppingList.push(next);
  }

  return {
    items: [...items.values()],
    locations: [...locations.values()],
    movements: [
      ...shared.movements,
      ...missing(mine.movements, shared.movements).map((m): Movement => ({
        ...m,
        itemId: item(m.itemId),
        locationId: location(m.locationId),
      })),
    ],
    inventoryChecks: [
      ...shared.inventoryChecks,
      ...missing(mine.inventoryChecks, shared.inventoryChecks).map((c): InventoryCheck => ({
        ...c,
        locationId: location(c.locationId),
      })),
    ],
    categories: mergeCategories(shared.categories, mine.categories),
    shoppingList,
    receiptAliases: [
      ...shared.receiptAliases,
      ...missing(mine.receiptAliases, shared.receiptAliases).map((a) =>
        a.itemId ? { ...a, itemId: item(a.itemId) } : a,
      ),
    ],
  };
}
