import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { db, type ShoppingEntry, type InventoryCheck, type Item, type Location, type Movement } from "../db";
import {
  buildStockIndex,
  stockQueries,
  type ExpiryLot,
  type StockIndex,
  type StockQueries,
} from "../domain/stock";
import { loadLastBackup, saveBackupFile, saveLastBackup } from "./backupFile";
import type { ReceiptAlias } from "../domain/receipt";
import { parseAliases } from "./receiptAliases";
import { migrateLegacyShoppingList, parseShoppingList, saveShoppingList } from "./shoppingList";
import { readText, writeText } from "./storage";
import { mergeCategories } from "./categories";
export { mergeCategories };

export const uid = () => crypto.randomUUID();
export const iso = () => new Date().toISOString();

export const initialMeta = {
  inventoryId: "",
  mode: "read" as "read" | "write",
  writer: "",
  writerSessionId: "",
};
export type Meta = typeof initialMeta;

const WRITER_KEY = "mb-logistics-writer-session";

/** Kennung dieses Geräts/Browsers für den Schreibmodus (bleibt über Neustarts erhalten). */
function loadWriterSessionId(): string {
  const stored = readText(WRITER_KEY);
  if (stored) return stored;
  const id = uid();
  writeText(WRITER_KEY, id);
  return id;
}

export type Choice = { value: string; label: string };
type ConfirmState = { message: string; choices: Choice[]; resolve: (value: string) => void } | null;
type ResultState = { message: string; subtitle: string } | null;

type InventoryContextValue = {
  online: boolean;
  items: Item[];
  locations: Location[];
  sortedLocations: Location[];
  movements: Movement[];
  categories: string[];
  inventoryChecks: InventoryCheck[];
  /** Gemeinsame Kaufliste (wird über den Heimserver abgeglichen; braucht keinen Schreibmodus). */
  shoppingList: ShoppingEntry[];
  updateShoppingList: (update: (rows: ShoppingEntry[]) => ShoppingEntry[]) => Promise<void>;
  /** Gelernte Zuordnungen „Belegtext → Artikel“ (über den Heimserver mit allen Geräten abgeglichen). */
  receiptAliases: ReceiptAlias[];
  saveReceiptAliases: (aliases: ReceiptAlias[]) => Promise<void>;
  setInventoryChecks: (checks: InventoryCheck[]) => void;
  meta: Meta;
  writerSessionId: string;
  canWrite: boolean;
  ready: boolean;
  stockIndex: StockIndex;
  stock: StockQueries;
  expiryLots: ExpiryLot[];
  lowStock: Item[];
  purchaseItems: Item[];
  person: string;
  setPerson: (value: string) => void;
  notice: string;
  setNotice: (value: string) => void;
  askConfirm: (message: string) => Promise<boolean>;
  /** Frage mit mehreren Antworten; die erste ist hervorgehoben. Abbrechen ergibt "". */
  askChoice: (message: string, choices: Choice[]) => Promise<string>;
  showResult: (message: string, subtitle?: string) => void;
  confirmState: ConfirmState;
  closeConfirm: (value: string) => void;
  resultState: ResultState;
  closeResult: () => void;
  refresh: () => Promise<void>;
  notifyOtherTabs: () => void;
  withWriteTransaction: (action: () => Promise<unknown>) => Promise<boolean>;
  takeWriteMode: () => Promise<void>;
  releaseWriteMode: () => Promise<void>;
  createNewInventory: () => Promise<void>;
  exportBackup: () => Promise<void>;
  /** Zeitpunkt der letzten Sicherungsdatei dieses Geräts (oder ""). */
  lastBackup: string;
  /** Der Stand dieses Geräts stammt aus einer Sicherungsdatei von diesem Zeitpunkt. */
  noteBackup: (at: string) => void;
};

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function useInventory(): InventoryContextValue {
  const value = useContext(InventoryContext);
  if (!value) throw new Error("useInventory muss innerhalb von InventoryProvider verwendet werden.");
  return value;
}

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);
  // Bittet den Browser, die Lagerdaten nicht bei Speicherknappheit zu löschen.
  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => false);
  }, []);
  const [writerSessionId] = useState(loadWriterSessionId);
  const writerChannelRef = useRef<BroadcastChannel | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const askChoice = (message: string, choices: Choice[]) =>
    new Promise<string>((resolve) => setConfirmState({ message, choices, resolve }));
  const askConfirm = async (message: string) => Boolean(await askChoice(message, [{ value: "ja", label: "Bestätigen" }]));
  const closeConfirm = (value: string) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };
  const [resultState, setResultState] = useState<ResultState>(null);
  const showResult = (message: string, subtitle = "Buchung abgeschlossen") =>
    setResultState({ message, subtitle });
  const closeResult = () => setResultState(null);

  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [meta, setMeta] = useState(initialMeta);
  const [inventoryChecks, setInventoryChecks] = useState<InventoryCheck[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingEntry[]>([]);
  const [receiptAliases, setReceiptAliases] = useState<ReceiptAlias[]>([]);
  const [notice, setNotice] = useState(
    "Lesemodus aktiv. Zum Importieren oder Ändern zuerst den Schreibmodus aktivieren.",
  );
  const [person, setPerson] = useState(() => readText("mb-logistics-operator"));
  const [lastBackup, setLastBackup] = useState(loadLastBackup);
  useEffect(() => writeText("mb-logistics-operator", person.trim()), [person]);

  async function refresh() {
    try {
      await loadFromDatabase();
    } catch (error) {
      console.error("MB Logistics – Daten konnten nicht gelesen werden", error);
      setNotice(
        `Die gespeicherten Daten konnten nicht vollständig gelesen werden (${error instanceof Error ? error.message : "unbekannter Fehler"}). Bitte synchronisieren oder eine Sicherung laden.`,
      );
    }
  }
  /**
   * Zuletzt gelesener Stand je Tabelle. Hat sich nichts geändert (z. B. beim Zurückkehren in die App),
   * bleiben die bisherigen Listen erhalten – dann muss weder der Bestand neu berechnet noch die Ansicht
   * neu aufgebaut werden.
   */
  const loadedRef = useRef<Record<string, string>>({});
  const changedSinceLoad = (key: string, value: unknown) => {
    const signature = JSON.stringify(value);
    if (loadedRef.current[key] === signature) return false;
    loadedRef.current[key] = signature;
    return true;
  };
  async function loadFromDatabase() {
    const [nextItems, nextLocations, nextMovements, entries] = await db.transaction(
      "r",
      db.items,
      db.locations,
      db.movements,
      db.meta,
      async () =>
        Promise.all([db.items.toArray(), db.locations.toArray(), db.movements.toArray(), db.meta.toArray()]),
    );
    nextItems.sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
    nextLocations.sort((a, b) => String(a.code).localeCompare(String(b.code), "de"));
    // Zeitstempel sind ISO-Texte: direkter Vergleich ist viel schneller als localeCompare (bei vielen Buchungen spürbar).
    nextMovements.sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0));
    if (changedSinceLoad("items", nextItems)) setItems(nextItems);
    if (changedSinceLoad("locations", nextLocations)) setLocations(nextLocations);
    if (changedSinceLoad("movements", nextMovements)) setMovements(nextMovements);
    const next = { ...initialMeta };
    for (const e of entries) if (e.key in next) (next as Record<string, unknown>)[e.key] = e.value;
    if (changedSinceLoad("meta", next)) setMeta(next);
    const categoryEntry = entries.find((e) => e.key === "categories");
    let storedCategories: unknown[] = [];
    try {
      const parsed = typeof categoryEntry?.value === "string" ? JSON.parse(categoryEntry.value) : [];
      storedCategories = Array.isArray(parsed) ? parsed : [];
    } catch {
      storedCategories = [];
    }
    const nextCategories = mergeCategories(
      storedCategories,
      nextItems.map((item) => item.category),
    );
    if (changedSinceLoad("categories", nextCategories)) setCategories(nextCategories);
    const nextShopping = parseShoppingList(entries.find((e) => e.key === "shoppingList")?.value);
    if (changedSinceLoad("shoppingList", nextShopping)) setShoppingList(nextShopping);
    const nextAliases = parseAliases(entries.find((e) => e.key === "receiptAliases")?.value);
    if (changedSinceLoad("receiptAliases", nextAliases)) setReceiptAliases(nextAliases);
    const checkEntry = entries.find((e) => e.key === "inventoryChecks");
    let nextChecks: InventoryCheck[] = [];
    try {
      const parsed = typeof checkEntry?.value === "string" ? JSON.parse(checkEntry.value) : [];
      nextChecks = Array.isArray(parsed) ? parsed : [];
    } catch {
      nextChecks = [];
    }
    if (changedSinceLoad("inventoryChecks", nextChecks)) setInventoryChecks(nextChecks);
  }
  function notifyOtherTabs() {
    writerChannelRef.current?.postMessage({ type: "database-changed" });
    writeText("mb-logistics-database-changed", uid());
  }
  async function withWriteTransaction(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await db.transaction("rw", db.items, db.locations, db.movements, db.meta, async () => {
        const [mode, owner] = await Promise.all([db.meta.get("mode"), db.meta.get("writerSessionId")]);
        if (mode?.value !== "write" || owner?.value !== writerSessionId)
          throw new Error(
            "Der Schreibmodus wurde in einem anderen Tab übernommen oder freigegeben. Bitte den aktuellen Datenstand neu laden.",
          );
        await action();
      });
      notifyOtherTabs();
      return true;
    } catch (error) {
      await refresh();
      const message = error instanceof Error ? error.message : "Datenbankfehler";
      setNotice(`Änderung nicht gespeichert: ${message}`);
      return false;
    }
  }
  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("mb-logistics-database") : null;
    writerChannelRef.current = channel;
    if (channel)
      channel.onmessage = (event) => {
        if (event.data?.type === "database-changed") void refresh();
      };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "mb-logistics-database-changed") void refresh();
    };
    const onFocus = () => void refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    return () => {
      channel?.close();
      writerChannelRef.current = null;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  useEffect(() => {
    void (async () => {
      await migrateLegacyShoppingList(person.trim()).catch(() => false);
      await refresh();
      const initialized = await db.transaction(
        "rw",
        db.items,
        db.locations,
        db.movements,
        db.meta,
        async () => {
          if ((await db.meta.get("inventoryId"))?.value) return null;
          const [itemCount, locationCount, movementCount] = await Promise.all([
            db.items.count(),
            db.locations.count(),
            db.movements.count(),
          ]);
          const empty = itemCount === 0 && locationCount === 0 && movementCount === 0;
          const inventoryId = uid();
          await db.meta.bulkPut([
            { key: "inventoryId", value: inventoryId },
            { key: "mode", value: empty ? "write" : "read" },
            { key: "writer", value: empty ? person.trim() || "Person A" : "" },
            { key: "writerSessionId", value: empty ? writerSessionId : "" },
          ]);
          return empty;
        },
      );
      if (initialized !== null) {
        notifyOtherTabs();
        await refresh();
        setNotice(
          initialized
            ? "Leerer Lagerbestand wurde eingerichtet. Schreibmodus ist aktiv; du kannst jetzt Artikel und Lagerplätze anlegen."
            : "Lager wurde eingerichtet. Prüfe den Datenstand und aktiviere bei Bedarf den Schreibmodus.",
        );
      }
    })();
  }, []);

  const stockIndex = useMemo(() => buildStockIndex(movements), [movements]);
  const stock = useMemo(() => stockQueries(stockIndex), [stockIndex]);
  const expiryLots = useMemo(() => stockIndex.allExpiryLots.filter((x) => x.quantity > 0), [stockIndex]);
  // Nur Artikel mit einem gesetzten Mindestbestand: „Minimum 0, Bestand 0“ ist kein Warnfall.
  const lowStock = useMemo(
    () => items.filter((i) => i.minimumStock > 0 && stock.totalFor(i.id) <= i.minimumStock),
    [items, stock],
  );
  const purchaseItems = useMemo(
    () => items.filter((i) => Math.max(0, i.targetStock - stock.totalFor(i.id)) > 0),
    [items, stock],
  );
  const sortedLocations = useMemo(
    () =>
      [...locations].sort(
        (a, b) =>
          a.code.localeCompare(b.code, "de", { numeric: true, sensitivity: "base" }) ||
          a.name.localeCompare(b.name, "de", { numeric: true, sensitivity: "base" }),
      ),
    [locations],
  );
  const canWrite = meta.mode === "write" && meta.writerSessionId === writerSessionId;
  const ready = Boolean(meta.inventoryId);

  async function createNewInventory() {
    if (items.length || movements.length || meta.inventoryId) {
      setNotice(
        "Auf diesem Gerät existieren bereits Daten. Für einen neuen Lagerbestand bitte zuerst eine Sicherung speichern und die Daten bewusst zurücksetzen.",
      );
      return;
    }
    const inventoryId = uid();
    try {
      await db.transaction("rw", db.items, db.locations, db.movements, db.meta, async () => {
        const [existing, itemCount, locationCount, movementCount] = await Promise.all([
          db.meta.get("inventoryId"),
          db.items.count(),
          db.locations.count(),
          db.movements.count(),
        ]);
        if (existing?.value || itemCount || locationCount || movementCount)
          throw new Error("Auf diesem Gerät wurden zwischenzeitlich Daten angelegt.");
        await db.meta.bulkPut([
          { key: "inventoryId", value: inventoryId },
          { key: "mode", value: "write" },
          { key: "writer", value: person },
          { key: "writerSessionId", value: writerSessionId },
        ]);
      });
    } catch (error) {
      await refresh();
      return setNotice(
        `Neuer Lagerbestand konnte nicht angelegt werden: ${error instanceof Error ? error.message : "Datenbankfehler"}`,
      );
    }
    notifyOtherTabs();
    await refresh();
    setNotice(
      "Neuer Lagerbestand angelegt. Schreibmodus ist aktiv; du kannst jetzt Artikel und Lagerplätze anlegen.",
    );
  }

  async function takeWriteMode() {
    if (!ready)
      return setNotice(
        "Bitte zuerst einen neuen Lagerbestand anlegen, mit dem Heimserver synchronisieren oder eine Sicherung laden.",
      );
    if (canWrite) return setNotice("Der Schreibmodus ist auf diesem Gerät bereits aktiv.");
    // Der Schreibmodus ist nur noch eine Bearbeitungssperre je Gerät; Änderungen mehrerer Geräte
    // werden über die WLAN-Synchronisation zusammengeführt. Daher keine Rückfrage mehr.
    try {
      await db.transaction("rw", db.meta, async () => {
        const [mode, owner] = await Promise.all([db.meta.get("mode"), db.meta.get("writerSessionId")]);
        if (mode?.value === "write" && owner?.value === writerSessionId) return;
        await db.meta.bulkPut([
          { key: "mode", value: "write" },
          { key: "writer", value: person },
          { key: "writerSessionId", value: writerSessionId },
        ]);
      });
      notifyOtherTabs();
      await refresh();
      setNotice("Schreibmodus aktiv: Auf diesem Gerät kannst du jetzt buchen und Stammdaten ändern.");
    } catch (error) {
      setNotice(
        `Schreibmodus konnte nicht aktiviert werden: ${error instanceof Error ? error.message : "Datenbankfehler"}`,
      );
    }
  }
  async function releaseWriteMode() {
    if (!canWrite) {
      await refresh();
      return setNotice("Dieser Tab hält den Schreibmodus nicht mehr. Der aktuelle Status wurde neu geladen.");
    }
    try {
      await db.transaction("rw", db.meta, async () => {
        const owner = await db.meta.get("writerSessionId");
        if (owner?.value !== writerSessionId)
          throw new Error("Der Schreibmodus wurde bereits von einem anderen Tab übernommen.");
        await db.meta.bulkPut([
          { key: "mode", value: "read" },
          { key: "writer", value: "" },
          { key: "writerSessionId", value: "" },
        ]);
      });
      notifyOtherTabs();
      await refresh();
      setNotice(
        "Lesemodus aktiv: Auf diesem Gerät sind Änderungen jetzt gesperrt. Synchronisieren ist weiterhin möglich.",
      );
    } catch (error) {
      await refresh();
      setNotice(
        `Schreibmodus konnte nicht freigegeben werden: ${error instanceof Error ? error.message : "Datenbankfehler"}`,
      );
    }
  }

  /** Kaufliste ändern: geänderte Zeilen bekommen Zeitstempel und Person (für den Abgleich mehrerer Geräte). */
  async function updateShoppingList(update: (rows: ShoppingEntry[]) => ShoppingEntry[]) {
    const now = iso();
    const by = person.trim() || undefined;
    const stamp = (current: ShoppingEntry[]) => {
      const before = new Map(current.map((r) => [r.id, JSON.stringify(r)]));
      return update(current).map((row) =>
        before.get(row.id) === JSON.stringify(row) ? row : { ...row, updatedAt: now, updatedBy: by },
      );
    };
    // Sofort anzeigen (Abhaken soll ohne Verzögerung reagieren), dann speichern.
    setShoppingList((rows) => stamp(rows));
    delete loadedRef.current.shoppingList; // nach dem Speichern den gespeicherten Stand sicher übernehmen
    await db.transaction("rw", db.meta, async () => {
      await saveShoppingList(stamp(parseShoppingList((await db.meta.get("shoppingList"))?.value)));
    });
    notifyOtherTabs();
    await refresh();
  }

  /** Neue oder geänderte Belegzuordnungen speichern (gleicher Schlüssel = ersetzen). */
  async function saveReceiptAliases(aliases: ReceiptAlias[]) {
    if (!aliases.length) return;
    const now = iso();
    const by = person.trim() || undefined;
    await db.transaction("rw", db.meta, async () => {
      const current = new Map(parseAliases((await db.meta.get("receiptAliases"))?.value).map((a) => [a.id, a]));
      for (const a of aliases) current.set(a.id, { ...a, updatedAt: now, updatedBy: by });
      await db.meta.put({ key: "receiptAliases", value: JSON.stringify([...current.values()]) });
    });
    notifyOtherTabs();
    await refresh();
  }

  async function exportBackup() {
    setNotice(await saveBackupFile());
    setLastBackup(loadLastBackup());
  }
  function noteBackup(at: string) {
    saveLastBackup(at);
    setLastBackup(at);
  }

  const value: InventoryContextValue = {
    online,
    items,
    locations,
    sortedLocations,
    movements,
    categories,
    inventoryChecks,
    setInventoryChecks: (checks: InventoryCheck[]) => {
      delete loadedRef.current.inventoryChecks;
      setInventoryChecks(checks);
    },
    shoppingList,
    updateShoppingList,
    receiptAliases,
    saveReceiptAliases,
    meta,
    writerSessionId,
    canWrite,
    ready,
    stockIndex,
    stock,
    expiryLots,
    lowStock,
    purchaseItems,
    person,
    setPerson,
    notice,
    setNotice,
    askConfirm,
    askChoice,
    showResult,
    confirmState,
    closeConfirm,
    resultState,
    closeResult,
    refresh,
    notifyOtherTabs,
    withWriteTransaction,
    takeWriteMode,
    releaseWriteMode,
    createNewInventory,
    exportBackup,
    lastBackup,
    noteBackup,
  };
  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
}
