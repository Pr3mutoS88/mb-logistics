import { useEffect, useMemo, useState } from "react";
import { ClipboardPaste, PackageCheck, ScanLine, Search, ShoppingCart, Trash2, X } from "lucide-react";
import { db, type Item, type Movement } from "../../db";
import { guessItems, itemHasExpiry, parseReceipt, quantityFor, receiptKey, type ReceiptAlias } from "../../domain/receipt";
import { formatQuantity, roundQuantity } from "../../quantity";
import { ScanFlow } from "../../scan/ScanFlow";
import { itemBarcodes } from "../../scan/labels";
import { iso, uid, useInventory } from "../../state/InventoryContext";
import { readText, writeText } from "../../state/storage";
import { QuantityInput } from "../../ui/QuantityInput";

type Position = {
  id: string;
  itemId: string;
  quantity: number;
  locationId: string;
  expiryDate: string;
  /** Woher die Position stammt (für den Buchungstext und die Kaufliste) */
  source: "scan" | "suche" | "beleg" | "kaufliste";
};
type Pending = { id: string; text: string; quantity: number; weightKg?: number; choice: string; remember: boolean };
type Draft = { positions: Position[]; pending: Pending[] };

const DRAFT_KEY = "mb-logistics-receiving-draft";

function loadDraft(): Draft {
  try {
    const d = JSON.parse(readText(DRAFT_KEY) || "null");
    if (d && Array.isArray(d.positions) && Array.isArray(d.pending)) return d;
  } catch {}
  return { positions: [], pending: [] };
}

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00`));

/**
 * Sammel-Wareneingang: mehrere Artikel nacheinander erfassen (Scan, Suche, Beleg, Kaufliste),
 * Lagerplatz wird vorgeschlagen, MHD ist bei MHD-Artikeln Pflicht – dann alles in einem Schritt buchen.
 * Der Entwurf bleibt auf dem Gerät erhalten, falls der Dialog geschlossen wird.
 */
export function ReceivingDialog({ onClose }: { onClose: () => void }) {
  const {
    items,
    sortedLocations,
    locations,
    movements,
    stock,
    canWrite,
    person,
    receiptAliases,
    saveReceiptAliases,
    shoppingList,
    updateShoppingList,
    withWriteTransaction,
    refresh,
    askConfirm,
    showResult,
    setNotice,
  } = useInventory();
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [mode, setMode] = useState<"" | "suche" | "beleg">("");
  const [search, setSearch] = useState("");
  const [receiptText, setReceiptText] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [keepScanning, setKeepScanning] = useState(true);
  const [removeFromList, setRemoveFromList] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => writeText(DRAFT_KEY, JSON.stringify(draft)), [draft]);
  /** Entwurf sofort leeren – auch im Speicher, weil der Dialog danach gleich geschlossen wird. */
  const clearDraft = () => {
    const empty: Draft = { positions: [], pending: [] };
    writeText(DRAFT_KEY, JSON.stringify(empty));
    setDraft(empty);
  };

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // Artikel mit MHD-Buchungen einmal ermitteln statt für jede Position alle Buchungen zu durchsuchen
  const expiryMovements = useMemo(
    () => movements.filter((m) => m.expiryDate).map((m) => ({ itemId: m.itemId, expiryDate: m.expiryDate })),
    [movements],
  );
  const needsExpiryDate = (item: Item) => itemHasExpiry(item, expiryMovements);
  const aliasByKey = useMemo(() => new Map(receiptAliases.map((a) => [a.id, a])), [receiptAliases]);
  const checkedShopping = shoppingList.filter((r) => r.checked && itemById.has(r.itemId));

  /** Bisheriger Platz mit dem meisten Bestand, sonst der Platz des letzten Wareneingangs. Volle Plätze nie. */
  function suggestLocation(itemId: string): string {
    const usable = sortedLocations.filter((l) => !l.isFull);
    const withStock = usable
      .map((l) => ({ l, q: stock.byLocation(itemId, l.id) }))
      .filter((x) => x.q > 0)
      .sort((a, b) => b.q - a.q);
    if (withStock.length) return withStock[0].l.id;
    const lastReceipt = movements.find(
      (m) => m.itemId === itemId && m.quantityDelta > 0 && usable.some((l) => l.id === m.locationId),
    );
    return lastReceipt?.locationId || "";
  }

  function addPositions(entries: Array<{ item: Item; quantity: number; source: Position["source"] }>) {
    setDraft((d) => {
      const positions = [...d.positions];
      for (const { item, quantity, source } of entries) {
        // Gleicher Artikel ohne abweichendes MHD → Menge erhöhen statt neue Zeile
        const same = positions.find((p) => p.itemId === item.id && !p.expiryDate);
        if (same) same.quantity = roundQuantity(same.quantity + quantity);
        else
          positions.push({
            id: uid(),
            itemId: item.id,
            quantity,
            locationId: suggestLocation(item.id),
            expiryDate: "",
            source,
          });
      }
      return { ...d, positions: positions.map((p) => ({ ...p })) };
    });
  }
  const updatePosition = (id: string, patch: Partial<Position>) =>
    setDraft((d) => ({ ...d, positions: d.positions.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const removePosition = (id: string) =>
    setDraft((d) => ({ ...d, positions: d.positions.filter((p) => p.id !== id) }));
  /** Gleiche Position noch einmal mit anderem MHD (z. B. zwei Packungen mit verschiedenem Datum). */
  const splitPosition = (p: Position) =>
    setDraft((d) => {
      const index = d.positions.findIndex((x) => x.id === p.id);
      const copy: Position = { ...p, id: uid(), quantity: 1, expiryDate: "" };
      const positions = [...d.positions];
      positions.splice(index + 1, 0, copy);
      if (p.quantity > 1) positions[index] = { ...p, quantity: roundQuantity(p.quantity - 1) };
      return { ...d, positions };
    });

  function readReceipt() {
    const lines = parseReceipt(receiptText);
    if (!lines.length)
      return setMessage("Im eingefügten Text wurden keine Positionen gefunden. Bitte den Text des Belegs vollständig kopieren.");
    const known: Array<{ item: Item; quantity: number; source: Position["source"] }> = [];
    const pending: Pending[] = [];
    let ignored = 0;
    for (const line of lines) {
      const alias = aliasByKey.get(line.key);
      if (alias?.ignore) {
        ignored++;
        continue;
      }
      const item = alias?.itemId ? itemById.get(alias.itemId) : undefined;
      if (item) known.push({ item, quantity: quantityFor(line, item), source: "beleg" });
      else {
        const guess = guessItems(line.text, items, 1)[0];
        pending.push({
          id: uid(),
          text: line.text,
          quantity: line.quantity,
          weightKg: line.weightKg,
          choice: guess && guess.score >= 3 ? guess.item.id : "",
          remember: true,
        });
      }
    }
    addPositions(known);
    setDraft((d) => ({ ...d, pending: [...d.pending, ...pending] }));
    setReceiptText("");
    setMode("");
    setMessage(
      `${lines.length} Belegzeilen gelesen: ${known.length} automatisch erkannt, ${pending.length} zum Zuordnen` +
        (ignored ? `, ${ignored} ignoriert` : "") +
        ".",
    );
  }

  async function resolvePending(p: Pending, action: "add" | "ignore") {
    const key = receiptKey(p.text);
    const item = itemById.get(p.choice);
    if (action === "add") {
      if (!item) return setMessage(`Bitte für „${p.text}“ einen Artikel auswählen.`);
      addPositions([{ item, quantity: quantityFor({ text: p.text, key, quantity: p.quantity, weightKg: p.weightKg }, item), source: "beleg" }]);
    }
    setDraft((d) => ({ ...d, pending: d.pending.filter((x) => x.id !== p.id) }));
    if (p.remember) {
      const alias: ReceiptAlias =
        action === "add" ? { id: key, text: p.text, itemId: item!.id } : { id: key, text: p.text, ignore: true };
      await saveReceiptAliases([alias]);
    }
  }

  function takeShoppingList() {
    const already = new Set(draft.positions.filter((p) => p.source === "kaufliste").map((p) => p.itemId));
    const entries = checkedShopping
      .filter((r) => !already.has(r.itemId))
      .map((r) => ({ item: itemById.get(r.itemId)!, quantity: r.quantity || 1, source: "kaufliste" as const }));
    addPositions(entries);
    setMessage(entries.length ? `${entries.length} abgehakte Artikel aus der Kaufliste übernommen.` : "Keine neuen abgehakten Artikel in der Kaufliste.");
  }

  // Prüfung je Position
  const problems = new Map<string, string>();
  for (const p of draft.positions) {
    const item = itemById.get(p.itemId);
    const loc = locations.find((l) => l.id === p.locationId);
    if (!item) problems.set(p.id, "Artikel gibt es nicht mehr");
    else if (!(p.quantity > 0)) problems.set(p.id, "Menge fehlt");
    else if (!loc) problems.set(p.id, "Lagerplatz wählen");
    else if (loc.isFull) problems.set(p.id, "Lagerplatz ist als voll markiert");
    else if (needsExpiryDate(item) && !isDate(p.expiryDate)) problems.set(p.id, "MHD eintragen (Pflicht)");
    else if (p.expiryDate && !isDate(p.expiryDate)) problems.set(p.id, "MHD ungültig");
  }
  const ready = draft.positions.length > 0 && problems.size === 0 && draft.pending.length === 0;

  async function book() {
    if (!canWrite) return setMessage("Zum Buchen oben auf „Schreiben“ tippen.");
    if (!ready) return;
    const fromList = new Set(draft.positions.filter((p) => p.source === "kaufliste").map((p) => p.itemId));
    if (
      !(await askConfirm(
        `${draft.positions.length} Position${draft.positions.length === 1 ? "" : "en"} als Wareneingang buchen?` +
          (fromList.size && removeFromList ? ` ${fromList.size} Artikel werden danach von der Kaufliste entfernt.` : ""),
      ))
    )
      return;
    const now = iso();
    const fromReceipt = draft.positions.some((p) => p.source === "beleg");
    const list: Movement[] = draft.positions.map((p) => ({
      id: uid(),
      itemId: p.itemId,
      locationId: p.locationId,
      kind: "receipt",
      quantityDelta: p.quantity,
      note: fromReceipt ? "Wareneingang (Beleg)" : "Sammel-Wareneingang",
      occurredAt: now,
      operatorName: person.trim() || undefined,
      ...(p.expiryDate ? { expiryDate: p.expiryDate } : {}),
    }));
    if (!(await withWriteTransaction(() => db.movements.bulkAdd(list)))) return;
    if (fromList.size && removeFromList) await updateShoppingList((rows) => rows.filter((r) => !fromList.has(r.itemId)));
    await refresh();
    const summary = draft.positions
      .map((p) => {
        const item = itemById.get(p.itemId)!;
        const loc = locations.find((l) => l.id === p.locationId);
        return `• ${formatQuantity(p.quantity)} ${item.unit} ${item.name} → ${loc?.code} – ${loc?.name}${p.expiryDate ? ` (MHD ${new Date(p.expiryDate + "T00:00:00").toLocaleDateString("de-DE")})` : ""}`;
      })
      .join("\n");
    clearDraft();
    setNotice(`Wareneingang gebucht: ${list.length} Positionen.`);
    onClose();
    showResult(`${list.length} Position${list.length === 1 ? "" : "en"} eingelagert:\n\n${summary}`, "Wareneingang gebucht");
  }

  const searchHits = search.trim()
    ? items
        .filter((i) =>
          `${i.name} ${i.sku} ${itemBarcodes(i).join(" ")}`.toLocaleLowerCase("de-DE").includes(search.trim().toLocaleLowerCase("de-DE")),
        )
        .slice(0, 8)
    : [];

  return (
    <>
      <div
        className="modal-backdrop confirm-backdrop"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <section className="confirm-modal receiving-modal" role="dialog" aria-modal="true" aria-labelledby="receiving-title">
          <div className="confirm-heading">
            <div className="confirm-mark">
              <PackageCheck size={21} />
            </div>
            <div>
              <h2 id="receiving-title">Wareneingang erfassen</h2>
              <p>Artikel sammeln, Lagerplatz und MHD prüfen, dann alles auf einmal buchen</p>
            </div>
            <button className="iconbtn" aria-label="Schließen" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <div className="receiving-sources">
            <button className="secondary" onClick={() => setScanOpen(true)}>
              <ScanLine size={16} /> Scannen
            </button>
            <button className={`secondary${mode === "suche" ? " active" : ""}`} onClick={() => setMode(mode === "suche" ? "" : "suche")}>
              <Search size={16} /> Artikel suchen
            </button>
            <button className={`secondary${mode === "beleg" ? " active" : ""}`} onClick={() => setMode(mode === "beleg" ? "" : "beleg")}>
              <ClipboardPaste size={16} /> Beleg einfügen
            </button>
            {checkedShopping.length > 0 && (
              <button className="secondary" onClick={takeShoppingList}>
                <ShoppingCart size={16} /> Aus Kaufliste ({checkedShopping.length})
              </button>
            )}
          </div>
          <label className="checklabel receiving-keepscan">
            <input type="checkbox" checked={keepScanning} onChange={(e) => setKeepScanning(e.target.checked)} /> Nach
            jedem Scan gleich weiter scannen
          </label>

          {mode === "suche" && (
            <div className="receiving-search">
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Artikel, Artikelnummer oder Barcode"
                aria-label="Artikel suchen"
              />
              {searchHits.map((i) => (
                <button
                  key={i.id}
                  className="receiving-hit"
                  onClick={() => {
                    addPositions([{ item: i, quantity: 1, source: "suche" }]);
                    setSearch("");
                  }}
                >
                  <strong>{i.name}</strong>
                  <small>
                    {i.sku} · Bestand {formatQuantity(stock.totalFor(i.id))} {i.unit}
                  </small>
                </button>
              ))}
            </div>
          )}

          {mode === "beleg" && (
            <div className="receiving-receipt">
              <p>
                <b>Kassenzettel:</b> Foto in der Fotos-App öffnen, Text gedrückt halten → „Alles auswählen“ → „Kopieren“.{" "}
                <b>Lieferschein/Rechnung (PDF):</b> Text markieren und kopieren. Dann hier einfügen:
              </p>
              <textarea
                value={receiptText}
                onChange={(e) => setReceiptText(e.target.value)}
                rows={7}
                placeholder="Belegtext hier einfügen"
                aria-label="Belegtext"
              />
              <button className="primary" disabled={!receiptText.trim()} onClick={readReceipt}>
                Beleg auswerten
              </button>
            </div>
          )}

          {message && (
            <p className="receiving-message" role="status">
              {message}
            </p>
          )}

          {draft.pending.length > 0 && (
            <div className="receiving-pending">
              <h3>Belegzeilen zuordnen ({draft.pending.length})</h3>
              <p>Einmal zuordnen – mit „merken“ erkennt die App diese Zeile beim nächsten Beleg selbst.</p>
              {draft.pending.map((p) => {
                const guesses = guessItems(p.text, items, 5);
                return (
                  <div className="receiving-pending-row" key={p.id}>
                    <div className="receiving-pending-text">
                      <strong>{p.text}</strong>
                      <small>
                        Menge laut Beleg: {formatQuantity(p.quantity)}
                        {p.weightKg ? ` · ${formatQuantity(p.weightKg)} kg` : ""}
                      </small>
                    </div>
                    <select
                      value={p.choice}
                      aria-label={`Artikel für ${p.text}`}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          pending: d.pending.map((x) => (x.id === p.id ? { ...x, choice: e.target.value } : x)),
                        }))
                      }
                    >
                      <option value="">Artikel wählen …</option>
                      {guesses.length > 0 && (
                        <optgroup label="Vorschläge">
                          {guesses.map((g) => (
                            <option key={g.item.id} value={g.item.id}>
                              {g.item.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Alle Artikel">
                        {items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    <div className="receiving-pending-actions">
                      <label className="checklabel">
                        <input
                          type="checkbox"
                          checked={p.remember}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              pending: d.pending.map((x) => (x.id === p.id ? { ...x, remember: e.target.checked } : x)),
                            }))
                          }
                        />{" "}
                        merken
                      </label>
                      <button className="secondary compact" onClick={() => void resolvePending(p, "ignore")}>
                        Ignorieren
                      </button>
                      <button className="primary compact" disabled={!p.choice} onClick={() => void resolvePending(p, "add")}>
                        Übernehmen
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="receiving-list">
            {!draft.positions.length && !draft.pending.length && (
              <p className="empty">Noch keine Artikel erfasst. Scanne die Einkäufe, suche Artikel oder füge einen Beleg ein.</p>
            )}
            {draft.positions.map((p) => {
              const item = itemById.get(p.itemId);
              const needsExpiry = item ? needsExpiryDate(item) : false;
              const problem = problems.get(p.id);
              const hasStockThere = item && p.locationId ? stock.byLocation(item.id, p.locationId) > 0 : false;
              return (
                <article className={`receiving-row${problem ? " invalid" : ""}`} key={p.id}>
                  <div className="receiving-row-head">
                    <strong>{item?.name || "Unbekannter Artikel"}</strong>
                    <small>
                      Bestand {formatQuantity(item ? stock.totalFor(item.id) : 0)} {item?.unit}
                    </small>
                    <button className="iconbtn" aria-label={`${item?.name} entfernen`} onClick={() => removePosition(p.id)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="receiving-fields">
                    <label>
                      Menge ({item?.unit})
                      <QuantityInput value={p.quantity} onChange={(quantity) => updatePosition(p.id, { quantity })} />
                    </label>
                    <label>
                      Lagerplatz{hasStockThere ? " · Zulagerung" : ""}
                      <select value={p.locationId} onChange={(e) => updatePosition(p.id, { locationId: e.target.value })}>
                        <option value="">Bitte wählen …</option>
                        {sortedLocations.map((l) => (
                          <option key={l.id} value={l.id} disabled={l.isFull}>
                            {l.code} – {l.name}
                            {item && stock.byLocation(item.id, l.id) > 0 ? ` (liegt hier: ${formatQuantity(stock.byLocation(item.id, l.id))})` : ""}
                            {l.isFull ? " (voll)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      MHD{needsExpiry ? " *" : " (falls vorhanden)"}
                      <input type="date" value={p.expiryDate} onChange={(e) => updatePosition(p.id, { expiryDate: e.target.value })} />
                    </label>
                  </div>
                  <div className="receiving-row-foot">
                    {problem ? <span className="difference">{problem}</span> : <span className="match">Bereit</span>}
                    {p.quantity > 1 && (
                      <button className="linkbutton" onClick={() => splitPosition(p)}>
                        Packung mit anderem MHD abteilen
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="receiving-footer">
            {draft.positions.some((p) => p.source === "kaufliste") && (
              <label className="checklabel">
                <input type="checkbox" checked={removeFromList} onChange={(e) => setRemoveFromList(e.target.checked)} /> Gebuchte
                Artikel von der Kaufliste entfernen
              </label>
            )}
            <span>
              {draft.positions.length} Position{draft.positions.length === 1 ? "" : "en"}
              {problems.size ? ` · ${problems.size} unvollständig` : ""}
              {draft.pending.length ? ` · ${draft.pending.length} Belegzeilen offen` : ""}
            </span>
            <div className="actions">
              <button
                className="secondary"
                disabled={!draft.positions.length && !draft.pending.length}
                onClick={() => void askConfirm("Alle erfassten Positionen verwerfen?").then((ok) => ok && clearDraft())}
              >
                Verwerfen
              </button>
              <button className="primary" disabled={!ready || !canWrite} onClick={() => void book()}>
                <PackageCheck size={16} /> Wareneingang buchen
              </button>
            </div>
          </div>
        </section>
      </div>
      {scanOpen && (
        <ScanFlow
          mode="inventory"
          onClose={() => setScanOpen(false)}
          onItem={(item) => {
            addPositions([{ item, quantity: 1, source: "scan" }]);
            setMessage(`Gescannt: ${item.name}`);
            if (keepScanning) setTimeout(() => setScanOpen(true), 350);
          }}
          onLocation={(location) => {
            setDraft((d) => ({
              ...d,
              positions: d.positions.map((p) => (p.locationId ? p : { ...p, locationId: location.isFull ? "" : location.id })),
            }));
            setMessage(`Lagerplatz ${location.code} – ${location.name} für alle Positionen ohne Lagerplatz gesetzt.`);
          }}
        />
      )}
    </>
  );
}
