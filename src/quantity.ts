/**
 * Parse a quantity entered with either German or international decimal notation.
 * „1.500“ is read as 1500, exactly as the app itself displays it.
 */
export function parseQuantity(raw: string): number {
  const text = raw.trim();
  const grouped = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d*)?$/.test(text);
  const normalized = (grouped ? text.replaceAll(".", "") : text).replace(",", ".");
  if (!normalized || !/^\d*(?:\.\d*)?$/.test(normalized) || !/\d/.test(normalized)) return Number.NaN;
  const value = Number(normalized);
  return Number.isFinite(value) ? roundQuantity(value) : Number.NaN;
}

/** Keep arithmetic readable when decimal quantities are added repeatedly. */
export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}

// Formatierer nur einmal anlegen – das Erzeugen ist teuer und passiert sonst bei jeder Zahl auf dem Bildschirm.
const quantityFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 6 });
const quantityInputFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 6, useGrouping: false });

export function formatQuantity(value: number): string {
  return quantityFormat.format(value);
}

/** Für Eingabefelder: Dezimalkomma, aber ohne Tausenderpunkt (sonst würde „1.000“ als 1 gelesen). */
export function formatQuantityInput(value: number): string {
  return quantityInputFormat.format(value);
}
