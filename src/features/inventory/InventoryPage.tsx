import { useEffect, useState } from "react";
import { ClipboardCheck, ScanLine, Search } from "lucide-react";
import { ScanFlow } from "../../scan/ScanFlow";
import { itemBarcodes } from "../../scan/labels";
import { formatQuantity, parseQuantity, roundQuantity } from "../../quantity";
import { uid, iso } from "../../state/InventoryContext";
import { db, type Item, type Movement } from "../../db";
import { formatDateOnly } from "../../domain/stock";

const NEW_LOT = "__NEW__";
import { useInventory } from "../../state/InventoryContext";

export function InventoryPage() {
  const {
    items,
    locations,
    sortedLocations,
    inventoryChecks,
    setInventoryChecks,
    canWrite,
    person,
    setNotice,
    askConfirm,
    refresh,
    withWriteTransaction,
    stock,
    stockIndex,
  } = useInventory();
  const { byLocation, undatedBalance } = stock;
  const allExpiryLots = stockIndex.allExpiryLots;
  const [inventoryLocation, setInventoryLocation] = useState("");
  const [inventoryQuery, setInventoryQuery] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [countedQuantities, setCountedQuantities] = useState<Record<string, string>>({});
  /** MHD einer neu gefundenen Charge je Artikel (Menge steht in countedQuantities unter "<id>::__NEW__"). */
  const [newLotDates, setNewLotDates] = useState<Record<string, string>>({});
  const resetCounts = () => {
    setCountedQuantities({});
    setNewLotDates({});
  };
  useEffect(() => {
    if (inventoryLocation && !locations.some((l) => l.id === inventoryLocation)) {
      setInventoryLocation("");
      resetCounts();
    }
  }, [locations, inventoryLocation]);
  async function completeInventory() {
    if (!canWrite) return setNotice("Für eine Inventur musst du zuerst in den Schreibmodus wechseln.");
    if (!inventoryLocation) return setNotice("Bitte zuerst einen Lagerplatz auswählen.");
    const location = locations.find((l) => l.id === inventoryLocation);
    const entries = Object.entries(countedQuantities).filter(([, raw]) => raw.trim() !== "");
    const parsed: {
      item: Item;
      expiryDate: string | null;
      counted: number;
      current: number;
      delta: number;
    }[] = [];
    for (const [key, raw] of entries) {
      const separator = key.indexOf("::");
      const itemId = key.slice(0, separator),
        lotKey = key.slice(separator + 2);
      const item = items.find((i) => i.id === itemId);
      const counted = parseQuantity(raw);
      if (!item || !Number.isFinite(counted) || counted < 0)
        return setNotice("Ungültige Ist-Menge. Bitte eine gültige Menge ab 0 eintragen.");
      // Die Inventur ist genau das Werkzeug, um rechnerisch negative Bestände (z. B. nach gleichzeitigen
      // Entnahmen auf zwei Geräten) zu korrigieren – sie wird daher bei Datenfehlern nicht gesperrt.
      let expiryDate: string | null = lotKey === "__NO_EXPIRY__" ? null : lotKey;
      if (lotKey === NEW_LOT) {
        const date = newLotDates[itemId] || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
          return setNotice(`Bitte für die neue Charge von „${item.name}“ ein MHD auswählen.`);
        if (entries.some(([otherKey]) => otherKey === `${itemId}::${date}`))
          return setNotice(
            `Die Charge MHD ${formatDateOnly(date)} von „${item.name}“ wurde zweimal eingetragen. Bitte nur einmal zählen.`,
          );
        expiryDate = date;
      }
      const current =
        expiryDate === null
          ? undatedBalance(itemId, inventoryLocation)
          : (allExpiryLots.find(
              (l) => l.itemId === itemId && l.locationId === inventoryLocation && l.expiryDate === expiryDate,
            )?.quantity ?? 0);
      parsed.push({ item, expiryDate, counted, current, delta: roundQuantity(counted - current) });
    }
    if (
      !(await askConfirm(
        `Inventur für ${location?.code} – ${location?.name} abschließen? ${parsed.length} Bestandspositionen werden geprüft; leere Felder bleiben unverändert. Auch ein leerer Lagerplatz kann damit als gezählt dokumentiert werden.`,
      ))
    )
      return;
    const now = iso();
    const adjustments: Movement[] = parsed
      .filter((x) => x.delta !== 0)
      .map((x) => ({
        id: uid(),
        itemId: x.item.id,
        locationId: inventoryLocation,
        kind: "adjustment",
        quantityDelta: x.delta,
        note: `Chargengenaue Inventur (${location?.code}): ${x.expiryDate ? `MHD ${x.expiryDate}` : "Ohne MHD"}; gezählt ${x.counted} ${x.item.unit}; vorher ${x.current} ${x.item.unit}`,
        occurredAt: now,
        operatorName: person.trim() || undefined,
        ...(x.expiryDate ? { expiryDate: x.expiryDate } : {}),
      }));
    const check = {
      id: uid(),
      locationId: inventoryLocation,
      locationCode: location?.code || "",
      locationName: location?.name || "",
      occurredAt: now,
      positions: parsed.length,
      differences: adjustments.length,
      differenceUnits: roundQuantity(adjustments.reduce((sum, m) => sum + Math.abs(m.quantityDelta), 0)),
    };
    let nextChecks: typeof inventoryChecks = [];
    if (
      !(await withWriteTransaction(async () => {
        if (adjustments.length) await db.movements.bulkAdd(adjustments);
        const currentEntry = await db.meta.get("inventoryChecks");
        let storedChecks: typeof inventoryChecks = [];
        try {
          storedChecks = typeof currentEntry?.value === "string" ? JSON.parse(currentEntry.value) : [];
        } catch {
          storedChecks = [];
        }
        nextChecks = [check, ...storedChecks];
        await db.meta.put({ key: "inventoryChecks", value: JSON.stringify(nextChecks) });
      }))
    )
      return;
    setInventoryChecks(nextChecks);
    resetCounts();
    await refresh();
    setNotice(
      `Inventur für ${location?.code} abgeschlossen: ${parsed.length} Bestandspositionen geprüft, ${adjustments.length} Korrekturen gebucht. MHD-Chargen und undatierter Bestand wurden getrennt behandelt.`,
    );
  }
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>Inventur nach Lagerplatz</h2>
          <p>Ist-Mengen zählen und Abweichungen nachvollziehbar korrigieren</p>
        </div>
        <ClipboardCheck size={21} />
      </div>
      {!locations.length && <p className="empty">Lege zuerst unter „Lagerplätze“ einen Lagerplatz an.</p>}
      {scanOpen && (
        <ScanFlow
          mode="inventory"
          onClose={() => setScanOpen(false)}
          onItem={(item) => {
            if (!inventoryLocation) return setNotice("Bitte zuerst den Lagerplatz wählen oder sein Etikett scannen.");
            setInventoryQuery(item.barcode || item.sku);
          }}
          onLocation={(location) => {
            if (location.id !== inventoryLocation) {
              setInventoryLocation(location.id);
              resetCounts();
            }
            setNotice(`Inventur für ${location.code} – ${location.name}. Jetzt die Artikel scannen.`);
          }}
        />
      )}
      <div className="formgrid">
        <label className="full">
          Lagerplatz auswählen
          <select
            disabled={!canWrite}
            value={inventoryLocation}
            onChange={(e) => {
              setInventoryLocation(e.target.value);
              resetCounts();
            }}
          >
            <option value="">Lagerplatz auswählen</option>
            {sortedLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code} – {l.name}
              </option>
            ))}
          </select>
        </label>
        {!inventoryLocation && canWrite && locations.length > 0 && (
          <button type="button" className="secondary full" onClick={() => setScanOpen(true)}>
            <ScanLine size={15} /> Lagerplatz-Etikett scannen
          </button>
        )}
      </div>
      {inventoryLocation && (
        <>
          <label className="search inventory-search">
            <Search size={17} />
            <input
              autoComplete="off"
              value={inventoryQuery}
              onChange={(e) => setInventoryQuery(e.target.value)}
              placeholder="Materialnummer eingeben oder Barcode scannen"
            />
            <button
              type="button"
              className="secondary"
              onClick={() => setInventoryQuery("")}
              disabled={!inventoryQuery}
            >
              Leeren
            </button>
            <button type="button" className="secondary" onClick={() => setScanOpen(true)} disabled={!canWrite}>
              <ScanLine size={15} /> Scannen
            </button>
          </label>
          <p className="inventoryhint">
            Gib eine Materialnummer, einen Barcode oder einen Artikelnamen ein. Ein Scanner, der den Code als
            Tastatureingabe überträgt, wird unterstützt. Es werden nur passende Artikel angezeigt. Zähle jede
            Position getrennt: „Ohne MHD“ und jede MHD-Charge. Leere Felder werden ignoriert; 0 zählt als
            bewusst gezählter Nullbestand.
          </p>
          {!inventoryQuery.trim() && (
            <p className="empty">
              Bitte Materialnummer eingeben oder Barcode scannen, um einen Artikel zur Zählung anzuzeigen.
            </p>
          )}
          {inventoryQuery.trim() && (
            <div className="items">
              {items
                .filter((i) =>
                  `${i.name} ${i.sku} ${itemBarcodes(i).join(" ")}`
                    .toLowerCase()
                    .includes(inventoryQuery.trim().toLowerCase()),
                )
                .map((i) => {
                  const current = byLocation(i.id, inventoryLocation);
                  // Alle Chargen mit Bestand ≠ 0 – auch negative, damit sie per Zählung korrigiert werden können.
                  const lots = allExpiryLots.filter(
                    (l) => l.itemId === i.id && l.locationId === inventoryLocation && l.quantity !== 0,
                  );
                  const undated = undatedBalance(i.id, inventoryLocation);
                  const rows = [
                    { key: "__NO_EXPIRY__", label: "Ohne MHD", current: undated },
                    ...lots.map((l) => ({
                      key: l.expiryDate,
                      label: `MHD ${new Date(l.expiryDate + "T00:00:00").toLocaleDateString("de-DE")}`,
                      current: l.quantity,
                    })),
                  ];
                  return (
                    <article className="inventoryrow inventory-lot-row" key={i.id}>
                      <div className="inventoryitem">
                        <strong>{i.name}</strong>
                        <span>
                          {i.sku} · Gesamtbestand: {formatQuantity(current)} {i.unit}
                        </span>
                      </div>
                      <div className="inventory-lot-list">
                        {rows.map((row) => {
                          const key = `${i.id}::${row.key}`;
                          const raw = countedQuantities[key] ?? "";
                          const counted = raw.trim() !== "";
                          const delta = counted ? roundQuantity(parseQuantity(raw) - row.current) : 0;
                          return (
                            <div className="inventory-lot-count" key={key}>
                              <div className="inventory-lot-label">
                                <strong>{row.label}</strong>
                                <span className={row.current < 0 ? "difference" : undefined}>
                                  Soll: {formatQuantity(row.current)} {i.unit}
                                  {row.current < 0 ? " – bitte zählen, um zu korrigieren" : ""}
                                </span>
                              </div>
                              <label className="countinput">
                                Ist-Menge
                                <input
                                  disabled={!canWrite}
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  lang="de-DE"
                                  value={raw}
                                  onChange={(e) =>
                                    setCountedQuantities((old) => ({ ...old, [key]: e.target.value }))
                                  }
                                  placeholder="Zählen"
                                />
                              </label>
                              {counted && (
                                <small className={delta === 0 ? "match" : "difference"}>
                                  {delta === 0
                                    ? "Keine Abweichung"
                                    : `Differenz ${delta > 0 ? "+" : ""}${formatQuantity(delta)} ${i.unit}`}
                                </small>
                              )}
                            </div>
                          );
                        })}
                        <div className="inventory-lot-count inventory-new-lot">
                          <div className="inventory-lot-label">
                            <strong>Neue Charge mit MHD</strong>
                            <span>Für gefundene Ware, deren MHD hier noch nicht geführt wird</span>
                          </div>
                          <label className="countinput">
                            MHD
                            <input
                              disabled={!canWrite}
                              type="date"
                              value={newLotDates[i.id] ?? ""}
                              onChange={(e) => setNewLotDates((old) => ({ ...old, [i.id]: e.target.value }))}
                            />
                          </label>
                          <label className="countinput">
                            Ist-Menge
                            <input
                              disabled={!canWrite}
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              lang="de-DE"
                              value={countedQuantities[`${i.id}::${NEW_LOT}`] ?? ""}
                              onChange={(e) =>
                                setCountedQuantities((old) => ({ ...old, [`${i.id}::${NEW_LOT}`]: e.target.value }))
                              }
                              placeholder="Zählen"
                            />
                          </label>
                        </div>
                      </div>
                    </article>
                  );
                })}
              {!items.some((i) =>
                `${i.name} ${i.sku} ${itemBarcodes(i).join(" ")}`.toLowerCase().includes(inventoryQuery.trim().toLowerCase()),
              ) && (
                <p className="empty">
                  Kein passender Artikel gefunden. Prüfe die Materialnummer oder den Barcode.
                </p>
              )}
            </div>
          )}
          <div className="inventoryfooter">
            <span>
              {Object.values(countedQuantities).filter((v) => v.trim() !== "").length} Positionen gezählt
            </span>
            <button
              className="primary"
              disabled={!canWrite || !Object.values(countedQuantities).some((v) => v.trim() !== "")}
              onClick={() => void completeInventory()}
            >
              <ClipboardCheck size={16} /> Inventur abschließen
            </button>
          </div>
        </>
      )}
      <p className="inventoryhint">
        Beim Abschluss werden nur eingetragene Ist-Mengen übernommen. Abweichungen erzeugen Korrekturbuchungen
        und bleiben in der Historie erhalten. Leere Felder ändern den Bestand nicht.
      </p>
    </section>
  );
}
