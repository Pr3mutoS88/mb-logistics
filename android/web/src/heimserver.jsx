// Gemeinsames Lager: Heimserver am PC oder Android-Gerät als Hauptgerät. Verbinden, abgleichen, trennen.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import { Field, Icon, useApp } from './ui.jsx';
import { fmtDateTime, summary } from './domain.js';
import { connectCode } from './hauptgeraet.js';
import { canBeMain } from './platform.js';
import {
  becomeMain, checkServer, clearConflicts, connect, disconnect, fetchCertificate, getSync, isMain, mainStatus, peer, pendingCount,
  previewMerge, readCode, renewAccess, run, setBackground,
} from './sync.js';

const zeit = (iso) => (iso ? fmtDateTime(iso) : 'noch nie');

const countOf = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Eine Zeile für die Übersicht, nur wenn das Lager geteilt ist. */
export function SyncLine() {
  const { db, go } = useApp();
  const { config, last, running, conflicts } = getSync();
  const pending = useMemo(() => (config ? pendingCount(db) : 0), [db, !!config]);
  if (!config) return null;
  const ok = last && last.ok;
  if (isMain() && ok && !conflicts.length) {
    const { devices } = mainStatus();
    return (
      <button class="sync-line" onClick={() => go('admin')}>
        <Icon name="check" size={18} />
        <span>Hauptgerät, {devices.length ? `zuletzt abgeglichen mit ${devices[0].name}: ${zeit(devices[0].lastSync)}` : 'noch kein anderes Gerät verbunden'}</span>
      </button>
    );
  }
  return (
    <button class={`sync-line ${ok || running ? '' : 'warn'}`} onClick={() => go('admin')}>
      <Icon name={ok || running ? 'check' : 'alert'} size={18} />
      <span>
        {running ? 'Abgleich läuft …' : ok ? `Mit ${peer().dem} abgeglichen: ${zeit(last.at)}` : `${config.art ? 'Hauptgerät' : 'Heimserver'} nicht abgeglichen, zuletzt ${zeit(last && last.okAt)}`}
        {pending > 0 && ` · ${pending} ${pending === 1 ? 'Änderung' : 'Änderungen'} offen`}
        {conflicts.length > 0 && ` · ${conflicts.length} nicht übernommen`}
      </span>
    </button>
  );
}

function Conflicts() {
  const { conflicts } = getSync();
  if (!conflicts.length) return null;
  return (
    <div class="conflicts">
      <h3>Nicht übernommene Änderungen</h3>
      <ul class="plain">
        {conflicts.map((c) => <li key={c.key}><strong>{c.what}</strong> <span class="muted small">{fmtDateTime(c.at)}</span><br />{c.reason}</li>)}
      </ul>
      <button class="btn small ghost" onClick={clearConflicts}>Gelesen, Liste leeren</button>
    </div>
  );
}

function Problem() {
  const { last } = getSync();
  return last && !last.ok ? <div class="notice warn" role="status"><Icon name="alert" /><div>{last.text}</div></div> : null;
}

// ------------------------------------------------------------------ Dieses Gerät ist das Hauptgerät

function QrCode({ text }) {
  const { path, size } = useMemo(() => {
    const bits = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, new Map([[EncodeHintType.ERROR_CORRECTION, 'M']]));
    let d = '';
    for (let y = 0; y < bits.getHeight(); y++) for (let x = 0; x < bits.getWidth(); x++) if (bits.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return { path: d, size: bits.getWidth() };
  }, [text]);
  return <svg class="qr" viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" role="img" aria-label="QR-Code zum Verbinden"><path d={path} /></svg>;
}

function Main() {
  const app = useApp();
  const { config } = getSync();
  const [show, setShow] = useState(() => !mainStatus().devices.length);
  const [, tick] = useState(0);
  // Die WLAN-Adresse kann sich ändern, während die Seite offen ist
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 4000); return () => clearInterval(t); }, []);
  const s = mainStatus();
  const ready = s.host && s.port;
  return (
    <>
      <p>Dieses Gerät ist das <strong>Hauptgerät</strong>. Die anderen gleichen ihr Lager mit ihm ab, im selben WLAN und ohne Internet.</p>
      {!s.port && <div class="notice error" role="status"><Icon name="alert" /><div>{s.problem || 'Das Hauptgerät läuft nicht. Bitte die App neu starten.'}</div></div>}
      {s.port && !s.host && <div class="notice warn" role="status"><Icon name="alert" /><div>Kein WLAN. Die anderen Geräte können sich gerade nicht abgleichen.</div></div>}
      <Problem />
      {s.devices.length > 0 && (
        <ul class="name-list">
          {s.devices.map((d) => <li key={d.id}><span class="grow">{d.name}</span><span class="muted small">{zeit(d.lastSync)}</span></li>)}
        </ul>
      )}
      <div class="action-row">
        <button class={show ? 'btn ghost' : 'btn primary'} onClick={() => setShow(!show)}><Icon name={show ? 'x' : 'plus'} />{show ? 'Code ausblenden' : 'Gerät verbinden'}</button>
      </div>
      {show && ready && (
        <div class="pair">
          <QrCode text={connectCode(s)} />
          <div>
            <p>Auf dem anderen Gerät MB Logistics öffnen, unter <em>Verwaltung</em> auf <strong>QR-Code scannen</strong> tippen und diesen Code scannen.</p>
            <p class="muted small">Wer ihn scannt, kann in deinem WLAN das Lager lesen und ändern. Zeig ihn nur Leuten, die mitmachen sollen.</p>
            <details>
              <summary>Ohne Kamera verbinden</summary>
              <p class="muted small">Auf dem anderen Gerät „Mit Heimserver am PC“ wählen und dies eintragen. Danach den Fingerabdruck vergleichen.</p>
              <dl class="facts"><dt>App-Adresse</dt><dd>{s.host}:{s.port}</dd><dt>Sync-Schlüssel</dt><dd>{s.key}</dd></dl>
              <p class="fingerprint">{s.fingerprint}</p>
            </details>
          </div>
        </div>
      )}
      <label class="check-row">
        <input type="checkbox" checked={!!config.background} onChange={(e) => setBackground(e.currentTarget.checked)} />
        <span>Auch im Hintergrund erreichbar bleiben. Sonst klappt der Abgleich nur, solange MB Logistics hier geöffnet ist. Android zeigt dafür eine Benachrichtigung an, der Akku hält etwas kürzer.</span>
      </label>
      {s.port && s.problem && <p class="notice error" role="status">{s.problem}</p>}
      <Conflicts />
      <div class="action-row">
        <button class="btn ghost" onClick={() => app.open('confirm', {
          title: 'Zugang erneuern?', text: 'Alle anderen Geräte müssen danach den neuen QR-Code scannen. Sinnvoll, wenn eines verloren ging. Daten gehen nicht verloren.', confirmLabel: 'Erneuern', onConfirm: () => { renewAccess(); setShow(true); },
        })}>Zugang erneuern</button>
        <button class="btn ghost" onClick={() => app.open('confirm', {
          title: 'Hauptgerät beenden?', text: 'Das Lager bleibt auf allen Geräten, wird aber nicht mehr abgeglichen, bis ein Gerät wieder Hauptgerät ist.', confirmLabel: 'Beenden', onConfirm: disconnect,
        })}>Beenden</button>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Verbunden

function Connected({ onChange }) {
  const app = useApp();
  const { config, last, running, otherInventory } = getSync();
  const pending = useMemo(() => pendingCount(app.db), [app.db]);
  const takeOver = () => app.open('confirm', {
    title: 'Gemeinsamen Stand übernehmen?',
    text: `Der Stand auf diesem Gerät (${summary(app.db)}) wird ERSETZT. Vorher legt die App eine Sicherung an.`,
    confirmLabel: 'Übernehmen', danger: true, onConfirm: () => run({ replace: true }),
  });
  const replaceMain = () => app.open('confirm', {
    title: 'Dieses Gerät zum Hauptgerät machen?',
    text: 'Gedacht für den Fall, dass das bisherige defekt oder verloren ist. Dieses Gerät übernimmt mit allem, was es kennt. Die anderen scannen danach hier den neuen QR-Code und bringen dabei auch ihre Buchungen mit.',
    confirmLabel: 'Hauptgerät werden', onConfirm: () => becomeMain(config.person).then(() => app.toast('Dieses Gerät ist jetzt das Hauptgerät.'), (e) => app.toast(e.message, { kind: 'error', ms: 9000 })),
  });
  return (
    <>
      <dl class="facts">
        <dt>{config.art ? 'Hauptgerät' : 'Server'}</dt><dd>{config.host}</dd>
        <dt>Name</dt><dd>{config.person || '—'}</dd>
        <dt>Letzter Abgleich</dt><dd>{zeit(last && last.okAt)}</dd>
        <dt>Offen</dt><dd>{pending === 0 ? 'nichts, alles abgeglichen' : countOf(pending, 'Änderung', 'Änderungen')}</dd>
      </dl>
      <Problem />
      <div class="action-row">
        {otherInventory && <button class="btn primary" disabled={running} onClick={takeOver}>Gemeinsamen Stand übernehmen</button>}
        <button class={otherInventory ? 'btn' : 'btn primary'} disabled={running} onClick={() => run({ manual: true })}>{running ? 'Abgleich läuft …' : 'Jetzt abgleichen'}</button>
        {config.art && <button class="btn ghost" disabled={running} onClick={onChange}><Icon name="scan" />Neuen QR-Code scannen</button>}
        <button class="btn ghost" disabled={running} onClick={() => app.open('confirm', {
          title: `Von ${peer().dem} trennen?`, text: 'Alle Daten bleiben auf diesem Gerät, werden aber nicht mehr abgeglichen.', confirmLabel: 'Trennen', onConfirm: disconnect,
        })}>Trennen</button>
      </div>
      {config.art && canBeMain && <button class="link" disabled={running} onClick={replaceMain}>Hauptgerät defekt? Dieses Gerät zum Hauptgerät machen</button>}
      <Conflicts />
    </>
  );
}

// ------------------------------------------------------------------ Verbinden

/** Vorschau: Was wird beim Zusammenführen zu einem Artikel? */
function MergePreview({ found, busy, onMerge, onBack }) {
  const { db } = useApp();
  const [separate, setSeparate] = useState(new Set());
  const toggle = (id) => { const next = new Set(separate); if (!next.delete(id)) next.add(id); setSeparate(next); };
  const { items, newItems, newLocations } = found;
  return (
    <>
      <div class="notice warn">
        <Icon name="alert" />
        <div><strong>Die Bestände werden zusammengezählt.</strong> Richtig, wenn jedes Gerät eigene Ware erfasst hat. Habt ihr dasselbe Regal doppelt erfasst, geh zurück und übernimm den gemeinsamen Stand.</div>
      </div>
      {items.length > 0 && (
        <>
          <h3>{countOf(items.length, 'gleicher Artikel', 'gleiche Artikel')}</h3>
          <p class="muted small">Haken entfernen, wenn es doch zwei verschiedene sind.</p>
          <ul class="plain merge-list">
            {items.map(({ mine, theirs, by }) => (
              <li key={mine.id}>
                <label class="check-row">
                  <input type="checkbox" checked={!separate.has(mine.id)} onChange={() => toggle(mine.id)} />
                  <span>{mine.name}{mine.name !== theirs.name && <> wird zu <strong>{theirs.name}</strong></>} <span class="muted small">gleicher {by === 'barcode' ? 'Barcode' : 'Name'}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <p>Neu dazu kommen {countOf(newItems + separate.size, 'Artikel', 'Artikel')}, {countOf(newLocations, 'Lagerplatz', 'Lagerplätze')} und alle Buchungen von diesem Gerät ({summary(db)}). Vorher legt die App eine Sicherung an.</p>
      <div class="action-row">
        <button class="btn primary" disabled={busy} onClick={() => onMerge(separate)}><Icon name="check" />{busy ? 'Wird zusammengeführt …' : 'Zusammenführen'}</button>
        <button class="btn ghost" disabled={busy} onClick={onBack}>Zurück</button>
      </div>
    </>
  );
}

function Connect({ scanOnly, onDone }) {
  const app = useApp();
  const old = getSync().config;
  const [f, setF] = useState({ address: '', key: '', person: (old && old.person) || '' });
  const [step, setStep] = useState({ name: scanOnly ? 'geraet' : 'wahl' }); // wahl → haupt | geraet | pc → zertifikat → anderes → vorschau
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key) => (e) => setF({ ...f, [key]: e.currentTarget.value });
  const to = (name) => () => { setError(''); setStep({ name }); };
  const back = () => { if (scanOnly) onDone(); else to('wahl')(); };
  const attempt = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const finish = async (cfg, options) => {
    await connect(cfg, options);
    app.toast(`Mit ${peer(cfg).dem} verbunden: ${summary(app.getDb())}.`, { ms: 9000 });
    if (onDone) onDone();
  };
  /** Verbinden, sofern hier nichts verloren geht. Sonst entscheidet der Nutzer. */
  const proceed = async (cfg) => {
    const found = await checkServer(cfg);
    if (found.mode === 'anderes') { setStep({ name: 'anderes', cfg, found }); return; }
    await finish(cfg, { replace: found.mode === 'uebernehmen', inventoryId: found.inventoryId });
  };
  const start = (e) => {
    e.preventDefault();
    attempt(async () => {
      if (!f.key.trim()) throw new Error('Bitte den Sync-Schlüssel eingeben.');
      setStep({ name: 'zertifikat', cert: await fetchCertificate(f.address) });
    });
  };
  const trust = () => attempt(async () => {
    const { fingerprint, ...cert } = step.cert;
    try { await proceed({ ...cert, key: f.key.trim().toUpperCase(), person: f.person.trim() }); } catch (e) { setStep({ name: 'pc' }); throw e; }
  });
  const scan = () => app.open('scanCapture', {
    title: 'QR-Code am Hauptgerät scannen', manual: false,
    onCode: (code) => attempt(async () => proceed({ ...(await readCode(code)), person: f.person.trim() })),
  });
  const setUp = () => attempt(async () => { await becomeMain(f.person.trim()); app.toast('Dieses Gerät ist jetzt das Hauptgerät.'); });

  const problem = error && <div class="notice error" role="status">{error}</div>;
  const person = <Field label="Dein Name" hint="Steht bei deinen Buchungen auf den anderen Geräten."><input type="text" maxLength={40} value={f.person} onInput={field('person')} /></Field>;

  if (step.name === 'zertifikat') {
    return (
      <>
        <p>Ist das wirklich dein {step.cert.art ? 'Hauptgerät' : 'PC'}? Vergleiche diesen Fingerabdruck mit {step.cert.art ? 'dem dort unter „Ohne Kamera verbinden“' : '„Zertifikat (SHA-256)“ in der Anzeige am PC'}:</p>
        <p class="fingerprint">{step.cert.fingerprint}</p>
        <div class="action-row">
          <button class="btn primary" disabled={busy} onClick={trust}><Icon name="check" />{busy ? 'Wird verbunden …' : 'Stimmt überein'}</button>
          <button class="btn ghost" disabled={busy} onClick={to('pc')}>Abbrechen</button>
        </div>
        {problem}
      </>
    );
  }
  if (step.name === 'anderes') {
    const { counts } = step.found;
    return (
      <>
        <p><strong>Auf {peer(step.cfg).dem} liegt schon ein Lager</strong> mit {counts.items} Artikeln und {countOf(counts.movements, 'Buchung', 'Buchungen')}, auf diesem Gerät ein anderes ({summary(app.db)}). Was soll gelten?</p>
        <div class="choices">
          <button class="choice" disabled={busy} onClick={() => attempt(async () => setStep({ ...step, name: 'vorschau', preview: await previewMerge(step.cfg) }))}>
            <Icon name="plus" size={24} /><span><strong>Beide zusammenführen</strong><small>Dein Lager kommt zum gemeinsamen dazu. Du siehst vorher, was zusammengehört.</small></span>
          </button>
          <button class="choice" disabled={busy} onClick={() => app.open('confirm', {
            title: 'Gemeinsamen Stand übernehmen?', text: `Der Stand auf diesem Gerät (${summary(app.db)}) wird ERSETZT. Vorher legt die App eine Sicherung an.`, confirmLabel: 'Übernehmen', danger: true,
            onConfirm: () => attempt(() => finish(step.cfg, { replace: true })),
          })}>
            <Icon name="save" size={24} /><span><strong>Gemeinsamen Stand übernehmen</strong><small>Er ersetzt den Stand auf diesem Gerät.</small></span>
          </button>
        </div>
        <div class="action-row"><button class="btn ghost" disabled={busy} onClick={back}>Abbrechen</button></div>
        {problem}
      </>
    );
  }
  if (step.name === 'vorschau') {
    return <><MergePreview found={step.preview} busy={busy} onBack={() => setStep({ ...step, name: 'anderes' })} onMerge={(separate) => attempt(() => finish(step.cfg, { merge: separate }))} />{problem}</>;
  }
  if (step.name === 'haupt') {
    return (
      <form class="form" onSubmit={(e) => { e.preventDefault(); setUp(); }}>
        <p>Dieses Gerät verwaltet das gemeinsame Lager. Am besten eines, das meist zu Hause ist. Die anderen verbindest du danach per QR-Code; sie arbeiten auch unterwegs und gleichen später ab.</p>
        {person}
        <div class="action-row">
          <button class="btn primary" type="submit" disabled={busy}>{busy ? 'Wird eingerichtet …' : 'Hauptgerät einrichten'}</button>
          <button class="btn ghost" type="button" disabled={busy} onClick={back}>Zurück</button>
        </div>
        {problem}
      </form>
    );
  }
  if (step.name === 'geraet') {
    return (
      <form class="form" onSubmit={(e) => { e.preventDefault(); scan(); }}>
        <p>Am Hauptgerät zeigt MB Logistics den Code unter <em>Verwaltung → Gemeinsames Lager → Gerät verbinden</em>. Beide Geräte müssen im selben WLAN sein.</p>
        {person}
        <div class="action-row">
          <button class="btn primary" type="submit" disabled={busy}><Icon name="scan" />{busy ? 'Wird verbunden …' : 'QR-Code scannen'}</button>
          <button class="btn ghost" type="button" disabled={busy} onClick={back}>Zurück</button>
        </div>
        {problem}
      </form>
    );
  }
  if (step.name === 'pc') {
    return (
      <form class="form" onSubmit={start}>
        <p class="muted small">Ein gemeinsames Lager mit PC, iPhone und weiteren Android-Geräten, nur in deinem WLAN. Adresse und Schlüssel zeigt am PC der Befehl <strong>mb-logistics-heimserver --info</strong>.</p>
        <Field label="App-Adresse"><input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} placeholder="mein-pc.local" value={f.address} onInput={field('address')} /></Field>
        <Field label="Sync-Schlüssel"><input type="text" autoCapitalize="characters" autoCorrect="off" spellcheck={false} placeholder="ABCD-2345" value={f.key} onInput={field('key')} /></Field>
        {person}
        <div class="action-row">
          <button class="btn primary" type="submit" disabled={busy || !f.address.trim()}>{busy ? 'Wird gesucht …' : 'Verbinden'}</button>
          <button class="btn ghost" type="button" disabled={busy} onClick={back}>Zurück</button>
        </div>
        {problem}
      </form>
    );
  }
  return (
    <>
      <p class="muted small">Mehrere Geräte, ein Lager, nur in deinem WLAN. Ohne Verbindung arbeitet jedes Gerät weiter und gleicht später ab.</p>
      <div class="choices">
        {canBeMain && (
          <>
            <button class="choice" onClick={to('geraet')}>
              <Icon name="scan" size={24} /><span><strong>QR-Code scannen</strong><small>Es gibt schon ein Android-Gerät als Hauptgerät.</small></span>
            </button>
            <button class="choice" onClick={to('haupt')}>
              <Icon name="home" size={24} /><span><strong>Dieses Gerät als Hauptgerät</strong><small>Ohne PC: Dieses Gerät verwaltet das Lager für die anderen.</small></span>
            </button>
          </>
        )}
        <button class="choice" onClick={to('pc')}>
          <Icon name="settings" size={24} /><span><strong>Mit Heimserver am PC</strong><small>Zusammen mit Linux-PC, iPhone und iPad.</small></span>
        </button>
      </div>
    </>
  );
}

export function HeimserverPanel() {
  const [change, setChange] = useState(false);
  const { config } = getSync();
  return (
    <div class="panel heimserver">
      <h2>Gemeinsames Lager</h2>
      {isMain() ? <Main /> : config && !change ? <Connected onChange={() => setChange(true)} /> : <Connect scanOnly={!!config} onDone={config ? () => setChange(false) : undefined} />}
    </div>
  );
}
