import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { formatQuantity, parseQuantity } from "../../quantity";
import { db } from "../../db";
import { uid, iso } from "../../state/InventoryContext";
import { useInventory } from "../../state/InventoryContext";

export function TransferPage() {
  const {
    items,
    locations,
    sortedLocations,
    canWrite,
    person,
    setNotice,
    askConfirm,
    showResult,
    refresh,
    withWriteTransaction,
    stock,
  } = useInventory();
  const { byLocation, availableLots, undatedBalance, lotIntegrityMessage } = stock;
  const [transferItem, setTransferItem] = useState("");
  const [transferSource, setTransferSource] = useState("");
  const [transferDestination, setTransferDestination] = useState("");
  const [transferExpiry, setTransferExpiry] = useState("");
  const [amount, setAmount] = useState("1");
  // Auswahl zurücksetzen, wenn Artikel oder Lagerplätze inzwischen gelöscht wurden.
  useEffect(() => {
    if (transferItem && !items.some((i) => i.id === transferItem)) setTransferItem("");
    if (transferSource && !locations.some((l) => l.id === transferSource)) setTransferSource("");
    if (transferDestination && !locations.some((l) => l.id === transferDestination))
      setTransferDestination("");
  }, [items, locations, transferItem, transferSource, transferDestination]);
  async function transferStock() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const qty = parseQuantity(amount);
    if (
      !transferItem ||
      !transferSource ||
      !transferDestination ||
      transferSource === transferDestination ||
      !Number.isFinite(qty) ||
      qty <= 0
    )
      return setNotice(
        "Bitte Artikel, unterschiedliche Quell- und Ziellagerplätze sowie eine gültige Menge größer 0 auswählen.",
      );
    const destination = locations.find((l) => l.id === transferDestination);
    if (destination?.isFull)
      return setNotice(
        `Umlagerung nicht möglich: Lagerplatz ${destination.code} – ${destination.name} ist als voll markiert.`,
      );
    const sourceIntegrity = lotIntegrityMessage(transferItem, transferSource);
    if (sourceIntegrity) return setNotice(sourceIntegrity);
    const destinationIntegrity = lotIntegrityMessage(transferItem, transferDestination);
    if (destinationIntegrity) return setNotice(`Ziellagerplatz: ${destinationIntegrity}`);
    const current = byLocation(transferItem, transferSource);
    if (current < 0)
      return setNotice(
        `Datenfehler: Der Gesamtbestand am Quellplatz ist ${current}. Bitte Buchungshistorie prüfen.`,
      );
    if (qty > current)
      return setNotice(`Nicht genügend Bestand am Quellplatz. Verfügbar: ${formatQuantity(current)}.`);
    const sourceLots = availableLots(transferItem, transferSource);
    const undatedAvailable = undatedBalance(transferItem, transferSource);
    if (!transferExpiry)
      return setNotice("Bitte wähle eine konkrete MHD-Charge oder ausdrücklich „Ohne MHD“ aus.");
    if (transferExpiry === "__NO_EXPIRY__") {
      if (qty > undatedAvailable)
        return setNotice(`Ohne MHD sind am Quellplatz nur ${formatQuantity(undatedAvailable)} verfügbar.`);
    } else {
      const lot = sourceLots.find((l) => l.expiryDate === transferExpiry);
      if (!lot || qty > lot.quantity)
        return setNotice(
          `Für dieses MHD sind am Quellplatz nur ${formatQuantity(lot?.quantity || 0)} verfügbar.`,
        );
    }
    const from = locations.find((l) => l.id === transferSource),
      to = locations.find((l) => l.id === transferDestination),
      item = items.find((i) => i.id === transferItem),
      transferId = uid(),
      now = iso();
    if (
      !(await askConfirm(
        `${formatQuantity(qty)} ${item?.unit || ""} ${item?.name || ""} von ${from?.code} nach ${to?.code} umlagern${transferExpiry && transferExpiry !== "__NO_EXPIRY__" ? ` (MHD ${new Date(transferExpiry + "T00:00:00").toLocaleDateString("de-DE")})` : transferExpiry === "__NO_EXPIRY__" ? " (ohne MHD)" : ""}?`,
      ))
    )
      return;
    if (
      !(await withWriteTransaction(() =>
        db.movements.bulkAdd([
          {
            id: uid(),
            itemId: transferItem,
            locationId: transferSource,
            kind: "transfer-out",
            quantityDelta: -qty,
            note: `Umlagerung nach ${to?.code}`,
            occurredAt: now,
            operatorName: person.trim() || undefined,
            ...(transferExpiry && transferExpiry !== "__NO_EXPIRY__" ? { expiryDate: transferExpiry } : {}),
            transferId,
          },
          {
            id: uid(),
            itemId: transferItem,
            locationId: transferDestination,
            kind: "transfer-in",
            quantityDelta: qty,
            note: `Umlagerung von ${from?.code}`,
            occurredAt: now,
            operatorName: person.trim() || undefined,
            ...(transferExpiry && transferExpiry !== "__NO_EXPIRY__" ? { expiryDate: transferExpiry } : {}),
            transferId,
          },
        ]),
      ))
    )
      return;
    setAmount("1");
    setTransferExpiry("");
    await refresh();
    const message = `Umlagerung erfolgreich gebucht!\n\nArtikel: ${item?.name || ""}\nMenge: ${formatQuantity(qty)} ${item?.unit || ""}\nVon: ${from?.code || ""} – ${from?.name || ""}\nNach: ${to?.code || ""} – ${to?.name || ""}${transferExpiry && transferExpiry !== "__NO_EXPIRY__" ? `\nMHD: ${new Date(transferExpiry + "T00:00:00").toLocaleDateString("de-DE")}` : transferExpiry === "__NO_EXPIRY__" ? "\nMHD: Ohne MHD" : ""}`;
    setNotice(`Umlagerung abgeschlossen: ${item?.name}, ${from?.code} → ${to?.code}.`);
    showResult(message);
  }
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>Umlagerung</h2>
          <p>Bestand zwischen Lagerplätzen verschieben, ohne den Gesamtbestand zu verändern</p>
        </div>
        <ArrowLeftRight size={21} />
      </div>
      <div className="formgrid">
        <label className="full">
          Artikel
          <select
            disabled={!canWrite}
            value={transferItem}
            onChange={(e) => {
              setTransferItem(e.target.value);
              setTransferSource("");
              setTransferDestination("");
              setTransferExpiry("");
            }}
          >
            <option value="">Artikel auswählen</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.sku} – {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="phone-full">
          Von Lagerplatz
          <select
            disabled={!canWrite}
            value={transferSource}
            onChange={(e) => {
              setTransferSource(e.target.value);
              setTransferDestination("");
              setTransferExpiry("");
            }}
          >
            <option value="">Quellplatz auswählen</option>
            {sortedLocations
              .filter((l) => transferItem && byLocation(transferItem, l.id) > 0)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} – {l.name} · Bestand {formatQuantity(byLocation(transferItem, l.id))}
                </option>
              ))}
          </select>
        </label>
        <label className="phone-full">
          Nach Lagerplatz
          <select
            disabled={!canWrite}
            value={transferDestination}
            onChange={(e) => setTransferDestination(e.target.value)}
          >
            <option value="">Ziellagerplatz auswählen</option>
            {sortedLocations
              .filter((l) => transferItem && l.id !== transferSource && !l.isFull)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} – {l.name}
                </option>
              ))}
          </select>
        </label>
        <label className="phone-full">
          Menge
          <input
            disabled={!canWrite}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            lang="de-DE"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="phone-full">
          MHD / Charge (optional)
          <select
            disabled={!canWrite || !transferItem || !transferSource}
            value={transferExpiry}
            onChange={(e) => setTransferExpiry(e.target.value)}
          >
            <option value="">MHD oder Ohne MHD auswählen</option>
            {availableLots(transferItem, transferSource).map((l) => (
              <option key={l.expiryDate} value={l.expiryDate}>
                {new Date(l.expiryDate + "T00:00:00").toLocaleDateString("de-DE")} ·{" "}
                {formatQuantity(l.quantity)} verfügbar
              </option>
            ))}
            {transferItem && transferSource && undatedBalance(transferItem, transferSource) > 0 && (
              <option value="__NO_EXPIRY__">
                Ohne MHD · {formatQuantity(undatedBalance(transferItem, transferSource))} verfügbar
              </option>
            )}
          </select>
        </label>
        <button
          className="primary full"
          disabled={!canWrite || !items.length || !locations.length}
          onClick={() => void transferStock()}
        >
          <ArrowLeftRight size={16} /> Umlagerung buchen
        </button>
      </div>
      <p className="inventoryhint">
        Die Umlagerung wird als zwei zusammengehörige Bewegungen protokolliert: Abgang am Quellplatz und
        Zugang am Zielplatz. Der Gesamtbestand bleibt gleich. Für MHD-geführte Ware bitte das passende Datum
        auswählen.
      </p>
    </section>
  );
}
