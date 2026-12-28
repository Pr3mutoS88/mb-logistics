import { db, type Dataset, type InventoryCheck } from "../db";
import { localDateStamp } from "../dateUtils";
import { downloadBlob } from "../download";
import { mergeCategories } from "./categories";
import { parseShoppingList } from "./shoppingList";
import { parseAliases } from "./receiptAliases";
import { readText, writeText } from "./storage";

const LAST_BACKUP_KEY = "mb-logistics-last-backup";
const LATER_KEY = "mb-logistics-backup-later";
const DAY_MS = 24 * 60 * 60 * 1000;
const REMIND_AFTER_DAYS = 30;
const REMIND_AGAIN_DAYS = 7;

export const loadLastBackup = () => readText(LAST_BACKUP_KEY);
export const saveLastBackup = (at: string) => writeText(LAST_BACKUP_KEY, at);
export const loadBackupLater = () => readText(LATER_KEY);
export const saveBackupLater = (at: string) => writeText(LATER_KEY, at);

/**
 * Tage ohne Sicherung, sobald eine Erinnerung fällig ist, sonst null. Gleiche Regel wie in der Android-App:
 * fällig nach 30 Tagen, wenn seitdem gebucht wurde; „Später“ verschiebt um 7 Tage.
 * `saved` ist der jüngste Zeitpunkt, zu dem die Daten auch außerhalb dieses Geräts lagen (Datei oder Heimserver).
 */
export function backupReminder(
  movements: ReadonlyArray<{ occurredAt: string }>,
  { saved = "", later = "", now = Date.now() }: { saved?: string; later?: string; now?: number },
): number | null {
  let first = "";
  let last = "";
  for (const { occurredAt } of movements) {
    if (!first || occurredAt < first) first = occurredAt;
    if (occurredAt > last) last = occurredAt;
  }
  if (!first || (saved && last <= saved)) return null;
  const since = (at: string) => Math.floor((now - Date.parse(at)) / DAY_MS);
  if (later && since(later) < REMIND_AGAIN_DAYS) return null;
  const days = since(saved || first);
  return days >= REMIND_AFTER_DAYS ? days : null;
}

function parseArray(value: unknown): unknown[] {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Vollständigen Lagerstand direkt aus der Datenbank lesen.
 * Bewusst ohne React-Zustand, damit die Sicherung auch von der Fehlerseite aus funktioniert.
 */
export async function readDataset(): Promise<Dataset> {
  const [items, locations, movements, meta] = await db.transaction(
    "r",
    db.items,
    db.locations,
    db.movements,
    db.meta,
    () => Promise.all([db.items.toArray(), db.locations.toArray(), db.movements.toArray(), db.meta.toArray()]),
  );
  const entry = (key: string) => meta.find((m) => m.key === key)?.value;
  const now = new Date().toISOString();
  return {
    format: "private-inventory-snapshot",
    schemaVersion: 1,
    inventoryId: String(entry("inventoryId") || crypto.randomUUID()),
    // Die Felder version/publication* gehören zum Dateiformat (ältere Versionen prüfen sie);
    // sie beschreiben heute nur noch, wann und von wem die Sicherung erstellt wurde.
    version: 0,
    publicationId: crypto.randomUUID(),
    publishedAt: now,
    publishedBy: readText("mb-logistics-operator") || "",
    items: items.sort((a, b) => a.name.localeCompare(b.name, "de")),
    locations: locations.sort((a, b) => a.code.localeCompare(b.code, "de")),
    movements: movements.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    categories: mergeCategories(
      parseArray(entry("categories")),
      items.map((i) => i.category),
    ),
    inventoryChecks: parseArray(entry("inventoryChecks")) as InventoryCheck[],
    shoppingList: parseShoppingList(entry("shoppingList")),
    receiptAliases: parseAliases(entry("receiptAliases")),
  };
}

/** Sicherung teilen (iPhone/iPad: „In Dateien sichern“) oder herunterladen. Gibt den Hinweistext zurück. */
export async function saveBackupFile(): Promise<string> {
  const dataset = await readDataset();
  const filename = `mb-logistics-sicherung-${localDateStamp()}.json`;
  const file = new File([JSON.stringify(dataset, null, 2)], filename, { type: "application/json" });
  if (
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ title: "MB Logistics – Sicherung", files: [file] });
      saveLastBackup(dataset.publishedAt);
      return "Sicherung gespeichert.";
    } catch (error) {
      return error instanceof DOMException && error.name === "AbortError"
        ? "Sicherung abgebrochen."
        : `Sicherung konnte nicht gespeichert werden: ${error instanceof Error ? error.message : "unbekannter Fehler"}.`;
    }
  }
  downloadBlob(file, filename);
  saveLastBackup(dataset.publishedAt);
  return `Sicherung „${filename}“ im Download-Ordner gespeichert.`;
}
