import { Suspense, useState } from "react";
import { readText, writeText } from "../../state/storage";
import { Archive, Download, X, ShoppingCart, FileText, Check, PackageCheck } from "lucide-react";
import { ItemIllustration } from "../../components/ItemIllustration";
import { formatQuantity, roundQuantity } from "../../quantity";
import { localDateStamp } from "../../dateUtils";
import { downloadBlob } from "../../download";
import { useInventory } from "../../state/InventoryContext";
import { QuantityInput } from "../../ui/QuantityInput";
import { lazyNamed } from "../../lazy";

const ReceivingDialog = lazyNamed<{ onClose: () => void }>(() => import("../receiving/ReceivingDialog"), "ReceivingDialog");

const NEEDS_OPEN_KEY = "mb-logistics-needs-open";

export function OrdersPage() {
  const { items, purchaseItems, lowStock, setNotice, stock, shoppingList, updateShoppingList, canWrite } = useInventory();
  const lowIds = new Set(lowStock.map((i) => i.id));
  const [receivingOpen, setReceivingOpen] = useState(false);
  const [needsOpen, setNeedsOpen] = useState(() => readText(NEEDS_OPEN_KEY) === "1");
  const { totalFor } = stock;
  async function createShoppingList() {
    let count = 0;
    await updateShoppingList((rows) => {
      const current = new Map(rows.map((row) => [row.itemId, row]));
      const next = purchaseItems
        .map((item) => {
          const quantity = roundQuantity(Math.max(0, item.targetStock - totalFor(item.id)));
          const old = current.get(item.id);
          // Unveränderte Zeilen bleiben unverändert (wichtig für den Abgleich mit anderen Geräten).
          return old && old.quantity === quantity
            ? old
            : { id: item.id, itemId: item.id, quantity, checked: old?.checked || false };
        })
        .filter((row) => row.quantity > 0);
      count = next.length;
      return next;
    });
    setNotice(`Kaufliste aus den Kaufmengen erstellt: ${count} Artikel.`);
  }
  function updateShoppingListItem(itemId: string, patch: Partial<{ quantity: number; checked: boolean }>) {
    void updateShoppingList((rows) => rows.map((row) => (row.itemId === itemId ? { ...row, ...patch } : row)));
  }
  function removeShoppingListItem(itemId: string) {
    void updateShoppingList((rows) => rows.filter((row) => row.itemId !== itemId));
  }
  function setAllChecked(checked: boolean) {
    void updateShoppingList((rows) => rows.map((row) => (row.checked === checked ? row : { ...row, checked })));
  }
  function exportShoppingList(format: "txt" | "csv") {
    const rows = shoppingList
      .map((row) => ({
        item: items.find((i) => i.id === row.itemId),
        quantity: row.quantity,
        checked: row.checked,
      }))
      .filter((row) => row.item);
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
                `${r.checked ? "[x]" : "[ ]"} ${formatQuantity(r.quantity)} ${r.item!.unit} × ${r.item!.name}${r.item!.category ? ` (${r.item!.category})` : ""}`,
            ),
          ].join("\n")
        : [
            "Erledigt;Artikel;Kategorie;Menge;Einheit",
            ...rows.map((r) =>
              [
                r.checked ? "Ja" : "Nein",
                r.item!.name,
                r.item!.category || "Ohne Kategorie",
                String(r.quantity),
                r.item!.unit,
              ]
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
              {shoppingList.filter((x) => x.checked).length} von {shoppingList.length} erledigt
            </p>
          </div>
          <ShoppingCart size={21} />
        </div>
        <div className="shopping-actions shopping-create">
          <button className="primary" onClick={() => void createShoppingList()}>
            <ShoppingCart size={17} /> Kaufliste erstellen / aktualisieren
          </button>
          <span>
            Übernimmt die Mengen aus dem Nachkaufbedarf ({purchaseItems.length} Artikel). Abhakstatus bleibt erhalten.
          </span>
        </div>
        {shoppingList.length > 0 && (
          <div className="shopping-progress">
            <i
              style={{
                width: `${Math.round((shoppingList.filter((x) => x.checked).length / shoppingList.length) * 100)}%`,
              }}
            />
          </div>
        )}
        {shoppingList.map((row) => {
          const item = items.find((i) => i.id === row.itemId);
          if (!item) return null;
          return (
            <article className={`shopping-row ${row.checked ? "shopping-done" : ""}`} key={row.itemId}>
              <label className="shopping-check">
                <input
                  type="checkbox"
                  checked={row.checked}
                  onChange={(e) => updateShoppingListItem(row.itemId, { checked: e.target.checked })}
                />
                <ItemIllustration item={item} />
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.category || "Ohne Kategorie"}</small>
                </span>
              </label>
              <div className="shopping-quantity">
                <QuantityInput
                  aria-label={`Menge ${item.name}`}
                  value={row.quantity}
                  onChange={(quantity) => updateShoppingListItem(row.itemId, { quantity })}
                />
                <small>{item.unit}</small>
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
        {!shoppingList.length && (
          <p className="empty">Noch keine Kaufliste. Erstelle sie mit dem Knopf oben aus dem Nachkaufbedarf.</p>
        )}
        {shoppingList.some((x) => x.checked) && (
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
        <div className="shopping-actions">
          <button
            className="secondary"
            disabled={!shoppingList.length}
            onClick={() => exportShoppingList("txt")}
          >
            <FileText size={16} /> Als Text exportieren
          </button>
          <button
            className="secondary"
            disabled={!shoppingList.length}
            onClick={() => exportShoppingList("csv")}
          >
            <Download size={16} /> Als Tabelle (CSV) exportieren
          </button>
          <button
            className="secondary"
            disabled={!shoppingList.length}
            onClick={() => setAllChecked(true)}
          >
            <Check size={16} /> Alle abhaken
          </button>
          <button
            className="secondary"
            disabled={!shoppingList.length}
            onClick={() => setAllChecked(false)}
          >
            Alle zurücksetzen
          </button>
        </div>
        <p className="analysis-note">
          Die Kaufliste wird beim Synchronisieren mit allen Geräten abgeglichen – was im Laden abgehakt wird,
          sehen die anderen nach dem nächsten Abgleich. Abhaken oder Mengen ändern verändert den Lagerbestand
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
