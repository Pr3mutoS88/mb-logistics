// Kaufen: Einkaufsliste, Nachkaufbedarf, Teilen, abgehakte Einträge einbuchen
import { useMemo, useState } from 'preact/hooks';
import { Dialog, Empty, Field, Icon, QtyInput, Select, useApp } from './ui.jsx';
import {
  DEFAULT_UNITS, byName, fmtQty, fmtQtyInput, isValidIsoDate, locName, lowStock, makeBooking, makeShoppingEntry, norm, parseQty, shoppingEntryFor, shoppingText, validateBooking,
} from './domain.js';
import { commit } from './store.js';
import { shareText } from './platform.js';

export function ShoppingView() {
  const app = useApp();
  const { db, stock, itemsById, catsById } = app;
  const [text, setText] = useState('');
  const [qty, setQty] = useState('');
  const low = useMemo(() => lowStock(db, stock), [db, stock]);
  const entries = useMemo(() => [...db.shopping].sort((a, b) => (a.done - b.done) || byName(a, b)), [db.shopping]);
  const doneLinked = db.shopping.filter((s) => s.done && s.itemId && itemsById.has(s.itemId));
  const doneCount = db.shopping.filter((s) => s.done).length;
  const suggestions = useMemo(() => db.items.filter((i) => !i.archived).sort(byName), [db.items]);

  const add = (e) => {
    e && e.preventDefault();
    const name = text.trim();
    if (!name) return;
    const item = db.items.find((i) => norm(i.name) === norm(name));
    if (item && shoppingEntryFor(db, item.id)) { app.toast(`„${item.name}“ steht schon auf der Liste.`, { kind: 'warn' }); return; }
    const n = qty.trim() ? parseQty(qty) : null;
    if (n !== null && !(n > 0)) { app.toast('Bitte eine Menge größer 0 eingeben, z. B. 2 oder 0,5.', { kind: 'warn' }); return; }
    commit((d) => { d.shopping.push(makeShoppingEntry({ itemId: item ? item.id : null, name: item ? item.name : name, qty: n, unit: item ? item.unit : '' })); });
    setText(''); setQty('');
  };

  const toggle = (id) => commit((d) => { d.shopping = d.shopping.map((s) => (s.id === id ? { ...s, done: !s.done } : s)); });
  const remove = (id) => commit((d) => { d.shopping = d.shopping.filter((s) => s.id !== id); });
  const takeOver = (rows) => {
    commit((d) => {
      for (const r of rows) {
        if (d.shopping.some((s) => s.itemId === r.item.id)) continue;
        d.shopping.push(makeShoppingEntry({ itemId: r.item.id, name: r.item.name, qty: r.need, unit: r.item.unit }));
      }
    });
    app.toast(rows.length === 1 ? `„${rows[0].item.name}“ übernommen.` : 'Nachkaufbedarf übernommen.');
  };
  const removeDone = () => app.open('confirm', {
    title: 'Abgehakte entfernen?', text: `${doneCount} abgehakte Einträge werden von der Liste entfernt (ohne Buchung).`, confirmLabel: 'Entfernen',
    onConfirm: () => commit((d) => { d.shopping = d.shopping.filter((s) => !s.done); }),
  });
  const notListed = low.filter((r) => !shoppingEntryFor(db, r.item.id));

  return (
    <section class="view">
      <div class="view-head">
        <h1>Kaufen</h1>
        <button class="btn primary" onClick={() => app.open('share', {})} disabled={!db.shopping.length}><Icon name="share" />Liste teilen</button>
      </div>
      <div class="split">
        <div class="panel">
          <h2>Einkaufsliste <span class="muted small">{db.shopping.length - doneCount} offen</span></h2>
          <form class="row add-row" onSubmit={add}>
            <input type="text" list="shop-items" placeholder="Artikel oder freier Text …" value={text} onInput={(e) => setText(e.currentTarget.value)} />
            <input type="text" inputMode="decimal" class="narrow" placeholder="Menge" value={qty} onInput={(e) => setQty(e.currentTarget.value)} />
            <button class="btn primary" type="submit" disabled={!text.trim()}><Icon name="plus" /></button>
            <datalist id="shop-items">{suggestions.map((i) => <option key={i.id} value={i.name} />)}</datalist>
          </form>
          {entries.length === 0 ? <Empty icon="cart">Die Einkaufsliste ist leer.</Empty> : (
            <ul class="shop-list">
              {entries.map((s) => {
                const item = s.itemId ? itemsById.get(s.itemId) : null;
                return (
                  <li key={s.id} class={s.done ? 'done' : ''}>
                    <button class={`checkbox ${s.done ? 'on' : ''}`} onClick={() => toggle(s.id)} aria-label={s.done ? 'nicht erledigt' : 'erledigt'}>
                      {s.done && <Icon name="check" size={18} />}
                    </button>
                    <button class="shop-text" onClick={() => app.open('shopEdit', { entryId: s.id })}>
                      <span class="shop-name">{s.name}</span>
                      <span class="muted small">
                        {s.qty != null ? `${fmtQty(s.qty)} ${s.unit || ''}` : ''}
                        {item && item.categoryId ? `${s.qty != null ? ' · ' : ''}${catsById.get(item.categoryId)?.name || ''}` : ''}
                        {s.note ? ` · ${s.note}` : ''}
                        {!item ? `${s.qty != null ? ' · ' : ''}freier Eintrag` : ''}
                      </span>
                    </button>
                    <button class="icon-btn" onClick={() => remove(s.id)} aria-label="entfernen"><Icon name="trash" size={18} /></button>
                  </li>
                );
              })}
            </ul>
          )}
          <div class="action-row">
            <button class="btn" disabled={!doneLinked.length} onClick={() => app.open('receive', {})}><Icon name="in" />Abgehakte einbuchen ({doneLinked.length})</button>
            <button class="btn ghost" disabled={!doneCount} onClick={removeDone}>Abgehakte entfernen</button>
          </div>
        </div>

        <div class="panel">
          <h2>Nachkaufbedarf <span class="muted small">Mindestbestand erreicht</span></h2>
          {low.length === 0 ? <Empty icon="check">Alles über Mindestbestand.</Empty> : (
            <>
              <ul class="low-list">
                {low.map((r) => {
                  const listed = !!shoppingEntryFor(db, r.item.id);
                  return (
                    <li key={r.item.id}>
                      <button class="link" onClick={() => app.open('item', { itemId: r.item.id })}>{r.item.name}</button>
                      <span class="muted small">{fmtQty(r.total)} / {fmtQty(r.item.minStock)} {r.item.unit}</span>
                      {listed
                        ? <span class="badge ok"><Icon name="check" size={14} />auf Liste</span>
                        : <button class="btn small" onClick={() => takeOver([r])}><Icon name="plus" size={16} />{fmtQty(r.need)}</button>}
                    </li>
                  );
                })}
              </ul>
              {notListed.length > 1 && <button class="btn ghost" onClick={() => takeOver(notListed)}>Alle {notListed.length} übernehmen</button>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Teilen

export function ShareDialog({ onClose }) {
  const app = useApp();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [grouped, setGrouped] = useState(true);
  const text = shoppingText(app.db, { onlyOpen, grouped });
  const share = async () => {
    const r = await shareText('Einkaufsliste', text);
    if (r === 'copied') app.toast('Liste in die Zwischenablage kopiert.');
    onClose();
  };
  return (
    <Dialog title="Einkaufsliste teilen" onClose={onClose}
      footer={<>
        <button class="btn ghost" onClick={onClose}>Abbrechen</button>
        <button class="btn primary" onClick={share}><Icon name="share" />Teilen …</button>
      </>}>
      <p class="muted small">Im nächsten Schritt öffnet sich das Android-Teilen-Menü. Für andere Android-Geräte in der Nähe „Quick Share“ wählen (läuft direkt über WLAN/Bluetooth, ohne Internet) – oder z. B. Notizen bzw. einen Messenger.</p>
      <div class="row">
        <label class="check"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.currentTarget.checked)} /><span>nur offene Einträge</span></label>
        <label class="check"><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.currentTarget.checked)} /><span>nach Kategorie sortiert</span></label>
      </div>
      <pre class="share-preview">{text}</pre>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Eintrag bearbeiten

export function ShopEditDialog({ entryId, onClose }) {
  const app = useApp();
  const entry = app.db.shopping.find((s) => s.id === entryId);
  const [name, setName] = useState(entry ? entry.name : '');
  const [qty, setQty] = useState(entry && entry.qty != null ? fmtQtyInput(entry.qty) : '');
  const [unit, setUnit] = useState(entry ? entry.unit : '');
  const [note, setNote] = useState(entry ? entry.note : '');
  const [itemId, setItemId] = useState(entry ? entry.itemId || '' : '');
  const [error, setError] = useState('');
  if (!entry) return null;
  const save = () => {
    const n = qty.trim() ? parseQty(qty) : null;
    if (n != null && (!Number.isFinite(n) || n < 0)) { setError('Ungültige Menge.'); return; }
    if (!name.trim()) { setError('Bitte einen Text eingeben.'); return; }
    const item = itemId ? app.itemsById.get(itemId) : null;
    commit((d) => {
      d.shopping = d.shopping.map((s) => (s.id === entryId
        ? { ...s, name: name.trim(), qty: n, unit: unit.trim() || (item ? item.unit : ''), note: note.trim(), itemId: itemId || null }
        : s));
    });
    onClose();
  };
  return (
    <Dialog title="Eintrag bearbeiten" onClose={onClose}
      footer={<><button class="btn ghost" onClick={onClose}>Abbrechen</button><button class="btn primary" onClick={save}>Speichern</button></>}>
      <div class="form">
        <Field label="Text"><input type="text" value={name} onInput={(e) => setName(e.currentTarget.value)} /></Field>
        <div class="row">
          <Field label="Menge"><input type="text" inputMode="decimal" value={qty} onInput={(e) => setQty(e.currentTarget.value)} /></Field>
          <Field label="Einheit"><input type="text" list="units-shop" value={unit} onInput={(e) => setUnit(e.currentTarget.value)} />
            <datalist id="units-shop">{DEFAULT_UNITS.map((u) => <option key={u} value={u} />)}</datalist></Field>
        </div>
        <Field label="Notiz"><input type="text" value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
        <Field label="Verknüpfter Artikel" hint="Nur verknüpfte Einträge können nach dem Einkauf eingebucht werden.">
          <Select value={itemId} onChange={(v) => { setItemId(v); const it = app.itemsById.get(v); if (it) { setUnit(it.unit); if (!name.trim()) setName(it.name); } }}
            placeholder="— kein Artikel —" options={app.db.items.filter((i) => !i.archived).sort(byName).map((i) => ({ value: i.id, label: i.name }))} />
        </Field>
        {error && <div class="notice error">{error}</div>}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Abgehakte einbuchen (Wareneingang)

export function ReceiveDialog({ onClose }) {
  const app = useApp();
  const { db, stock, itemsById } = app;
  const entries = db.shopping.filter((s) => s.done && s.itemId && itemsById.has(s.itemId));
  const [rows, setRows] = useState(() => entries.map((s) => {
    const item = itemsById.get(s.itemId);
    return { entryId: s.id, itemId: s.itemId, use: true, qty: fmtQtyInput(s.qty != null && s.qty > 0 ? s.qty : 1), locationId: item.defaultLocationId || db.locations[0]?.id || '', expiry: '' };
  }));
  const [errors, setErrors] = useState({});
  const set = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const locOptions = db.locations.map((l) => ({ value: l.id, label: locName(l) }));

  const submit = () => {
    const e = {};
    const bookings = [];
    for (const r of rows) {
      if (!r.use) continue;
      if (r.expiry && !isValidIsoDate(r.expiry)) { e[r.entryId] = 'Ungültiges MHD.'; continue; }
      const b = makeBooking({ type: 'in', itemId: r.itemId, locationId: r.locationId, qty: parseQty(r.qty), expiry: r.expiry || null, note: 'Einkauf' });
      const err = validateBooking(db, b, stock);
      if (err) e[r.entryId] = err; else bookings.push({ b, entryId: r.entryId });
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    if (!bookings.length) { onClose(); return; }
    commit((d) => {
      for (const x of bookings) d.bookings.push(x.b);
      const ids = new Set(bookings.map((x) => x.entryId));
      d.shopping = d.shopping.filter((s) => !ids.has(s.id));
    });
    app.toast(`${bookings.length} ${bookings.length === 1 ? 'Artikel' : 'Artikel'} eingebucht.`);
    onClose();
  };

  return (
    <Dialog title="Einkauf einbuchen" onClose={onClose} wide
      footer={<><button class="btn ghost" onClick={onClose}>Abbrechen</button><button class="btn primary" onClick={submit}><Icon name="check" />Einbuchen</button></>}>
      <p class="muted small">Abgehakte Einträge mit verknüpftem Artikel. Nach dem Einbuchen verschwinden sie von der Liste.</p>
      <div class="receive-list">
        {rows.map((r, i) => {
          const item = itemsById.get(r.itemId);
          return (
            <div class={`receive-row ${r.use ? '' : 'off'}`} key={r.entryId}>
              <label class="check"><input type="checkbox" checked={r.use} onChange={(ev) => set(i, { use: ev.currentTarget.checked })} /><span class="shop-name">{item.name}</span></label>
              <QtyInput value={r.qty} onInput={(v) => set(i, { qty: v })} unit={item.unit} />
              <Select value={r.locationId} onChange={(v) => set(i, { locationId: v })} options={locOptions} />
              <label class="mhd">
                <span class="small muted">{item.hasExpiry ? 'MHD (Pflicht)' : 'MHD'}</span>
                <input type="date" value={r.expiry} onInput={(ev) => set(i, { expiry: ev.currentTarget.value })} />
              </label>
              {errors[r.entryId] && <div class="notice error span-all">{errors[r.entryId]}</div>}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
