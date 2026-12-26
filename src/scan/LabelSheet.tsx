import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import type { Location } from "../db";
import { Code128Svg } from "./Code128Svg";
import { locationLabelText } from "./labels";

/**
 * Druckbare Etiketten für Lagerplätze (Code 128). Ein Scan des Etiketts wählt den Lagerplatz –
 * im Bestand als Filter, in der Inventur als zu zählender Platz.
 */
export function LabelSheet({ locations, onClose }: { locations: Location[]; onClose: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(locations.map((l) => l.id)));
  const selected = locations.filter((l) => chosen.has(l.id));
  useEffect(() => {
    const after = () => document.body.classList.remove("printing-labels");
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("afterprint", after);
      after();
    };
  }, []);
  const toggle = (id: string) =>
    setChosen((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <>
      <div
        className="modal-backdrop confirm-backdrop"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <section className="confirm-modal label-modal" role="dialog" aria-modal="true" aria-labelledby="labels-title">
          <div className="confirm-heading">
            <div className="confirm-mark">
              <Printer size={21} />
            </div>
            <div>
              <h2 id="labels-title">Lagerplatz-Etiketten</h2>
              <p>Ausdrucken und an Regal oder Fach kleben – dann genügt ein Scan.</p>
            </div>
            <button className="iconbtn" aria-label="Schließen" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
          <div className="label-picker">
            <label className="checklabel">
              <input
                type="checkbox"
                checked={chosen.size === locations.length}
                onChange={(e) => setChosen(new Set(e.target.checked ? locations.map((l) => l.id) : []))}
              />{" "}
              Alle ({locations.length})
            </label>
            {locations.map((l) => (
              <label className="checklabel" key={l.id}>
                <input type="checkbox" checked={chosen.has(l.id)} onChange={() => toggle(l.id)} /> {l.code} – {l.name}
              </label>
            ))}
          </div>
          <div className="label-preview" aria-hidden="true">
            {selected.slice(0, 2).map((l) => (
              <LabelCard key={l.id} location={l} />
            ))}
          </div>
          <div className="confirm-actions">
            <button className="secondary" onClick={onClose}>
              Schließen
            </button>
            <button
              className="primary"
              disabled={!selected.length}
              onClick={() => {
                document.body.classList.add("printing-labels");
                window.print();
              }}
            >
              <Printer size={16} /> {selected.length} Etikett{selected.length === 1 ? "" : "en"} drucken
            </button>
          </div>
        </section>
      </div>
      {createPortal(
        <div className="label-print-sheet">
          {selected.map((l) => (
            <LabelCard key={l.id} location={l} />
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

function LabelCard({ location }: { location: Location }) {
  return (
    <div className="label-card">
      <div className="label-text">
        <strong>{location.code}</strong>
        <span>{location.name}</span>
      </div>
      <Code128Svg text={locationLabelText(location)} />
      <small>{locationLabelText(location)}</small>
    </div>
  );
}
