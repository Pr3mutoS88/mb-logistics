import { Suspense, useDeferredValue, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  History,
  List,
  PackageCheck,
  RefreshCw,
  ScanLine,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  Save,
} from "lucide-react";
import { ScanFlow } from "../../scan/ScanFlow";
import { itemBarcodes } from "../../scan/labels";
import { lazyNamed } from "../../lazy";

const ReceivingDialog = lazyNamed<{ onClose: () => void }>(
  () => import("../receiving/ReceivingDialog"),
  "ReceivingDialog",
);
import { ItemIllustration } from "../../components/ItemIllustration";
import { formatQuantity, parseQuantity } from "../../quantity";
import { formatDateOnly } from "../../domain/stock";
import { uid, iso } from "../../state/InventoryContext";
import { db, type Movement } from "../../db";
import { useInventory } from "../../state/InventoryContext";
import { useOnce } from "../../ui/useOnce";

export function StockPage() {
  const {
    items,
    locations,
    sortedLocations,
    categories,
    canWrite,
    stock,
    person,
    setNotice,
    askConfirm,
    showResult,
    refresh,
    withWriteTransaction,
    movements,
  } = useInventory();
  const once = useOnce();
  const [scanOpen, setScanOpen] = useState(false);
  const [receivingOpen, setReceivingOpen] = useState(false);
  const { totalFor, byLocation, availableLots, undatedBalance, lotIntegrityMessage } = stock;
  const [query, setQuery] = useState("");
  // Liste erst nach dem Tippen neu aufbauen – das Suchfeld bleibt auch bei vielen Artikeln flüssig.
  const listQuery = useDeferredValue(query);
  // Die Seite startet aufgeräumt: Artikel erscheinen erst bei einer Suche, einem Filter oder auf Wunsch als komplette Liste.
  const [listOpen, setListOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [stockCategoryFilter, setStockCategoryFilter] = useState("all");
  const [stockLocationFilters, setStockLocationFilters] = useState<string[]>([]);
  const [locationFilterOpen, setLocationFilterOpen] = useState(false);
  const locationFilterRef = useRef<HTMLDivElement | null>(null);
  const [savedFilterName, setSavedFilterName] = useState("");
  const [activeSavedStockFilterId, setActiveSavedStockFilterId] = useState("");
  const [savedStockFilters, setSavedStockFilters] = useState<
    Array<{ id: string; name: string; query: string; category: string; locations: string[] }>
  >(() => {
    try {
      const raw = localStorage.getItem("mb-logistics-saved-stock-filters");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed
            .filter(
              (x) =>
                x &&
                typeof x.id === "string" &&
                typeof x.name === "string" &&
                typeof x.query === "string" &&
                typeof x.category === "string",
            )
            .map((x) => ({
              id: x.id,
              name: x.name,
              query: x.query,
              category: x.category,
              locations: Array.isArray(x.locations)
                ? x.locations.filter((id: string) => typeof id === "string")
                : typeof x.location === "string" && x.location !== "all"
                  ? [x.location]
                  : [],
            }))
        : [];
    } catch {
      return [];
    }
  });
  const [selectedItem, setSelectedItem] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("");
  const [bookingKind, setBookingKind] = useState<"receipt" | "issue">("receipt");
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bookingMessage, setBookingMessage] = useState("");
  const [amount, setAmount] = useState("1");
  const [note, setNote] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  useEffect(() => {
    try {
      localStorage.setItem("mb-logistics-saved-stock-filters", JSON.stringify(savedStockFilters));
    } catch {}
  }, [savedStockFilters]);
  useEffect(() => {
    if (!locationFilterOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!locationFilterRef.current?.contains(event.target as Node)) setLocationFilterOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLocationFilterOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [locationFilterOpen]);
  function chooseBookingItem(itemId: string, kind: "receipt" | "issue" = bookingKind) {
    setSelectedItem(itemId);
    if (!itemId) {
      setSelectedLocation("");
      return;
    }
    const withStock = sortedLocations.filter((l) => byLocation(itemId, l.id) > 0);
    if (kind === "issue" && withStock.length === 1) setSelectedLocation(withStock[0].id);
    else if (kind === "receipt") {
      const existing = withStock.find((l) => !l.isFull);
      setSelectedLocation(existing?.id || "");
    } else setSelectedLocation("");
  }
  /** Buchungsdialog für einen Artikel öffnen (aus der Liste, „Zuletzt gebucht“ oder nach dem Scannen). */
  function openBooking(itemId: string, kind: "receipt" | "issue") {
    const item = items.find((i) => i.id === itemId);
    setBookingKind(kind);
    chooseBookingItem(itemId, kind);
    setAmount("1");
    setNote("");
    // Liegt der Artikel nur an einem Platz, ist dieser schon gewählt: dann auch gleich das älteste MHD vorschlagen.
    const stocked = kind === "issue" ? locations.filter((l) => byLocation(itemId, l.id) > 0) : [];
    if (stocked.length === 1) suggestExpiryForIssue(itemId, stocked[0].id);
    else setExpiryDate("");
    setBookingMessage("");
    setBookingModalOpen(true);
    setNotice(
      `${kind === "receipt" ? "Wareneingang" : "Entnahme"} für ${item?.name || "Artikel"} vorbereitet.`,
    );
  }
  // Die zuletzt gebuchten Artikel (Wareneingang/Entnahme) für den schnellen Zugriff.
  const recentItems = (() => {
    const seen = new Set<string>();
    const result: typeof items = [];
    for (const m of movements) {
      if (m.kind !== "receipt" && m.kind !== "issue") continue;
      if (seen.has(m.itemId)) continue;
      seen.add(m.itemId);
      const item = items.find((i) => i.id === m.itemId);
      if (item) result.push(item);
      if (result.length === 5) break;
    }
    return result;
  })();
  function suggestExpiryForIssue(itemId: string, locationId: string) {
    const lots = availableLots(itemId, locationId);
    if (lots.length) setExpiryDate(lots[0].expiryDate);
    else setExpiryDate(byLocation(itemId, locationId) > 0 ? "__NO_EXPIRY__" : "");
  }
  function toggleStockLocationFilter(locationId: string) {
    let next: string[];
    if (locationId === "all") next = [];
    else if (locationId === "none") next = ["none"];
    else
      next = stockLocationFilters.includes(locationId)
        ? stockLocationFilters.filter((id) => id !== locationId && id !== "none")
        : [...stockLocationFilters.filter((id) => id !== "none"), locationId];
    if (next.join("|") !== stockLocationFilters.join("|")) setActiveSavedStockFilterId("");
    setStockLocationFilters(next);
  }
  function saveCurrentStockFilter() {
    const name = savedFilterName.trim();
    if (!name) return setNotice("Bitte gib der Filterkombination einen Namen.");
    if (
      savedStockFilters.some((filter) => filter.name.toLocaleLowerCase("de") === name.toLocaleLowerCase("de"))
    )
      return setNotice("Ein gespeicherter Filter mit diesem Namen existiert bereits.");
    const filter = { id: uid(), name, query, category: stockCategoryFilter, locations: stockLocationFilters };
    setSavedStockFilters((previous) => [...previous, filter]);
    setActiveSavedStockFilterId(filter.id);
    setSavedFilterName("");
    setNotice(`Filter „${name}“ wurde auf diesem Gerät gespeichert.`);
  }
  function applySavedStockFilter(id: string) {
    const filter = savedStockFilters.find((entry) => entry.id === id);
    if (!filter) return;
    setQuery(filter.query);
    setStockCategoryFilter(filter.category);
    setStockLocationFilters(filter.locations);
    setActiveSavedStockFilterId(filter.id);
  }
  async function deleteSavedStockFilter(id: string) {
    const filter = savedStockFilters.find((entry) => entry.id === id);
    if (!filter) return;
    const confirmed = await askConfirm(
      `Den gespeicherten Filter „${filter.name}“ wirklich löschen? Diese Aktion entfernt ihn aus diesem Browser.`,
    );
    if (!confirmed) return;
    setSavedStockFilters((previous) => previous.filter((entry) => entry.id !== id));
    if (activeSavedStockFilterId === id) setActiveSavedStockFilterId("");
  }
  function resetStockFilters() {
    setQuery("");
    setStockCategoryFilter("all");
    setStockLocationFilters([]);
    setActiveSavedStockFilterId("");
    setLocationFilterOpen(false);
  }
  const searchText = listQuery.trim().toLocaleLowerCase("de-DE");
  const activeFilterCount = (stockCategoryFilter === "all" ? 0 : 1) + (stockLocationFilters.length ? 1 : 0);
  const narrowed = Boolean(searchText) || activeFilterCount > 0;
  const showItems = listOpen || narrowed;
  const fullListVisible = listOpen && !narrowed;
  // Auch widersprüchliche (negative) Bestände zeigen, damit sie gezählt werden können.
  const hasStock = (itemId: string) => locations.some((l) => byLocation(itemId, l.id) !== 0);
  const fullListCount = items.filter((i) => hasStock(i.id)).length;
  const matchesLocation = (itemId: string) => {
    // Wer gezielt sucht, findet auch Artikel, die gerade aufgebraucht sind.
    if (stockLocationFilters.length === 0) return Boolean(searchText) || hasStock(itemId);
    if (stockLocationFilters.includes("none")) return !hasStock(itemId);
    return stockLocationFilters.some((locationId) => byLocation(itemId, locationId) > 0);
  };
  const visibleItems = !showItems
    ? []
    : items.filter(
        (i) =>
          matchesLocation(i.id) &&
          `${i.name} ${i.sku} ${itemBarcodes(i).join(" ")}`.toLocaleLowerCase("de-DE").includes(searchText) &&
          (stockCategoryFilter === "all" ||
            (stockCategoryFilter === "__none__" ? !i.category : i.category === stockCategoryFilter)),
      );
  function toggleFullList() {
    if (fullListVisible) return setListOpen(false);
    resetStockFilters();
    setListOpen(true);
  }
  async function book(kind: "receipt" | "issue") {
    if (!canWrite) {
      setBookingMessage("Nur im Schreibmodus möglich.");
      return;
    }
    setBookingMessage("");
    const qty = parseQuantity(amount);
    if (!selectedItem || !selectedLocation || !Number.isFinite(qty) || qty <= 0) {
      setBookingMessage("Bitte Artikel, Lagerplatz und eine gültige Menge größer 0 auswählen.");
      return;
    }
    const chosenLocation = locations.find((l) => l.id === selectedLocation);
    if (kind === "receipt" && chosenLocation?.isFull) {
      setBookingMessage(
        `Einlagerung nicht möglich: Lagerplatz ${chosenLocation.code} – ${chosenLocation.name} ist als voll markiert. Bitte wähle einen anderen Lagerplatz.`,
      );
      return;
    }
    const integrityMessage = lotIntegrityMessage(selectedItem, selectedLocation);
    if (integrityMessage) {
      setBookingMessage(integrityMessage);
      return;
    }
    const current = byLocation(selectedItem, selectedLocation);
    if (current < 0) {
      setBookingMessage(
        `Datenfehler: Der Gesamtbestand auf diesem Lagerplatz ist ${current}. Bitte Buchungshistorie prüfen.`,
      );
      return;
    }
    if (kind === "issue" && qty > current) {
      setBookingMessage(
        `Nicht genügend Bestand auf diesem Lagerplatz. Verfügbar: ${formatQuantity(current)}.`,
      );
      return;
    }
    if (kind === "issue" && !expiryDate) {
      setBookingMessage("Bitte wähle eine MHD-Charge oder ausdrücklich „Ohne MHD“ aus.");
      return;
    }

    if (kind === "issue" && expiryDate && expiryDate !== "__NO_EXPIRY__") {
      const lot = availableLots(selectedItem, selectedLocation).find((l) => l.expiryDate === expiryDate);
      if (!lot || qty > lot.quantity) {
        setBookingMessage(`Für dieses MHD sind nur ${formatQuantity(lot?.quantity || 0)} verfügbar.`);
        return;
      }
    }
    if (kind === "issue" && expiryDate === "__NO_EXPIRY__") {
      const undated = undatedBalance(selectedItem, selectedLocation);
      if (qty > undated) {
        setBookingMessage(`Ohne MHD sind nur ${formatQuantity(undated)} verfügbar.`);
        return;
      }
    }
    const m: Movement = {
      id: uid(),
      itemId: selectedItem,
      locationId: selectedLocation,
      kind,
      quantityDelta: kind === "receipt" ? qty : -qty,
      note: note.trim(),
      occurredAt: iso(),
      operatorName: person.trim() || undefined,
      ...(expiryDate && expiryDate !== "__NO_EXPIRY__" ? { expiryDate } : {}),
    };
    if (!(await withWriteTransaction(() => db.movements.add(m)))) return;
    setAmount("1");
    setNote("");
    if (kind === "receipt") setExpiryDate("");
    await refresh();
    const itemNameForReceipt = items.find((i) => i.id === selectedItem)?.name || "Artikel";
    const locationForReceipt = locations.find((l) => l.id === selectedLocation);
    const actionLabel = kind === "receipt" ? "Wareneingang" : "Entnahme";
    const message = `${actionLabel} erfolgreich gebucht!\n\nArtikel: ${itemNameForReceipt}\nMenge: ${formatQuantity(qty)} ${items.find((i) => i.id === selectedItem)?.unit || ""}\nLagerplatz: ${locationForReceipt?.code || ""} – ${locationForReceipt?.name || ""}${m.expiryDate ? `\nMHD: ${formatDateOnly(m.expiryDate)}` : ""}`;
    setNotice(`${actionLabel} erfolgreich gebucht: ${itemNameForReceipt} (${formatQuantity(qty)}).`);
    showResult(message);
    setBookingModalOpen(false);
  }
  return (
    <>
      <section className="panel">
        <div className="heading">
          <div>
            <h2>Bestand</h2>
            <p>Artikel suchen</p>
          </div>
          <div className="stock-header-actions">
            <button
              className="primary compact"
              disabled={!canWrite || !items.length}
              onClick={() => {
                setBookingKind("receipt");
                setSelectedItem("");
                setSelectedLocation("");
                setAmount("1");
                setExpiryDate("");
                setNote("");
                setBookingMessage("");
                setBookingModalOpen(true);
                setNotice("Wareneingang vorbereiten: Artikel auswählen, Menge und Lagerplatz prüfen.");
              }}
            >
              <ArrowDownToLine size={15} /> Einlagern
            </button>
            <button className="secondary compact" disabled={!items.length} onClick={() => setScanOpen(true)}>
              <ScanLine size={15} /> Scannen
            </button>
            <button
              className="secondary compact"
              disabled={!canWrite || !items.length}
              title="Mehrere Artikel auf einmal einlagern – per Scan, Suche, Beleg oder aus der Kaufliste"
              onClick={() => setReceivingOpen(true)}
            >
              <PackageCheck size={15} /> Wareneingang
            </button>
          </div>
        </div>
        <label className="search stock-search">
          <Search size={20} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveSavedStockFilterId("");
            }}
            placeholder="Name, Artikelnummer oder Barcode"
            aria-label="Artikel suchen"
            enterKeyHint="search"
            autoCorrect="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="stock-search-clear"
              aria-label="Suche leeren"
              onClick={(e) => {
                setQuery("");
                setActiveSavedStockFilterId("");
                e.currentTarget.parentElement?.querySelector("input")?.focus();
              }}
            >
              <X size={18} />
            </button>
          )}
        </label>
        <div className="stock-view-actions">
          <button
            type="button"
            className="secondary compact"
            aria-expanded={fullListVisible}
            aria-controls="stock-items"
            onClick={toggleFullList}
          >
            <List size={15} />{" "}
            {fullListVisible ? "Komplette Liste ausblenden" : `Komplette Liste anzeigen (${fullListCount})`}
          </button>
          <button
            type="button"
            className="secondary compact"
            aria-expanded={filtersOpen}
            aria-controls="stock-filter-panel"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} /> Filter{activeFilterCount > 0 && ` (${activeFilterCount} aktiv)`}
          </button>
          {narrowed && (
            <span className="stock-hit-count" role="status">
              {visibleItems.length} Artikel gefunden
            </span>
          )}
        </div>
        <div id="stock-filter-panel" hidden={!filtersOpen}>
          <div className="stock-filters">
            <label>
              Kategorie
              <select
                value={stockCategoryFilter}
                onChange={(e) => {
                  setStockCategoryFilter(e.target.value);
                  setActiveSavedStockFilterId("");
                }}
              >
                <option value="all">Alle Kategorien</option>
                <option value="__none__">Ohne Kategorie</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <div className="stock-location-multiselect" ref={locationFilterRef}>
              <span>Lagerplatz</span>
              <button
                type="button"
                className="stock-location-filter-trigger"
                aria-expanded={locationFilterOpen}
                aria-controls="stock-location-filter-options"
                onClick={() => setLocationFilterOpen((open) => !open)}
              >
                <span>
                  {stockLocationFilters.length === 0
                    ? "Alle Lagerplätze"
                    : stockLocationFilters.includes("none")
                      ? "Ohne Bestand"
                      : stockLocationFilters.length === 1
                        ? sortedLocations.find((location) => location.id === stockLocationFilters[0])?.code ||
                          "1 Lagerplatz ausgewählt"
                        : `${stockLocationFilters.length} Lagerplätze ausgewählt`}
                </span>
                <span aria-hidden="true">⌄</span>
              </button>
              {locationFilterOpen && (
                <div
                  className="stock-location-filter-options"
                  id="stock-location-filter-options"
                  role="group"
                  aria-label="Lagerplätze auswählen"
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={stockLocationFilters.length === 0}
                      onChange={() => toggleStockLocationFilter("all")}
                    />
                    Alle Lagerplätze
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={stockLocationFilters.includes("none")}
                      onChange={() => toggleStockLocationFilter("none")}
                    />
                    Ohne Bestand auf allen Lagerplätzen
                  </label>
                  <div className="stock-location-filter-divider" />
                  {sortedLocations.map((location) => (
                    <label key={location.id}>
                      <input
                        type="checkbox"
                        checked={stockLocationFilters.includes(location.id)}
                        onChange={() => toggleStockLocationFilter(location.id)}
                      />
                      <span>
                        {location.code} – {location.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="stock-tools">
            <div className="saved-stock-filters">
              <label>
                Gespeicherte Filter
                <select
                  value={activeSavedStockFilterId}
                  onChange={(e) =>
                    e.target.value ? applySavedStockFilter(e.target.value) : resetStockFilters()
                  }
                >
                  <option value="">Filter auswählen</option>
                  {savedStockFilters.map((filter) => (
                    <option key={filter.id} value={filter.id}>
                      {filter.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="saved-filter-remove"
                disabled={!savedStockFilters.some((filter) => filter.id === activeSavedStockFilterId)}
                title={
                  activeSavedStockFilterId
                    ? `Gespeicherten Filter „${savedStockFilters.find((filter) => filter.id === activeSavedStockFilterId)?.name}“ löschen`
                    : "Zuerst einen gespeicherten Filter auswählen"
                }
                aria-label={
                  activeSavedStockFilterId
                    ? `Gespeicherten Filter „${savedStockFilters.find((filter) => filter.id === activeSavedStockFilterId)?.name}“ löschen`
                    : "Kein gespeicherter Filter ausgewählt"
                }
                onClick={() => void deleteSavedStockFilter(activeSavedStockFilterId)}
              >
                <Trash2 size={14} />
                <span>Aktiven Filter löschen</span>
              </button>
              {!savedStockFilters.some((filter) => filter.id === activeSavedStockFilterId) && (
                <>
                  <input
                    aria-label="Name für aktuelle Filter"
                    value={savedFilterName}
                    onChange={(e) => setSavedFilterName(e.target.value)}
                    placeholder="Aktuelle Filter benennen"
                  />
                  <button
                    type="button"
                    className="secondary save-stock-filter"
                    disabled={!savedFilterName.trim()}
                    onClick={saveCurrentStockFilter}
                  >
                    <Save size={15} /> Speichern
                  </button>
                </>
              )}
              <button
                type="button"
                className="secondary reset-stock-filters"
                disabled={
                  !query &&
                  !stockLocationFilters.length &&
                  stockCategoryFilter === "all" &&
                  !activeSavedStockFilterId
                }
                onClick={resetStockFilters}
              >
                <RefreshCw size={14} /> Filter zurücksetzen
              </button>
            </div>
            {activeSavedStockFilterId &&
              savedStockFilters.find((filter) => filter.id === activeSavedStockFilterId) && (
                <div className="active-saved-filter" role="status">
                  <span>Aktiver Filter</span>
                  <strong>
                    {savedStockFilters.find((filter) => filter.id === activeSavedStockFilterId)?.name}
                  </strong>
                </div>
              )}
          </div>
        </div>
        {canWrite && recentItems.length > 0 && !narrowed && (
          <div className="recent-items" aria-label="Zuletzt gebucht">
            <span className="recent-title">
              <History size={14} /> Zuletzt gebucht
            </span>
            {recentItems.map((i) => (
              <div className="recent-item" key={i.id}>
                <span title={i.name}>{i.name}</span>
                <button
                  className="secondary iconbutton"
                  title={`${i.name} einlagern`}
                  aria-label={`${i.name} einlagern`}
                  onClick={() => openBooking(i.id, "receipt")}
                >
                  <ArrowDownToLine size={14} />
                </button>
                <button
                  className="secondary iconbutton"
                  title={`${i.name} entnehmen`}
                  aria-label={`${i.name} entnehmen`}
                  disabled={totalFor(i.id) <= 0}
                  onClick={() => openBooking(i.id, "issue")}
                >
                  <ArrowUpFromLine size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="items" id="stock-items">
          {visibleItems.map((i) => (
            <article className="item" key={i.id}>
              <div className="itemicon iso-item" aria-label={i.category || "Artikel"}>
                <ItemIllustration item={i} />
              </div>
              <div className="itembody">
                <strong>{i.name}</strong>
                <span>
                  {i.sku}
                  {itemBarcodes(i).map((b) => ` · ${b}`)}
                </span>
                <small>
                  Minimum {formatQuantity(i.minimumStock)} {i.unit} · Ziel {formatQuantity(i.targetStock)}{" "}
                  {i.unit}
                </small>
                <span className="category-tag">{i.category || "Ohne Kategorie"}</span>
                <div className="stock-location-details">
                  {locations
                    .filter((l) =>
                      stockLocationFilters.length === 0
                        ? byLocation(i.id, l.id) !== 0
                        : stockLocationFilters.includes("none")
                          ? byLocation(i.id, l.id) === 0
                          : stockLocationFilters.includes(l.id),
                    )
                    .map((l) => {
                      const total = byLocation(i.id, l.id);
                      const lots = availableLots(i.id, l.id);
                      const undated = undatedBalance(i.id, l.id);
                      return (
                        <div className="stock-location-line" key={l.id}>
                          <strong className="stock-location-name">
                            {l.code} – {l.name}
                          </strong>
                          {undated > 0 && (
                            <span className="stock-lot-line">
                              <strong>Ohne MHD:</strong> {formatQuantity(undated)} {i.unit}
                            </span>
                          )}
                          {lots.map((x) => (
                            <span className="stock-lot-line" key={x.expiryDate}>
                              <strong>MHD {formatDateOnly(x.expiryDate)}:</strong>{" "}
                              {formatQuantity(x.quantity)} {i.unit}
                            </span>
                          ))}
                          {total === 0 && <span>Kein Bestand</span>}
                          {lotIntegrityMessage(i.id, l.id) && (
                            <span className="stock-lot-line difference">
                              Bestand widersprüchlich – bitte im Reiter „Inventur“ zählen
                            </span>
                          )}
                        </div>
                      );
                    })}
                  {stockLocationFilters.length === 0 &&
                    locations.every((l) => byLocation(i.id, l.id) === 0) && (
                      <span>Kein Bestand auf Lagerplätzen</span>
                    )}
                </div>
              </div>
              <div className="stock-actions">
                <div className="qty">
                  <strong>{formatQuantity(totalFor(i.id))}</strong>
                  <span>{i.unit}</span>
                </div>
                <div className="stock-action-buttons">
                  <button
                    className="primary compact"
                    disabled={!canWrite}
                    onClick={() => openBooking(i.id, "receipt")}
                  >
                    <ArrowDownToLine size={14} /> Einlagern
                  </button>
                  <button
                    className="secondary compact"
                    disabled={!canWrite || totalFor(i.id) <= 0}
                    onClick={() => openBooking(i.id, "issue")}
                  >
                    <ArrowUpFromLine size={14} /> Entnehmen
                  </button>
                </div>
              </div>
            </article>
          ))}
          {!showItems && (
            <p className="empty">
              {items.length
                ? "Suche einen Artikel, um Bestand, Lagerplätze und MHD zu sehen."
                : "Noch keine Artikel vorhanden. Neue Artikel legst du im Reiter „Stammdaten“ an."}
            </p>
          )}
          {showItems && !visibleItems.length && (
            <p className="empty">
              {activeFilterCount > 0
                ? "Kein Artikel passt zu Suche und Filter."
                : searchText
                  ? "Kein Artikel gefunden. Neue Artikel legst du im Reiter „Stammdaten“ an."
                  : "Zurzeit hat kein Artikel Bestand."}
            </p>
          )}
        </div>
      </section>
      {receivingOpen && (
        <Suspense fallback={null}>
          <ReceivingDialog onClose={() => setReceivingOpen(false)} />
        </Suspense>
      )}
      {scanOpen && (
        <ScanFlow
          mode="stock"
          onClose={() => setScanOpen(false)}
          onItem={(item, action) => {
            if (action) openBooking(item.id, action);
            else {
              setQuery(item.barcode || item.sku);
              setNotice(`Gescannt: ${item.name}.`);
            }
          }}
          onLocation={(location) => {
            setQuery("");
            setStockCategoryFilter("all");
            setStockLocationFilters([location.id]);
            setFiltersOpen(true);
            setActiveSavedStockFilterId("");
            setNotice(
              `Lagerplatz ${location.code} – ${location.name}: Bestand dieses Platzes wird angezeigt.`,
            );
          }}
        />
      )}
      {bookingModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setBookingModalOpen(false);
          }}
        >
          <section
            className="booking-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-modal-title"
          >
            <div className="heading">
              <div>
                <h2 id="booking-modal-title">{bookingKind === "receipt" ? "Einlagern" : "Auslagern"}</h2>
                <p>{bookingKind === "receipt" ? "Wareneingang buchen" : "Entnahme buchen"}</p>
              </div>
              <button className="iconbtn" aria-label="Schließen" onClick={() => setBookingModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="formgrid">
              <label className="phone-full">
                Artikel
                <select
                  disabled={!canWrite}
                  value={selectedItem}
                  onChange={(e) => {
                    chooseBookingItem(e.target.value, bookingKind);
                    if (bookingKind === "issue") {
                      const stocked = sortedLocations.filter((l) => byLocation(e.target.value, l.id) > 0);
                      if (stocked.length === 1) suggestExpiryForIssue(e.target.value, stocked[0].id);
                      else setExpiryDate("");
                    }
                  }}
                >
                  <option value="">Auswählen</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.sku} – {i.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="phone-full">
                Lagerplatz
                <select
                  disabled={!canWrite}
                  value={selectedLocation}
                  onChange={(e) => {
                    setSelectedLocation(e.target.value);
                    if (bookingKind === "issue") suggestExpiryForIssue(selectedItem, e.target.value);
                  }}
                >
                  <option value="">Auswählen</option>
                  {sortedLocations
                    .filter((l) =>
                      bookingKind === "receipt" ? !l.isFull : byLocation(selectedItem, l.id) > 0,
                    )
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} – {l.name}
                        {bookingKind === "issue"
                          ? ` (Bestand: ${formatQuantity(byLocation(selectedItem, l.id))})`
                          : ""}
                      </option>
                    ))}
                </select>
              </label>
              <label className={bookingKind === "issue" ? "phone-full" : ""}>
                Menge
                <input
                  autoFocus
                  disabled={!canWrite}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  lang="de-DE"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label className={bookingKind === "issue" ? "phone-full" : ""}>
                MHD / Ablaufdatum
                {bookingKind === "receipt" ? (
                  <input
                    disabled={!canWrite}
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                ) : (
                  <select
                    disabled={!canWrite}
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  >
                    <option value="">
                      {selectedLocation ? "Bitte MHD oder Ohne MHD auswählen" : "Zuerst Lagerplatz auswählen"}
                    </option>
                    {(selectedItem && selectedLocation
                      ? availableLots(selectedItem, selectedLocation).sort((a, b) =>
                          a.expiryDate.localeCompare(b.expiryDate),
                        )
                      : []
                    ).map((l) => (
                      <option key={l.expiryDate} value={l.expiryDate}>
                        {new Date(l.expiryDate + "T00:00:00").toLocaleDateString("de-DE")} · verfügbar:{" "}
                        {formatQuantity(l.quantity)}
                      </option>
                    ))}
                    {selectedItem &&
                      selectedLocation &&
                      undatedBalance(selectedItem, selectedLocation) > 0 && (
                        <option value="__NO_EXPIRY__">
                          Ohne MHD · verfügbar:{" "}
                          {formatQuantity(undatedBalance(selectedItem, selectedLocation))}
                        </option>
                      )}
                  </select>
                )}
              </label>
              <label className="full">
                Notiz
                <input
                  disabled={!canWrite}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            {bookingMessage && (
              <div
                className={`booking-feedback ${bookingMessage.includes("erfolgreich") ? "success" : "error"}`}
                role="status"
                aria-live="polite"
              >
                {bookingMessage}
              </div>
            )}
            <div className="actions modal-actions">
              <button className="secondary" onClick={() => setBookingModalOpen(false)}>
                Abbrechen
              </button>
              <button className="primary" disabled={!canWrite} onClick={() => void once(() => book(bookingKind))}>
                {bookingKind === "receipt" ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}{" "}
                {bookingKind === "receipt" ? "Wareneingang buchen" : "Entnahme buchen"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
