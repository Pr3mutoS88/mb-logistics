// Gemeinsame Bausteine der Oberfläche.
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { parseQty, fmtQty } from './domain.js';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// ------------------------------------------------------------------ Symbole (eigene, schlichte Linien)

const PATHS = {
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  box: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  scan: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M7 9v6M10 9v6M13 9v6M17 9v6',
  cart: 'M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 100-2 1 1 0 000 2zM17 20a1 1 0 100-2 1 1 0 000 2z',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.4M3 4v4h4M12 7v5l3 2',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 110-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  share: 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  filter: 'M4 6h16M7 12h10M10 18h4',
  torch: 'M9 2h6v5l-2 3v12h-2V10L9 7V2z',
  in: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  out: 'M12 20V8M6 14l6-6 6 6M4 4h16',
  move: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  count: 'M9 5h10M9 12h10M9 19h10M4 5h1M4 12h1M4 19h1',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6A2 2 0 0022 18L13.7 3.9a2 2 0 00-3.4 0z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  save: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  open: 'M12 15V3M7 8l5-5 5 5M4 21h16',
  book: 'M4 4h6a2 2 0 012 2v14a2 2 0 00-2-2H4zM20 4h-6a2 2 0 00-2 2v14a2 2 0 012-2h6z',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
};

export function Icon({ name, size = 22, class: cls = '' }) {
  return (
    <svg class={`icon ${cls}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name] || ''} />
    </svg>
  );
}

// ------------------------------------------------------------------ Dialog

export function Dialog({ title, onClose, children, footer, wide = false, class: cls = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current && ref.current.querySelector('[data-autofocus]');
    // Nicht umspringen, wenn inzwischen schon ein anderes Feld angetippt wurde
    if (el) setTimeout(() => { if (!ref.current?.contains(document.activeElement)) el.focus(); }, 60);
  }, []);
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`dialog ${wide ? 'wide' : ''} ${cls}`} ref={ref} role="dialog" aria-label={title}>
        <header class="dialog-head">
          <h2>{title}</h2>
          <button class="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="x" /></button>
        </header>
        <div class="dialog-body">{children}</div>
        {footer && <footer class="dialog-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirmLabel = 'OK', danger = false, onConfirm, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}
      footer={<>
        <button class="btn ghost" onClick={onClose}>Abbrechen</button>
        <button class={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</button>
      </>}>
      <p class="pre">{text}</p>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Eingaben

export function Field({ label, hint, error, children, class: cls = '' }) {
  return (
    <label class={`field ${error ? 'has-error' : ''} ${cls}`}>
      <span class="field-label">{label}</span>
      {children}
      {error ? <span class="field-error">{error}</span> : hint ? <span class="field-hint">{hint}</span> : null}
    </label>
  );
}

/** Mengeneingabe mit −/+; Wert als Text, damit "1," beim Tippen erhalten bleibt */
export function QtyInput({ value, onInput, unit, autofocus = false, min = 0 }) {
  const step = (d) => {
    const n = parseQty(value);
    const next = Math.max(min, (Number.isFinite(n) ? n : 0) + d);
    onInput(fmtQty(next).replace(/\./g, ''));
  };
  return (
    <div class="qty">
      <button type="button" class="icon-btn big" onClick={() => step(-1)} aria-label="weniger"><Icon name="minus" /></button>
      <input type="text" inputMode="decimal" value={value} data-autofocus={autofocus ? '' : undefined}
        onInput={(e) => onInput(e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" class="icon-btn big" onClick={() => step(1)} aria-label="mehr"><Icon name="plus" /></button>
      {unit && <span class="qty-unit">{unit}</span>}
    </div>
  );
}

export function Select({ value, onChange, options, placeholder }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)}>
      {placeholder != null && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div class="segmented" role="tablist">
      {options.map((o) => (
        <button type="button" key={o.value} role="tab" aria-selected={value === o.value}
          class={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={18} />}{o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon = 'box', children }) {
  return <div class="empty"><Icon name={icon} size={36} /><div>{children}</div></div>;
}

// ------------------------------------------------------------------ Hinweise unten (Toast)

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());
  const remove = (id) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  };
  const show = (text, { kind = 'ok', action = null, ms = 4500 } = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-1), { id, text, kind, action }]);
    timers.current.set(id, setTimeout(() => remove(id), action ? Math.max(ms, 8000) : ms));
  };
  const view = (
    <div class="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          <span>{t.text}</span>
          {t.action && <button class="btn small ghost" onClick={() => { remove(t.id); t.action.run(); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
  return [show, view];
}
