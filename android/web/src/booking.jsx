// Buchungsdialog: Zugang, Entnahme, Umlagerung, Inventur
import { useMemo, useState } from 'preact/hooks';
import { Dialog, Field, Icon, QtyInput, Segmented, Select, useApp } from './ui.jsx';
import {
  BOOKING_TYPES, available, fmtDate, fmtQty, fmtQtyInput, locName, makeAdjust, makeBooking, makeStorno, parseQty, positionsOf, validateBooking, computeStock,
} from './domain.js';
import { commit, getDb } from './store.js';

const TYPE_OPTIONS = [
  { value: 'in', label: 'Zugang', icon: 'in' },
  { value: 'out', label: 'Entnahme', icon: 'out' },
  { value: 'move', label: 'Umlagern', icon: 'move' },
  { value: 'adjust', label: 'Inventur', icon: 'count' },
];

const posValue = (p) => `${p.locationId}|${p.expiry || ''}`;

/** Bucht und zeigt einen Hinweis mit „Rückgängig“. Wird auch vom Scanner (Schnellentnahme) benutzt. */
export function bookAndNotify(app, booking) {
  commit((d) => { d.bookings.push(booking); });
  const item = app.itemsById.get(booking.itemId);
  const what = booking.type === 'adjust'
    ? `Inventur: ${item.name} → ${fmtQty(booking.counted)} ${item.unit}`
    : `${BOOKING_TYPES[booking.type]}: ${fmtQty(booking.qty)} ${item.unit} ${item.name}`;
  app.toast(what, {
    action: {
      label: 'Rückgängig',
      run: () => {
        const db = getDb();
        const without = computeStock(db, { skipId: booking.id });
        const negative = [...without.positions.values()].some((p) => p.qty < -0.0005);
        if (negative) { app.toast('Rückgängig nicht mehr möglich – bitte im Verlauf stornieren.', { kind: 'warn' }); return; }
        const now = db.bookings.find((b) => b.id === booking.id);
        if (!now || computeStock(db).cancelled.has(booking.id)) return;
        // Schon beim Heimserver: Dort wird nichts gelöscht, ein Storno hebt die Buchung für alle Geräte auf.
        if (now.synced) commit((d) => { d.bookings.push(makeStorno(now)); });
        else commit((d) => { d.bookings = d.bookings.filter((b) => b.id !== booking.id); });
        app.toast('Buchung zurückgenommen.');
      },
    },
  });
}

export function BookingDialog({ itemId, type: initialType = 'in', locationId: initLoc, expiry: initExpiry, qty: initQty, onClose }) {
  const app = useApp();
  const { db, stock, itemsById, locsById } = app;
  const item = itemsById.get(itemId);
  const positions = useMemo(() => positionsOf(stock, itemId), [stock, itemId]);
  const [type, setType] = useState(initialType);
  const [qty, setQty] = useState(initQty != null ? fmtQtyInput(initQty) : (initialType === 'adjust' ? '' : '1'));
  const [locationId, setLocationId] = useState(initLoc || item?.defaultLocationId || lastLocation(db, itemId) || (db.locations[0] && db.locations[0].id) || '');
  const [expiry, setExpiry] = useState(initExpiry || '');
  const wanted = positions.find((p) => !initLoc || (p.locationId === initLoc && (p.expiry || '') === (initExpiry || '')));
  const firstPos = wanted || positions[0];
  const [pos, setPos] = useState(firstPos ? posValue(firstPos) : '');
  const [toLocationId, setToLocationId] = useState('');
  const [adjustNew, setAdjustNew] = useState(positions.length === 0 || (initLoc && !wanted));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  if (!item) return null;
  const locOptions = db.locations.map((l) => ({ value: l.id, label: locName(l) }));
  const [posLoc, posExp] = pos ? pos.split('|') : ['', ''];
  const posAvail = pos ? available(stock, itemId, posLoc, posExp || null) : 0;

  const switchType = (t) => {
    setType(t);
    setError('');
    if (t === 'adjust') {
      setAdjustNew(positions.length === 0);
      setQty(pos ? fmtQtyInput(posAvail) : '');
    } else if (qty === '') setQty('1');
  };

  const submit = () => {
    const n = parseQty(qty);
    let b;
    if (type === 'in') {
      b = makeBooking({ type, itemId, locationId, qty: n, expiry: expiry || null, note });
    } else if (type === 'out' || type === 'move') {
      if (!pos) { setError('Kein Bestand vorhanden, der entnommen werden kann.'); return; }
      b = makeBooking({ type, itemId, locationId: posLoc, expiry: posExp || null, qty: n, toLocationId, note });
    } else {
      const loc = adjustNew ? locationId : posLoc;
      const exp = adjustNew ? (expiry || null) : (posExp || null);
      if (!Number.isFinite(n)) { setError('Bitte die gezählte Menge eingeben (0 oder mehr).'); return; }
      b = makeAdjust(db, { itemId, locationId: loc, expiry: exp, counted: n, note }, stock);
    }
    const err = validateBooking(db, b, stock);
    if (err) { setError(err); return; }
    bookAndNotify(app, b);
    onClose();
  };

  const posPicker = () => (
    positions.length === 0
      ? <div class="notice warn">Kein Bestand vorhanden.</div>
      : (
        <div class="pos-list" role="radiogroup">
          {positions.map((p) => {
            const v = posValue(p);
            return (
              <button type="button" key={v} class={`pos ${pos === v ? 'on' : ''}`} role="radio" aria-checked={pos === v}
                onClick={() => { setPos(v); if (type === 'adjust') setQty(fmtQtyInput(p.qty)); }}>
                <span class="pos-loc">{locName(locsById.get(p.locationId))}</span>
                <span class="pos-exp">{p.expiry ? `MHD ${fmtDate(p.expiry)}` : 'ohne MHD'}</span>
                <span class="pos-qty">{fmtQty(p.qty)} {item.unit}</span>
              </button>
            );
          })}
        </div>
      )
  );

  return (
    <Dialog title={item.name} onClose={onClose}
      footer={<>
        <button class="btn ghost" onClick={onClose}>Abbrechen</button>
        <button class="btn primary" onClick={submit}><Icon name="check" />Buchen</button>
      </>}>
      <Segmented value={type} onChange={switchType} options={TYPE_OPTIONS} />
      <div class="form">
        {type === 'in' && <>
          <Field label="Menge"><QtyInput value={qty} onInput={setQty} unit={item.unit} autofocus /></Field>
          <Field label="Lagerplatz"><Select value={locationId} onChange={setLocationId} options={locOptions} /></Field>
          <Field label={item.hasExpiry ? 'MHD (Pflicht)' : 'MHD'} hint={item.hasExpiry ? null : 'Leer lassen, wenn es kein MHD gibt.'}>
            <div class="row">
              <input type="date" value={expiry} onInput={(e) => setExpiry(e.currentTarget.value)} />
              {expiry && <button type="button" class="btn small ghost" onClick={() => setExpiry('')}>leeren</button>}
            </div>
          </Field>
        </>}

        {(type === 'out' || type === 'move') && <>
          <Field label="Von">{posPicker()}</Field>
          <Field label="Menge" hint={pos ? `verfügbar: ${fmtQty(posAvail)} ${item.unit}` : null}>
            <div class="row">
              <QtyInput value={qty} onInput={setQty} unit={item.unit} autofocus />
              {pos && <button type="button" class="btn small ghost" onClick={() => setQty(fmtQtyInput(posAvail))}>alles</button>}
            </div>
          </Field>
          {type === 'move' && (
            <Field label="Nach">
              <Select value={toLocationId} onChange={setToLocationId} placeholder="Ziel-Lagerplatz wählen …"
                options={locOptions.filter((o) => o.value !== posLoc)} />
            </Field>
          )}
        </>}

        {type === 'adjust' && <>
          {positions.length > 0 && (
            <Segmented value={adjustNew ? 'new' : 'pos'} onChange={(v) => setAdjustNew(v === 'new')}
              options={[{ value: 'pos', label: 'Vorhandene Position' }, { value: 'new', label: 'Neue Position / Charge' }]} />
          )}
          {!adjustNew && <Field label="Position">{posPicker()}</Field>}
          {adjustNew && <>
            <Field label="Lagerplatz"><Select value={locationId} onChange={setLocationId} options={locOptions} /></Field>
            <Field label="MHD" hint="Leer lassen, wenn es kein MHD gibt.">
              <input type="date" value={expiry} onInput={(e) => setExpiry(e.currentTarget.value)} />
            </Field>
          </>}
          <Field label="Gezählte Menge" hint={!adjustNew && pos ? `bisher: ${fmtQty(posAvail)} ${item.unit}` : null}>
            <QtyInput value={qty} onInput={setQty} unit={item.unit} autofocus />
          </Field>
        </>}

        <Field label="Notiz (optional)">
          <input type="text" value={note} onInput={(e) => setNote(e.currentTarget.value)} maxLength={200} />
        </Field>
        {error && <div class="notice error"><Icon name="alert" />{error}</div>}
      </div>
    </Dialog>
  );
}

function lastLocation(db, itemId) {
  for (let i = db.bookings.length - 1; i >= 0; i--) {
    const b = db.bookings[i];
    if (b.itemId === itemId && b.type === 'in') return b.locationId;
  }
  return null;
}
