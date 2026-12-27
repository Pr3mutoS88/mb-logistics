import type { Movement } from "../db";
import { roundQuantity } from "../quantity";

/** Marker used in selects for stock without best-before date. */
export const NO_EXPIRY = "__NO_EXPIRY__";

export type ExpiryLot = { itemId: string; locationId: string; expiryDate: string; quantity: number };

export type StockIndex = {
  byItem: Map<string, number>;
  byPosition: Map<string, Map<string, number>>;
  undatedByPosition: Map<string, Map<string, number>>;
  /** All lots including zero and negative balances, sorted by expiry date. */
  allExpiryLots: ExpiryLot[];
  /** Positive lots per item/location, sorted by expiry date. */
  positiveLotsByPosition: Map<string, ExpiryLot[]>;
  /** First (earliest) negative lot per item/location – only exists after conflicting offline bookings. */
  negativeLotByPosition: Map<string, ExpiryLot>;
};

const positionKey = (itemId: string, locationId: string) => `${itemId}\u0000${locationId}`;

function addTo(map: Map<string, Map<string, number>>, itemId: string, locationId: string, delta: number) {
  let positions = map.get(itemId);
  if (!positions) {
    positions = new Map();
    map.set(itemId, positions);
  }
  positions.set(locationId, roundQuantity((positions.get(locationId) || 0) + delta));
}

/**
 * Stock is never stored; it is always derived from the immutable movement log.
 * Undated stock is calculated from movements directly (not as total minus lots),
 * so negative dated lots cannot invent undated stock.
 */
export function buildStockIndex(movements: readonly Movement[]): StockIndex {
  const byItem = new Map<string, number>();
  const byPosition = new Map<string, Map<string, number>>();
  const undatedByPosition = new Map<string, Map<string, number>>();
  const lots = new Map<string, ExpiryLot>();
  for (const movement of movements) {
    byItem.set(movement.itemId, roundQuantity((byItem.get(movement.itemId) || 0) + movement.quantityDelta));
    addTo(byPosition, movement.itemId, movement.locationId, movement.quantityDelta);
    if (!movement.expiryDate) {
      addTo(undatedByPosition, movement.itemId, movement.locationId, movement.quantityDelta);
      continue;
    }
    const key = `${movement.itemId}\u0000${movement.locationId}\u0000${movement.expiryDate}`;
    const lot = lots.get(key) || {
      itemId: movement.itemId,
      locationId: movement.locationId,
      expiryDate: movement.expiryDate,
      quantity: 0,
    };
    lot.quantity = roundQuantity(lot.quantity + movement.quantityDelta);
    lots.set(key, lot);
  }
  // ISO-Daten (JJJJ-MM-TT) lassen sich direkt vergleichen – deutlich schneller als localeCompare.
  const allExpiryLots = [...lots.values()].sort((a, b) =>
    a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : 0,
  );
  const positiveLotsByPosition = new Map<string, ExpiryLot[]>();
  const negativeLotByPosition = new Map<string, ExpiryLot>();
  for (const lot of allExpiryLots) {
    const key = positionKey(lot.itemId, lot.locationId);
    if (lot.quantity > 0) {
      const positionLots = positiveLotsByPosition.get(key) || [];
      positionLots.push(lot);
      positiveLotsByPosition.set(key, positionLots);
    } else if (lot.quantity < 0 && !negativeLotByPosition.has(key)) negativeLotByPosition.set(key, lot);
  }
  return { byItem, byPosition, undatedByPosition, allExpiryLots, positiveLotsByPosition, negativeLotByPosition };
}

/** Convenience accessors bound to one index. */
export function stockQueries(index: StockIndex) {
  const totalFor = (itemId: string) => index.byItem.get(itemId) || 0;
  const byLocation = (itemId: string, locationId: string) =>
    index.byPosition.get(itemId)?.get(locationId) || 0;
  const availableLots = (itemId: string, locationId: string) => [
    ...(index.positiveLotsByPosition.get(positionKey(itemId, locationId)) || []),
  ];
  const undatedBalance = (itemId: string, locationId: string) =>
    index.undatedByPosition.get(itemId)?.get(locationId) || 0;
  const lotIntegrityMessage = (itemId: string, locationId: string) => {
    const negativeLot = index.negativeLotByPosition.get(positionKey(itemId, locationId));
    if (negativeLot)
      return `Datenfehler: MHD-Charge ${negativeLot.expiryDate} hat rechnerisch ${negativeLot.quantity} Bestand. Das passiert z. B., wenn zwei Geräte gleichzeitig entnommen haben – bitte im Reiter „Inventur“ diesen Lagerplatz zählen.`;
    const undated = undatedBalance(itemId, locationId);
    if (undated < 0)
      return `Datenfehler: Der undatierte Bestand ist rechnerisch ${undated}. Das passiert z. B., wenn zwei Geräte gleichzeitig entnommen haben – bitte im Reiter „Inventur“ diesen Lagerplatz zählen.`;
    return "";
  };
  return { totalFor, byLocation, availableLots, undatedBalance, lotIntegrityMessage };
}

export type StockQueries = ReturnType<typeof stockQueries>;

export type NextIssue = { locationId: string; expiryDate?: string; quantity: number };

/**
 * Woher eine einzelne Einheit entnommen wird: das älteste MHD zuerst, Ware ohne MHD zuletzt.
 * Lagerplätze mit widersprüchlichem Bestand werden übergangen; sie müssen erst gezählt werden.
 */
export function nextIssue(index: StockIndex, itemId: string, locationIds: readonly string[]): NextIssue | undefined {
  const stock = stockQueries(index);
  const usable = locationIds.filter((id) => !stock.lotIntegrityMessage(itemId, id));
  const lots = usable
    .flatMap((id) => stock.availableLots(itemId, id))
    .sort((a, b) => (a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : 0));
  if (lots.length)
    return { locationId: lots[0].locationId, expiryDate: lots[0].expiryDate, quantity: Math.min(1, lots[0].quantity) };
  const locationId = usable.find((id) => stock.undatedBalance(itemId, id) > 0);
  return locationId ? { locationId, quantity: Math.min(1, stock.undatedBalance(itemId, locationId)) } : undefined;
}

/** German label for a movement kind, used when a movement has no note. */
export function movementKindLabel(kind: Movement["kind"]): string {
  switch (kind) {
    case "receipt":
      return "Wareneingang";
    case "issue":
      return "Entnahme";
    case "adjustment":
      return "Inventurkorrektur";
    case "transfer-in":
      return "Umlagerung (Zugang)";
    case "transfer-out":
      return "Umlagerung (Abgang)";
  }
}

const dateFormat = new Intl.DateTimeFormat("de-DE");
/** „2026-11-03“ → „3.11.2026“ (wie toLocaleDateString, aber mit einmal angelegtem Formatierer). */
export const formatDateOnly = (dateOnly: string) => dateFormat.format(new Date(dateOnly + "T00:00:00"));
