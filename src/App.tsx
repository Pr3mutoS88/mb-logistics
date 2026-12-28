import { Suspense, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CalendarClock,
  ClipboardCheck,
  FileUp,
  LockKeyhole,
  LockOpen,
  Moon,
  PackagePlus,
  ShieldAlert,
  ShoppingCart,
  Sun,
  X,
} from "lucide-react";
import packageInfo from "../package.json";
import { formatQuantity, roundQuantity } from "./quantity";
import logo from "./mb-logistics.webp";
import logoDark from "./mb-logistics-dark.webp";
import { InventoryProvider, useInventory } from "./state/InventoryContext";
import { SyncProvider, useHomeSync } from "./sync/SyncContext";
import { readText, writeText } from "./state/storage";
import { StockPage } from "./features/stock/StockPage";
import { lazyNamed } from "./lazy";
import { UpdateBanner } from "./ui/UpdateBanner";
import { useAppBadge } from "./ui/appBadge";
import { isDesktopApp } from "./sync/homeSync";
import { BackupReminder } from "./ui/BackupReminder";
import { EIGENSTAENDIG } from "./variante";

const APP_VERSION = packageInfo.version;

// Der Reiter „Bestand“ ist sofort da, die übrigen Reiter werden beim ersten Öffnen geladen.
const MasterDataPage = lazyNamed(() => import("./features/masterData/MasterDataPage"), "MasterDataPage");
const TransferPage = lazyNamed(() => import("./features/transfer/TransferPage"), "TransferPage");
const ExpiryPage = lazyNamed(() => import("./features/expiry/ExpiryPage"), "ExpiryPage");
const InventoryPage = lazyNamed(() => import("./features/inventory/InventoryPage"), "InventoryPage");
const HistoryPage = lazyNamed(() => import("./features/history/HistoryPage"), "HistoryPage");
const OrdersPage = lazyNamed(() => import("./features/orders/OrdersPage"), "OrdersPage");
const SyncPage = lazyNamed(() => import("./features/sync/SyncPage"), "SyncPage");

type Tab = "stock" | "masterData" | "transfer" | "expiry" | "inventory" | "history" | "orders" | "handover";

const nav = [
  { id: "stock" as const, label: "Bestand", icon: Boxes },
  { id: "masterData" as const, label: "Stammdaten", icon: PackagePlus },
  { id: "transfer" as const, label: "Umlagern", icon: ArrowLeftRight },
  { id: "expiry" as const, label: "MHD", icon: CalendarClock },
  { id: "inventory" as const, label: "Inventur", icon: ClipboardCheck },
  { id: "history" as const, label: "Historie & Analyse", icon: BarChart3 },
  { id: "orders" as const, label: "Kaufen", icon: ShoppingCart },
  { id: "handover" as const, label: EIGENSTAENDIG ? "Sicherung" : "Synchronisieren", icon: FileUp },
];

export default function App() {
  return (
    <InventoryProvider>
      <SyncProvider>
        <Shell />
      </SyncProvider>
    </InventoryProvider>
  );
}

/**
 * Alle Bereiche bleiben nach dem ersten Öffnen eingehängt und werden nur ausgeblendet.
 * So bleiben halb ausgefüllte Formulare beim Wechsel zwischen den Reitern erhalten (wie bisher).
 */
function TabPage({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);
  if (!visited && !active) return null;
  return (
    <div className="tab-page" hidden={!active}>
      <Suspense fallback={<p className="tab-loading">Wird geladen …</p>}>{children}</Suspense>
    </div>
  );
}

/** Zeitpunkt von Abgleich oder Sicherung: „heute 15:01“, „gestern 09:12“ oder „12.10.2026“ – für die Statusleiste. */
function lastSyncLabel(at: string): string {
  if (!at) return "Noch nie";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "Noch nie";
  const time = date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `heute ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `gestern ${time}`;
  return date.toLocaleDateString("de-DE");
}

function Shell() {
  const { items, lowStock, notice, canWrite, ready, online, refresh, takeWriteMode, releaseWriteMode, expiryLots, stock, lastBackup } =
    useInventory();
  // Gesamtbestand: Summe aller verfügbaren Mengen (nur positive Bestände), dazu die Aufteilung je Einheit.
  const inStock = items.filter((i) => stock.totalFor(i.id) > 0);
  const totalQuantity = roundQuantity(inStock.reduce((sum, i) => sum + stock.totalFor(i.id), 0));
  const perUnit = new Map<string, number>();
  for (const i of inStock) perUnit.set(i.unit, roundQuantity((perUnit.get(i.unit) || 0) + stock.totalFor(i.id)));
  const perUnitText = [...perUnit]
    .sort((a, b) => b[1] - a[1])
    .map(([unit, qty]) => `${formatQuantity(qty)} ${unit}`)
    .join(" · ");
  const { lastOk: lastOkSync, pending, settings: syncSettings } = useHomeSync();
  // Eigenständige App ohne Heimserver: Statt des Abgleichs zählt die Sicherung als Datei.
  const backupOnly = EIGENSTAENDIG && !syncSettings.key;
  useAppBadge(expiryLots);
  const [tab, setTab] = useState<Tab>("stock");
  const openTab = (target: Tab) => {
    setTab(target);
    requestAnimationFrame(() => document.querySelector("nav.tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const [darkMode, setDarkMode] = useState(() => readText("mb-logistics-theme") === "dark");
  useEffect(() => writeText("mb-logistics-theme", darkMode ? "dark" : "light"), [darkMode]);
  useEffect(() => {
    document.title = "MB Logistics – Lagerverwaltung";
  }, []);
  useEffect(() => {
    document.body.classList.toggle("mb-dark-page", darkMode);
    document.documentElement.classList.toggle("mb-dark-page", darkMode);
    return () => {
      document.body.classList.remove("mb-dark-page");
      document.documentElement.classList.remove("mb-dark-page");
    };
  }, [darkMode]);

  return (
    <main className={`shell ${darkMode ? "theme-dark" : "theme-light"}`}>
      <header className="topbar">
        <div className="brandlogo">
          <img src={darkMode ? logoDark : logo} alt="MB Logistics" />
        </div>
        <div className="modecontrols">
          <button
            className="theme-toggle"
            onClick={() => setDarkMode((v) => !v)}
            title={darkMode ? "Hellmodus aktivieren" : "Dunkelmodus aktivieren"}
          >
            {darkMode ? <Sun size={16} /> : <Moon size={16} />} {darkMode ? "Hell" : "Dunkel"}
          </button>
          <span className={`modepill ${canWrite ? "writer" : "reader"}`}>
            {canWrite ? <LockKeyhole size={15} /> : <LockOpen size={15} />} {canWrite ? "Schreiben" : "Lesen"}
          </span>
          <div className="modebuttons">
            <button
              className={!canWrite ? "modeactive" : ""}
              disabled={!ready || !canWrite}
              onClick={() => void releaseWriteMode()}
            >
              Lesen
            </button>
            <button
              className={canWrite ? "modeactive" : ""}
              disabled={!ready || canWrite}
              onClick={() => void takeWriteMode()}
            >
              Schreiben
            </button>
          </div>
        </div>
      </header>
      <section className="statusbar">
        <div
          className="statusbar-link"
          role="button"
          tabIndex={0}
          title={EIGENSTAENDIG ? "Zum Reiter „Sicherung“" : "Zum Reiter „Synchronisieren“"}
          onClick={() => openTab("handover")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openTab("handover");
            }
          }}
        >
          <span className="muted">{backupOnly ? "Letzte Sicherung" : "Letzter Abgleich"}</span>
          <strong>{lastSyncLabel(backupOnly ? lastBackup : lastOkSync)}</strong>
          {pending > 0 && (
            <small className="pending-changes">
              {pending} {pending === 1 ? "Änderung" : "Änderungen"} noch nicht abgeglichen →
            </small>
          )}
        </div>
        <div>
          <span className="muted">Artikel</span>
          <strong>{items.length}</strong>
        </div>
        <div
          className="statusbar-link"
          role="button"
          tabIndex={0}
          title="Zum Reiter „Kaufen“"
          onClick={() => openTab("orders")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openTab("orders");
            }
          }}
        >
          <span className="muted">Niedrige Bestände</span>
          <strong>{lowStock.length}</strong>
          <small>Details unter „Kaufen“ →</small>
        </div>
        <div title={perUnitText ? `Je Einheit: ${perUnitText}` : undefined}>
          <span className="muted">Bestand gesamt</span>
          <strong>{formatQuantity(totalQuantity)}</strong>
          <small>
            in {inStock.length} {inStock.length === 1 ? "Artikel" : "Artikeln"}
          </small>
        </div>
      </section>
      {!isDesktopApp() && <UpdateBanner />}
      {EIGENSTAENDIG && <BackupReminder />}
      <div className="notice" role="status">
        {notice}
      </div>
      <nav className="tabs">
        {nav.map((n) => {
          const I = n.icon;
          return (
            <button key={n.id} className={tab === n.id ? "active" : ""} onClick={() => setTab(n.id)}>
              <I size={20} />
              <span>{n.label}</span>
            </button>
          );
        })}
      </nav>

      <TabPage active={tab === "stock"}>
        <StockPage />
      </TabPage>
      <TabPage active={tab === "masterData"}>
        <MasterDataPage />
      </TabPage>
      <TabPage active={tab === "transfer"}>
        <TransferPage />
      </TabPage>
      <TabPage active={tab === "expiry"}>
        <ExpiryPage />
      </TabPage>
      <TabPage active={tab === "inventory"}>
        <InventoryPage />
      </TabPage>
      <TabPage active={tab === "history"}>
        <HistoryPage />
      </TabPage>
      <TabPage active={tab === "orders"}>
        <OrdersPage />
      </TabPage>
      <TabPage active={tab === "handover"}>
        <SyncPage />
      </TabPage>

      <Dialogs />
      <footer className="footer">
        <span className="footer-info">
          <span className="footer-part">
            <span className={`dot ${online ? "online-dot" : "offline-dot"}`} /> {online ? "Online" : "Offline"} · MB
            Logistics v{APP_VERSION}
          </span>
          <span className="footer-part">© Maximilian Baumbach</span>
          <a className="footer-link" href="./handbuch/index.html">
            Handbuch
          </a>
        </span>
        <button onClick={() => void refresh()}>Neu laden</button>
      </footer>
    </main>
  );
}

function Dialogs() {
  const { confirmState, closeConfirm, resultState, closeResult } = useInventory();
  return (
    <>
      {confirmState && (
        <div
          className="modal-backdrop confirm-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeConfirm("");
          }}
        >
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <div className="confirm-heading">
              <div className="confirm-mark">
                <ShieldAlert size={21} />
              </div>
              <div>
                <h2 id="confirm-title">Lagerverwaltung MB Logistics</h2>
                <p>Bitte bestätige diese Aktion</p>
              </div>
              <button className="iconbtn" aria-label="Schließen" onClick={() => closeConfirm("")}>
                <X size={18} />
              </button>
            </div>
            <div className="confirm-message">{confirmState.message}</div>
            <div className={`confirm-actions${confirmState.choices.length > 1 ? " several" : ""}`}>
              <button className="secondary" onClick={() => closeConfirm("")}>
                Abbrechen
              </button>
              {[...confirmState.choices].reverse().map((c) => (
                <button
                  key={c.value}
                  className={c === confirmState.choices[0] ? "primary" : "secondary"}
                  onClick={() => closeConfirm(c.value)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
      {resultState && (
        <div
          className="modal-backdrop confirm-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeResult();
          }}
        >
          <section
            className="confirm-modal result-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-title"
          >
            <div className="confirm-heading">
              <div className="confirm-mark">
                <ShieldAlert size={21} />
              </div>
              <div>
                <h2 id="result-title">Lagerverwaltung MB Logistics</h2>
                <p>{resultState.subtitle}</p>
              </div>
              <button className="iconbtn" aria-label="Schließen" onClick={closeResult}>
                <X size={18} />
              </button>
            </div>
            <div className="confirm-message result-message">{resultState.message}</div>
            <div className="confirm-actions">
              <button className="primary" onClick={closeResult}>
                OK
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
