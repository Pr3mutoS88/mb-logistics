import { useState } from "react";
import { BarChart3, ArrowDownToLine, ArrowUpFromLine, RefreshCw, CalendarClock, Undo2 } from "lucide-react";
import { db, type Movement } from "../../db";
import { planReversal, reversedIds } from "../../domain/reversal";
import { uid, iso } from "../../state/InventoryContext";
import { AnalysisView } from "./AnalysisView";
import { movementKindLabel } from "../../domain/stock";
import { formatQuantity, roundQuantity } from "../../quantity";
import { useInventory } from "../../state/InventoryContext";

export function HistoryPage() {
  const { items, locations, movements, canWrite, person, askConfirm, setNotice, withWriteTransaction, refresh, showResult } =
    useInventory();
  const reversed = reversedIds(movements);
  async function reverse(target: Movement) {
    if (!canWrite) return setNotice("Zum Stornieren oben auf „Schreiben“ tippen.");
    const item = items.find((i) => i.id === target.itemId);
    const plan = planReversal(target, movements, {
      now: iso(),
      operatorName: person.trim() || undefined,
      newId: uid,
      itemName: item?.name,
    });
    if (!plan.ok) return showResult(plan.reason, "Storno nicht möglich");
    if (
      !(await askConfirm(
        `${plan.summary} Die ursprüngliche Buchung bleibt in der Historie sichtbar und wird als „storniert“ markiert.`,
      ))
    )
      return;
    if (!(await withWriteTransaction(() => db.movements.bulkAdd(plan.movements)))) return;
    await refresh();
    setNotice(`Buchung storniert: ${item?.name || "Artikel"}.`);
  }
  const [historyAnalysisView, setHistoryAnalysisView] = useState<"history" | "analysis">("history");
  return (
    <>
      <div className="panel history-analysis-switch">
        <div>
          <h2>Historie & Analyse</h2>
          <p>Buchungsverlauf und Lagerplatzkennzahlen</p>
        </div>
        <div className="view-switch">
          <button
            className={historyAnalysisView === "history" ? "active" : ""}
            onClick={() => setHistoryAnalysisView("history")}
          >
            <RefreshCw size={16} /> Historie
          </button>
          <button
            className={historyAnalysisView === "analysis" ? "active" : ""}
            onClick={() => setHistoryAnalysisView("analysis")}
          >
            <BarChart3 size={16} /> Analyse
          </button>
        </div>
      </div>
      {historyAnalysisView === "history" && (
        <section className="panel history-panel">
          {(() => {
            // Buchungen sind bereits neueste zuerst sortiert (beim Laden). ISO-Zeiten direkt vergleichen.
            const sorted = movements;
            const startOfToday = new Date();
            startOfToday.setHours(0, 0, 0, 0);
            const todayStart = startOfToday.getTime();
            const todayEnd = todayStart + 864e5;
            const todayRows = sorted.filter((m) => {
              const t = Date.parse(m.occurredAt);
              return t >= todayStart && t < todayEnd;
            });
            const incoming = sorted
              .filter((m) => m.quantityDelta > 0)
              .reduce((n, m) => roundQuantity(n + m.quantityDelta), 0);
            const outgoing = sorted
              .filter((m) => m.quantityDelta < 0)
              .reduce((n, m) => roundQuantity(n + Math.abs(m.quantityDelta)), 0);
            const max = Math.max(incoming, outgoing, 1);
            return (
              <>
                <div className="heading">
                  <div>
                    <h2>Bewegungen</h2>
                    <p>Bestandsveränderungen und letzte Buchungen</p>
                  </div>
                  <RefreshCw size={21} />
                </div>
                <div className="history-summary">
                  <div className="history-stat">
                    <span className="history-stat-icon">
                      <RefreshCw size={16} />
                    </span>
                    <div>
                      <small>Buchungen gesamt</small>
                      <strong>{sorted.length}</strong>
                    </div>
                  </div>
                  <div className="history-stat">
                    <span className="history-stat-icon">
                      <CalendarClock size={16} />
                    </span>
                    <div>
                      <small>Heute</small>
                      <strong>{todayRows.length}</strong>
                    </div>
                  </div>
                  <div className="history-stat">
                    <span className="history-stat-icon history-in-icon">
                      <ArrowDownToLine size={16} />
                    </span>
                    <div>
                      <small>Zugänge</small>
                      <strong>+{formatQuantity(incoming)}</strong>
                    </div>
                  </div>
                  <div className="history-stat">
                    <span className="history-stat-icon history-out-icon">
                      <ArrowUpFromLine size={16} />
                    </span>
                    <div>
                      <small>Abgänge</small>
                      <strong>−{formatQuantity(outgoing)}</strong>
                    </div>
                  </div>
                </div>
                <div className="history-flow">
                  <div>
                    <span>
                      <i className="flow-dot incoming" /> Zugänge
                    </span>
                    <div className="flow-track">
                      <i className="flow-fill incoming" style={{ width: `${(incoming / max) * 100}%` }} />
                    </div>
                    <b>{formatQuantity(incoming)}</b>
                  </div>
                  <div>
                    <span>
                      <i className="flow-dot outgoing" /> Abgänge
                    </span>
                    <div className="flow-track">
                      <i className="flow-fill outgoing" style={{ width: `${(outgoing / max) * 100}%` }} />
                    </div>
                    <b>{formatQuantity(outgoing)}</b>
                  </div>
                </div>
                <div className="history-list-heading">
                  <h3>Letzte Buchungen</h3>
                  <span>{sorted.length} Einträge · neueste zuerst</span>
                </div>
                <div className="history">
                  {sorted.slice(0, 100).map((m) => {
                    const i = items.find((x) => x.id === m.itemId),
                      l = locations.find((x) => x.id === m.locationId);
                    const isReversed = reversed.has(m.id);
                    return (
                      <article className={`hist${isReversed ? " hist-reversed" : ""}`} key={m.id}>
                        <div className={m.quantityDelta > 0 ? "pos" : "neg"}>
                          {m.quantityDelta > 0 ? (
                            <ArrowDownToLine size={15} />
                          ) : (
                            <ArrowUpFromLine size={15} />
                          )}
                        </div>
                        <div className="histbody">
                          <strong>{i?.name || "Unbekannter Artikel"}</strong>
                          <span>
                            {l?.code || "Unbekannter Platz"} · {m.note || movementKindLabel(m.kind)}
                          </span>
                          <small>
                            {new Date(m.occurredAt).toLocaleString("de-DE")} ·{" "}
                            {m.operatorName || "Bediener unbekannt"}
                            {isReversed && <em className="hist-badge"> · storniert</em>}
                          </small>
                        </div>
                        {canWrite && !isReversed && !m.reversalOf && (
                          <button
                            className="secondary iconbutton hist-undo"
                            title="Buchung stornieren"
                            aria-label={`Buchung stornieren: ${i?.name || "Artikel"}`}
                            onClick={() => void reverse(m)}
                          >
                            <Undo2 size={15} />
                          </button>
                        )}
                        <b className={m.quantityDelta > 0 ? "movement-positive" : "movement-negative"}>
                          {m.quantityDelta > 0 ? "+" : ""}
                          {formatQuantity(m.quantityDelta)}
                        </b>
                      </article>
                    );
                  })}
                  {!sorted.length && <p className="empty">Noch keine Bewegungen vorhanden.</p>}
                  {sorted.length > 100 && (
                    <p className="history-footnote">Angezeigt werden die 100 neuesten Buchungen.</p>
                  )}
                </div>
              </>
            );
          })()}
        </section>
      )}
      {historyAnalysisView === "analysis" && <AnalysisView />}
    </>
  );
}
