// Übersicht und Verlauf
import { useMemo, useState } from 'preact/hooks';
import { Empty, Icon, Select, useApp } from './ui.jsx';
import { BookingList } from './items.jsx';
import { exportBackup } from './admin.jsx';
import { commit } from './store.js';
import { SyncLine } from './heimserver.jsx';
import { getSync, isMain, mainStatus } from './sync.js';
import { canSync } from './platform.js';
import { BOOKING_TYPES, backupReminder, expiringPositions, fmtDate, fmtQty, locName, lowStock, matchesSearch, negativePositions, todayIso } from './domain.js';

export function StartView() {
  const app = useApp();
  const { db, stock, locsById, go, setUi, ui } = app;
  const today = todayIso();
  const warnDays = db.settings.expiryWarnDays;
  const low = useMemo(() => lowStock(db, stock), [db, stock]);
  const expiring = useMemo(() => expiringPositions(db, stock, today, warnDays), [db, stock, today, warnDays]);
  const expired = expiring.filter((p) => p.expiry < today);
  const soon = expiring.filter((p) => p.expiry >= today);
  const withStock = db.items.filter((i) => !i.archived && (stock.totals.get(i.id) || 0) > 0).length;
  const recent = db.bookings.slice(-8).reverse();
  const openShopping = db.shopping.filter((s) => !s.done).length;

  // Ein laufender Abgleich ist schon eine Kopie außerhalb des Geräts
  const { config, last } = getSync();
  const mirroredAt = !config ? '' : isMain() ? (mainStatus().devices[0] || {}).lastSync : last && last.okAt;
  const mirrored = mirroredAt && Date.now() - Date.parse(mirroredAt) < 7 * 86400000;
  const reminder = mirrored ? null : backupReminder(db);
  const negative = useMemo(() => negativePositions(stock), [stock]);

  const toStock = (filter) => { setUi({ ...ui, stock: { filter, filtersOpen: true, fromTile: true } }); go('stock'); };

  if (!db.items.length) {
    return (
      <section class="view">
        <div class="view-head"><h1>Willkommen</h1></div>
        <div class="card welcome">
          <img class="welcome-logo" src="logo.webp" alt="MB Logistics" />
          <p>Dieses Gerät führt ein <strong>eigenes Lager</strong>, auch ohne PC und ohne Netzwerk. {canSync && <>Gibt es schon ein Lager auf einem anderen Gerät oder am PC, verbinde dieses unter <em>Verwaltung → Gemeinsames Lager</em>.</>}</p>
          <ol>
            <li>Lagerplätze und Kategorien unter <em>Verwaltung</em> prüfen (Beispiele sind schon angelegt).</li>
            <li>Artikel anlegen – am schnellsten über <em>Scannen</em>: unbekannten Barcode scannen → „Neuer Artikel“.</li>
            <li>Bestand mit <em>Zugang</em> einbuchen.</li>
          </ol>
          <div class="action-row">
            <button class="btn primary big" onClick={() => go('scan')}><Icon name="scan" />Scannen</button>
            <button class="btn big" onClick={() => app.open('itemForm', {})}><Icon name="plus" />Artikel anlegen</button>
            <button class="btn big ghost" onClick={() => go('help')}><Icon name="book" />Anleitung</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section class="view">
      <div class="view-head">
        <h1>Übersicht</h1>
        <button class="btn primary" onClick={() => go('scan')}><Icon name="scan" />Scannen</button>
      </div>
      <SyncLine />
      {negative.map((p) => (
        <div class="notice error" key={`${p.itemId}|${p.locationId}|${p.expiry}`}>
          <Icon name="alert" />
          <div>
            <strong>{app.itemsById.get(p.itemId)?.name}: Bestand rechnerisch {fmtQty(p.qty)}</strong><br />
            {locName(locsById.get(p.locationId))}{p.expiry ? `, MHD ${fmtDate(p.expiry)}` : ''}. Das passiert, wenn zwei Geräte ohne Verbindung dieselbe Ware entnehmen.
            <div class="action-row"><button class="btn" onClick={() => app.open('booking', { itemId: p.itemId, type: 'adjust', locationId: p.locationId, expiry: p.expiry })}>Jetzt zählen</button></div>
          </div>
        </div>
      ))}
      {reminder !== null && (
        <div class="notice warn backup-reminder">
          <Icon name="save" />
          <div>
            <strong>{db.settings.lastExportAt ? `Letzte Sicherung vor ${reminder} Tagen` : 'Noch keine Sicherung außerhalb der App'}</strong><br />
            Die automatischen Sicherungen liegen nur auf diesem Gerät. Bei Verlust oder Defekt sind sie weg.
            <div class="action-row">
              <button class="btn primary" onClick={() => exportBackup(app)}>Sicherung speichern</button>
              <button class="btn" onClick={() => commit((d) => { d.settings.backupLaterAt = new Date().toISOString(); })}>Später</button>
            </div>
          </div>
        </div>
      )}
      <div class="tiles">
        <button class="tile" onClick={() => toStock('stock')}>
          <span class="tile-num">{withStock}</span><span class="tile-label">Artikel mit Bestand</span><span class="tile-sub">von {db.items.filter((i) => !i.archived).length}</span>
        </button>
        <button class={`tile ${low.length ? 'warn' : ''}`} onClick={() => go('shopping')}>
          <span class="tile-num">{low.length}</span><span class="tile-label">Niedrige Bestände</span><span class="tile-sub">{openShopping} offen auf der Einkaufsliste</span>
        </button>
        <button class={`tile ${soon.length ? 'warn' : ''}`} onClick={() => toStock('mhd')}>
          <span class="tile-num">{soon.length}</span><span class="tile-label">MHD in ≤ {warnDays} Tagen</span><span class="tile-sub">Positionen</span>
        </button>
        <button class={`tile ${expired.length ? 'bad' : ''}`} onClick={() => toStock('mhd')}>
          <span class="tile-num">{expired.length}</span><span class="tile-label">Abgelaufen</span><span class="tile-sub">Positionen</span>
        </button>
      </div>
      <div class="split">
        <div class="panel">
          <h2>Bald ablaufend</h2>
          {expiring.length === 0 ? <Empty icon="calendar">Nichts läuft in den nächsten {warnDays} Tagen ab.</Empty> : (
            <ul class="exp-list">
              {expiring.slice(0, 12).map((p) => (
                <li key={`${p.itemId}|${p.locationId}|${p.expiry}`}>
                  <button class="link" onClick={() => app.open('item', { itemId: p.itemId })}>{p.item.name}</button>
                  <span class="muted small">{fmtQty(p.qty)} {p.item.unit} · {locName(locsById.get(p.locationId))}</span>
                  <span class={`badge ${p.days < 0 ? 'bad' : 'warn'}`}>
                    {p.days < 0 ? `seit ${-p.days} T. abgelaufen` : p.days === 0 ? 'heute' : p.days === 1 ? 'morgen' : `in ${p.days} Tagen`} · {fmtDate(p.expiry)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div class="panel">
          <h2>Zuletzt gebucht</h2>
          <BookingList bookings={recent} />
        </div>
      </div>
    </section>
  );
}

export function HistoryView() {
  const app = useApp();
  const { db } = app;
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [limit, setLimit] = useState(150);
  const list = useMemo(() => {
    const out = [];
    for (let i = db.bookings.length - 1; i >= 0; i--) {
      const b = db.bookings[i];
      if (type && b.type !== type) continue;
      if (q) {
        const item = app.itemsById.get(b.itemId);
        if (!item || !matchesSearch(item, q, b.note || '')) continue;
      }
      out.push(b);
    }
    return out;
  }, [db.bookings, q, type]);
  return (
    <section class="view">
      <div class="view-head"><h1>Verlauf</h1><span class="muted">{db.bookings.length} Buchungen insgesamt</span></div>
      <div class="toolbar">
        <div class="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Artikel suchen …" value={q} onInput={(e) => { setQ(e.currentTarget.value); setLimit(150); }} />
        </div>
        <Select value={type} onChange={setType} placeholder="Alle Buchungsarten"
          options={Object.entries(BOOKING_TYPES).map(([value, label]) => ({ value, label }))} />
      </div>
      {list.length === 0 ? <Empty icon="history">Keine Buchungen gefunden.</Empty> : <>
        <BookingList bookings={list.slice(0, limit)} />
        {list.length > limit && <button class="btn ghost" onClick={() => setLimit(limit + 300)}>Weitere {Math.min(300, list.length - limit)} anzeigen</button>}
      </>}
    </section>
  );
}
