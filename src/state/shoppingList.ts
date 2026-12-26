import { db, type ShoppingEntry } from "../db";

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
        ...(typeof x.updatedAt === "string" ? { updatedAt: x.updatedAt } : {}),
        ...(typeof x.updatedBy === "string" && x.updatedBy ? { updatedBy: x.updatedBy } : {}),
      }));
  } catch {
    return [];
  }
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
  const legacy = parseShoppingList(raw).map((row) => ({ ...row, updatedAt: now, updatedBy: person || undefined }));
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
