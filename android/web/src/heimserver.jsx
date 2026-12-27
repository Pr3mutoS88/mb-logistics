// Heimserver: verbinden, abgleichen, trennen
import { useMemo, useState } from 'preact/hooks';
import { Field, Icon, useApp } from './ui.jsx';
import { fmtDateTime, summary } from './domain.js';
import { checkServer, clearConflicts, connect, disconnect, fetchCertificate, getSync, pendingCount, run } from './sync.js';

const zeit = (iso) => (iso ? fmtDateTime(iso) : 'noch nie');

/** Eine Zeile für die Übersicht, nur wenn ein Heimserver verbunden ist. */
export function SyncLine() {
  const { db, go } = useApp();
  const { config, last, running, conflicts } = getSync();
  const pending = useMemo(() => (config ? pendingCount(db) : 0), [db, !!config]);
  if (!config) return null;
  const ok = last && last.ok;
  return (
    <button class={`sync-line ${ok || running ? '' : 'warn'}`} onClick={() => go('admin')}>
      <Icon name={ok || running ? 'check' : 'alert'} size={18} />
      <span>
        {running ? 'Abgleich läuft …' : ok ? `Mit dem Heimserver abgeglichen: ${zeit(last.at)}` : `Heimserver nicht abgeglichen, zuletzt ${zeit(last && last.okAt)}`}
        {pending > 0 && ` · ${pending} ${pending === 1 ? 'Änderung' : 'Änderungen'} offen`}
        {conflicts.length > 0 && ` · ${conflicts.length} nicht übernommen`}
      </span>
    </button>
  );
}

function Connected() {
  const app = useApp();
  const { config, last, running, conflicts, otherInventory } = getSync();
  const pending = useMemo(() => pendingCount(app.db), [app.db]);
  const takeOver = () => app.open('confirm', {
    title: 'Stand des Heimservers übernehmen?',
    text: `Der Stand auf diesem Gerät (${summary(app.db)}) wird ERSETZT. Vorher legt die App eine Sicherung an.`,
    confirmLabel: 'Übernehmen', danger: true, onConfirm: () => run({ replace: true }),
  });
  return (
    <>
      <dl class="facts">
        <dt>Server</dt><dd>{config.host}</dd>
        <dt>Name</dt><dd>{config.person || '—'}</dd>
        <dt>Letzter Abgleich</dt><dd>{zeit(last && last.okAt)}</dd>
        <dt>Offen</dt><dd>{pending === 0 ? 'nichts, alles abgeglichen' : `${pending} ${pending === 1 ? 'Änderung' : 'Änderungen'}`}</dd>
      </dl>
      {last && !last.ok && <div class="notice warn" role="status"><Icon name="alert" /><div>{last.text}</div></div>}
      <div class="action-row">
        {otherInventory && <button class="btn primary" disabled={running} onClick={takeOver}>Stand des Heimservers übernehmen</button>}
        <button class={otherInventory ? 'btn' : 'btn primary'} disabled={running} onClick={() => run()}>{running ? 'Abgleich läuft …' : 'Jetzt abgleichen'}</button>
        <button class="btn ghost" disabled={running} onClick={() => app.open('confirm', {
          title: 'Vom Heimserver trennen?', text: 'Alle Daten bleiben auf diesem Gerät, werden aber nicht mehr abgeglichen.', confirmLabel: 'Trennen', onConfirm: disconnect,
        })}>Trennen</button>
      </div>
      {conflicts.length > 0 && (
        <div class="conflicts">
          <h3>Nicht übernommene Änderungen</h3>
          <ul class="plain">
            {conflicts.map((c) => <li key={c.key}><strong>{c.what}</strong> <span class="muted small">{fmtDateTime(c.at)}</span><br />{c.reason}</li>)}
          </ul>
          <button class="btn small ghost" onClick={clearConflicts}>Gelesen, Liste leeren</button>
        </div>
      )}
    </>
  );
}

function Connect() {
  const app = useApp();
  const [f, setF] = useState({ address: '', key: '', person: '' });
  const [step, setStep] = useState({ name: 'eingabe' }); // eingabe → zertifikat → anderes
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key) => (e) => setF({ ...f, [key]: e.currentTarget.value });
  const attempt = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const start = (e) => {
    e.preventDefault();
    attempt(async () => {
      if (!f.key.trim()) throw new Error('Bitte den Sync-Schlüssel eingeben.');
      setStep({ name: 'zertifikat', cert: await fetchCertificate(f.address) });
    });
  };
  const finish = async (cfg, options) => {
    await connect(cfg, options);
    app.toast(`Mit dem Heimserver verbunden: ${summary(app.getDb())}.`, { ms: 9000 });
  };
  const trust = () => attempt(async () => {
    const { fingerprint, ...cert } = step.cert;
    const cfg = { ...cert, key: f.key.trim().toUpperCase(), person: f.person.trim() };
    let found;
    try { found = await checkServer(cfg); } catch (e) { setStep({ name: 'eingabe' }); throw e; }
    if (found.mode === 'anderes') { setStep({ name: 'anderes', cfg, found }); return; }
    await finish(cfg, { replace: found.mode === 'uebernehmen', inventoryId: found.inventoryId });
  });

  if (step.name === 'zertifikat') {
    return (
      <>
        <p>Ist das wirklich dein PC? Vergleiche diesen Fingerabdruck mit „Zertifikat (SHA-256)“ in der Anzeige am PC:</p>
        <p class="fingerprint">{step.cert.fingerprint}</p>
        <div class="action-row">
          <button class="btn primary" disabled={busy} onClick={trust}><Icon name="check" />{busy ? 'Wird verbunden …' : 'Stimmt überein'}</button>
          <button class="btn ghost" disabled={busy} onClick={() => setStep({ name: 'eingabe' })}>Abbrechen</button>
        </div>
        {error && <div class="notice error" role="status">{error}</div>}
      </>
    );
  }
  if (step.name === 'anderes') {
    const { counts } = step.found;
    return (
      <>
        <div class="notice warn">
          <Icon name="alert" />
          <div>
            <strong>Auf dem Heimserver liegt schon ein Lager</strong> mit {counts.items} Artikeln und {counts.movements} Buchungen.
            Übernimmst du es, ersetzt es den Stand auf diesem Gerät ({summary(app.db)}). Die App legt vorher eine Sicherung an.
          </div>
        </div>
        <div class="action-row">
          <button class="btn primary" disabled={busy} onClick={() => attempt(() => finish(step.cfg, { replace: true }))}>{busy ? 'Wird übernommen …' : 'Stand des Heimservers übernehmen'}</button>
          <button class="btn ghost" disabled={busy} onClick={() => setStep({ name: 'eingabe' })}>Abbrechen</button>
        </div>
        {error && <div class="notice error" role="status">{error}</div>}
      </>
    );
  }
  return (
    <form class="form" onSubmit={start}>
      <p class="muted small">Ein gemeinsames Lager mit PC, iPhone und weiteren Android-Geräten, nur in deinem WLAN. Adresse und Schlüssel zeigt am PC der Befehl <strong>mb-logistics-heimserver --info</strong>.</p>
      <Field label="App-Adresse"><input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} placeholder="mein-pc.local" value={f.address} onInput={field('address')} /></Field>
      <Field label="Sync-Schlüssel"><input type="text" autoCapitalize="characters" autoCorrect="off" spellcheck={false} placeholder="ABCD-2345" value={f.key} onInput={field('key')} /></Field>
      <Field label="Dein Name" hint="Steht bei deinen Buchungen auf den anderen Geräten."><input type="text" maxLength={40} value={f.person} onInput={field('person')} /></Field>
      <div class="action-row"><button class="btn primary" type="submit" disabled={busy || !f.address.trim()}>{busy ? 'Suche PC …' : 'Verbinden'}</button></div>
      {error && <div class="notice error" role="status">{error}</div>}
    </form>
  );
}

export function HeimserverPanel() {
  return (
    <div class="panel heimserver">
      <h2>Heimserver</h2>
      {getSync().config ? <Connected /> : <Connect />}
    </div>
  );
}
