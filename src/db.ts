import Dexie, { type Table } from "dexie";

export type Item = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  barcode: string;
  minimumStock: number;
  targetStock: number;
  notes: string;
  createdAt: string;
  /** Zeitpunkt der letzten Änderung (für die Synchronisation mehrerer Geräte). */
  updatedAt?: string;
  /** Wer die letzte Änderung vorgenommen hat (Bedienername). */
  updatedBy?: string;
  /** Artikel hat ein Mindesthaltbarkeitsdatum – beim Wareneingang Pflichtfeld. Ohne Angabe: aus bisherigen Buchungen abgeleitet. */
  hasExpiry?: boolean;
  category?: string;
  material?: string;
  illustrationKind?: string;
  imageDataUrl?: string;
};
export type Location = {
  id: string;
  code: string;
  name: string;
  notes: string;
  isFull?: boolean;
  updatedAt?: string;
  updatedBy?: string;
};
export type Movement = {
  id: string;
  itemId: string;
  locationId: string;
  kind: "receipt" | "issue" | "adjustment" | "transfer-in" | "transfer-out";
  quantityDelta: number;
  note: string;
  occurredAt: string;
  operatorName?: string;
  expiryDate?: string;
  transferId?: string;
  /** Diese Buchung storniert die Buchung mit dieser ID. */
  reversalOf?: string;
};
export type InventoryCheck = {
  id: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  occurredAt: string;
  positions: number;
  differences: number;
  differenceUnits: number;
};
/** Eintrag der gemeinsamen Kaufliste (je Artikel höchstens einer; id = Artikel-ID). */
export type ShoppingEntry = {
  id: string;
  itemId: string;
  quantity: number;
  checked: boolean;
  updatedAt?: string;
  updatedBy?: string;
};
export type Dataset = {
  format: "private-inventory-snapshot";
  schemaVersion: 1;
  inventoryId: string;
  version: number;
  publicationId: string;
  publishedAt: string;
  publishedBy: string;
  items: Item[];
  locations: Location[];
  movements: Movement[];
  categories?: string[];
  inventoryChecks?: InventoryCheck[];
};

class InventoryDB extends Dexie {
  items!: Table<Item, string>;
  locations!: Table<Location, string>;
  movements!: Table<Movement, string>;
  meta!: Table<{ key: string; value: string | number }, string>;
  /** Fingerabdrücke des zuletzt mit dem Heimserver abgeglichenen Stands („tabelle:id“ → Hash). */
  syncState!: Table<{ key: string; hash: string }, string>;
  constructor() {
    super("private-inventory-variante-a");
    this.version(1).stores({
      items: "id, sku, name, barcode",
      locations: "id, code, name",
      movements: "id, itemId, locationId, kind, occurredAt",
      meta: "key",
    });
    // Version 2: nur neue Tabelle für die WLAN-Synchronisation; vorhandene Daten bleiben unverändert.
    this.version(2).stores({ syncState: "key" });
  }
}
export const db = new InventoryDB();
