import { useEffect, useState } from "react";
import { RefreshCw, TriangleAlert, Wifi } from "lucide-react";
import { useHomeSync } from "../../sync/SyncContext";
import { clearConflicts, loadConflicts } from "../../sync/homeSync";

/** WLAN-Synchronisation mit dem Heimserver auf dem PC. */
export function HomeSyncBox() {
  const { settings, setSettings, auto, setAuto, running, last, syncNow } = useHomeSync();
  const [server, setServer] = useState(settings.server);
  const [key, setKey] = useState(settings.key);
  const dirty = server.trim() !== settings.server || key.trim().toUpperCase() !== settings.key;

  return (
    <div className="homesync">
      <h3>
        <Wifi size={16} /> WLAN-Synchronisation (Heimserver)
      </h3>
      <p>
        Gleicht die Daten dieses Geräts mit dem Heimserver auf dem PC ab – ohne Internet. Der PC muss nur
        während des Abgleichs eingeschaltet sein; danach arbeitet jedes Gerät offline weiter.
      </p>
      <div className="formgrid">
        <label>
          Heimserver-Adresse
          <input
            value={server}
            onChange={(e) => setServer(e.target.value)}
            placeholder="https://mein-pc.local:8443"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
          />
        </label>
        <label>
          Sync-Schlüssel
          <input
            value={key}
            onChange={(e) => setKey(e.target.value.toUpperCase())}
            placeholder="ABCD-EFGH"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
        </label>
        <label className="checklabel full">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Automatisch
          synchronisieren, solange der Heimserver erreichbar ist
        </label>
      </div>
      <button
        className="primary fullbutton"
        disabled={running || !server.trim() || !key.trim()}
        onClick={() => {
          const next = { server: server.trim(), key: key.trim().toUpperCase() };
          if (dirty) setSettings(next);
          void syncNow({ settings: next });
        }}
      >
        <RefreshCw size={17} className={running ? "spin" : ""} />{" "}
        {running ? "Synchronisiere …" : "Jetzt synchronisieren"}
      </button>
      {last && (
        <p className={`homesync-status ${last.ok ? "ok" : "error"}`} role="status">
          {new Date(last.at).toLocaleString("de-DE")}: {last.message}
        </p>
      )}
      <ConflictList refreshKey={last} />
    </div>
  );
}

/** Änderungen dieses Geräts, die beim Abgleich nicht übernommen wurden. */
export function ConflictList({ refreshKey }: { refreshKey: unknown }) {
  const [conflicts, setConflicts] = useState(loadConflicts);
  useEffect(() => setConflicts(loadConflicts()), [refreshKey]);
  if (!conflicts.length) return null;
  return (
    <details className="sync-conflicts">
      <summary>
        <TriangleAlert size={15} /> Nicht übernommene Änderungen ({conflicts.length})
      </summary>
      <p>
        Wenn zwei Geräte denselben Eintrag ändern, gilt die jüngere Änderung. Diese Änderungen von diesem
        Gerät wurden deshalb nicht übernommen:
      </p>
      <ul>
        {conflicts.map((c, n) => (
          <li key={`${c.at}-${c.id}-${n}`}>
            <strong>{c.what}</strong>
            <span>
              {new Date(c.at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })} · {c.reason}
            </span>
            <small>{c.now}</small>
          </li>
        ))}
      </ul>
      <button
        className="secondary"
        onClick={() => {
          clearConflicts();
          setConflicts([]);
        }}
      >
        Liste leeren
      </button>
    </details>
  );
}
