import { useMemo, useState } from "react";
import { HardDrive } from "lucide-react";
import { backupReminder, loadBackupLater, saveBackupLater } from "../state/backupFile";
import { useInventory } from "../state/InventoryContext";
import { useHomeSync } from "../sync/SyncContext";

/** Eigenständige App: Ohne Heimserver liegen die Daten nur auf diesem Gerät. Erinnert an die Sicherung als Datei. */
export function BackupReminder() {
  const { movements, lastBackup, exportBackup } = useInventory();
  const { lastOk } = useHomeSync();
  const [later, setLater] = useState(loadBackupLater);
  const saved = lastBackup > lastOk ? lastBackup : lastOk;
  const days = useMemo(() => backupReminder(movements, { saved, later }), [movements, saved, later]);
  if (days === null) return null;
  return (
    <div className="update-banner" role="status">
      <span>
        <HardDrive size={16} />{" "}
        {saved ? `Letzte Sicherung vor ${days} Tagen.` : "Noch keine Sicherung gespeichert."}
      </span>
      <div>
        <button className="primary" onClick={() => void exportBackup()}>
          Sicherung speichern
        </button>
        <button
          className="secondary"
          onClick={() => {
            const now = new Date().toISOString();
            saveBackupLater(now);
            setLater(now);
          }}
        >
          Später
        </button>
      </div>
    </div>
  );
}
