// Verwaltung: Kategorien, Lagerplätze, Einstellungen, Datensicherung, Info – und die Anleitung
import { useState } from 'preact/hooks';
import { Icon, useApp } from './ui.jsx';
import { backupFileName, byName, fmtDateTime, latestExport, locName, norm, summary, uid, validateDb } from './domain.js';
import { commit, exportJson, getStatus, replaceDb, startFresh } from './store.js';
import lizenzen from './lizenzen.txt';
import { getUpdate, install, search } from './update.js';
import { HeimserverPanel } from './heimserver.jsx';
import { getSync, isMain, peer } from './sync.js';
import { appVersion, canSync, canUpdate, isNative, listBackups, openFile, readBackup, saveFile } from './platform.js';

function NameList({ title, list, usage, onAdd, onRename, onDelete, what }) {
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null); // { id, name }
  const [error, setError] = useState('');
  const exists = (n, exceptId) => list.some((x) => x.id !== exceptId && norm(x.name) === norm(n));
  const add = (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (exists(n)) { setError(`„${n}“ gibt es schon.`); return; }
    onAdd(n); setName(''); setError('');
  };
  const saveEdit = () => {
    const n = edit.name.trim();
    if (!n) return;
    if (exists(n, edit.id)) { setError(`„${n}“ gibt es schon.`); return; }
    onRename(edit.id, n); setEdit(null); setError('');
  };
  return (
    <div class="panel">
      <h2>{title}</h2>
      <ul class="name-list">
        {[...list].sort(byName).map((x) => (
          <li key={x.id}>
            {edit && edit.id === x.id ? (
              <form class="row" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                <input type="text" value={edit.name} onInput={(e) => setEdit({ ...edit, name: e.currentTarget.value })} ref={(el) => el && el.focus()} />
                <button class="btn small primary" type="submit"><Icon name="check" size={16} /></button>
                <button class="btn small ghost" type="button" onClick={() => setEdit(null)}><Icon name="x" size={16} /></button>
              </form>
            ) : <>
              <span class="grow">{locName(x)}</span>
              <span class="muted small">{usage(x.id) || ''}</span>
              <button class="icon-btn" aria-label="umbenennen" onClick={() => setEdit({ id: x.id, name: x.name })}><Icon name="edit" size={18} /></button>
              <button class="icon-btn" aria-label="löschen" disabled={!!usage(x.id)} title={usage(x.id) ? `wird noch verwendet` : ''}
                onClick={() => onDelete(x)}><Icon name="trash" size={18} /></button>
            </>}
          </li>
        ))}
      </ul>
      <form class="row" onSubmit={add}>
        <input type="text" placeholder={`Neue${what === 'Lagerplatz' ? 'r' : ''} ${what} …`} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <button class="btn" type="submit" disabled={!name.trim()}><Icon name="plus" size={18} />Anlegen</button>
      </form>
      {error && <div class="notice error">{error}</div>}
    </div>
  );
}

function UpdatePanel() {
  const { db } = useApp();
  const u = getUpdate();
  const busy = ['suchen', 'laden', 'installieren'].includes(u.state);
  return (
    <div class="panel update-panel">
      <h2>App-Version {appVersion()}</h2>
      {u.available && (
        <div class="notice warn">
          <Icon name="save" />
          <div>
            <strong>Version {u.available.versionName} ist verfügbar</strong>
            {u.available.notes.length > 0 && <ul>{u.available.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <p class="small">Vor dem Update sichert die App deine Daten. Sie schließt sich dabei kurz, danach einfach wieder öffnen.</p>
          </div>
        </div>
      )}
      <div class="action-row">
        {u.available && <button class="btn primary" disabled={busy} onClick={install}><Icon name="save" />Installieren</button>}
        <button class={u.available ? 'btn ghost' : 'btn'} disabled={busy} onClick={search}>Nach Update suchen</button>
      </div>
      {u.text && <p class={u.state === 'fehler' ? 'notice error' : 'muted small'} role="status">{u.text}</p>}
      <label class="check-row">
        <input type="checkbox" checked={db.settings.updateCheck !== false} onChange={(e) => { const on = e.currentTarget.checked; commit((d) => { d.settings.updateCheck = on; }); }} />
        <span>Einmal am Tag automatisch suchen. Dabei wird nur gelesen, Lagerdaten verlassen das Gerät nicht.</span>
      </label>
    </div>
  );
}

const backupLabel = (name) => {
  const m = name.match(/^vor-update-([\d.]+)-(\d{4})-(\d{2})-(\d{2})/);
  const h = name.match(/^vor-(heimserver|verbinden|zusammenfuehren)-(\d{4})-(\d{2})-(\d{2})/);
  if (h) return `${h[4]}.${h[3]}.${h[2]} vor dem ${h[1] === 'zusammenfuehren' ? 'Zusammenführen' : 'Verbinden'}`;
  return m ? `${m[4]}.${m[3]}.${m[2]} vor Update auf ${m[1]}` : name.replace('lager-', '').replace('.json', '').split('-').reverse().join('.');
};

/** Speichert eine Sicherung außerhalb der App und merkt sich den Zeitpunkt für die Erinnerung. */
export async function exportBackup(app) {
  try {
    const at = new Date().toISOString();
    const name = await saveFile(backupFileName(), 'application/json', exportJson());
    if (!name) return; // abgebrochen
    commit((d) => { d.settings.lastExportAt = at; });
    app.toast(`Sicherung gespeichert: ${name}`);
  } catch (e) { app.toast(e.message, { kind: 'error' }); }
}

export function AdminView() {
  const app = useApp();
  const { db } = app;
  const status = getStatus();
  const [backups, setBackups] = useState(() => listBackups());

  const catUsage = (id) => { const n = db.items.filter((i) => i.categoryId === id).length; return n ? `${n} Artikel` : ''; };
  const locUsage = (id) => {
    const n = db.bookings.filter((b) => b.locationId === id || b.toLocationId === id).length + db.items.filter((i) => i.defaultLocationId === id).length;
    return n ? 'in Verwendung' : '';
  };

  const restoreFrom = (text, source) => {
    const r = validateDb(text);
    if (!r.ok) { app.toast(r.error, { kind: 'error', ms: 9000 }); return; }
    app.open('confirm', {
      title: 'Sicherung einlesen?',
      text: `${source}\nInhalt: ${summary(r.db)}\n\nDer aktuelle Stand auf diesem Gerät (${summary(db)}) wird dadurch ERSETZT.\nTipp: Vorher „Sicherung speichern“.${getSync().config ? '\n\nDieses Gerät nutzt ein gemeinsames Lager. Beim nächsten Abgleich kommen neuere Daten von dort wieder dazu.' : ''}`,
      confirmLabel: 'Ersetzen',
      danger: true,
      onConfirm: () => {
        const lastExportAt = latestExport(db, r.db);
        replaceDb(lastExportAt ? { ...r.db, settings: { ...r.db.settings, lastExportAt } } : r.db);
        app.closeAll(); app.toast('Sicherung eingelesen.');
      },
    });
  };

  const doImport = async () => {
    try {
      const text = await openFile();
      if (text) restoreFrom(text, 'Gewählte Datei');
    } catch (e) { app.toast(e.message, { kind: 'error' }); }
  };

  return (
    <section class="view">
      <div class="view-head"><h1>Verwaltung</h1></div>
      {status.recovery && (
        <div class="notice error">
          <Icon name="alert" />
          <div>
            <strong>Der gespeicherte Stand ist nicht lesbar</strong> ({status.recovery.reason}). Bis zur Entscheidung wird nichts überschrieben.
            <div class="action-row">
              <button class="btn" onClick={doImport}>Sicherungsdatei einlesen</button>
              <button class="btn danger ghost" onClick={() => app.open('confirm', { title: 'Neu beginnen?', text: 'Der unlesbare Stand wird verworfen und ein leeres Lager angelegt.', danger: true, confirmLabel: 'Neu beginnen', onConfirm: startFresh })}>Neu beginnen</button>
            </div>
          </div>
        </div>
      )}
      {status.saveError && <div class="notice error"><Icon name="alert" />{status.saveError}</div>}

      {canUpdate && <UpdatePanel />}
      {canSync && !status.recovery && <HeimserverPanel />}

      <div class="split three">
        <NameList title="Lagerplätze" what="Lagerplatz" list={db.locations} usage={locUsage}
          onAdd={(name) => commit((d) => { d.locations.push({ id: uid(), name }); })}
          onRename={(id, name) => commit((d) => { d.locations = d.locations.map((l) => (l.id === id ? { ...l, name } : l)); })}
          onDelete={(x) => commit((d) => { d.locations = d.locations.filter((l) => l.id !== x.id); })} />
        <NameList title="Kategorien" what="Kategorie" list={db.categories} usage={catUsage}
          onAdd={(name) => commit((d) => { d.categories.push({ id: uid(), name }); })}
          onRename={(id, name) => commit((d) => { d.categories = d.categories.map((c) => (c.id === id ? { ...c, name } : c)); })}
          onDelete={(x) => commit((d) => { d.categories = d.categories.filter((c) => c.id !== x.id); })} />
        <div class="panel">
          <h2>Einstellungen</h2>
          <label class="field">
            <span class="field-label">MHD-Warnung (Tage vorher)</span>
            <select value={db.settings.expiryWarnDays} onChange={(e) => commit((d) => { d.settings.expiryWarnDays = Number(e.currentTarget.value); })}>
              {[3, 5, 7, 10, 14, 21, 30].map((n) => <option key={n} value={n}>{n} Tage</option>)}
            </select>
          </label>
          <h2>Info</h2>
          <dl class="facts">
            <dt>Version</dt><dd>{appVersion()}</dd>
            <dt>Daten</dt><dd>{summary(db)}</dd>
            <dt>Letzte Sicherung</dt><dd>{db.settings.lastExportAt ? fmtDateTime(db.settings.lastExportAt) : 'noch keine außerhalb der App'}</dd>
            <dt>Speicherort</dt><dd>auf diesem Gerät (App-Speicher){isMain() ? ' und auf den verbundenen Geräten' : getSync().config ? ` und auf ${peer().dem}` : ''}</dd>
            <dt>Internet</dt><dd>nur für die Suche nach Updates, Lagerdaten gehen nie ins Internet</dd>
          </dl>
          <button class="btn ghost" onClick={() => app.go('help')}><Icon name="book" />Anleitung</button>
        </div>
      </div>

      <div class="panel">
        <h2>Datensicherung</h2>
        <p class="muted small">Die App speichert jede Änderung sofort und legt zusätzlich täglich eine automatische Sicherung an (die letzten 14 Tage). Diese liegen aber im App-Speicher – wird die App deinstalliert, sind sie weg. Deshalb ab und zu „Sicherung speichern“ (z. B. in „Downloads“ oder auf eine Speicherkarte).</p>
        <div class="action-row">
          <button class="btn primary" onClick={() => exportBackup(app)}><Icon name="save" />Sicherung speichern</button>
          <button class="btn" onClick={doImport}><Icon name="open" />Sicherung einlesen</button>
        </div>
        {isNative && (
          <>
            <h3>Automatische Sicherungen <button class="btn small ghost" onClick={() => setBackups(listBackups())}>aktualisieren</button></h3>
            {backups.length === 0 ? <p class="muted small">Noch keine.</p> : (
              <ul class="name-list">
                {backups.map((b) => (
                  <li key={b.name}>
                    <span class="grow">{backupLabel(b.name)}</span>
                    <span class="muted small">{Math.max(1, Math.round(b.size / 1024))} KB</span>
                    <button class="btn small ghost" onClick={() => restoreFrom(readBackup(b.name), `Automatische Sicherung ${b.name}`)}>wiederherstellen</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function HelpView() {
  const { go } = useApp();
  return (
    <section class="view help">
      <div class="view-head"><h1>Anleitung</h1><button class="btn ghost" onClick={() => go('admin')}>zurück</button></div>
      <div class="panel prose">
        <h2>Grundidee</h2>
        <p>MB Logistics führt ein vollständiges Lager auf diesem Gerät und arbeitet auch ohne Verbindung. Auf Wunsch teilen sich mehrere Geräte im WLAN ein Lager. Ins Internet geht die App nur, um nach Updates zu suchen; Lagerdaten sendet sie nie dorthin. Der Bestand wird – wie in der PC-App – nur aus Buchungen berechnet. Falsche Buchungen werden im <em>Verlauf</em> storniert, nicht gelöscht.</p>

        <h2>Artikel anlegen</h2>
        <p><strong>Bestand → + Artikel</strong> oder schneller: <strong>Scannen</strong>, unbekannten Barcode scannen, „Neuer Artikel“. Angaben: Name, Kategorie, Einheit, Mindestbestand (für den Nachkaufbedarf), Standard-Lagerplatz, MHD-Pflicht und beliebig viele Barcodes. Ein unbekannter Barcode kann auch einem vorhandenen Artikel zugeordnet werden (z. B. andere Packungsgröße).</p>

        <h2>Artikel finden</h2>
        <p>Unter <strong>Bestand</strong> Namen, Barcode, Kategorie oder Lagerplatz eintippen und den Treffer antippen. <strong>Komplette Liste anzeigen</strong> blendet alle Artikel ein und wieder aus. <strong>Filter</strong> grenzt nach Kategorie, Lagerplatz oder Zustand ein, zum Beispiel „Niedrig“ oder „MHD bald“; ein zweites Antippen hebt den Zustand wieder auf. Beim Start der App ist die Liste ausgeblendet.</p>

        <h2>Buchen</h2>
        <ul>
          <li><strong>Zugang</strong>: Menge, Lagerplatz, MHD (Pflicht, wenn beim Artikel eingestellt).</li>
          <li><strong>Entnahme</strong>: Position wählen – vorausgewählt ist die mit dem ältesten MHD.</li>
          <li><strong>Umlagern</strong>: Position und Ziel-Lagerplatz wählen.</li>
          <li><strong>Inventur</strong>: gezählte Menge eingeben; die App bucht die Differenz. Mit „Neue Position / Charge“ lässt sich Ware mit neuem MHD erfassen.</li>
        </ul>
        <p>Nach jeder Buchung erscheint unten kurz „Rückgängig“.</p>

        <h2>Scannen</h2>
        <p>Beim ersten Mal fragt Android nach der Kamera-Erlaubnis. Erkannt werden EAN/UPC, Code 128, Code 39, ITF, QR und Data Matrix. „1 entnehmen“ bucht sofort eine Einheit aus der Position mit dem ältesten MHD. Bei schwachem Licht hilft die Taschenlampen-Taste (falls das Gerät sie anbietet). Barcodes lassen sich auch eintippen.</p>

        <h2>Kaufen und Einkaufsliste teilen</h2>
        <p>Links die Einkaufsliste (Artikel oder freier Text), rechts der <em>Nachkaufbedarf</em> = Artikel, die den Mindestbestand erreicht oder unterschritten haben; mit „+“ auf die Liste übernehmen. <strong>Liste teilen</strong> zeigt eine Vorschau und öffnet dann das Android-Teilen-Menü:</p>
        <ul>
          <li><strong>Quick Share</strong> (früher „Nearby Share“): schickt die Liste direkt an Android-Geräte in der Nähe – über WLAN-Direktverbindung bzw. Bluetooth, ohne Internet und ohne Heimnetz. Auf dem Empfangsgerät muss Quick Share für „Kontakte“ oder „Alle“ sichtbar sein.</li>
          <li>Alternativ Notizen, Messenger oder E-Mail.</li>
        </ul>
        <p>Nach dem Einkauf Einträge abhaken und <strong>Abgehakte einbuchen</strong>: Menge, Lagerplatz und MHD prüfen – die Einträge verschwinden dann von der Liste.</p>

        <h2>Datensicherung</h2>
        <p>Jede Änderung wird sofort gespeichert; täglich entsteht eine automatische Sicherung (14 Tage), dazu eine vor jedem Update. Unter <em>Verwaltung → Sicherung speichern</em> eine Datei außerhalb der App ablegen. Die Übersicht erinnert daran, wenn das 30 Tage her ist und seitdem gebucht wurde. Wichtig vor einer Neuinstallation oder einem Gerätewechsel. „Sicherung einlesen“ ersetzt den Stand komplett.</p>

        <h2>Update</h2>
        <p>Gibt es eine neue Version, erscheint oben ein Hinweis. Unter <em>Verwaltung</em> auf <strong>Installieren</strong> tippen: Die App sichert die Daten, lädt die neue Version und übergibt sie an Android. Beim ersten Mal fragt Android, ob MB Logistics Apps installieren darf. Artikel, Buchungen und Einkaufsliste bleiben erhalten. <strong>Die App dafür nie deinstallieren</strong>, denn dabei löscht Android alle Daten.</p>

        <h2>Ein Lager auf mehreren Geräten</h2>
        <p>Alles dazu steht unter <em>Verwaltung → Gemeinsames Lager</em>. Es gibt zwei Wege:</p>
        <h3>Ohne PC: ein Android-Gerät als Hauptgerät</h3>
        <ol>
          <li>Auf dem Gerät, das meist zu Hause ist, <strong>Dieses Gerät als Hauptgerät</strong> wählen. Es zeigt einen QR-Code.</li>
          <li>Auf jedem anderen Gerät <strong>QR-Code scannen</strong> wählen. Beide müssen im selben WLAN sein.</li>
        </ol>
        <p>Der Abgleich klappt, solange MB Logistics am Hauptgerät geöffnet ist. Mit <strong>Auch im Hintergrund erreichbar bleiben</strong> geht es auch bei ausgeschaltetem Bildschirm. Wischst du die App dort aus der Übersicht, ist sie bis zum nächsten Öffnen nicht erreichbar.</p>
        <p>Hauptgerät defekt oder verloren? Auf einem der anderen <strong>Hauptgerät defekt?</strong> antippen, die übrigen scannen dessen neuen Code. Jedes Gerät hat das ganze Lager, deshalb geht dabei nur verloren, was allein auf dem alten Gerät lag.</p>
        <h3>Mit Linux-PC: Heimserver</h3>
        <p>Läuft auf deinem PC der Heimserver von MB Logistics (ab 1.7.0), machen auch PC, iPhone und iPad mit.</p>
        <ol>
          <li>Am PC im Terminal <strong>mb-logistics-heimserver --info</strong> eingeben. Dort stehen App-Adresse, Sync-Schlüssel und Zertifikat.</li>
          <li>Hier <strong>Mit Heimserver am PC</strong> wählen, Adresse und Schlüssel eintragen und <strong>Verbinden</strong> tippen.</li>
          <li>Den angezeigten Fingerabdruck mit dem Zertifikat am PC vergleichen. Danach vertraut die App nur diesem Server.</li>
        </ol>
        <h3>Auf beiden Seiten gibt es schon ein Lager</h3>
        <p><strong>Beide zusammenführen</strong> zeigt erst, welche Artikel zusammengehören (gleicher Barcode oder Name, gleiche Einheit), und zählt die Bestände dann zusammen. <strong>Gemeinsamen Stand übernehmen</strong> ersetzt das Lager auf diesem Gerät. In beiden Fällen legt die App vorher eine Sicherung an, die unter <em>Datensicherung</em> steht.</p>
        <h3>Gut zu wissen</h3>
        <p>Abgeglichen wird beim Öffnen, nach jeder Buchung und alle zwei Minuten, solange die App offen ist. Ohne Verbindung einfach weiterarbeiten, der Abgleich holt alles nach. Buchungen werden nie überschrieben. Ändern zwei Personen denselben Artikel, gilt die jüngere Änderung, und die verworfene steht unter <em>Gemeinsames Lager</em>. Notizen und Einheiten auf der Einkaufsliste bleiben auf diesem Gerät.</p>

        <h2>Fremde Bausteine</h2>
        <p>Für enthaltene Bausteine Dritter gelten deren eigene Lizenzen.</p>
        <details><summary>Lizenztexte anzeigen</summary><pre class="share-preview">{lizenzen}</pre></details>
      </div>
    </section>
  );
}
