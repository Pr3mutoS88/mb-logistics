import { Suspense, useState } from "react";
import { MapPin, PackagePlus, Pencil, Printer, Trash2, X, Save } from "lucide-react";
import { lazyNamed } from "../../lazy";
import type { Location as LabelLocation } from "../../db";

const LabelSheet = lazyNamed<{ locations: LabelLocation[]; onClose: () => void }>(() => import("../../scan/LabelSheet"), "LabelSheet");
import { normalizeIdentifier } from "../../snapshotValidation";
import { db, type Location } from "../../db";
import { uid } from "../../state/InventoryContext";
import { useValidation } from "../../ui/useValidation";
import { useOnce } from "../../ui/useOnce";
import { changedLabel } from "../../ui/changedLabel";
import { useInventory } from "../../state/InventoryContext";

export function LocationsSection({ onShowItems }: { onShowItems: () => void }) {
  const once = useOnce();
  const {
    locations,
    sortedLocations,
    movements,
    canWrite,
    setNotice,
    askConfirm,
    showResult,
    refresh,
    withWriteTransaction,
    person,
  } = useInventory();
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [locationName, setLocationName] = useState("");
  const [locationCode, setLocationCode] = useState("");
  const [locationFull, setLocationFull] = useState(false);
  const [editLocationFull, setEditLocationFull] = useState(false);
  const [editingLocationId, setEditingLocationId] = useState("");
  const [editLocationCode, setEditLocationCode] = useState("");
  const [editLocationName, setEditLocationName] = useState("");
  const {
    validationErrors,
    validationSummary,
    setValidationErrors,
    setValidationSummary,
    clearValidationField,
    showValidation,
  } = useValidation();
  async function addLocation() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const errors: Record<string, string> = {};
    if (!locationCode.trim()) errors.addLocationCode = "Bitte einen Lagerplatz-Code eingeben.";
    else if (
      locations.some((location) => normalizeIdentifier(location.code) === normalizeIdentifier(locationCode))
    )
      errors.addLocationCode = "Dieser Lagerplatz-Code ist bereits vergeben.";
    if (!locationName.trim()) errors.addLocationName = "Bitte eine Bezeichnung eingeben.";
    if (Object.keys(errors).length) return showValidation("addLocation", errors);
    setValidationSummary((old) => ({ ...old, addLocation: "" }));
    if (
      !(await withWriteTransaction(() =>
        db.locations.add({
          id: uid(),
          code: locationCode.trim(),
          name: locationName.trim(),
          notes: "",
          isFull: locationFull,
          updatedAt: new Date().toISOString(),
          updatedBy: person.trim() || undefined,
        }),
      ))
    )
      return;
    setValidationErrors((old) =>
      Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith("addLocation"))),
    );
    setValidationSummary((old) => ({ ...old, addLocation: "" }));
    setLocationName("");
    setLocationCode("");
    setLocationFull(false);
    await refresh();
    setNotice("Lagerplatz gespeichert.");
  }
  function beginEditLocation(location: Location) {
    setValidationErrors((old) =>
      Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith("editLocation"))),
    );
    setValidationSummary((old) => ({ ...old, editLocation: "" }));
    if (!canWrite) return setNotice("Zum Ändern von Lagerplätzen bitte zuerst den Schreibmodus aktivieren.");
    setEditingLocationId(location.id);
    setEditLocationCode(location.code);
    setEditLocationName(location.name);
    setEditLocationFull(Boolean(location.isFull));
  }
  async function saveLocationEdit() {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const code = editLocationCode.trim(),
      name = editLocationName.trim();
    const errors: Record<string, string> = {};
    if (!code) errors.editLocationCode = "Bitte einen Lagerplatz-Code eingeben.";
    else if (
      locations.some(
        (l) => l.id !== editingLocationId && normalizeIdentifier(l.code) === normalizeIdentifier(code),
      )
    )
      errors.editLocationCode = "Dieser Lagerplatz-Code ist bereits vergeben.";
    if (!name) errors.editLocationName = "Bitte eine Bezeichnung eingeben.";
    if (Object.keys(errors).length) return showValidation("editLocation", errors);
    setValidationSummary((old) => ({ ...old, editLocation: "" }));
    if (!editingLocationId) return setNotice("Bitte zuerst einen Lagerplatz zum Bearbeiten auswählen.");
    const location = locations.find((l) => l.id === editingLocationId);
    if (!location) return setNotice("Lagerplatz wurde nicht gefunden.");
    if (
      !(await withWriteTransaction(() =>
        db.locations.put({
          ...location,
          code,
          name,
          isFull: editLocationFull,
          updatedAt: new Date().toISOString(),
          updatedBy: person.trim() || undefined,
        }),
      ))
    )
      return;
    setEditingLocationId("");
    setEditLocationCode("");
    setEditLocationName("");
    await refresh();
    setNotice(`Lagerplatz „${code}“ wurde aktualisiert.`);
  }
  async function deleteLocation(location: Location) {
    if (!canWrite) return setNotice("Nur im Schreibmodus möglich.");
    const linkedMovements = movements.filter((m) => m.locationId === location.id);
    if (linkedMovements.length) {
      const message = `Der Lagerplatz „${location.code} – ${location.name}“ kann nicht gelöscht werden, weil ${linkedMovements.length} Lagerbewegung(en) auf ihn verweisen.\n\nDie Sperre schützt die Buchungshistorie und die Nachvollziehbarkeit des Bestands.\n\nMögliche Vorgehensweisen:\n• Bestand auf einen anderen Lagerplatz umlagern.\n• Den Lagerplatz umbenennen, wenn er nicht mehr verwendet werden soll.\n• Historische Buchungen nicht löschen oder verändern.`;
      setNotice(message.replaceAll("\n", " "));
      showResult(message, "Lagerplatz kann nicht gelöscht werden");
      return;
    }
    if (!(await askConfirm(`Lagerplatz „${location.code} – ${location.name}“ wirklich löschen?`))) return;
    if (!(await withWriteTransaction(() => db.locations.delete(location.id)))) return;
    await refresh();
    setNotice(`Lagerplatz „${location.code}“ wurde gelöscht.`);
  }
  return (
    <section className="panel">
      <div className="view-switch master-data-switch" role="group" aria-label="Stammdatenbereich">
        <button type="button" aria-pressed="false" onClick={onShowItems}>
          Artikel
        </button>
        <button type="button" aria-pressed="true" className="active">
          Lagerplätze
        </button>
      </div>
      <div className="heading">
        <div>
          <h2>Lagerplätze</h2>
          <p>Regale, Fächer und Räume · Ändern und Löschen im Schreibmodus</p>
        </div>
        <button className="secondary compact" disabled={!locations.length} onClick={() => setLabelsOpen(true)}>
          <Printer size={15} /> Etiketten
        </button>
      </div>
      {labelsOpen && (
        <Suspense fallback={null}>
          <LabelSheet locations={sortedLocations} onClose={() => setLabelsOpen(false)} />
        </Suspense>
      )}
      <details className="formdetails">
        <summary>
          <PackagePlus size={17} /> Lagerplatz anlegen
        </summary>
        <div className="formgrid">
          <label className={validationErrors.addLocationCode ? "field-invalid" : ""}>
            Code
            <input
              id="addLocationCode"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={Boolean(validationErrors.addLocationCode)}
              disabled={!canWrite}
              value={locationCode}
              onChange={(e) => {
                setLocationCode(e.target.value);
                clearValidationField("addLocationCode", "addLocation");
              }}
              placeholder="R1-F03"
            />
            {validationErrors.addLocationCode && (
              <small className="field-error">{validationErrors.addLocationCode}</small>
            )}
          </label>
          <label className={validationErrors.addLocationName ? "field-invalid" : ""}>
            Bezeichnung
            <input
              id="addLocationName"
              aria-invalid={Boolean(validationErrors.addLocationName)}
              disabled={!canWrite}
              value={locationName}
              onChange={(e) => {
                setLocationName(e.target.value);
                clearValidationField("addLocationName", "addLocation");
              }}
              placeholder="Regal 1, Fach 3"
            />
            {validationErrors.addLocationName && (
              <small className="field-error">{validationErrors.addLocationName}</small>
            )}
          </label>
          <label className="checklabel">
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={locationFull}
              onChange={(e) => setLocationFull(e.target.checked)}
            />{" "}
            Lagerplatz ist voll
          </label>
          {validationSummary.addLocation && (
            <p className="form-validation" role="alert">
              {validationSummary.addLocation}
            </p>
          )}
          <button disabled={!canWrite} className="primary full" onClick={() => void once(addLocation)}>
            Lagerplatz speichern
          </button>
        </div>
      </details>
      <div className="loclist">
        {sortedLocations.map((l) => (
          <div className="loc loc-manage" key={l.id}>
            <MapPin size={18} />
            <div className="locinfo">
              <strong>{l.code}</strong>
              <span>{l.name}</span>
              <small>
                {l.isFull ? "Als voll markiert" : "Nicht als voll markiert"} ·{" "}
                {movements.some((m) => m.locationId === l.id)
                  ? "Historische Bewegungen vorhanden"
                  : "Keine historischen Bewegungen"}
              </small>
              {changedLabel(l) && <small className="changed-by">{changedLabel(l)}</small>}
              {editingLocationId === l.id && (
                <div className="formgrid loc-edit">
                  <label className={validationErrors.editLocationCode ? "field-invalid" : ""}>
                    Code
                    <input
                      id="editLocationCode"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={Boolean(validationErrors.editLocationCode)}
                      disabled={!canWrite}
                      value={editLocationCode}
                      onChange={(e) => {
                        setEditLocationCode(e.target.value);
                        clearValidationField("editLocationCode", "editLocation");
                      }}
                    />
                    {validationErrors.editLocationCode && (
                      <small className="field-error">{validationErrors.editLocationCode}</small>
                    )}
                  </label>
                  <label className={validationErrors.editLocationName ? "field-invalid" : ""}>
                    Bezeichnung
                    <input
                      id="editLocationName"
                      aria-invalid={Boolean(validationErrors.editLocationName)}
                      disabled={!canWrite}
                      value={editLocationName}
                      onChange={(e) => {
                        setEditLocationName(e.target.value);
                        clearValidationField("editLocationName", "editLocation");
                      }}
                    />
                    {validationErrors.editLocationName && (
                      <small className="field-error">{validationErrors.editLocationName}</small>
                    )}
                  </label>
                  <label className="checklabel">
                    <input
                      type="checkbox"
                      disabled={!canWrite}
                      checked={editLocationFull}
                      onChange={(e) => setEditLocationFull(e.target.checked)}
                    />{" "}
                    Lagerplatz ist voll
                  </label>
                  {validationSummary.editLocation && (
                    <p className="form-validation full" role="alert">
                      {validationSummary.editLocation}
                    </p>
                  )}
                  <div className="actions full">
                    <button disabled={!canWrite} className="primary" onClick={() => void once(saveLocationEdit)}>
                      <Save size={15} /> Änderungen speichern
                    </button>
                    <button className="secondary" onClick={() => setEditingLocationId("")}>
                      <X size={15} /> Abbrechen
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="loc-actions">
              <button
                className="secondary iconbutton"
                title="Lagerplatz bearbeiten"
                disabled={!canWrite}
                onClick={() => beginEditLocation(l)}
              >
                <Pencil size={16} />
              </button>
              <button
                className="secondary iconbutton dangerbutton"
                title="Lagerplatz löschen"
                disabled={!canWrite}
                onClick={() => void deleteLocation(l)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
        {!locations.length && <p className="empty">Noch keine Lagerplätze angelegt.</p>}
      </div>
      {!canWrite && (
        <p className="inventoryhint">Zum Bearbeiten oder Löschen zuerst oben in den Schreibmodus wechseln.</p>
      )}
    </section>
  );
}
