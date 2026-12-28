import { useState } from "react";
import { PackagePlus, Pencil, Trash2, X, Save } from "lucide-react";
import { db, type Item } from "../../db";
import { normalizeIdentifier } from "../../snapshotValidation";
import { NO_CATEGORY, resolveCategory } from "../../catalog";
import { uid, iso, mergeCategories } from "../../state/InventoryContext";
import { illustrationOptions } from "./illustrationOptions";
import { useValidation } from "../../ui/useValidation";
import { useOnce } from "../../ui/useOnce";
import { useInventory } from "../../state/InventoryContext";
import { barcodeFields, findItemByBarcode, itemBarcodes, parseBarcodes } from "../../scan/labels";
import { changedLabel } from "../../ui/changedLabel";
import { itemHasExpiry } from "../../domain/receipt";
import { formatQuantity, parseQuantity, formatQuantityInput } from "../../quantity";

/** Leeres Feld = 0; sonst Zahl ab 0 (Komma oder Punkt), ungültig = NaN. */
const parseStockLevel = (raw: string) => (raw.trim() === "" ? 0 : parseQuantity(raw));

export function ItemsSection({ onShowLocations }: { onShowLocations: () => void }) {
  const once = useOnce();
  const {
    items,
    movements,
    categories,
    canWrite,
    setNotice,
    askConfirm,
    refresh,
    withWriteTransaction,
    person,
  } = useInventory();
  const by = () => person.trim() || undefined;
  const [categoryName, setCategoryName] = useState("");
  const [editingCategory, setEditingCategory] = useState("");
  const [editCategoryName, setEditCategoryName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState("");
  const [newItemMaterial, setNewItemMaterial] = useState("");
  const [newIllustrationKind, setNewIllustrationKind] = useState("");
  const [editItemCategory, setEditItemCategory] = useState("");
  const [editItemMaterial, setEditItemMaterial] = useState("");
  const [editIllustrationKind, setEditIllustrationKind] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemDescription, setItemDescription] = useState("");
  const [editItemDescription, setEditItemDescription] = useState("");
  const [editingItemId, setEditingItemId] = useState("");
  const [editItemName, setEditItemName] = useState("");
  const [editSku, setEditSku] = useState("");
  const [editUnit, setEditUnit] = useState("Stück");
  const [editBarcode, setEditBarcode] = useState("");
  const [editMinimum, setEditMinimum] = useState("0");
  const [editTarget, setEditTarget] = useState("0");
  const [sku, setSku] = useState("");
  const [unit, setUnit] = useState("Stück");
  const [barcode, setBarcode] = useState("");
  const [minimum, setMinimum] = useState("0");
  const [target, setTarget] = useState("0");
  const [hasExpiry, setHasExpiry] = useState(false);
  const [editHasExpiry, setEditHasExpiry] = useState(false);
  const {
    validationErrors,
    validationSummary,
    setValidationErrors,
    setValidationSummary,
    clearValidationField,
    showValidation,
  } = useValidation();
  async function ensureCategoryExists(name: string) {
    if (!name || categories.some((c) => c.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE")))
      return true;
    const currentEntry = await db.meta.get("categories");
    let stored: unknown[] = [];
    try {
      const parsed = typeof currentEntry?.value === "string" ? JSON.parse(currentEntry.value) : [];
      stored = Array.isArray(parsed) ? parsed : [];
    } catch {
      stored = [];
    }
    const next = mergeCategories(stored, categories, [name]);
    return withWriteTransaction(() => db.meta.put({ key: "categories", value: JSON.stringify(next) }));
  }

  /** Fehlertext, wenn einer der Barcodes schon zu einem anderen Artikel gehört, sonst "". */
  function barcodeTaken(codes: string[], exceptId = "") {
    const others = items.filter((i) => i.id !== exceptId);
    for (const code of codes) {
      const owner = findItemByBarcode(code, others);
      if (owner) return `Der Barcode ${code} gehört bereits zu „${owner.name}“.`;
    }
    return "";
  }

  async function addItem() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const errors: Record<string, string> = {};
    if (!itemName.trim()) errors.addItemName = "Bitte einen Artikelnamen eingeben.";
    if (!sku.trim()) errors.addItemSku = "Bitte eine Artikelnummer eingeben.";
    else if (items.some((i) => normalizeIdentifier(i.sku) === normalizeIdentifier(sku)))
      errors.addItemSku = "Diese Artikelnummer ist bereits vergeben.";
    const barcodeList = parseBarcodes(barcode);
    const barcodeProblem = barcodeTaken(barcodeList);
    if (barcodeProblem) errors.addItemBarcode = barcodeProblem;
    const minimumValue = parseStockLevel(minimum);
    const targetValue = parseStockLevel(target);
    if (Number.isNaN(minimumValue) || Number.isNaN(targetValue))
      return setNotice("Mindest- und Zielbestand bitte als Zahl ab 0 eingeben, z. B. 2 oder 0,5.");
    if (Object.keys(errors).length) return showValidation("addItem", errors);
    setValidationSummary((old) => ({ ...old, addItem: "" }));
    const inferredCategory = resolveCategory(itemName, newItemCategory, categories);
    if (!(await ensureCategoryExists(inferredCategory))) return;
    const i: Item = {
      id: uid(),
      sku: sku.trim(),
      name: itemName.trim(),
      unit: unit.trim() || "Stück",
      ...barcodeFields(barcodeList),
      minimumStock: minimumValue,
      targetStock: targetValue,
      hasExpiry,
      notes: itemDescription.trim(),
      createdAt: iso(),
      updatedAt: iso(),
      updatedBy: by(),
      category: inferredCategory || undefined,
      ...(newItemMaterial.trim() ? { material: newItemMaterial.trim() } : {}),
      ...(newIllustrationKind ? { illustrationKind: newIllustrationKind } : {}),
    };
    if (!(await withWriteTransaction(() => db.items.add(i)))) return;
    setValidationErrors((old) =>
      Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith("addItem"))),
    );
    setValidationSummary((old) => ({ ...old, addItem: "" }));
    setItemName("");
    setItemDescription("");
    setSku("");
    setBarcode("");
    setMinimum("0");
    setTarget("0");
    setHasExpiry(false);
    setNewItemCategory("");
    setNewItemMaterial("");
    setNewIllustrationKind("");
    await refresh();
    setNotice(`Artikel „${i.name}“ lokal gespeichert.`);
  }
  function beginEditItem(item: Item) {
    setValidationErrors((old) =>
      Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith("edit"))),
    );
    setValidationSummary((old) => ({ ...old, editItem: "" }));
    if (!canWrite) return setNotice("Zum Bearbeiten bitte zuerst den Schreibmodus aktivieren.");
    setEditingItemId(item.id);
    setEditItemName(item.name);
    setEditSku(item.sku);
    setEditUnit(item.unit);
    setEditItemDescription(item.notes || "");
    setEditBarcode(itemBarcodes(item).join("\n"));
    setEditItemCategory(item.category || NO_CATEGORY);
    setEditItemMaterial(item.material || "");
    setEditIllustrationKind(item.illustrationKind || "");
    setEditMinimum(formatQuantityInput(item.minimumStock));
    setEditTarget(formatQuantityInput(item.targetStock));
    setEditHasExpiry(itemHasExpiry(item, movements));
  }
  async function saveItemEdit() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const name = editItemName.trim(),
      skuValue = editSku.trim(),
      barcodeList = parseBarcodes(editBarcode);
    const errors: Record<string, string> = {};
    if (!name) errors.editItemName = "Bitte einen Artikelnamen eingeben.";
    if (!skuValue) errors.editSku = "Bitte eine Artikelnummer eingeben.";
    else if (
      items.some(
        (i) => i.id !== editingItemId && normalizeIdentifier(i.sku) === normalizeIdentifier(skuValue),
      )
    )
      errors.editSku = "Diese Artikelnummer ist bereits vergeben.";
    const barcodeProblem = barcodeTaken(barcodeList, editingItemId);
    if (barcodeProblem) errors.editBarcode = barcodeProblem;
    const editMinimumValue = parseStockLevel(editMinimum);
    const editTargetValue = parseStockLevel(editTarget);
    if (Number.isNaN(editMinimumValue) || Number.isNaN(editTargetValue))
      return setNotice("Mindest- und Zielbestand bitte als Zahl ab 0 eingeben, z. B. 2 oder 0,5.");
    if (Object.keys(errors).length) return showValidation("editItem", errors);
    setValidationSummary((old) => ({ ...old, editItem: "" }));
    const original = items.find((i) => i.id === editingItemId);
    if (!original) return setNotice("Artikel wurde nicht gefunden.");
    const inferredCategory = resolveCategory(name, editItemCategory, categories);
    if (!(await ensureCategoryExists(inferredCategory))) return;
    if (
      !(await withWriteTransaction(() =>
        db.items.put({
          ...original,
          updatedAt: iso(),
          updatedBy: by(),
          name,
          notes: editItemDescription.trim(),
          sku: skuValue,
          unit: editUnit.trim() || "Stück",
          ...barcodeFields(barcodeList),
          minimumStock: editMinimumValue,
          targetStock: editTargetValue,
          hasExpiry: editHasExpiry,
          category: inferredCategory || undefined,
          ...(editItemMaterial.trim() ? { material: editItemMaterial.trim() } : { material: undefined }),
          ...(editIllustrationKind
            ? { illustrationKind: editIllustrationKind }
            : { illustrationKind: undefined }),
        }),
      ))
    )
      return;
    setEditingItemId("");
    await refresh();
    setNotice(`Artikel „${name}“ wurde aktualisiert.`);
  }
  async function deleteItem(item: Item) {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const linked = movements.filter((m) => m.itemId === item.id);
    if (linked.length)
      return setNotice(
        `„${item.name}“ kann nicht gelöscht werden, weil ${linked.length} Lagerbewegung(en) darauf verweisen. Damit Historie und MHD-Zuordnungen erhalten bleiben, bearbeite den Artikel oder verwende ihn künftig nicht mehr.`,
      );
    if (!(await askConfirm(`Artikel „${item.name}“ (${item.sku}) wirklich löschen?`))) return;
    if (!(await withWriteTransaction(() => db.items.delete(item.id)))) return;
    await refresh();
    setNotice(`Artikel „${item.name}“ wurde gelöscht.`);
  }
  async function saveCategory() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const name = categoryName.trim();
    if (!name) return setNotice("Bitte einen Kategorienamen eingeben.");
    if (categories.some((c) => c.toLocaleLowerCase("de") === name.toLocaleLowerCase("de")))
      return setNotice("Diese Kategorie existiert bereits.");
    const next = [...categories, name].sort((a, b) => a.localeCompare(b, "de"));
    if (!(await withWriteTransaction(() => db.meta.put({ key: "categories", value: JSON.stringify(next) }))))
      return;
    setCategoryName("");
    await refresh();
    setNotice(`Kategorie „${name}“ wurde angelegt.`);
  }
  async function renameCategory(oldName: string) {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const name = editCategoryName.trim();
    if (!name) return setNotice("Bitte einen Kategorienamen eingeben.");
    if (
      name !== oldName &&
      categories.some((c) => c.toLocaleLowerCase("de") === name.toLocaleLowerCase("de"))
    )
      return setNotice("Diese Kategorie existiert bereits.");
    const next = [...categories.filter((c) => c !== oldName), name].sort((a, b) => a.localeCompare(b, "de"));
    if (
      !(await withWriteTransaction(async () => {
        // category is intentionally not indexed; scan the local item table instead.
        const all = await db.items.toArray();
        await db.items.bulkPut(
          all
            .filter((i) => i.category === oldName)
            .map((i) => ({ ...i, category: name, updatedAt: iso(), updatedBy: by() })),
        );
        await db.meta.put({ key: "categories", value: JSON.stringify(next) });
      }))
    )
      return;
    setEditingCategory("");
    setEditCategoryName("");
    await refresh();
    setNotice(`Kategorie „${oldName}“ wurde in „${name}“ umbenannt.`);
  }
  async function deleteCategory(name: string) {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    if (
      !(await askConfirm(
        `Kategorie „${name}“ löschen? Zugeordnete Artikel bleiben erhalten und werden „Ohne Kategorie“ zugeordnet.`,
      ))
    )
      return;
    if (
      !(await withWriteTransaction(async () => {
        const all = await db.items.toArray();
        await db.items.bulkPut(
          all
            .filter((i) => i.category === name)
            .map((i) => ({ ...i, category: undefined, updatedAt: iso(), updatedBy: by() })),
        );
        await db.meta.put({ key: "categories", value: JSON.stringify(categories.filter((c) => c !== name)) });
      }))
    )
      return;
    await refresh();
    setNotice(`Kategorie „${name}“ gelöscht. Zugeordnete Artikel bleiben erhalten.`);
  }
  return (
    <section className="panel">
      <div className="view-switch master-data-switch" role="group" aria-label="Stammdatenbereich">
        <button type="button" aria-pressed="true" className="active">
          Artikel
        </button>
        <button type="button" aria-pressed="false" onClick={onShowLocations}>
          Lagerplätze
        </button>
      </div>
      <div className="heading">
        <div>
          <h2>Artikelverwaltung</h2>
          <p>Stammdaten unabhängig vom aktuellen Bestand · Bearbeiten und Löschen im Schreibmodus</p>
        </div>
        <PackagePlus size={21} />
      </div>
      <details className="formdetails">
        <summary>
          <PackagePlus size={17} /> Artikel anlegen
        </summary>
        <div className="formgrid">
          <label className={validationErrors.addItemName ? "phone-full field-invalid" : "phone-full"}>
            Artikelname
            <input
              id="addItemName"
              aria-invalid={Boolean(validationErrors.addItemName)}
              disabled={!canWrite}
              value={itemName}
              onChange={(e) => {
                setItemName(e.target.value);
                clearValidationField("addItemName", "addItem");
              }}
              placeholder="z. B. Kabelbinder"
            />
            {validationErrors.addItemName && (
              <small className="field-error">{validationErrors.addItemName}</small>
            )}
          </label>
          <label className="full">
            Artikelbeschreibung
            <textarea
              disabled={!canWrite}
              value={itemDescription}
              onChange={(e) => setItemDescription(e.target.value)}
              placeholder="Optional: Details, Größe, Marke, Verwendung"
            />
          </label>
          <label className="phone-full">
            Kategorie (automatisch, optional überschreibbar)
            <select
              disabled={!canWrite}
              value={newItemCategory}
              onChange={(e) => setNewItemCategory(e.target.value)}
            >
              <option value="">Automatisch erkennen</option>
              <option value={NO_CATEGORY}>Ohne Kategorie</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="phone-full">
            Material / Verpackung
            <select
              disabled={!canWrite}
              value={newItemMaterial}
              onChange={(e) => setNewItemMaterial(e.target.value)}
            >
              <option value="">Automatisch / unbekannt</option>
              <option>Frischware</option>
              <option>Glasflasche</option>
              <option>Tetrapack</option>
              <option>Kunststoffflasche</option>
              <option>Waschmittelflasche</option>
              <option>Konservendose</option>
              <option>Karton</option>
              <option>Gebäck</option>
            </select>
          </label>
          <label className="phone-full">
            Bildmotiv
            <select
              disabled={!canWrite}
              value={newIllustrationKind}
              onChange={(e) => setNewIllustrationKind(e.target.value)}
            >
              <option value="">Automatisch erkennen</option>
              {illustrationOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={validationErrors.addItemSku ? "field-invalid" : ""}>
            Artikelnummer
            <input
              id="addItemSku"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={Boolean(validationErrors.addItemSku)}
              disabled={!canWrite}
              value={sku}
              onChange={(e) => {
                setSku(e.target.value);
                clearValidationField("addItemSku", "addItem");
              }}
              placeholder="VB-0001"
            />
            {validationErrors.addItemSku && (
              <small className="field-error">{validationErrors.addItemSku}</small>
            )}
          </label>
          <label>
            Einheit
            <input disabled={!canWrite} value={unit} onChange={(e) => setUnit(e.target.value)} />
          </label>
          <label className={validationErrors.addItemBarcode ? "phone-full field-invalid" : "phone-full"}>
            Barcodes (einer pro Zeile)
            <textarea
              id="addItemBarcode"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={Boolean(validationErrors.addItemBarcode)}
              rows={2}
              disabled={!canWrite}
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value);
                clearValidationField("addItemBarcode", "addItem");
              }}
              placeholder="Optional, einer pro Zeile"
            />
            {validationErrors.addItemBarcode && (
              <small className="field-error">{validationErrors.addItemBarcode}</small>
            )}
          </label>
          <label>
            Mindestbestand
            <input
              disabled={!canWrite}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={minimum}
              onChange={(e) => setMinimum(e.target.value)}
            />
          </label>
          <label>
            Zielbestand
            <input
              disabled={!canWrite}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <label className="checklabel full">
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={hasExpiry}
              onChange={(e) => setHasExpiry(e.target.checked)}
            />{" "}
            Artikel hat ein MHD (beim Wareneingang Pflichtfeld)
          </label>
          {validationSummary.addItem && (
            <p className="form-validation" role="alert">
              {validationSummary.addItem}
            </p>
          )}
          <button disabled={!canWrite} className="primary full" onClick={() => void once(addItem)}>
            Artikel speichern
          </button>
        </div>
      </details>
      <details className="formdetails category-details">
        <summary>
          <PackagePlus size={17} /> Artikelkategorien ({categories.length})
        </summary>
        <div className="category-manager">
          <div className="category-create">
            <input
              disabled={!canWrite}
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="Neue Kategorie, z. B. Lebensmittel"
            />
            <button className="primary" disabled={!canWrite} onClick={() => void saveCategory()}>
              Kategorie anlegen
            </button>
          </div>
          {categories.length === 0 && (
            <p className="inventoryhint">
              Noch keine Kategorien. Artikel können auch ohne Kategorie geführt werden.
            </p>
          )}
          {categories.map((c) => (
            <div className="category-manage-row" key={c}>
              {editingCategory === c ? (
                <>
                  <input
                    disabled={!canWrite}
                    value={editCategoryName}
                    onChange={(e) => setEditCategoryName(e.target.value)}
                  />
                  <button className="primary" disabled={!canWrite} onClick={() => void renameCategory(c)}>
                    Speichern
                  </button>
                  <button className="secondary" onClick={() => setEditingCategory("")}>
                    Abbrechen
                  </button>
                </>
              ) : (
                <>
                  <strong>{c}</strong>
                  <span>{items.filter((i) => i.category === c).length} Artikel</span>
                  <button
                    className="secondary iconbutton"
                    disabled={!canWrite}
                    title="Kategorie umbenennen"
                    onClick={() => {
                      setEditingCategory(c);
                      setEditCategoryName(c);
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="secondary iconbutton dangerbutton"
                    disabled={!canWrite}
                    title="Kategorie löschen"
                    onClick={() => void deleteCategory(c)}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </details>
      <div className="items">
        {items.map((i) => (
          <article className="item item-manage" key={i.id}>
            <div className="itemicon">
              <PackagePlus size={19} />
            </div>
            <div className="itembody">
              <strong>{i.name}</strong>
              <span>
                {i.sku}
                {itemBarcodes(i).map((b) => ` · ${b}`)}
              </span>
              <small>
                Einheit: {i.unit} · Minimum: {formatQuantity(i.minimumStock)} · Ziel:{" "}
                {formatQuantity(i.targetStock)} · Kategorie: {i.category || "Ohne Kategorie"}
              </small>
              {changedLabel(i) && <small className="changed-by">{changedLabel(i)}</small>}
              {editingItemId === i.id && (
                <div className="formgrid item-edit">
                  <label className={validationErrors.editItemName ? "phone-full field-invalid" : "phone-full"}>
                    Artikelname
                    <input
                      id="editItemName"
                      aria-invalid={Boolean(validationErrors.editItemName)}
                      disabled={!canWrite}
                      value={editItemName}
                      onChange={(e) => {
                        setEditItemName(e.target.value);
                        clearValidationField("editItemName", "editItem");
                      }}
                    />
                    {validationErrors.editItemName && (
                      <small className="field-error">{validationErrors.editItemName}</small>
                    )}
                  </label>
                  <label className="full">
                    Artikelbeschreibung
                    <textarea
                      disabled={!canWrite}
                      value={editItemDescription}
                      onChange={(e) => setEditItemDescription(e.target.value)}
                      placeholder="Details, Größe, Marke, Verwendung"
                    />
                  </label>
                  <label className="phone-full">
                    Kategorie
                    <select
                      disabled={!canWrite}
                      value={editItemCategory}
                      onChange={(e) => setEditItemCategory(e.target.value)}
                    >
                      <option value="">Automatisch erkennen</option>
                      <option value={NO_CATEGORY}>Ohne Kategorie</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="phone-full">
                    Material / Verpackung
                    <select
                      disabled={!canWrite}
                      value={editItemMaterial}
                      onChange={(e) => setEditItemMaterial(e.target.value)}
                    >
                      <option value="">Automatisch / unbekannt</option>
                      <option>Frischware</option>
                      <option>Glasflasche</option>
                      <option>Tetrapack</option>
                      <option>Kunststoffflasche</option>
                      <option>Waschmittelflasche</option>
                      <option>Konservendose</option>
                      <option>Karton</option>
                      <option>Gebäck</option>
                    </select>
                  </label>
                  <label className="phone-full">
                    Bildmotiv
                    <select
                      disabled={!canWrite}
                      value={editIllustrationKind}
                      onChange={(e) => setEditIllustrationKind(e.target.value)}
                    >
                      <option value="">Automatisch erkennen</option>
                      {illustrationOptions.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={validationErrors.editSku ? "field-invalid" : ""}>
                    Artikelnummer
                    <input
                      id="editSku"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={Boolean(validationErrors.editSku)}
                      disabled={!canWrite}
                      value={editSku}
                      onChange={(e) => {
                        setEditSku(e.target.value);
                        clearValidationField("editSku", "editItem");
                      }}
                    />
                    {validationErrors.editSku && (
                      <small className="field-error">{validationErrors.editSku}</small>
                    )}
                  </label>
                  <label>
                    Einheit
                    <input
                      disabled={!canWrite}
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value)}
                    />
                  </label>
                  <label className={validationErrors.editBarcode ? "phone-full field-invalid" : "phone-full"}>
                    Barcodes (einer pro Zeile)
                    <textarea
                      id="editBarcode"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={Boolean(validationErrors.editBarcode)}
                      rows={2}
                      disabled={!canWrite}
                      value={editBarcode}
                      onChange={(e) => {
                        setEditBarcode(e.target.value);
                        clearValidationField("editBarcode", "editItem");
                      }}
                    />
                    {validationErrors.editBarcode && (
                      <small className="field-error">{validationErrors.editBarcode}</small>
                    )}
                  </label>
                  <label>
                    Mindestbestand
                    <input
                      disabled={!canWrite}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={editMinimum}
                      onChange={(e) => setEditMinimum(e.target.value)}
                    />
                  </label>
                  <label>
                    Zielbestand
                    <input
                      disabled={!canWrite}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={editTarget}
                      onChange={(e) => setEditTarget(e.target.value)}
                    />
                  </label>
                  <label className="checklabel full">
                    <input
                      type="checkbox"
                      disabled={!canWrite}
                      checked={editHasExpiry}
                      onChange={(e) => setEditHasExpiry(e.target.checked)}
                    />{" "}
                    Artikel hat ein MHD (beim Wareneingang Pflichtfeld)
                  </label>
                  {validationSummary.editItem && (
                    <p className="form-validation full" role="alert">
                      {validationSummary.editItem}
                    </p>
                  )}
                  <div className="actions full">
                    <button disabled={!canWrite} className="primary" onClick={() => void once(saveItemEdit)}>
                      <Save size={15} /> Änderungen speichern
                    </button>
                    <button className="secondary" onClick={() => setEditingItemId("")}>
                      <X size={15} /> Abbrechen
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="item-actions">
              <button
                className="secondary iconbutton"
                title="Artikel bearbeiten"
                disabled={!canWrite}
                onClick={() => beginEditItem(i)}
              >
                <Pencil size={16} />
              </button>
              <button
                className="secondary iconbutton dangerbutton"
                title="Artikel löschen"
                disabled={!canWrite}
                onClick={() => void deleteItem(i)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>
        ))}
        {!items.length && <p className="empty">Noch keine Artikel angelegt.</p>}
      </div>

      {!canWrite && (
        <p className="inventoryhint">Zum Bearbeiten oder Löschen zuerst oben in den Schreibmodus wechseln.</p>
      )}
    </section>
  );
}
