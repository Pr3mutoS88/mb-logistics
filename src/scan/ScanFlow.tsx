import { Suspense, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ScanLine, Undo2, X } from "lucide-react";
import { db, type Item, type Location, type Movement } from "../db";
import { planReversal } from "../domain/reversal";
import { formatDateOnly, nextIssue } from "../domain/stock";
import { iso, uid, useInventory } from "../state/InventoryContext";
import { formatQuantity, roundQuantity } from "../quantity";
import { lazyNamed } from "../lazy";
import type { BarcodeResult } from "./barcode";

// Kamera und Barcode-Erkennung erst laden, wenn wirklich gescannt wird.
const ScanDialog = lazyNamed<{
  title?: string;
  onResult: (result: BarcodeResult) => void;
  onClose: () => void;
}>(() => import("./ScanDialog"), "ScanDialog");
import {
  barcodeFields,
  findItemByBarcode,
  findLocationByLabel,
  itemBarcodes,
  isLocationLabel,
} from "./labels";

type Step =
  | { kind: "scan" }
  | { kind: "item"; item: Item }
  | { kind: "teach"; code: string }
  | { kind: "message"; text: string };

/**
 * Ablauf nach dem Scannen:
 * - Produkt-Barcode bekannt → Artikel (im Bestand: „1 entnehmen“ sofort, sonst Einlagern/Entnehmen mit Dialog)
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
  const {
    items,
    locations,
    sortedLocations,
    movements,
    canWrite,
    withWriteTransaction,
    person,
    refresh,
    stock,
    stockIndex,
    setNotice,
  } = useInventory();
  const [step, setStep] = useState<Step>({ kind: "scan" });

  // „1 entnehmen“: gebuchte Entnahmen seit dem Scan (für Anzeige und Rückgängig) und Sperre gegen Doppeltippen
  const [taken, setTaken] = useState<Movement[]>([]);
  const [quickError, setQuickError] = useState("");
  const busyRef = useRef(false);

  async function quickBook(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setQuickError("");
    try {
      await action();
    } finally {
      busyRef.current = false;
    }
  }
  const takeOne = (item: Item) =>
    quickBook(async () => {
      const from = nextIssue(
        stockIndex,
        item.id,
        sortedLocations.map((l) => l.id),
      );
      if (!from) return setQuickError("Kein Bestand zum Entnehmen.");
      const movement: Movement = {
        id: uid(),
        itemId: item.id,
        locationId: from.locationId,
        kind: "issue",
        quantityDelta: -from.quantity,
        note: "Entnahme per Scan",
        occurredAt: iso(),
        operatorName: person.trim() || undefined,
        ...(from.expiryDate ? { expiryDate: from.expiryDate } : {}),
      };
      if (!(await withWriteTransaction(() => db.movements.add(movement))))
        return setQuickError("Die Entnahme wurde nicht gespeichert.");
      await refresh();
      setTaken((list) => [...list, movement]);
      setNotice(`Entnommen: ${formatQuantity(from.quantity)} ${item.unit} ${item.name}.`);
    });
  const undoLast = (item: Item) =>
    quickBook(async () => {
      const last = taken[taken.length - 1];
      if (!last) return;
      const plan = planReversal(last, movements, {
        now: iso(),
        operatorName: person.trim() || undefined,
        newId: uid,
        itemName: item.name,
      });
      if (!plan.ok) return setQuickError(plan.reason);
      if (!(await withWriteTransaction(() => db.movements.bulkAdd(plan.movements))))
        return setQuickError("Das Storno wurde nicht gespeichert.");
      await refresh();
      setTaken((list) => list.slice(0, -1));
      setNotice(`Entnahme zurückgenommen: ${item.name}.`);
    });
  const scanAgain = () => {
    setTaken([]);
    setQuickError("");
    setStep({ kind: "scan" });
  };

  function handle(result: BarcodeResult) {
    if (isLocationLabel(result.text)) {
      const location = findLocationByLabel(result.text, locations);
      if (!location)
        return setStep({ kind: "message", text: `Kein Lagerplatz zum Etikett „${result.text}“ gefunden.` });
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
      <section
        className="confirm-modal scan-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scanflow-title"
      >
        <div className="confirm-heading">
          <div className="confirm-mark">
            <ScanLine size={21} />
          </div>
          <div>
            <h2 id="scanflow-title">
              {step.kind === "item"
                ? step.item.name
                : step.kind === "teach"
                  ? "Unbekannter Barcode"
                  : "Scannen"}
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
          <>
            <TakeOne
              item={step.item}
              from={nextIssue(
                stockIndex,
                step.item.id,
                sortedLocations.map((l) => l.id),
              )}
              locations={locations}
              taken={taken}
              error={quickError}
              onTake={() => void takeOne(step.item)}
              onUndo={() => void undoLast(step.item)}
            />
            <div className="confirm-actions scan-item-actions">
              <button
                className="secondary"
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
                <ArrowUpFromLine size={16} /> Andere Menge
              </button>
              <button className="secondary" onClick={scanAgain}>
                <ScanLine size={16} /> Weiter scannen
              </button>
            </div>
          </>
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
              const codes = [...itemBarcodes(item), step.code];
              const updated = {
                ...item,
                ...barcodeFields(codes),
                updatedAt: iso(),
                updatedBy: person.trim() || undefined,
              };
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

/** „1 entnehmen“ ohne Buchungsdialog, mit Lagerplatz und MHD der nächsten Einheit und Rückgängig. */
function TakeOne({
  item,
  from,
  locations,
  taken,
  error,
  onTake,
  onUndo,
}: {
  item: Item;
  from: ReturnType<typeof nextIssue>;
  locations: Location[];
  taken: Movement[];
  error: string;
  onTake: () => void;
  onUndo: () => void;
}) {
  const place = from && locations.find((l) => l.id === from.locationId);
  const total = taken.reduce((sum, m) => roundQuantity(sum - m.quantityDelta), 0);
  return (
    <div className="scan-take-one">
      <button className="primary" disabled={!from} onClick={onTake}>
        <strong>
          <ArrowUpFromLine size={18} /> {formatQuantity(from ? from.quantity : 1)} entnehmen
        </strong>
        <small>
          {from
            ? `${place ? `${place.code} – ${place.name}` : ""}${from.expiryDate ? ` · MHD ${formatDateOnly(from.expiryDate)}` : ""}`
            : "Kein Bestand"}
        </small>
      </button>
      {taken.length > 0 && (
        <p role="status">
          <span>
            {formatQuantity(total)} {item.unit} entnommen
          </span>
          <button className="linkbutton" onClick={onUndo}>
            <Undo2 size={14} /> Rückgängig
          </button>
        </p>
      )}
      {error && (
        <p className="difference" role="alert">
          {error}
        </p>
      )}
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
      .sort(
        (a, b) =>
          Number(Boolean(a.barcode)) - Number(Boolean(b.barcode)) || a.name.localeCompare(b.name, "de"),
      )
      .slice(0, 50);
  }, [items, search]);
  if (!canWrite)
    return (
      <>
        <div className="confirm-message">
          Dieser Barcode ist noch keinem Artikel zugeordnet. Zum Zuordnen oben auf „Schreiben“ tippen und
          erneut scannen.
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
      <p>
        Welcher Artikel ist das? Der Barcode wird beim Artikel gespeichert – ab dann genügt ein Scan.
        Vorhandene Barcodes bleiben erhalten.
      </p>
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
              {itemBarcodes(i).length ? ` · hat schon ${itemBarcodes(i).join(", ")}` : ""}
            </small>
          </button>
        ))}
        {!matches.length && (
          <p className="empty">Kein Artikel gefunden. Neue Artikel legst du unter „Stammdaten“ an.</p>
        )}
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
