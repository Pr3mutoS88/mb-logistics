import { Suspense, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ScanLine, X } from "lucide-react";
import { db, type Item, type Location } from "../db";
import { iso, useInventory } from "../state/InventoryContext";
import { formatQuantity } from "../quantity";
import { lazyNamed } from "../lazy";
import type { BarcodeResult } from "./barcode";

// Kamera und Barcode-Erkennung erst laden, wenn wirklich gescannt wird.
const ScanDialog = lazyNamed<{ title?: string; onResult: (result: BarcodeResult) => void; onClose: () => void }>(
  () => import("./ScanDialog"),
  "ScanDialog",
);
import { findItemByBarcode, findLocationByLabel, isLocationLabel } from "./labels";

type Step =
  | { kind: "scan" }
  | { kind: "item"; item: Item }
  | { kind: "teach"; code: string }
  | { kind: "message"; text: string };

/**
 * Ablauf nach dem Scannen:
 * - Produkt-Barcode bekannt → Artikel (im Bestand: gleich Einlagern/Entnehmen anbieten)
 * - Produkt-Barcode unbekannt → „Anlernen“: einmal den Artikel auswählen, der Barcode wird gespeichert
 * - Lagerplatz-Etikett → Lagerplatz
 */
export function ScanFlow({
  mode,
  onItem,
  onLocation,
  onClose,
}: {
  mode: "stock" | "inventory";
  onItem: (item: Item, action?: "receipt" | "issue") => void;
  onLocation: (location: Location) => void;
  onClose: () => void;
}) {
  const { items, locations, canWrite, withWriteTransaction, person, refresh, stock, setNotice } = useInventory();
  const [step, setStep] = useState<Step>({ kind: "scan" });

  function handle(result: BarcodeResult) {
    if (isLocationLabel(result.text)) {
      const location = findLocationByLabel(result.text, locations);
      if (!location) return setStep({ kind: "message", text: `Kein Lagerplatz zum Etikett „${result.text}“ gefunden.` });
      onLocation(location);
      return onClose();
    }
    const item = findItemByBarcode(result.text, items);
    if (item) {
      if (mode === "inventory" || !canWrite) {
        onItem(item);
        return onClose();
      }
      return setStep({ kind: "item", item });
    }
    setStep({ kind: "teach", code: result.text });
  }

  if (step.kind === "scan")
    return (
      <Suspense fallback={null}>
        <ScanDialog onResult={handle} onClose={onClose} />
      </Suspense>
    );

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="confirm-modal scan-modal" role="dialog" aria-modal="true" aria-labelledby="scanflow-title">
        <div className="confirm-heading">
          <div className="confirm-mark">
            <ScanLine size={21} />
          </div>
          <div>
            <h2 id="scanflow-title">
              {step.kind === "item" ? step.item.name : step.kind === "teach" ? "Unbekannter Barcode" : "Scannen"}
            </h2>
            <p>
              {step.kind === "item"
                ? `Bestand: ${formatQuantity(stock.totalFor(step.item.id))} ${step.item.unit}`
                : step.kind === "teach"
                  ? `Code ${step.code}`
                  : ""}
            </p>
          </div>
          <button className="iconbtn" aria-label="Schließen" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {step.kind === "message" && (
          <>
            <div className="confirm-message">{step.text}</div>
            <div className="confirm-actions">
              <button className="secondary" onClick={onClose}>
                Schließen
              </button>
              <button className="primary" onClick={() => setStep({ kind: "scan" })}>
                Erneut scannen
              </button>
            </div>
          </>
        )}
        {step.kind === "item" && (
          <div className="confirm-actions scan-item-actions">
            <button
              className="primary"
              onClick={() => {
                onItem(step.item, "receipt");
                onClose();
              }}
            >
              <ArrowDownToLine size={16} /> Einlagern
            </button>
            <button
              className="secondary"
              disabled={stock.totalFor(step.item.id) <= 0}
              onClick={() => {
                onItem(step.item, "issue");
                onClose();
              }}
            >
              <ArrowUpFromLine size={16} /> Entnehmen
            </button>
          </div>
        )}
        {step.kind === "teach" && (
          <TeachBarcode
            code={step.code}
            items={items}
            canWrite={canWrite}
            onCancel={onClose}
            onRescan={() => setStep({ kind: "scan" })}
            onSave={async (item) => {
              const other = findItemByBarcode(step.code, items);
              if (other && other.id !== item.id)
                return setStep({ kind: "message", text: `Der Barcode gehört bereits zu „${other.name}“.` });
              const updated = { ...item, barcode: step.code, updatedAt: iso(), updatedBy: person.trim() || undefined };
              if (!(await withWriteTransaction(() => db.items.put(updated)))) return;
              await refresh();
              setNotice(`Barcode ${step.code} gespeichert: ${item.name}. Ab jetzt genügt ein Scan.`);
              if (mode === "inventory") {
                onItem(updated);
                onClose();
              } else setStep({ kind: "item", item: updated });
            }}
          />
        )}
      </section>
    </div>
  );
}

function TeachBarcode({
  code,
  items,
  canWrite,
  onSave,
  onCancel,
  onRescan,
}: {
  code: string;
  items: Item[];
  canWrite: boolean;
  onSave: (item: Item) => void;
  onCancel: () => void;
  onRescan: () => void;
}) {
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState("");
  const matches = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("de-DE");
    return items
      .filter((i) => !q || `${i.name} ${i.sku}`.toLocaleLowerCase("de-DE").includes(q))
      .sort((a, b) => Number(Boolean(a.barcode)) - Number(Boolean(b.barcode)) || a.name.localeCompare(b.name, "de"))
      .slice(0, 50);
  }, [items, search]);
  if (!canWrite)
    return (
      <>
        <div className="confirm-message">
          Dieser Barcode ist noch keinem Artikel zugeordnet. Zum Zuordnen oben auf „Schreiben“ tippen und erneut
          scannen.
        </div>
        <div className="confirm-actions">
          <button className="secondary" onClick={onCancel}>
            Schließen
          </button>
        </div>
      </>
    );
  return (
    <div className="scan-teach">
      <p>Welcher Artikel ist das? Der Barcode wird beim Artikel gespeichert – ab dann genügt ein Scan.</p>
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Artikel suchen"
        aria-label="Artikel suchen"
        autoComplete="off"
      />
      <div className="scan-teach-list" role="listbox" aria-label="Artikel">
        {matches.map((i) => (
          <button
            key={i.id}
            role="option"
            aria-selected={chosen === i.id}
            className={chosen === i.id ? "chosen" : ""}
            onClick={() => setChosen(i.id)}
          >
            <strong>{i.name}</strong>
            <small>
              {i.sku}
              {i.barcode ? ` · hat schon Barcode ${i.barcode}` : ""}
            </small>
          </button>
        ))}
        {!matches.length && <p className="empty">Kein Artikel gefunden. Neue Artikel legst du unter „Stammdaten“ an.</p>}
      </div>
      <div className="confirm-actions">
        <button className="secondary" onClick={onRescan}>
          Erneut scannen
        </button>
        <button
          className="primary"
          disabled={!chosen}
          onClick={() => {
            const item = items.find((i) => i.id === chosen);
            if (item) onSave(item);
          }}
        >
          Barcode {code} zuordnen
        </button>
      </div>
    </div>
  );
}
