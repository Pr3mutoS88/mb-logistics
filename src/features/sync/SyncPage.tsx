import { useState } from "react";
import { Download, FileUp, HardDrive, PackagePlus } from "lucide-react";
import { db, type Dataset } from "../../db";
import { validateSnapshot } from "../../snapshotValidation";
import { mergeBackup } from "../../domain/backupMerge";
import { useInventory } from "../../state/InventoryContext";
import { useHomeSync } from "../../sync/SyncContext";
import { EIGENSTAENDIG } from "../../variante";
import { lazyNamed } from "../../lazy";
import { HomeSyncBox } from "./HomeSyncBox";

const PeerBox = EIGENSTAENDIG ? lazyNamed(() => import("./PeerBox"), "PeerBox") : null;

const formatCount = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function SyncPage() {
  const {
    items,
    locations,
    movements,
    categories,
    inventoryChecks,
    shoppingList,
    receiptAliases,
    meta,
    writerSessionId,
    canWrite,
    ready,
    person,
    setPerson,
    setNotice,
    askConfirm,
    refresh,
    notifyOtherTabs,
    withWriteTransaction,
    createNewInventory,
    exportBackup,
    noteBackup,
  } = useInventory();
  const connected = Boolean(useHomeSync().settings.key);
  const [fileName, setFileName] = useState("");
  const [pending, setPending] = useState<Dataset | null>(null);

  const hasLocalData = items.length > 0 || locations.length > 0 || movements.length > 0;
  const differentInventory = Boolean(
    pending && hasLocalData && meta.inventoryId && pending.inventoryId !== meta.inventoryId,
  );

  function reset() {
    setPending(null);
    setFileName("");
  }

  async function onFileChosen(file?: File) {
    if (!file) return;
    reset();
    if (!canWrite)
      return setNotice("Eine Sicherung laden verändert die Daten. Bitte zuerst oben auf „Schreiben“ tippen.");
    try {
      const parsed: unknown = JSON.parse(await file.text());
      validateSnapshot(parsed);
      setPending(parsed);
      setFileName(file.name);
      setNotice("Sicherung geprüft – keine Fehler gefunden. Bitte unten bestätigen.");
    } catch (e) {
      setNotice(
        `Diese Datei kann nicht geladen werden: ${e instanceof Error ? e.message : "unbekanntes Format"}`,
      );
    }
  }

  /** Standard: Sicherung in die vorhandenen Daten einspielen – es geht nichts verloren. */
  async function mergeIntoDevice() {
    if (!pending || !canWrite) return;
    try {
      validateSnapshot(pending);
    } catch (e) {
      return setNotice(
        `Diese Datei kann nicht geladen werden: ${e instanceof Error ? e.message : "unbekanntes Format"}`,
      );
    }
    const result = mergeBackup({ items, locations, movements, categories, inventoryChecks, shoppingList, receiptAliases }, pending);
    const ok = await withWriteTransaction(async () => {
      await db.items.bulkPut(result.items);
      await db.locations.bulkPut(result.locations);
      const existing = new Set(await db.movements.toCollection().primaryKeys());
      await db.movements.bulkPut(result.movements.filter((m) => !existing.has(m.id)));
      await db.meta.put({ key: "categories", value: JSON.stringify(result.categories) });
      await db.meta.put({ key: "inventoryChecks", value: JSON.stringify(result.inventoryChecks) });
      await db.meta.put({ key: "shoppingList", value: JSON.stringify(result.shoppingList) });
      await db.meta.put({ key: "receiptAliases", value: JSON.stringify(result.receiptAliases) });
      if (!hasLocalData) await db.meta.put({ key: "inventoryId", value: pending.inventoryId });
    });
    if (!ok) return;
    if (!hasLocalData) noteBackup(pending.publishedAt);
    reset();
    await refresh();
    const a = result.added;
    const parts = [
      a.items && formatCount(a.items, "Artikel", "Artikel"),
      a.locations && formatCount(a.locations, "Lagerplatz", "Lagerplätze"),
      a.movements && formatCount(a.movements, "Buchung", "Buchungen"),
      a.inventoryChecks && formatCount(a.inventoryChecks, "Inventur", "Inventuren"),
    ].filter(Boolean);
    const updated = result.updated.items + result.updated.locations;
    setNotice(
      parts.length || updated
        ? `Sicherung eingespielt: ${parts.length ? `${parts.join(", ")} ergänzt` : "nichts ergänzt"}${updated ? `, ${updated} Stammdaten aktualisiert` : ""}.${EIGENSTAENDIG && !connected ? "" : " Beim nächsten Abgleich geht alles an den Heimserver."}`
        : "Sicherung geprüft: Alles aus der Datei ist auf diesem Gerät bereits vorhanden.",
    );
  }

  /** Ausnahme: Daten dieses Geräts vollständig durch die Sicherung ersetzen (z. B. bei einem fremden Testlager). */
  async function replaceDevice() {
    if (!pending || !canWrite) return;
    const s = pending;
    if (
      !(await askConfirm(
        `Alle Daten auf diesem Gerät durch die Sicherung ersetzen (${s.items.length} Artikel, ${s.movements.length} Buchungen)? Was nur auf diesem Gerät gespeichert und noch nicht synchronisiert ist, geht dabei verloren. Der Heimserver wird dadurch nicht verändert.`,
      ))
    )
      return;
    try {
      validateSnapshot(s);
      await db.transaction("rw", [db.items, db.locations, db.movements, db.meta, db.syncState, db.peers], async () => {
        const [mode, owner] = await Promise.all([db.meta.get("mode"), db.meta.get("writerSessionId")]);
        if (mode?.value !== "write" || owner?.value !== writerSessionId)
          throw new Error("Der Schreibmodus ist nicht mehr aktiv.");
        // Neuer lokaler Stand: beim nächsten WLAN-Abgleich wird alles gesendet, aber nichts gelöscht.
        await db.syncState.clear();
        await db.peers.clear();
        await db.items.clear();
        await db.locations.clear();
        await db.movements.clear();
        await db.items.bulkPut(s.items);
        await db.locations.bulkPut(s.locations);
        await db.movements.bulkPut(s.movements);
        await db.meta.bulkPut([
          { key: "categories", value: JSON.stringify(Array.isArray(s.categories) ? s.categories : []) },
          {
            key: "inventoryChecks",
            value: JSON.stringify(Array.isArray(s.inventoryChecks) ? s.inventoryChecks : []),
          },
          { key: "shoppingList", value: JSON.stringify(s.shoppingList || []) },
          { key: "receiptAliases", value: JSON.stringify(s.receiptAliases || []) },
          { key: "inventoryId", value: s.inventoryId },
          { key: "writer", value: person.trim() },
        ]);
      });
      notifyOtherTabs();
      noteBackup(s.publishedAt);
      reset();
      await refresh();
      setNotice("Die Daten dieses Geräts wurden durch die Sicherung ersetzt.");
    } catch (e) {
      setNotice(
        `Ersetzen fehlgeschlagen: ${e instanceof Error ? e.message : "Datenbankfehler"}. Es wurde nichts verändert.`,
      );
    }
  }

  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>{EIGENSTAENDIG ? "Sicherung und Abgleich" : "Synchronisieren"}</h2>
          <p>{EIGENSTAENDIG ? "Dein Lager liegt auf diesem Gerät" : "Im WLAN über den Heimserver"}</p>
        </div>
        <FileUp size={21} />
      </div>
      {!EIGENSTAENDIG && <HomeSyncBox />}
      <label className="formlabel">
        Bedienername für dieses Gerät
        <input
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          placeholder="z. B. Max (iPhone)"
          maxLength={100}
        />
        <small>
          Wird lokal gespeichert, bei neuen Buchungen in der Historie festgehalten und beim Abgleich als
          Gerätename angezeigt.
        </small>
      </label>

      <div className="homesync backupbox">
        <h3>
          <HardDrive size={16} /> Sicherung als Datei
        </h3>
        <p>
          {EIGENSTAENDIG && !connected
            ? "Löschst du die App oder verlierst das Gerät, ist auch das Lager weg. Speichere deshalb ab und zu eine Sicherung, zum Beispiel über „In Dateien sichern“. Mit ihr ziehst du auch auf ein neues Gerät um."
            : "Der Heimserver sichert bei jedem Abgleich automatisch (die letzten 30 Tage). Eine eigene Datei brauchst du nur zum Aufheben oder für ein Gerät ohne WLAN-Abgleich."}
        </p>
        <div className="backup-actions">
          <button className="secondary" onClick={() => void exportBackup()}>
            <Download size={16} /> Sicherung speichern
          </button>
          <label className={`secondary filebutton-inline${canWrite ? "" : " disabled"}`}>
            <FileUp size={16} /> Sicherung laden
            <input
              type="file"
              accept=".json,application/json"
              disabled={!canWrite}
              onChange={(e) => {
                void onFileChosen(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {!canWrite && <p className="backup-hint">Zum Laden einer Sicherung oben auf „Schreiben“ tippen.</p>}
        {pending && (
          <div className="preview">
            <strong>{fileName}</strong>
            <span>
              {pending.items.length} Artikel · {pending.locations.length} Lagerplätze ·{" "}
              {pending.movements.length} Buchungen · Stand{" "}
              {new Date(pending.publishedAt).toLocaleString("de-DE")}
            </span>
            {differentInventory && (
              <span className="backup-warning">
                Diese Sicherung stammt aus einem anderen Lager als die Daten auf diesem Gerät.
              </span>
            )}
            <span>
              <b>Einspielen</b> ergänzt alles, was auf diesem Gerät fehlt – es geht nichts verloren.
            </span>
            <div className="actions">
              <button className="primary" onClick={() => void mergeIntoDevice()}>
                Einspielen
              </button>
              <button className="secondary" onClick={() => void replaceDevice()}>
                Gerät ersetzen
              </button>
              <button className="secondary" onClick={reset}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </div>

      {PeerBox && <PeerBox />}
      {EIGENSTAENDIG && (
        <details className="homeserver-option" open={connected || undefined}>
          <summary>Mit Heimserver verbinden (auf Wunsch)</summary>
          <p>
            Damit teilst du dein Lager mit PC, iPhone, iPad und Android im eigenen WLAN. Du brauchst dafür den
            Heimserver ab Version 1.8.0 auf einem Linux-PC. Sobald er verbunden ist, läuft der Abgleich nur noch über ihn, und
            der Abgleich per QR-Code wird auf diesem Gerät ausgeschaltet.
          </p>
          <ol>
            <li>
              In Safari <code>http://&lt;PC-Name&gt;.local:8080</code> öffnen und dort nur <b>Schritt 1</b> ausführen: das
              Zertifikat laden, installieren und ihm vertrauen.
            </li>
            <li>
              Hier die Adresse <code>https://&lt;PC-Name&gt;.local:8443</code> und den Sync-Schlüssel eintragen. Beides zeigt am
              PC <code>mb-logistics-heimserver --info</code>.
            </li>
            <li>Fragt das Gerät nach dem Zugriff auf das lokale Netzwerk, erlauben.</li>
          </ol>
          <HomeSyncBox />
        </details>
      )}
      {!EIGENSTAENDIG && (
        <>
      <p className="mobile-help">
        <strong>Neues iPhone oder iPad:</strong> In Safari die Einrichtungsseite des Heimservers öffnen (
        <code>http://&lt;PC-Name&gt;.local:8080</code>) und den Schritten folgen. Danach startet die App vom
        Home-Bildschirm und funktioniert offline.
      </p>
      <p className="mobile-help">
        <strong>Weiterer Linux-PC mit demselben Lager:</strong> Wie du ihn verbindest, steht im Handbuch in
        Kapitel 13.1.
      </p>
        </>
      )}
      {!ready && (
        <button className="primary fullbutton" onClick={createNewInventory}>
          <PackagePlus size={17} /> Neuen Lagerbestand anlegen
        </button>
      )}
    </section>
  );
}
