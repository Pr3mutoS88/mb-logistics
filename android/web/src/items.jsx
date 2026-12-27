// Bestand: Liste, Artikel-Details, Artikel anlegen/bearbeiten, Artikel auswählen
import { useMemo, useState } from 'preact/hooks';
import { Dialog, Empty, Field, Icon, Select, useApp } from './ui.jsx';
import {
  BOOKING_TYPES, DEFAULT_UNITS, addDays, byName, fmtDate, fmtDateTime, fmtQty, fmtQtyInput, isLow, locName, makeShoppingEntry, makeStorno,
  matchesSearch, norm, parseQty, positionsOf, restockQty, round3, sameBarcode, shoppingEntryFor, stornoProblem, todayIso, uid,
} from './domain.js';
import { commit } from './store.js';

// ------------------------------------------------------------------ Bestandsliste

const FILTERS = [
  { value: 'stock', label: 'Mit Bestand' },
  { value: 'low', label: 'Niedrig' },
  { value: 'mhd', label: 'MHD bald' },
  { value: 'empty', label: 'Ohne Bestand' },
  { value: 'archived', label: 'Archiv' },
];

export function StockView() {
  const app = useApp();
  const { db, stock, catsById, locsById, ui, setUi } = app;
  // Die Seite startet aufgeräumt: Artikel erscheinen erst bei einer Suche, einem Filter oder auf Wunsch als komplette Liste.
  const { q = '', filter = 'all', cat = '', loc = '', listOpen = false, filtersOpen = false } = ui.stock || {};
  const set = (patch) => setUi({ ...ui, stock: { q, filter, cat, loc, listOpen, filtersOpen, ...patch } });
  const activeFilters = (filter !== 'all' ? 1 : 0) + (cat ? 1 : 0) + (loc ? 1 : 0);
  const narrowed = q.trim() !== '' || activeFilters > 0;
  const showItems = listOpen || narrowed;
  const fullList = listOpen && !narrowed;
  const itemCount = db.items.filter((i) => !i.archived).length;
  const today = todayIso();
  const warnLimit = addDays(today, db.settings.expiryWarnDays);

  const rows = useMemo(() => {
    const out = [];
    if (!showItems) return out;
    for (const item of db.items) {
      if (filter === 'archived' ? !item.archived : item.archived) continue;
      if (cat && item.categoryId !== cat) continue;
      const positions = positionsOf(stock, item.id);
      const shown = loc ? positions.filter((p) => p.locationId === loc) : positions;
      if (loc && !shown.length) continue;
      const total = shown.reduce((s, p) => round3(s + p.qty), 0);
      const nextExpiry = shown.find((p) => p.expiry)?.expiry || null;
      const low = isLow(item, stock.totals.get(item.id) || 0);
      if (filter === 'stock' && total <= 0) continue;
      if (filter === 'low' && !low) continue;
      if (filter === 'mhd' && !(nextExpiry && nextExpiry <= warnLimit)) continue;
      if (filter === 'empty' && total > 0) continue;
      const locNames = [...new Set(shown.map((p) => locName(locsById.get(p.locationId))).filter(Boolean))].join(', ');
      if (!matchesSearch(item, q, `${catsById.get(item.categoryId)?.name || ''} ${locNames}`)) continue;
      out.push({ item, total, nextExpiry, low, locNames });
    }
    if (filter === 'mhd') return out.sort((a, b) => a.nextExpiry.localeCompare(b.nextExpiry));
    return out.sort((a, b) => byName(a.item, b.item));
  }, [db, stock, q, filter, cat, loc, showItems]);

  // Neu angelegter Artikel: gleich anzeigen, auch wenn die Liste ausgeblendet ist
  const showSaved = (id) => {
    const item = app.getDb().items.find((i) => i.id === id);
    if (item && !fullList) set({ q: item.name, filter: 'all', cat: '', loc: '' });
  };

  return (
    <section class="view">
      <div class="view-head">
        <h1>Bestand</h1>
        <button class="btn primary" onClick={() => app.open('itemForm', { onSaved: showSaved })}><Icon name="plus" />Artikel</button>
      </div>
      <div class="search stock-search">
        <Icon name="search" size={22} />
        <input type="search" placeholder="Name, Barcode, Kategorie …" aria-label="Artikel suchen" value={q}
          onInput={(e) => set({ q: e.currentTarget.value })} />
        {q && <button class="icon-btn" onClick={() => set({ q: '' })} aria-label="Suche leeren"><Icon name="x" size={18} /></button>}
      </div>
      <div class="stock-actions">
        <button class="btn ghost" aria-expanded={fullList}
          onClick={() => set(fullList ? { listOpen: false } : { listOpen: true, q: '', filter: 'all', cat: '', loc: '' })}>
          <Icon name="box" />{fullList ? 'Komplette Liste ausblenden' : `Komplette Liste anzeigen (${itemCount})`}
        </button>
        <button class="btn ghost" aria-expanded={filtersOpen} onClick={() => set({ filtersOpen: !filtersOpen })}>
          <Icon name="filter" />Filter{activeFilters > 0 && ` (${activeFilters} aktiv)`}
        </button>
        {narrowed && <span class="count">{rows.length} Artikel gefunden</span>}
      </div>
      {filtersOpen && (
        <div class="stock-filters">
          <div class="toolbar">
            <Select value={cat} onChange={(v) => set({ cat: v })} placeholder="Alle Kategorien"
              options={[...db.categories].sort(byName).map((c) => ({ value: c.id, label: c.name }))} />
            <Select value={loc} onChange={(v) => set({ loc: v })} placeholder="Alle Lagerplätze"
              options={[...db.locations].sort(byName).map((l) => ({ value: l.id, label: locName(l) }))} />
          </div>
          <div class="chips">
            {FILTERS.map((f) => (
              <button key={f.value} class={`chip ${filter === f.value ? 'on' : ''}`} aria-pressed={filter === f.value}
                onClick={() => set({ filter: filter === f.value ? 'all' : f.value })}>{f.label}</button>
            ))}
            {activeFilters > 0 && <button class="btn small ghost" onClick={() => set({ filter: 'all', cat: '', loc: '' })}>Filter zurücksetzen</button>}
          </div>
        </div>
      )}

      {rows.length === 0
        ? <Empty>{db.items.length ? (showItems ? (activeFilters ? 'Kein Artikel passt zu Suche und Filter.' : 'Kein Artikel gefunden.') : 'Suche einen Artikel, um Bestand, Lagerplätze und MHD zu sehen.') : 'Noch keine Artikel angelegt. Tippe auf „+ Artikel“ oder scanne einen Barcode.'}</Empty>
        : (
          <div class="card-grid">
            {rows.map(({ item, total, nextExpiry, low, locNames }) => {
              const exp = nextExpiry ? (nextExpiry < today ? 'bad' : nextExpiry <= warnLimit ? 'warn' : '') : '';
              return (
                <button key={item.id} class={`item-card ${total <= 0 ? 'zero' : ''}`} onClick={() => app.open('item', { itemId: item.id })}>
                  <div class="item-card-top">
                    <span class="item-name">{item.name}</span>
                    <span class="item-qty">{fmtQty(total)} <small>{item.unit}</small></span>
                  </div>
                  <div class="item-card-meta">
                    <span>{catsById.get(item.categoryId)?.name || 'Ohne Kategorie'}</span>
                    {locNames && <span>· {locNames}</span>}
                  </div>
                  <div class="badges">
                    {low && <span class="badge warn">niedriger Bestand (Minimum {fmtQty(item.minStock)})</span>}
                    {nextExpiry && <span class={`badge ${exp}`}>MHD {fmtDate(nextExpiry)}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
    </section>
  );
}

// ------------------------------------------------------------------ Artikel-Details

export function ItemDialog({ itemId, onClose }) {
  const app = useApp();
  const { db, stock, itemsById, catsById, locsById } = app;
  const item = itemsById.get(itemId);
  if (!item) return null;
  const positions = positionsOf(stock, item.id);
  const total = stock.totals.get(item.id) || 0;
  const today = todayIso();
  const bookings = db.bookings.filter((b) => b.itemId === item.id).slice(-12).reverse();
  const onList = shoppingEntryFor(db, item.id);
  const book = (type, p) => app.open('booking', { itemId: item.id, type, locationId: p?.locationId, expiry: p?.expiry });

  const addToList = () => {
    const need = isLow(item, total) ? restockQty(item, total) : null;
    commit((d) => { d.shopping.push(makeShoppingEntry({ itemId: item.id, name: item.name, qty: need, unit: item.unit })); });
    app.toast(`„${item.name}“ steht jetzt auf der Einkaufsliste.`);
  };

  return (
    <Dialog title={item.name} onClose={onClose} wide
      footer={<>
        <button class="btn ghost" onClick={() => app.open('itemForm', { itemId: item.id })}><Icon name="edit" />Bearbeiten</button>
        {onList
          ? <span class="muted small">steht auf der Einkaufsliste</span>
          : <button class="btn ghost" onClick={addToList}><Icon name="cart" />Auf Einkaufsliste</button>}
      </>}>
      <div class="detail-grid">
        <div>
          <div class="big-number">{fmtQty(total)} <small>{item.unit}</small></div>
          <dl class="facts">
            <dt>Kategorie</dt><dd>{catsById.get(item.categoryId)?.name || 'Ohne Kategorie'}</dd>
            <dt>Mindestbestand</dt><dd>{item.minStock > 0 ? `${fmtQty(item.minStock)} ${item.unit}` : '—'}</dd>
            <dt>Standard-Lagerplatz</dt><dd>{item.defaultLocationId ? locName(locsById.get(item.defaultLocationId)) : '—'}</dd>
            <dt>MHD-Pflicht</dt><dd>{item.hasExpiry ? 'ja' : 'nein'}</dd>
            <dt>Barcodes</dt><dd>{item.barcodes.length ? item.barcodes.join(', ') : '—'}</dd>
            {item.note && <><dt>Notiz</dt><dd>{item.note}</dd></>}
          </dl>
          {item.archived && <div class="notice warn">Archiviert – erscheint nur im Filter „Archiv“.</div>}
        </div>
        <div>
          <div class="action-row">
            <button class="btn primary" onClick={() => book('in')}><Icon name="in" />Zugang</button>
            <button class="btn" disabled={!positions.length} onClick={() => book('out', positions[0])}><Icon name="out" />Entnahme</button>
            <button class="btn" disabled={!positions.length || db.locations.length < 2} onClick={() => book('move', positions[0])}><Icon name="move" />Umlagern</button>
            <button class="btn" onClick={() => book('adjust', positions[0])}><Icon name="count" />Inventur</button>
          </div>
          <h3>Bestand nach Lagerplatz</h3>
          {positions.length === 0 ? <p class="muted">Kein Bestand.</p> : (
            <table class="table">
              <thead><tr><th>Lagerplatz</th><th>MHD</th><th class="num">Menge</th><th /></tr></thead>
              <tbody>
                {positions.map((p) => {
                  const cls = p.expiry ? (p.expiry < today ? 'bad' : p.expiry <= addDays(today, db.settings.expiryWarnDays) ? 'warn' : '') : '';
                  return (
                    <tr key={`${p.locationId}|${p.expiry}`}>
                      <td>{locName(locsById.get(p.locationId))}</td>
                      <td><span class={`badge ${cls}`}>{p.expiry ? fmtDate(p.expiry) : 'ohne'}</span></td>
                      <td class="num">{fmtQty(p.qty)}</td>
                      <td class="num"><button class="btn small ghost" onClick={() => book('out', p)}>entnehmen</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <h3>Letzte Buchungen</h3>
      <BookingList bookings={bookings} showItem={false} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ Buchungsliste (auch im Verlauf)

export function bookingText(b, app) {
  const item = app.itemsById.get(b.itemId);
  const unit = item ? item.unit : '';
  const loc = locName(app.locsById.get(b.locationId));
  switch (b.type) {
    case 'in': return `+${fmtQty(b.qty)} ${unit} → ${loc}`;
    case 'out': return `−${fmtQty(b.qty)} ${unit} aus ${loc}`;
    case 'move': return `${fmtQty(b.qty)} ${unit}: ${loc} → ${locName(app.locsById.get(b.toLocationId))}`;
    case 'adjust': {
      const delta = `${b.delta > 0 ? '+' : '−'}${fmtQty(Math.abs(b.delta))}`;
      // Korrekturen vom PC enthalten nur die Differenz, nicht die gezählte Menge
      return b.counted == null ? `${delta} ${unit} in ${loc}` : `gezählt ${fmtQty(b.counted)} ${unit} in ${loc} (${delta})`;
    }
    default: return '';
  }
}

export function BookingList({ bookings, showItem = true }) {
  const app = useApp();
  const { db, stock } = app;
  if (!bookings.length) return <p class="muted">Noch keine Buchungen.</p>;
  const storno = (b) => {
    const problem = stornoProblem(db, b);
    if (problem) { app.toast(problem, { kind: 'warn', ms: 7000 }); return; }
    app.open('confirm', {
      title: 'Buchung stornieren?',
      text: `${BOOKING_TYPES[b.type]} vom ${fmtDateTime(b.ts)}\n${app.itemsById.get(b.itemId)?.name || ''}: ${bookingText(b, app)}\n\nDie Buchung bleibt im Verlauf sichtbar und wird durch eine Storno-Buchung aufgehoben.`,
      confirmLabel: 'Stornieren',
      danger: true,
      onConfirm: () => { commit((d) => { d.bookings.push(makeStorno(b)); }); app.toast('Buchung storniert.'); },
    });
  };
  return (
    <ul class="booking-list">
      {bookings.map((b) => {
        if (b.type === 'storno') {
          return (
            <li key={b.id} class="booking storno">
              <span class="b-time">{fmtDateTime(b.ts)}</span>
              <span class="badge">Storno</span>
              <span class="b-text">{showItem && <strong>{app.itemsById.get(b.itemId)?.name} </strong>}Buchung aufgehoben{b.by ? ` · ${b.by}` : ''}</span>
            </li>
          );
        }
        const cancelled = stock.cancelled.has(b.id);
        return (
          <li key={b.id} class={`booking ${cancelled ? 'cancelled' : ''}`}>
            <span class="b-time">{fmtDateTime(b.ts)}</span>
            <span class={`badge t-${b.type}`}>{BOOKING_TYPES[b.type]}</span>
            <span class="b-text">
              {showItem && <button class="link" onClick={() => app.open('item', { itemId: b.itemId })}>{app.itemsById.get(b.itemId)?.name}</button>}
              {' '}{bookingText(b, app)}
              {b.expiry && <span class="muted"> · MHD {fmtDate(b.expiry)}</span>}
              {b.note && <span class="muted"> · {b.note}</span>}
              {b.by && <span class="muted"> · {b.by}</span>}
              {cancelled && <span class="muted"> · storniert</span>}
            </span>
            {!cancelled && <button class="btn small ghost" onClick={() => storno(b)}>Storno</button>}
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ Artikel anlegen / bearbeiten

export function ItemFormDialog({ itemId, barcode, name: presetName, onSaved, onClose }) {
  const app = useApp();
  const { db } = app;
  const existing = itemId ? app.itemsById.get(itemId) : null;
  const [f, setF] = useState(() => existing
    ? { ...existing, minStock: existing.minStock ? fmtQtyInput(existing.minStock) : '', barcodes: [...existing.barcodes] }
    : { name: presetName || '', categoryId: '', unit: 'Stück', minStock: '', defaultLocationId: db.locations[0]?.id || '', hasExpiry: false, barcodes: barcode ? [barcode] : [], note: '' });
  const [newCode, setNewCode] = useState('');
  const [newCat, setNewCat] = useState('');
  const [errors, setErrors] = useState({});
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const usedBy = existing ? db.bookings.filter((b) => b.itemId === existing.id).length : 0;

  const codeError = (c) => {
    const other = db.items.find((i) => i.id !== itemId && i.barcodes.some((b) => sameBarcode(b, c)));
    return other ? `Barcode gehört schon zu „${other.name}“.` : null;
  };

  const addCode = (code) => {
    const c = String(code || '').trim();
    if (!c) return;
    const err = codeError(c);
    if (err) { setErrors({ ...errors, code: err }); return; }
    if (!f.barcodes.some((b) => sameBarcode(b, c))) set({ barcodes: [...f.barcodes, c] });
    setNewCode('');
    setErrors({ ...errors, code: null });
  };

  const save = () => {
    const e = {};
    const name = f.name.trim();
    if (!name) e.name = 'Bitte einen Namen eingeben.';
    else if (db.items.some((i) => i.id !== itemId && norm(i.name) === norm(name))) e.name = 'Es gibt schon einen Artikel mit diesem Namen.';
    const min = f.minStock === '' ? 0 : parseQty(f.minStock);
    if (!Number.isFinite(min) || min < 0) e.minStock = 'Bitte eine Zahl ab 0 eingeben.';
    if (!f.unit.trim()) e.unit = 'Bitte eine Einheit angeben.';
    if (newCat.trim() && db.categories.some((c) => norm(c.name) === norm(newCat))) e.cat = 'Diese Kategorie gibt es schon – bitte oben auswählen.';
    // Eingetippter Barcode ohne „Hinzufügen“ gehört trotzdem zum Artikel
    const typed = newCode.trim();
    if (typed && codeError(typed)) e.code = codeError(typed);
    const barcodes = typed && !f.barcodes.some((b) => sameBarcode(b, typed)) ? [...f.barcodes, typed] : f.barcodes;
    setErrors(e);
    if (Object.keys(e).length) return;
    let catId = f.categoryId || null;
    let savedId = itemId;
    commit((d) => {
      if (newCat.trim()) {
        catId = uid();
        d.categories.push({ id: catId, name: newCat.trim() });
      }
      const data = {
        name, categoryId: catId, unit: f.unit.trim(), minStock: round3(min),
        defaultLocationId: f.defaultLocationId || null, hasExpiry: !!f.hasExpiry, barcodes, note: (f.note || '').trim(),
      };
      if (existing) {
        d.items = d.items.map((i) => (i.id === itemId ? { ...i, ...data } : i));
      } else {
        savedId = uid();
        d.items.push({ id: savedId, ...data, archived: false, createdAt: new Date().toISOString() });
      }
    });
    app.toast(existing ? 'Artikel gespeichert.' : `Artikel „${name}“ angelegt.`);
    onClose();
    if (onSaved) onSaved(savedId);
  };

  const remove = () => {
    app.open('confirm', {
      title: 'Artikel löschen?',
      text: `„${existing.name}“ wird endgültig gelöscht.`,
      confirmLabel: 'Löschen',
      danger: true,
      onConfirm: () => {
        commit((d) => {
          d.items = d.items.filter((i) => i.id !== itemId);
          d.shopping = d.shopping.map((s) => (s.itemId === itemId ? { ...s, itemId: null } : s));
        });
        app.closeAll();
        app.toast('Artikel gelöscht.');
      },
    });
  };

  const toggleArchive = () => {
    commit((d) => { d.items = d.items.map((i) => (i.id === itemId ? { ...i, archived: !i.archived } : i)); });
    app.toast(existing.archived ? 'Artikel wieder aktiv.' : 'Artikel archiviert.');
    onClose();
  };

  return (
    <Dialog title={existing ? 'Artikel bearbeiten' : 'Neuer Artikel'} onClose={onClose} wide
      footer={<>
        {existing && usedBy === 0 && <button class="btn danger ghost" onClick={remove}><Icon name="trash" />Löschen</button>}
        {existing && usedBy > 0 && <button class="btn ghost" onClick={toggleArchive}>{existing.archived ? 'Reaktivieren' : 'Archivieren'}</button>}
        <span class="spacer" />
        <button class="btn ghost" onClick={onClose}>Abbrechen</button>
        <button class="btn primary" onClick={save}><Icon name="check" />Speichern</button>
      </>}>
      <div class="form two-col">
        <Field label="Name" error={errors.name} class="span2">
          <input type="text" value={f.name} data-autofocus="" maxLength={120} onInput={(e) => set({ name: e.currentTarget.value })} />
        </Field>
        <Field label="Kategorie" error={errors.cat}>
          <Select value={f.categoryId || ''} onChange={(v) => set({ categoryId: v })} placeholder="Ohne Kategorie"
            options={[...db.categories].sort(byName).map((c) => ({ value: c.id, label: c.name }))} />
          <input type="text" placeholder="… oder neue Kategorie eingeben" value={newCat} onInput={(e) => setNewCat(e.currentTarget.value)} />
        </Field>
        <Field label="Einheit" error={errors.unit}>
          <input type="text" list="units" value={f.unit} onInput={(e) => set({ unit: e.currentTarget.value })} />
          <datalist id="units">{DEFAULT_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        </Field>
        <Field label="Mindestbestand" hint="Ab dieser Menge erscheint der Artikel im Nachkaufbedarf. Leer = keiner." error={errors.minStock}>
          <input type="text" inputMode="decimal" value={f.minStock} onInput={(e) => set({ minStock: e.currentTarget.value })} />
        </Field>
        <Field label="Standard-Lagerplatz">
          <Select value={f.defaultLocationId || ''} onChange={(v) => set({ defaultLocationId: v })} placeholder="—"
            options={db.locations.map((l) => ({ value: l.id, label: locName(l) }))} />
        </Field>
        <label class="check span2">
          <input type="checkbox" checked={f.hasExpiry} onChange={(e) => set({ hasExpiry: e.currentTarget.checked })} />
          <span>MHD bei jedem Zugang verlangen</span>
        </label>
        <Field label="Barcodes" error={errors.code} class="span2">
          <div class="chips">
            {f.barcodes.map((c) => (
              <span key={c} class="chip on">{c}
                <button class="icon-btn tiny" aria-label="entfernen" onClick={() => set({ barcodes: f.barcodes.filter((x) => x !== c) })}><Icon name="x" size={14} /></button>
              </span>
            ))}
            {!f.barcodes.length && <span class="muted small">noch keiner</span>}
          </div>
          <div class="row">
            <input type="text" inputMode="numeric" placeholder="Barcode eintippen" value={newCode}
              onInput={(e) => setNewCode(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCode(newCode); } }} />
            <button type="button" class="btn ghost" onClick={() => addCode(newCode)} disabled={!newCode.trim()}>Hinzufügen</button>
            <button type="button" class="btn ghost" onClick={() => app.open('scanCapture', { onCode: addCode })}><Icon name="scan" />Scannen</button>
          </div>
        </Field>
        <Field label="Notiz" class="span2">
          <input type="text" value={f.note} maxLength={300} onInput={(e) => set({ note: e.currentTarget.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Artikel auswählen

export function PickItemDialog({ title = 'Artikel wählen', onPick, onClose }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const list = app.db.items.filter((i) => !i.archived && matchesSearch(i, q)).sort(byName).slice(0, 80);
  return (
    <Dialog title={title} onClose={onClose}>
      <div class="search">
        <Icon name="search" size={18} />
        <input type="search" data-autofocus="" placeholder="Artikel suchen …" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      </div>
      <ul class="pick-list">
        {list.map((i) => (
          <li key={i.id}><button onClick={() => { onClose(); onPick(i.id); }}>
            <span>{i.name}</span><span class="muted">{fmtQty(app.stock.totals.get(i.id) || 0)} {i.unit}</span>
          </button></li>
        ))}
        {!list.length && <li class="muted">Nichts gefunden.</li>}
      </ul>
    </Dialog>
  );
}
