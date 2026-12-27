export type SyncTable = "items" | "locations" | "categories" | "movements" | "inventoryChecks" | "shoppingList" | "receiptAliases";
export type SyncRecord = { id: string; updatedAt?: string; [key: string]: unknown };
export type SyncChange = { t: SyncTable; id: string; op: "put" | "del"; rec?: SyncRecord; base?: string | null };
export type SyncRejection = { t: string; id: string; reason: string; invalid?: boolean };
export type SyncState = Record<SyncTable, SyncRecord[]>;
export type ServerStore = {
  format: "mb-logistics-heimserver";
  formatVersion: 1;
  inventoryId: string;
  epoch?: string;
  updatedAt: string;
  tables: Record<SyncTable, Record<string, SyncRecord>>;
  devices: Record<string, { name: string; lastSync: string }>;
  /** Gelöschte Artikel und Lagerplätze, falls ein Gerät sie offline noch bebucht hat. */
  deleted?: { items: Record<string, SyncRecord>; locations: Record<string, SyncRecord> };
};

export const SYNC_TABLES: SyncTable[];
export const FREE_ENTRY_PREFIX: string;
export const IMMUTABLE_TABLES: Set<string>;
export function stableStringify(value: unknown): string;
export function recordHash(record: unknown): string;
export function categoryId(name: string): string;
export function emptyStore(): ServerStore;
export function mergeChanges(
  store: ServerStore,
  changes: SyncChange[],
): { applied: number; rejected: SyncRejection[] };
export function storeState(store: ServerStore): SyncState;
export function storeToDataset(store: ServerStore, options?: Record<string, unknown>): unknown;
export function newEpoch(): string;
export function datasetToStore(dataset: unknown): ServerStore;
export function validateRecord(
  t: string,
  record: unknown,
  refs?: { items: Set<string>; locations: Set<string> },
): string;
