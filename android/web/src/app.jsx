import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AppCtx, ConfirmDialog, Icon, useToasts } from './ui.jsx';
import { computeStock, lowStock, summary } from './domain.js';
import { autoCheck, getUpdate, subscribeUpdate, updatedFrom } from './update.js';
import { appVersion, canSync } from './platform.js';
import { getSync, pauseSync, peer, resumeSync, startSync, subscribeSync } from './sync.js';
import { flush, getDb, getStatus, load, subscribe } from './store.js';
import { StartView, HistoryView } from './start.jsx';
import { StockView, ItemDialog, ItemFormDialog, PickItemDialog } from './items.jsx';
import { BookingDialog } from './booking.jsx';
import { ScanView, ScanCaptureDialog } from './scan.jsx';
import { ShoppingView, ShareDialog, ShopEditDialog, ReceiveDialog } from './shopping.jsx';
import { AdminView, HelpView } from './admin.jsx';

const NAV = [
  { id: 'start', label: 'Übersicht', icon: 'home' },
  { id: 'stock', label: 'Bestand', icon: 'box' },
  { id: 'scan', label: 'Scannen', icon: 'scan' },
  { id: 'shopping', label: 'Kaufen', icon: 'cart' },
  { id: 'history', label: 'Verlauf', icon: 'history' },
  { id: 'admin', label: 'Verwaltung', icon: 'settings' },
];

const VIEWS = { start: StartView, stock: StockView, scan: ScanView, shopping: ShoppingView, history: HistoryView, admin: AdminView, help: HelpView };
const DIALOGS = {
  item: ItemDialog, itemForm: ItemFormDialog, pickItem: PickItemDialog, booking: BookingDialog, confirm: ConfirmDialog,
  scanCapture: ScanCaptureDialog, share: ShareDialog, shopEdit: ShopEditDialog, receive: ReceiveDialog,
};

const startInfo = load();

function App() {
  const [db, setDb] = useState(getDb());
  const [, setStatusTick] = useState(0);
  const [view, setView] = useState('start');
  const [dialogs, setDialogs] = useState([]);
  const [ui, setUi] = useState({});
  const [toast, toastView] = useToasts();

  useEffect(() => subscribe(() => { setDb(getDb()); setStatusTick((n) => n + 1); }), []);
  useEffect(() => { if (startInfo.notice) toast(startInfo.notice, { kind: 'warn', ms: 15000 }); }, []);
  useEffect(() => subscribeUpdate(() => setStatusTick((n) => n + 1)), []);
  useEffect(() => {
    if (updatedFrom() && !startInfo.notice) toast(`Aktualisiert auf Version ${appVersion()}. Deine Daten: ${summary(getDb())}.`, { ms: 12000 });
    if (getDb().settings.updateCheck !== false) autoCheck();
  }, []);
  useEffect(() => { if (canSync) startSync(); return subscribeSync(() => setStatusTick((n) => n + 1)); }, []);

  const stock = useMemo(() => computeStock(db), [db]);
  const itemsById = useMemo(() => new Map(db.items.map((i) => [i.id, i])), [db.items]);
  const catsById = useMemo(() => new Map(db.categories.map((c) => [c.id, c])), [db.categories]);
  const locsById = useMemo(() => new Map(db.locations.map((l) => [l.id, l])), [db.locations]);

  const open = (type, props = {}) => setDialogs((d) => [...d, { key: Math.random().toString(36).slice(2), type, props }]);
  const closeTop = () => setDialogs((d) => d.slice(0, -1));
  const closeKey = (key) => setDialogs((d) => d.filter((x) => x.key !== key));
  const closeAll = () => setDialogs([]);
  const go = (v) => { setDialogs([]); setView(v); const m = document.querySelector('main'); if (m) m.scrollTop = 0; };

  // Die Auswahl einer Übersichts-Kachel gilt nur für diesen Aufruf, sonst würde sie spätere Suchen einschränken
  const goNav = (v) => { if (v === 'stock' && ui.stock?.fromTile) setUi({ ...ui, stock: {} }); go(v); };

  // Zurück-Taste von Android
  const stateRef = useRef();
  stateRef.current = { dialogs, view };
  useEffect(() => {
    window.mblBack = () => {
      const s = stateRef.current;
      if (s.dialogs.length) { closeTop(); return true; }
      if (s.view === 'help') { setView('admin'); return true; }
      if (s.view !== 'start') { setView('start'); return true; }
      return false;
    };
    window.mblFlush = () => { flush(); pauseSync(); }; // die App verschwindet aus dem Bild
    window.mblResume = resumeSync;
    window.mblCameraDenied = () => toast('Ohne Kamera-Erlaubnis kann nicht gescannt werden. Barcode bitte eintippen.', { kind: 'warn', ms: 8000 });
  }, []);

  const app = {
    db, stock, itemsById, catsById, locsById, ui, setUi, open, close: closeTop, closeAll, go, toast, getDb,
    dialogOpen: dialogs.length > 0, view,
  };
  const View = VIEWS[view] || StartView;
  const status = getStatus();
  const lowCount = useMemo(() => lowStock(db, stock).length, [db, stock]);

  return (
    <AppCtx.Provider value={app}>
      <div class="shell">
        <nav class="nav">
          <div class="brand"><img src="logo.svg" alt="" /><span>MB Lager</span></div>
          {NAV.map((n) => (
            <button key={n.id} class={`nav-btn ${view === n.id || (n.id === 'admin' && view === 'help') ? 'on' : ''}`} onClick={() => goNav(n.id)}>
              <Icon name={n.icon} size={24} />
              <span>{n.label}</span>
              {n.id === 'shopping' && lowCount > 0 && <span class="nav-badge">{lowCount}</span>}
            </button>
          ))}
        </nav>
        <main>
          {(status.saveError || status.recovery) && view !== 'admin' && (
            <button class="notice error banner" onClick={() => go('admin')}>
              <Icon name="alert" />{status.recovery ? 'Gespeicherter Stand nicht lesbar – bitte unter Verwaltung entscheiden.' : status.saveError}
            </button>
          )}
          {getUpdate().available && view !== 'admin' && (
            <button class="notice warn banner" onClick={() => go('admin')}>
              <Icon name="save" />Version {getUpdate().available.versionName} ist verfügbar. Antippen zum Installieren.
            </button>
          )}
          {getSync().otherInventory && view !== 'admin' && (
            <button class="notice error banner" onClick={() => go('admin')}>
              <Icon name="alert" />Auf {peer().dem} liegt ein anderes Lager. Bitte unter Verwaltung entscheiden.
            </button>
          )}
          <View />
        </main>
      </div>
      {dialogs.map((d) => {
        const D = DIALOGS[d.type];
        return <D key={d.key} {...d.props} onClose={() => closeKey(d.key)} />;
      })}
      {toastView}
    </AppCtx.Provider>
  );
}

render(<App />, document.getElementById('app'));
