import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { formatQuantity } from "../../quantity";
import type { Item, Location } from "../../db";
import { useInventory } from "../../state/InventoryContext";
import { ConsumptionSection } from "./ConsumptionSection";

export function AnalysisView() {
  const { items, locations, sortedLocations, categories, inventoryChecks, stock } = useInventory();
  const { byLocation } = stock;
  const [categoryAnalysisFilter, setCategoryAnalysisFilter] = useState("all");
  const [categoryLocationFilter, setCategoryLocationFilter] = useState("all");
  const [inventoryHistoryFilter, setInventoryHistoryFilter] = useState<"all" | "with" | "without">("all");
  return (
    <section className="panel analysis-panel">
      <div className="heading">
        <div>
          <h2>Lagerplatzanalyse</h2>
          <p>Belegung, freie Plätze und Auslastung auf Basis des aktuellen Bestands</p>
        </div>
        <BarChart3 size={22} />
      </div>
      <ConsumptionSection />
      <details className="analysis-collapsible">
        <summary>
          <span>Bestand nach Artikelkategorie</span>
          <small>Kategorieanteile am Bestand</small>
        </summary>
        <div className="analysis-collapsible-body">
          <div className="analysis-chart category-analysis">
            <div className="analysis-section-title">
              <h3>Bestand nach Artikelkategorie</h3>
              <span>Kategorieanteile am Bestand</span>
            </div>
            <div className="formgrid category-analysis-filters">
              <label>
                Kategorie filtern
                <select
                  value={categoryAnalysisFilter}
                  onChange={(e) => setCategoryAnalysisFilter(e.target.value)}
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
              <label>
                Lagerplatz filtern
                <select
                  value={categoryLocationFilter}
                  onChange={(e) => setCategoryLocationFilter(e.target.value)}
                >
                  <option value="all">Gesamter Lagerbestand</option>
                  {sortedLocations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} – {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {(() => {
              const qtyFor = (i: Item) =>
                locations
                  .filter((l) => categoryLocationFilter === "all" || l.id === categoryLocationFilter)
                  .reduce((sum, l) => sum + Math.max(0, byLocation(i.id, l.id)), 0);
              const relevant = items.filter(
                (i) =>
                  (categoryAnalysisFilter === "all" ||
                    (categoryAnalysisFilter === "__none__"
                      ? !i.category
                      : i.category === categoryAnalysisFilter)) &&
                  qtyFor(i) > 0,
              );
              const totalQty = relevant.reduce((sum, i) => sum + qtyFor(i), 0);
              // Mengen verschiedener Einheiten (Stück, Dose, kg …) werden je Einheit ausgewiesen.
              const unitBreakdown = (group: Item[]) => {
                const byUnit = new Map<string, number>();
                for (const i of group) byUnit.set(i.unit, (byUnit.get(i.unit) || 0) + qtyFor(i));
                return [...byUnit.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([unit, qty]) => `${formatQuantity(qty)} ${unit}`)
                  .join(" · ");
              };
              const mixedUnits = new Set(relevant.map((i) => i.unit)).size > 1;
              const totalUnitLabel = mixedUnits ? "Mengen gesamt" : `${relevant[0]?.unit || "Stück"} gesamt`;
              const rows = (
                categoryAnalysisFilter === "all"
                  ? [...categories, "Ohne Kategorie"]
                  : [categoryAnalysisFilter === "__none__" ? "Ohne Kategorie" : categoryAnalysisFilter]
              )
                .map((c) => {
                  const group = relevant.filter((i) => (i.category || "Ohne Kategorie") === c);
                  const qty = group.reduce((sum, i) => sum + qtyFor(i), 0);
                  return {
                    name: c,
                    count: group.length,
                    qty,
                    units: unitBreakdown(group),
                    pct: totalQty ? Math.round((qty / totalQty) * 100) : 0,
                  };
                })
                .filter(
                  (r) => categoryAnalysisFilter !== "all" || r.count > 0 || categories.includes(r.name),
                );
              let pieOffset = 0;
              const pieSlices = rows
                .filter((r) => r.qty > 0)
                .map((r, index) => {
                  const start = pieOffset;
                  pieOffset += totalQty ? (r.qty / totalQty) * 100 : 0;
                  return {
                    ...r,
                    color: `hsl(${Math.round((index * 360) / Math.max(rows.filter((x) => x.qty > 0).length, 1))} 48% 48%)`,
                    start,
                    end: pieOffset,
                  };
                });
              const pieBackground = pieSlices.length
                ? `conic-gradient(${pieSlices.map((s) => `${s.color} ${s.start}% ${s.end}%`).join(",")})`
                : "#e5ebe6";
              return (
                <>
                  <div className="analysis-kpis">
                    <div className="analysis-kpi kpi-used">
                      <span className="kpi-label">Artikeltypen</span>
                      <strong>{relevant.length}</strong>
                      <small>mit positivem Bestand</small>
                    </div>
                    <div className="analysis-kpi kpi-rate">
                      <span className="kpi-label">{mixedUnits ? "Mengen gesamt" : "Einheiten gesamt"}</span>
                      <strong>{formatQuantity(totalQty)}</strong>
                      <small>{mixedUnits ? unitBreakdown(relevant) : "im gewählten Bereich"}</small>
                    </div>
                  </div>
                  {rows.length === 0 || !relevant.length ? (
                    <p className="empty">Für diese Auswahl ist kein positiver Bestand vorhanden.</p>
                  ) : (
                    <div className="category-results">
                      <div className="category-visuals">
                        <div className="category-pie-wrap">
                          <div
                            className="category-pie"
                            role="img"
                            aria-label={`Kreisdiagramm des Bestands nach Kategorie, insgesamt ${formatQuantity(totalQty)} (${unitBreakdown(relevant)})`}
                            style={{ background: pieBackground }}
                          >
                            <div className="category-pie-center">
                              <strong>{formatQuantity(totalQty)}</strong>
                              <span>{totalUnitLabel}</span>
                            </div>
                          </div>
                          <div className="category-pie-legend">
                            {pieSlices.map((s) => (
                              <div className="category-pie-legend-row" key={s.name}>
                                <i style={{ background: s.color }} />
                                <span>{s.name}</span>
                                <strong>{s.pct}%</strong>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="category-analysis-list">
                        {rows.map((r) => (
                          <div className="category-analysis-row" key={r.name}>
                            <div className="category-analysis-head">
                              <strong>{r.name}</strong>
                              <span>
                                {r.count} Artikeltypen · {r.units || "kein Bestand"} · {r.pct}%
                              </span>
                            </div>
                            <div className="category-progress">
                              <i style={{ width: `${r.pct}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <p className="analysis-note">
                    Die Prozentanteile beziehen sich auf die aufsummierten positiven Bestandsmengen im
                    gewählten Bereich. Artikel mit null oder negativem Bestand werden nicht in die Anteile
                    eingerechnet. Bei unterschiedlichen Einheiten (z. B. Stück, Dose, kg) werden die Mengen
                    für die Prozentanteile addiert; die Mengen je Einheit stehen in jeder Zeile.
                  </p>
                </>
              );
            })()}
          </div>
        </div>
      </details>
      {(() => {
        const isUsed = (l: Location) => items.some((i) => byLocation(i.id, l.id) > 0);
        const usedLocations = locations.filter(isUsed);
        const availableLocations = locations.filter((l) => !l.isFull && !isUsed(l));
        const fullLocations = locations.filter((l) => l.isFull);
        const total = locations.length;
        const used = usedLocations.length;
        const available = availableLocations.length;
        const full = fullLocations.length;
        const utilization = total ? Math.round((used / total) * 100) : 0;
        const countPct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
        return (
          <>
            <div className="analysis-kpis">
              <div className="analysis-kpi kpi-used">
                <span className="kpi-label">Belegte Lagerplätze</span>
                <strong>{used}</strong>
                <small>{countPct(used)}% aller Plätze</small>
              </div>
              <div className="analysis-kpi kpi-free">
                <span className="kpi-label">Freie Lagerplätze</span>
                <strong>{available}</strong>
                <small>{countPct(available)}% aller Plätze</small>
              </div>
              <div className="analysis-kpi kpi-full">
                <span className="kpi-label">Als voll markiert</span>
                <strong>{full}</strong>
                <small>{fullLocations.filter((l) => !isUsed(l)).length} davon ohne Bestand</small>
              </div>
              <div className="analysis-kpi kpi-rate">
                <span className="kpi-label">Lagerplatzauslastung</span>
                <strong>{utilization}%</strong>
                <small>
                  {used} von {total} Plätzen belegt
                </small>
              </div>
            </div>
            <details className="analysis-collapsible">
              <summary>
                <span>Platzverteilung und Lagerplatzstatus</span>
                <small>Diagramm und Statusübersicht</small>
              </summary>
              <div className="analysis-collapsible-body">
                <div className="analysis-grid">
                  <div className="analysis-chart">
                    <div className="analysis-section-title">
                      <h3>Platzverteilung</h3>
                      <span>{total} Lagerplätze gesamt</span>
                    </div>
                    <div className="distribution">
                      <div
                        className="distribution-ring"
                        style={{
                          background: total
                            ? `conic-gradient(#2f855a 0% ${countPct(used)}%, #7ab5e0 ${countPct(used)}% ${countPct(used) + countPct(available)}%, #d6a34d ${countPct(used) + countPct(available)}% 100%)`
                            : "#dce3dd",
                        }}
                      >
                        <div className="distribution-center">
                          <strong>{utilization}%</strong>
                          <span>belegt</span>
                        </div>
                      </div>
                      <div className="distribution-legend">
                        <div>
                          <i className="legend-used" />
                          <span>Belegt</span>
                          <strong>{used}</strong>
                          <small>{countPct(used)}%</small>
                        </div>
                        <div>
                          <i className="legend-free" />
                          <span>Frei</span>
                          <strong>{available}</strong>
                          <small>{countPct(available)}%</small>
                        </div>
                        <div>
                          <i className="legend-full" />
                          <span>Als voll markiert</span>
                          <strong>{full}</strong>
                          <small>{countPct(full)}%</small>
                        </div>
                      </div>
                    </div>
                    <div className="capacity-bar">
                      <div className="capacity-bar-used" style={{ width: `${countPct(used)}%` }} />
                      <div className="capacity-bar-free" style={{ width: `${countPct(available)}%` }} />
                      <div className="capacity-bar-full" style={{ width: `${countPct(full)}%` }} />
                    </div>
                    <p className="analysis-note">
                      Die Auslastung beschreibt den Anteil der Lagerplätze mit positivem Bestand an allen
                      angelegten Lagerplätzen. Sie misst keine Volumen- oder Regal-Kapazität.
                    </p>
                  </div>
                  <div className="analysis-chart">
                    <div className="analysis-section-title">
                      <h3>Lagerplatzstatus</h3>
                      <span>Aktuelle Verteilung</span>
                    </div>
                    <div className="status-breakdown">
                      <div>
                        <span>Mit Bestand</span>
                        <div className="status-track">
                          <i className="status-used" style={{ width: `${countPct(used)}%` }} />
                        </div>
                        <strong>{used}</strong>
                      </div>
                      <div>
                        <span>Leer und verfügbar</span>
                        <div className="status-track">
                          <i className="status-free" style={{ width: `${countPct(available)}%` }} />
                        </div>
                        <strong>{available}</strong>
                      </div>
                      <div>
                        <span>Als voll markiert</span>
                        <div className="status-track">
                          <i className="status-full" style={{ width: `${countPct(full)}%` }} />
                        </div>
                        <strong>{full}</strong>
                      </div>
                    </div>
                    <div className="analysis-insight">
                      {total === 0
                        ? "Lege zuerst Lagerplätze an, um eine Auswertung zu erhalten."
                        : utilization >= 85
                          ? "Hohe Lagerplatzbelegung: Prüfe, ob zusätzliche Lagerplätze benötigt werden."
                          : utilization >= 60
                            ? "Die Lagerplatzbelegung ist im mittleren bis hohen Bereich."
                            : "Es sind noch vergleichsweise viele Lagerplätze frei."}
                    </div>
                  </div>
                </div>
              </div>
            </details>
            {(() => {
              const latestByLocation = new Map<string, (typeof inventoryChecks)[number]>();
              for (const check of inventoryChecks) {
                if (!latestByLocation.has(check.locationId)) latestByLocation.set(check.locationId, check);
              }
              const counted = locations.filter((l) => latestByLocation.has(l.id)).length;
              const totalLocations = locations.length;
              const pct = (n: number) => (totalLocations ? Math.round((n / totalLocations) * 100) : 0);
              const filtered = inventoryChecks.filter(
                (c) =>
                  inventoryHistoryFilter === "all" ||
                  (inventoryHistoryFilter === "with" ? c.differences > 0 : c.differences === 0),
              );
              return (
                <>
                  <details className="analysis-collapsible">
                    <summary>
                      <span>Inventurauswertung</span>
                      <small>Fortschritt und Differenzen</small>
                    </summary>
                    <div className="analysis-collapsible-body">
                      <div className="analysis-chart inventory-analysis">
                        <div className="analysis-section-title">
                          <h3>Inventurauswertung</h3>
                          <span>Aktueller Stand nach letzter Inventur je Lagerplatz</span>
                        </div>
                        <div className="analysis-kpis">
                          <div className="analysis-kpi kpi-rate">
                            <span className="kpi-label">Gezählte Lagerplätze</span>
                            <strong>{counted}</strong>
                            <small>{pct(counted)}% aller Lagerplätze</small>
                          </div>
                          <div className="analysis-kpi kpi-free">
                            <span className="kpi-label">Noch nicht gezählt</span>
                            <strong>{totalLocations - counted}</strong>
                            <small>{pct(totalLocations - counted)}% aller Lagerplätze</small>
                          </div>
                          <div className="analysis-kpi kpi-used">
                            <span className="kpi-label">Inventuren mit Differenz</span>
                            <strong>{inventoryChecks.filter((c) => c.differences > 0).length}</strong>
                            <small>Abgeschlossene Inventurvorgänge</small>
                          </div>
                          <div className="analysis-kpi kpi-full">
                            <span className="kpi-label">Ohne Differenz</span>
                            <strong>{inventoryChecks.filter((c) => c.differences === 0).length}</strong>
                            <small>Abgeschlossene Inventurvorgänge</small>
                          </div>
                        </div>
                        <div className="capacity-bar inventory-progress">
                          <div className="capacity-bar-used" style={{ width: `${pct(counted)}%` }} />
                        </div>
                        <p className="analysis-note">
                          Ein Lagerplatz gilt als gezählt, sobald eine Inventur abgeschlossen wurde – auch
                          wenn der Platz leer ist oder keine Bestandsposition eingetragen wurde. Für den
                          Fortschritt zählt jeweils die letzte Inventur pro Lagerplatz.
                        </p>
                      </div>
                    </div>
                  </details>
                  <details className="analysis-collapsible">
                    <summary>
                      <span>Inventurhistorie</span>
                      <small>Abgeschlossene Inventuren</small>
                    </summary>
                    <div className="analysis-collapsible-body">
                      <div className="analysis-chart inventory-analysis">
                        <div className="analysis-section-title">
                          <h3>Inventurhistorie</h3>
                          <span>{filtered.length} Einträge</span>
                        </div>
                        <div className="view-switch inventory-filter">
                          <button
                            className={inventoryHistoryFilter === "all" ? "active" : ""}
                            onClick={() => setInventoryHistoryFilter("all")}
                          >
                            Alle
                          </button>
                          <button
                            className={inventoryHistoryFilter === "with" ? "active" : ""}
                            onClick={() => setInventoryHistoryFilter("with")}
                          >
                            Mit Differenzen
                          </button>
                          <button
                            className={inventoryHistoryFilter === "without" ? "active" : ""}
                            onClick={() => setInventoryHistoryFilter("without")}
                          >
                            Ohne Differenzen
                          </button>
                        </div>
                        {filtered.length === 0 ? (
                          <p className="empty">Noch keine passenden Inventuren dokumentiert.</p>
                        ) : (
                          <div className="location-analysis-list">
                            {filtered.map((c) => (
                              <div className="location-analysis-row" key={c.id}>
                                <div className="location-analysis-main">
                                  <strong>
                                    {c.locationCode} – {c.locationName}
                                  </strong>
                                  <span>
                                    {new Date(c.occurredAt).toLocaleString("de-DE")} · {c.positions}{" "}
                                    Bestandspositionen geprüft · {c.differences} Korrekturen · Differenzmenge
                                    absolut: {formatQuantity(c.differenceUnits)}
                                  </span>
                                </div>
                                <span
                                  className={`location-status ${c.differences ? "state-full" : "state-used"}`}
                                >
                                  {c.differences ? "Mit Differenz" : "Ohne Differenz"}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                </>
              );
            })()}
            <details className="analysis-collapsible">
              <summary>
                <span>Auswertung je Lagerplatz</span>
                <small>Lagerplatzdetails</small>
              </summary>
              <div className="analysis-collapsible-body">
                <div className="analysis-chart location-analysis">
                  <div className="analysis-section-title">
                    <h3>Auswertung je Lagerplatz</h3>
                    <span>{locations.length} Einträge</span>
                  </div>
                  {locations.length === 0 ? (
                    <p className="analysis-note">Noch keine Lagerplätze angelegt.</p>
                  ) : (
                    <div className="location-analysis-list">
                      {[...locations]
                        .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
                        .map((l) => {
                          const qty = items.reduce((sum, i) => sum + Math.max(0, byLocation(i.id, l.id)), 0);
                          const itemCount = items.filter((i) => byLocation(i.id, l.id) > 0).length;
                          const state = l.isFull ? "Als voll markiert" : itemCount ? "Belegt" : "Frei";
                          return (
                            <div className="location-analysis-row" key={l.id}>
                              <div className="location-analysis-main">
                                <strong>
                                  {l.code} – {l.name}
                                </strong>
                                <span>
                                  {itemCount} Artikel mit Bestand · Gesamtmenge {formatQuantity(qty)}
                                </span>
                              </div>
                              <span
                                className={`location-status ${l.isFull ? "state-full" : itemCount ? "state-used" : "state-free"}`}
                              >
                                {state}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </details>
          </>
        );
      })()}
    </section>
  );
}
