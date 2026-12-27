import type { Item, Location } from "../db";
import { sameBarcode } from "./barcode";

const LABEL_PREFIX = "MBL ";

/** Kurze, eindeutige Kennung des Lagerplatzes für das Etikett (Codes wie „Keller“ kommen mehrfach vor). */
const labelKey = (location: Location) => location.id.replace(/[^0-9a-zA-Z]/g, "").slice(0, 8).toUpperCase();

/** Inhalt des Etiketts eines Lagerplatzes, z. B. „MBL 3F2A9C1B“. */
export const locationLabelText = (location: Location) => `${LABEL_PREFIX}${labelKey(location)}`;

/** Gescannten Etikett-Text einem Lagerplatz zuordnen. */
export function findLocationByLabel(text: string, locations: readonly Location[]): Location | undefined {
  if (!text.startsWith(LABEL_PREFIX)) return undefined;
  const key = text.slice(LABEL_PREFIX.length).trim().toUpperCase();
  return locations.find((l) => labelKey(l) === key);
}

export const isLocationLabel = (text: string) => text.startsWith(LABEL_PREFIX);

/** Alle Barcodes eines Artikels, der zuerst angelegte vorn. */
export const itemBarcodes = (item: Pick<Item, "barcode" | "barcodes">): string[] =>
  [item.barcode || "", ...(item.barcodes || [])].filter((b) => b.trim());

/** Eingabefeld „ein Barcode pro Zeile“ (auch Komma oder Strichpunkt) einlesen, ohne Doppelte. */
export function parseBarcodes(text: string): string[] {
  const list: string[] = [];
  for (const part of text.split(/[\n,;]/)) {
    const code = part.trim();
    if (code && !list.some((b) => sameBarcode(b, code))) list.push(code);
  }
  return list;
}

/** Felder eines Artikels für diese Barcodes. Der erste bleibt in barcode, damit ältere App-Versionen ihn weiter erkennen. */
export const barcodeFields = (codes: readonly string[]): Pick<Item, "barcode" | "barcodes"> => ({
  barcode: codes[0] || "",
  barcodes: codes.length > 1 ? codes.slice(1) : undefined,
});

export function findItemByBarcode(code: string, items: readonly Item[]): Item | undefined {
  return items.find((i) => itemBarcodes(i).some((b) => sameBarcode(b, code)));
}
