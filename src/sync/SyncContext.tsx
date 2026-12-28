import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useInventory } from "../state/InventoryContext";
import { readText, writeText } from "../state/storage";
import { EIGENSTAENDIG } from "../variante";
import {
  defaultServerAddress,
  loadLastSync,
  loadLastOkSync,
  loadSyncSettings,
  readPending,
  saveSyncSettings,
  synchronize,
  type LastSync,
  type SyncSettings,
} from "./homeSync";

const COMBINE_QUESTION =
  "Auf diesem Gerät liegt ein anderes Lager als auf dem Heimserver.\n\n" +
  "„Zusammenführen“ macht daraus ein gemeinsames Lager: Alle Buchungen beider Seiten bleiben, die Bestände zählen zusammen. " +
  "Artikel mit gleichem Barcode oder Namen werden zu einem.\n\n" +
  "„Nur Heimserver“ ersetzt die Daten dieses Geräts durch den Stand des Heimservers. Was nur hier gespeichert ist, geht dabei verloren.\n\n" +
  "Tipp: Vorher eine Sicherung speichern. Rückgängig machen lässt sich beides nicht.";

const AUTO_KEY = "mb-logistics-sync-auto";
const AUTO_INTERVAL_MS = 2 * 60 * 1000;

type SyncContextValue = {
  settings: SyncSettings;
  setSettings: (value: SyncSettings) => void;
  auto: boolean;
  setAuto: (value: boolean) => void;
  running: boolean;
  last: LastSync | null;
  lastOk: string;
  /** Änderungen dieses Geräts, die der Heimserver noch nicht hat (0, solange kein Abgleich eingerichtet ist). */
  pending: number;
  syncNow: (options?: { silent?: boolean; settings?: SyncSettings }) => Promise<void>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

export function useHomeSync() {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useHomeSync muss innerhalb von SyncProvider verwendet werden.");
  return value;
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const inventory = useInventory();
  const { person, refresh, notifyOtherTabs, setNotice, askChoice } = inventory;
  const { items, locations, movements, categories, inventoryChecks, shoppingList, receiptAliases } = inventory;
  const [settings, setSettingsState] = useState(loadSyncSettings);
  const [auto, setAutoState] = useState(() => {
    const stored = readText(AUTO_KEY);
    // Auf dem PC (Desktop-App) standardmäßig automatisch, auf iPhone/iPad nur auf Knopfdruck.
    return stored ? stored === "1" : defaultServerAddress().startsWith("http://127.0.0.1");
  });
  const [running, setRunning] = useState(false);
  const [last, setLast] = useState(loadLastSync);
  const [lastOk, setLastOk] = useState(loadLastOkSync);
  const runningRef = useRef(false);

  const setSettings = (value: SyncSettings) => {
    setSettingsState(value);
    saveSyncSettings(value);
  };
  const setAuto = (value: boolean) => {
    setAutoState(value);
    writeText(AUTO_KEY, value ? "1" : "0");
  };

  async function syncNow({
    silent = false,
    settings: override,
  }: { silent?: boolean; settings?: SyncSettings } = {}) {
    const active = override || settings;
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    try {
      const deviceName = person.trim() || navigator.platform || "Gerät";
      let result = await synchronize(active, { deviceName });
      if (result.status === "conflict") {
        if (silent) return;
        const choice = await askChoice(
          EIGENSTAENDIG ? COMBINE_QUESTION : result.message,
          EIGENSTAENDIG
            ? [
                { value: "combine", label: "Zusammenführen" },
                { value: "replace", label: "Nur Heimserver" },
              ]
            : [{ value: "replace", label: "Bestätigen" }],
        );
        if (!choice) {
          setNotice("Synchronisierung abgebrochen. Die Daten dieses Geräts wurden nicht verändert.");
          return;
        }
        if (choice === "combine") {
          result = await synchronize(active, { deviceName, combineLocal: true });
          // Der erste Schritt holt den Stand des Heimservers, der zweite sendet, was von diesem Gerät dazukommt.
          if (result.status === "ok") {
            notifyOtherTabs();
            await refresh();
            result = await synchronize(active, { deviceName });
          }
        } else result = await synchronize(active, { deviceName, replaceLocal: true });
      }
      if (result.status === "ok") {
        notifyOtherTabs();
        await refresh();
      }
      setLast(loadLastSync());
      setLastOk(loadLastOkSync());
      if (!silent || result.status === "ok") {
        if (!silent || ("received" in result && result.received > 0)) setNotice(result.message);
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }

  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!settings.key || !lastOk) return setPending(0);
    if (running) return;
    let current = true;
    // Kurz warten: Eine Buchung ändert oft mehrere Tabellen nacheinander.
    const timer = window.setTimeout(() => {
      void readPending()
        .then((n) => current && setPending(n))
        .catch(() => undefined);
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [items, locations, movements, categories, inventoryChecks, shoppingList, receiptAliases, settings.key, last, lastOk, running]);

  // Automatischer Abgleich: beim Start, beim Zurückkehren zur App und alle zwei Minuten – nur wenn eingeschaltet.
  const syncRef = useRef(syncNow);
  syncRef.current = syncNow;
  useEffect(() => {
    if (!auto || !settings.server || !settings.key) return;
    const run = () => void syncRef.current({ silent: true });
    run();
    const timer = window.setInterval(run, AUTO_INTERVAL_MS);
    const onVisible = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [auto, settings.server, settings.key]);

  return (
    <SyncContext.Provider value={{ settings, setSettings, auto, setAuto, running, last, lastOk, pending, syncNow }}>
      {children}
    </SyncContext.Provider>
  );
}
