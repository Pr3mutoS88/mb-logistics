import { normalizeIdentifier } from "../snapshotValidation";

/** Kategorienamen zusammenführen (ohne Duplikate, Groß-/Kleinschreibung egal), alphabetisch sortiert. */
export function mergeCategories(...groups: Array<readonly unknown[]>): string[] {
  const merged = new Map<string, string>();
  for (const group of groups)
    for (const candidate of group) {
      if (typeof candidate !== "string" || !candidate.trim()) continue;
      const name = candidate.trim();
      const key = normalizeIdentifier(name);
      if (!merged.has(key)) merged.set(key, name);
    }
  return [...merged.values()].sort((a, b) => a.localeCompare(b, "de-DE"));
}
