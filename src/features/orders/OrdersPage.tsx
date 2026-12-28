import { Suspense, useState, type FormEvent } from "react";
import { readText, writeText } from "../../state/storage";
import {
  Archive,
  Download,
  X,
  ShoppingCart,
  FileText,
  Check,
  PackageCheck,
  Plus,
  Trash2,
} from "lucide-react";
import { ItemIllustration } from "../../components/ItemIllustration";
import { formatQuantity, formatQuantityInput, parseQuantity, roundQuantity } from "../../quantity";
import { localDateStamp } from "../../dateUtils";
import { downloadBlob } from "../../download";
import { uid, useInventory } from "../../state/InventoryContext";
import { addShoppingEntry, isFreeEntry, refreshFromNeeds } from "../../state/shoppingList";
import { QuantityInput } from "../../ui/QuantityInput";
import { lazyNamed } from "../../lazy";
import { useHomeSync } from "../../sync/SyncContext";
import { EIGENSTAENDIG } from "../../variante";

const ReceivingDialog = lazyNamed<{ onClose: () => void }>(
  () => import("../receiving/ReceivingDialog"),
  "ReceivingDialog",
);

const NEEDS_OPEN_KEY = "mb-logistics-needs-open";

export function OrdersPage() {
  const connected = Boolean(useHomeSync().settings.key);
  const { items, purchaseItems, lowStock, setNotice, stock, shoppingList, updateShoppingList, canWrite } =
    useInventory();
  const lowIds = new Set(lowStock.map((i) => i.id));
  const [receivingOpen, setReceivingOpen] = useState(false);
  const [needsOpen, setNeedsOpen] = useState(() => readText(NEEDS_OPEN_KEY) === "1");
  const { totalFor } = stock;
  const [newName, setNewName] = useState("");
  const [newQuantity, setNewQuantity] = useState("");
  const itemById = new Map(items.map((i) => [i.id, i]));
  // Einträge, deren Artikel gelöscht wurde, werden nicht angezeigt.
  const entries = shoppingList.filter((row) => isFreeEntry(row) || itemById.has(row.itemId));
  const doneFree = entries.filter((row) => row.checked && isFreeEntry(row));
  async function createShoppingList() {
    const needs = purchaseItems.map((item) => ({
      itemId: item.id,
      quantity: roundQuantity(Math.max(0, item.targetStock - totalFor(item.id))),
    }));
    let count = 0;
    await updateShoppingList((rows) => {
      const next = refreshFromNeeds(rows, needs);
      count = next.length;
      return next;
    });
    setNotice(`Kaufliste aktualisiert: ${count} ${count === 1 ? "Eintrag" : "Einträge"}.`);
  }
  async function addEntry(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const quantity = newQuantity.trim() ? parseQuantity(newQuantity) : undefined;
    if (quantity !== undefined && !(quantity > 0))
      return setNotice("Bitte eine Menge größer 0 eingeben, z. B. 2 oder 0,5.");
    // Die Kennung einmal erzeugen: updateShoppingList wendet die Änderung auf Anzeige und Datenbank an.
    const id = uid();
    await updateShoppingList((rows) => addShoppingEntry(rows, { name, quantity }, items, () => id));
    setNewName("");
    setNewQuantity("");
    setNotice(`„${name}“ steht auf der Kaufliste.`);
  }
  function updateShoppingListItem(itemId: string, patch: Partial<{ quantity: number; checked: boolean }>) {
    void updateShoppingList((rows) =>
      rows.map((row) => (row.itemId === itemId ? { ...row, ...patch } : row)),
    );
  }
  function removeShoppingListItem(itemId: string) {
    void updateShoppingList((rows) => rows.filter((row) => row.itemId !== itemId));
  }
  function setAllChecked(checked: boolean) {
    void updateShoppingList((rows) =>
      rows.map((row) => (row.checked === checked ? row : { ...row, checked })),
    );
  }
  function exportShoppingList(format: "txt" | "csv") {
    const rows = entries.map((row) => {
      const item = itemById.get(row.itemId);
      return {
        name: item?.name || row.name || "",
        category: item?.category || "",
        unit: item?.unit || "",
        quantity: row.quantity,
        checked: row.checked,
      };
    });
    const stamp = new Date().toLocaleDateString("de-DE");
    const csvCell = (value: string) => {
      const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const content =
      format === "txt"
        ? [
            `MB Logistics – Kaufliste`,
            `Erstellt am: ${stamp}`,
            "",
            ...rows.map(
              (r) =>
                `${r.checked ? "[x]" : "[ ]"} ${formatQuantity(r.quantity)}${r.unit ? ` ${r.unit}` : ""} × ${r.name}${r.category ? ` (${r.category})` : ""}`,
            ),
          ].join("\n")
        : [
            "Erledigt;Artikel;Kategorie;Menge;Einheit",
            ...rows.map((r) =>
              [r.checked ? "Ja" : "Nein", r.name, r.category || "Ohne Kategorie", formatQuantityInput(r.quantity), r.unit]
                .map((v) => csvCell(String(v)))
                .join(";"),
            ),
          ].join("\r\n");
    const blob = new Blob([`\ufeff${content}`], {
      type: format === "txt" ? "text/plain;charset=utf-8" : "text/csv;charset=utf-8",
    });
    downloadBlob(blob, `kaufliste-${localDateStamp()}.${format}`);
    setNotice(`Kaufliste als ${format.toUpperCase()} exportiert.`);
  }
  return (
    <>
      <section className="panel shopping-panel">
        <div className="heading">
          <div>
            <h2>Kaufliste</h2>
            <p>
              {entries.filter((x) => x.checked).length} von {entries.length} erledigt
            </p>
          </div>
          <ShoppingCart size={21} />
        </div>
        <div className="shopping-actions shopping-create">
          <button className="primary" onClick={() => void createShoppingList()}>
            <ShoppingCart size={17} /> Kaufliste erstellen / aktualisieren
          </button>
          <span>
            Übernimmt die Mengen aus dem Nachkaufbedarf ({purchaseItems.length} Artikel). Abhakstatus und von
            Hand hinzugefügte Einträge bleiben erhalten.
          </span>
        </div>
        <form className="shopping-add" onSubmit={(e) => void addEntry(e)}>
          <input
            list="shopping-items"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Artikel oder freier Text"
            aria-label="Eintrag hinzufügen"
            maxLength={200}
            autoComplete="off"
          />
          <datalist id="shopping-items">
            {items.map((i) => (
              <option key={i.id} value={i.name} />
            ))}
          </datalist>
          <input
            className="shopping-add-quantity"
            value={newQuantity}
            onChange={(e) => setNewQuantity(e.target.value)}
            placeholder="Menge"
            aria-label="Menge des neuen Eintrags"
            inputMode="decimal"
            autoComplete="off"
          />
          <button className="secondary" type="submit" disabled={!newName.trim()}>
            <Plus size={16} /> Hinzufügen
          </button>
        </form>
        {entries.length > 0 && (
          <div className="shopping-progress">
            <i
              style={{
                width: `${Math.round((entries.filter((x) => x.checked).length / entries.length) * 100)}%`,
              }}
            />
          </div>
        )}
        {entries.map((row) => {
          const item = itemById.get(row.itemId);
          const name = item?.name || row.name || "";
          return (
            <article className={`shopping-row ${row.checked ? "shopping-done" : ""}`} key={row.itemId}>
              <label className="shopping-check">
                <input
                  type="checkbox"
                  checked={row.checked}
                  onChange={(e) => updateShoppingListItem(row.itemId, { checked: e.target.checked })}
                />
                {item && <ItemIllustration item={item} />}
                <span>
                  <strong>{name}</strong>
                  <small>{item ? item.category || "Ohne Kategorie" : "Freier Eintrag"}</small>
                </span>
              </label>
              <div className="shopping-quantity">
                <QuantityInput
                  aria-label={`Menge ${name}`}
                  value={row.quantity}
                  onChange={(quantity) => updateShoppingListItem(row.itemId, { quantity })}
                />
                {item && <small>{item.unit}</small>}
              </div>
              <button
                className="secondary iconbutton"
                title="Aus Kaufliste entfernen"
                onClick={() => removeShoppingListItem(row.itemId)}
              >
                <X size={16} />
              </button>
            </article>
          );
        })}
        {!entries.length && (
          <p className="empty">
            Noch keine Kaufliste. Erstelle sie oben aus dem Nachkaufbedarf oder füge Einträge von Hand hinzu.
          </p>
        )}
        {entries.some((x) => x.checked && !isFreeEntry(x)) && (
          <div className="shopping-actions shopping-receive">
            <button className="primary" disabled={!canWrite} onClick={() => setReceivingOpen(true)}>
              <PackageCheck size={17} /> Einkauf einlagern
            </button>
            <span>
              {canWrite
                ? "Übernimmt die abgehakten Artikel in den Wareneingang – dort Lagerplatz und MHD prüfen und buchen."
                : "Zum Einlagern oben auf „Schreiben“ tippen."}
            </span>
          </div>
        )}
        {receivingOpen && (
          <Suspense fallback={null}>
            <ReceivingDialog onClose={() => setReceivingOpen(false)} />
          </Suspense>
        )}
        {doneFree.length > 0 && (
          <div className="shopping-actions">
            <button
              className="secondary"
              onClick={() => {
                const done = new Set(doneFree.map((row) => row.id));
                void updateShoppingList((rows) => rows.filter((row) => !done.has(row.id)));
              }}
            >
              <Trash2 size={16} /> Abgehakte freie Einträge entfernen ({doneFree.length})
            </button>
          </div>
        )}
        <div className="shopping-actions">
          <button className="secondary" disabled={!entries.length} onClick={() => exportShoppingList("txt")}>
            <FileText size={16} /> Als Text exportieren
          </button>
          <button className="secondary" disabled={!entries.length} onClick={() => exportShoppingList("csv")}>
            <Download size={16} /> Als Tabelle (CSV) exportieren
          </button>
          <button className="secondary" disabled={!entries.length} onClick={() => setAllChecked(true)}>
            <Check size={16} /> Alle abhaken
          </button>
          <button className="secondary" disabled={!entries.length} onClick={() => setAllChecked(false)}>
            Alle zurücksetzen
          </button>
        </div>
        <p className="analysis-note">
          {(!EIGENSTAENDIG || connected) &&
            "Die Kaufliste wird beim Synchronisieren mit allen Geräten abgeglichen – was im Laden abgehakt wird, sehen die anderen nach dem nächsten Abgleich. "}
          Abhaken oder Mengen ändern verändert den Lagerbestand
          nicht und geht auch im Lesemodus.
        </p>
      </section>
      <section className="panel needs-panel">
        <details
          className="needs-details"
          open={needsOpen}
          onToggle={(e) => {
            const open = (e.currentTarget as HTMLDetailsElement).open;
            setNeedsOpen(open);
            writeText(NEEDS_OPEN_KEY, open ? "1" : "0");
          }}
        >
          <summary>
            <span className="needs-title">
              <Archive size={18} /> Nachkaufbedarf
            </span>
            <small>
              {purchaseItems.length} Artikel unter Zielbestand · davon{" "}
              {purchaseItems.filter((i) => lowIds.has(i.id)).length} am oder unter Mindestbestand
            </small>
          </summary>
          {purchaseItems.map((i) => (
            <article className="order" key={i.id}>
              <div className="order-product">
                <ItemIllustration item={i} />
                <div>
                  <strong>{i.name}</strong>
                  <span>
                    {i.sku} · Bestand {formatQuantity(totalFor(i.id))} {i.unit}
                  </span>
                  <small>
                    {i.category || "Ohne Kategorie"}
                    {lowIds.has(i.id) && <em className="below-minimum"> · Mindestbestand erreicht</em>}
                  </small>
                </div>
              </div>
              <div className="orderqty">
                <small>Zu kaufen</small>
                <b>
                  {formatQuantity(Math.max(0, roundQuantity(i.targetStock - totalFor(i.id))))} {i.unit}
                </b>
              </div>
            </article>
          ))}
          {!purchaseItems.length && <p className="empty">Aktuell muss nichts gekauft werden.</p>}
        </details>
      </section>
    </>
  );
}
