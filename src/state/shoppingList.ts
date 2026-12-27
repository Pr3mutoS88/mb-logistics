import { FREE_ENTRY_PREFIX } from "../../heimserver/syncCore.mjs";
import { db, type Item, type ShoppingEntry } from "../db";
import { roundQuantity } from "../quantity";
import { normalizeIdentifier } from "../snapshotValidation";

const LEGACY_KEY = "mb-logistics-shopping-list";

export function parseShoppingList(value: unknown): ShoppingEntry[] {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.itemId === "string" && Number.isFinite(Number(x.quantity)))
      .map((x) => ({
        id: typeof x.id === "string" && x.id ? x.id : x.itemId,
        itemId: x.itemId,
        quantity: Math.max(0, Number(x.quantity)),
        checked: Boolean(x.checked),
        ...(typeof x.name === "string" && x.name ? { name: x.name } : {}),
        ...(x.manual === true ? { manual: true } : {}),
        ...(typeof x.updatedAt === "string" ? { updatedAt: x.updatedAt } : {}),
        ...(typeof x.updatedBy === "string" && x.updatedBy ? { updatedBy: x.updatedBy } : {}),
      }));
  } catch {
    return [];
  }
}

/** Freier Eintrag ohne Artikel, z. B. „Geschenkpapier“. */
export const isFreeEntry = (row: ShoppingEntry) => row.itemId.startsWith(FREE_ENTRY_PREFIX);

/**
 * Eintrag von Hand hinzufügen. Heißt ein Artikel genauso, wird dieser verwendet, sonst entsteht ein freier Eintrag.
 * Steht er schon auf der Liste, wird er wieder offen; eine angegebene Menge ersetzt die bisherige.
 */
export function addShoppingEntry(
  rows: ShoppingEntry[],
  input: { name: string; quantity?: number },
  items: readonly Item[],
  newId: () => string,
): ShoppingEntry[] {
  const name = input.name.trim();
  if (!name) return rows;
  const key = normalizeIdentifier(name);
  const item = items.find((i) => normalizeIdentifier(i.name) === key);
  const existing = rows.find((r) =>
    item ? r.itemId === item.id : isFreeEntry(r) && normalizeIdentifier(r.name || "") === key,
  );
  if (existing)
    return rows.map((r) =>
      r === existing ? { ...r, checked: false, quantity: input.quantity ?? r.quantity, manual: true } : r,
    );
  const id = item ? item.id : `${FREE_ENTRY_PREFIX}${newId()}`;
  return [
    ...rows,
    {
      id,
      itemId: id,
      quantity: input.quantity ?? 1,
      checked: false,
      manual: true,
      ...(item ? {} : { name }),
    },
  ];
}

/** Liste aus dem Nachkaufbedarf neu aufbauen. Von Hand hinzugefügte Einträge bleiben stehen. */
export function refreshFromNeeds(
  rows: ShoppingEntry[],
  needs: ReadonlyArray<{ itemId: string; quantity: number }>,
): ShoppingEntry[] {
  const current = new Map(rows.map((r) => [r.itemId, r]));
  const needed = new Set(needs.map((n) => n.itemId));
  const fromNeeds = needs
    .filter((n) => n.quantity > 0)
    .map(({ itemId, quantity }) => {
      const old = current.get(itemId);
      const wanted = old?.manual ? roundQuantity(Math.max(old.quantity, quantity)) : quantity;
      // Unveränderte Zeilen bleiben unverändert (wichtig für den Abgleich mit anderen Geräten).
      if (old && old.quantity === wanted) return old;
      return {
        id: itemId,
        itemId,
        quantity: wanted,
        checked: old?.checked || false,
        ...(old?.manual ? { manual: true } : {}),
      };
    });
  return [...fromNeeds, ...rows.filter((r) => r.manual && !needed.has(r.itemId))];
}

/**
 * Bis 2.3 lag die Kaufliste nur im Browser des jeweiligen Geräts. Beim ersten Start wird sie in die
 * Datenbank übernommen und damit über den Heimserver mit allen Geräten abgeglichen.
 */
export async function migrateLegacyShoppingList(person: string): Promise<boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LEGACY_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  const now = new Date().toISOString();
  const legacy = parseShoppingList(raw).map((row) => ({
    ...row,
    updatedAt: now,
    updatedBy: person || undefined,
  }));
  await db.transaction("rw", db.meta, async () => {
    const current = parseShoppingList((await db.meta.get("shoppingList"))?.value);
    const known = new Set(current.map((r) => r.id));
    await db.meta.put({
      key: "shoppingList",
      value: JSON.stringify([...current, ...legacy.filter((r) => !known.has(r.id))]),
    });
  });
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {}
  return legacy.length > 0;
}

export async function saveShoppingList(rows: ShoppingEntry[]) {
  await db.meta.put({ key: "shoppingList", value: JSON.stringify(rows) });
}
