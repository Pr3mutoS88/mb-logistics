import type { ReceiptAlias } from "../domain/receipt";

/** Gelernte Belegzuordnungen aus der Datenbank lesen. */
export function parseAliases(value: unknown): ReceiptAlias[] {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : [];
    return Array.isArray(parsed)
      ? parsed.filter((a) => a && typeof a.id === "string" && typeof a.text === "string")
      : [];
  } catch {
    return [];
  }
}
