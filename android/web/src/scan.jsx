// Scannen: Artikel per Barcode finden und schnell buchen
import { isConnectCode } from './hauptgeraet.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Dialog, Icon, useApp } from './ui.jsx';
import { startScanner } from './scanner.js';
import { keepScreenOn, vibrate } from './platform.js';
import { findByBarcode, fmtDate, fmtQty, locName, makeBooking, positionsOf } from './domain.js';
import { commit } from './store.js';
import { bookAndNotify } from './booking.jsx';

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = beep.ctx || (beep.ctx = new Ctx());
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 1320;
    g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.09);
  } catch { /* kein Ton */ }
}

/** Kamerabild mit Zielrahmen. `active` = Kamera läuft. */
export function ScannerBox({ active, onCode }) {
  const video = useRef(null);
  const ctrl = useRef(null);
  const cb = useRef(onCode);
  cb.current = onCode;
  const [state, setState] = useState({ status: 'idle', msg: '' });
  const [torch, setTorch] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);

  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!active || !visible) return undefined;
    let cancelled = false;
    setState({ status: 'starting', msg: 'Kamera wird gestartet …' });
    keepScreenOn(true);
    startScanner(video.current, (code) => {
      vibrate(40);
      beep();
      cb.current(code);
    }, (engine) => {
      if (!cancelled) setState({ status: 'running', msg: `Barcode in den Rahmen halten · ${engine}` });
    }).then((c) => {
      if (cancelled) { c.stop(); return; }
      ctrl.current = c;
      setState({ status: 'running', msg: `Barcode in den Rahmen halten · ${c.engine}` });
    }).catch((e) => {
      if (cancelled) return;
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      setState({
        status: 'error',
        msg: denied
          ? 'Kein Zugriff auf die Kamera. Bitte in den Android-Einstellungen der App „MB Logistics“ die Kamera erlauben – oder den Barcode unten eintippen.'
          : `Kamera nicht verfügbar (${e && e.message ? e.message : e}). Barcode unten eintippen.`,
      });
    });
    return () => {
      cancelled = true;
      keepScreenOn(false);
      setTorch(false);
      if (ctrl.current) { ctrl.current.stop(); ctrl.current = null; }
    };
  }, [active, visible]);

  const toggleTorch = async () => {
    if (!ctrl.current || !ctrl.current.setTorch) return;
    try { await ctrl.current.setTorch(!torch); setTorch(!torch); } catch { /* egal */ }
  };

  return (
    <div class="scanner">
      <video ref={video} muted playsInline />
      <div class="scan-frame" />
      <div class={`scan-status ${state.status}`}>{state.msg}</div>
      {ctrl.current && ctrl.current.setTorch && (
        <button class={`icon-btn torch ${torch ? 'on' : ''}`} onClick={toggleTorch} aria-label="Licht"><Icon name="torch" /></button>
      )}
    </div>
  );
}

function ManualCode({ onCode }) {
  const [code, setCode] = useState('');
  const submit = (e) => { e.preventDefault(); if (code.trim()) { onCode(code.trim()); setCode(''); } };
  return (
    <form class="row manual" onSubmit={submit}>
      <input type="text" inputMode="numeric" placeholder="Barcode eintippen" value={code} onInput={(e) => setCode(e.currentTarget.value)} />
      <button class="btn ghost" type="submit" disabled={!code.trim()}>Suchen</button>
    </form>
  );
}

export function ScanView() {
  const app = useApp();
  const { db, stock, locsById, dialogOpen } = app;
  const [result, setResult] = useState(null); // { code, itemId|null, at }

  const handle = (code) => {
    if (isConnectCode(code)) { app.go('admin'); app.toast('Das ist der Code eines Hauptgeräts. Hier unter „Gemeinsames Lager“ auf „QR-Code scannen“ tippen.', { ms: 9000 }); return; }
    const item = findByBarcode(app.getDb(), code);
    const itemId = item ? item.id : null;
    // Gleiches Ergebnis stehen lassen, sonst würden die Knöpfe unter dem Finger neu aufgebaut
    setResult((r) => (r && r.code === code && r.itemId === itemId ? r : { code, itemId, at: Date.now() }));
  };

  const item = result && result.itemId ? app.itemsById.get(result.itemId) : null;
  const positions = item ? positionsOf(stock, item.id) : [];
  const total = item ? stock.totals.get(item.id) || 0 : 0;

  const quickOut = () => {
    const p = positions[0];
    if (!p) return;
    bookAndNotify(app, makeBooking({ type: 'out', itemId: item.id, locationId: p.locationId, expiry: p.expiry, qty: Math.min(1, p.qty) }));
  };

  const assignTo = () => {
    const code = result.code;
    app.open('pickItem', {
      title: `Barcode ${code} zuordnen`,
      onPick: (id) => {
        commit((d) => { d.items = d.items.map((i) => (i.id === id ? { ...i, barcodes: [...i.barcodes, code] } : i)); });
        app.toast('Barcode gespeichert – wird ab jetzt erkannt.');
        setResult({ code, itemId: id, at: Date.now() });
      },
    });
  };

  return (
    <section class="view scan-view">
      <div class="view-head"><h1>Scannen</h1></div>
      <div class="scan-layout">
        <div>
          <ScannerBox active={!dialogOpen} onCode={handle} />
          <ManualCode onCode={handle} />
        </div>
        <div class="scan-result">
          {!result && <div class="empty"><Icon name="scan" size={36} /><div>Barcode scannen – der Artikel erscheint hier mit den wichtigsten Buchungen.</div></div>}
          {result && item && (
            <div class="card" key={result.at}>
              <div class="muted small">Barcode {result.code}</div>
              <h2>{item.name}</h2>
              <div class="big-number">{fmtQty(total)} <small>{item.unit}</small></div>
              {positions.slice(0, 4).map((p) => (
                <div class="muted small" key={`${p.locationId}|${p.expiry}`}>
                  {locName(locsById.get(p.locationId))}: {fmtQty(p.qty)} {item.unit}{p.expiry ? ` · MHD ${fmtDate(p.expiry)}` : ''}
                </div>
              ))}
              <div class="action-grid">
                <button class="btn primary big" disabled={!positions.length} onClick={quickOut}>
                  <Icon name="out" />1 entnehmen
                  {positions[0] && <small>{locName(locsById.get(positions[0].locationId))}{positions[0].expiry ? ` · ${fmtDate(positions[0].expiry)}` : ''}</small>}
                </button>
                <button class="btn big" onClick={() => app.open('booking', { itemId: item.id, type: 'in' })}><Icon name="in" />Zugang …</button>
                <button class="btn big" disabled={!positions.length} onClick={() => app.open('booking', { itemId: item.id, type: 'out', locationId: positions[0]?.locationId, expiry: positions[0]?.expiry })}><Icon name="out" />Entnahme …</button>
                <button class="btn big ghost" onClick={() => app.open('item', { itemId: item.id })}><Icon name="list" />Details</button>
              </div>
            </div>
          )}
          {result && !item && (
            <div class="card" key={result.at}>
              <div class="notice warn"><Icon name="alert" />Unbekannter Barcode {result.code}</div>
              <p>Dieser Barcode ist noch keinem Artikel zugeordnet.</p>
              <div class="action-grid">
                <button class="btn primary big" onClick={() => app.open('itemForm', {
                  barcode: result.code,
                  onSaved: (id) => setResult({ code: result.code, itemId: id, at: Date.now() }),
                })}><Icon name="plus" />Neuer Artikel</button>
                <button class="btn big" disabled={!db.items.length} onClick={assignTo}><Icon name="edit" />Vorhandenem Artikel zuordnen</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Dialog, der nur einen Barcode einliest (z. B. beim Artikel anlegen) */
export function ScanCaptureDialog({ onCode, onClose, title = 'Barcode scannen', manual = true }) {
  const done = (code) => { onClose(); onCode(code); };
  return (
    <Dialog title={title} onClose={onClose}>
      <ScannerBox active onCode={done} />
      {manual && <ManualCode onCode={done} />}
    </Dialog>
  );
}
