import { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check } from "lucide-react";
import { db, type Item } from "../../db";
import { analyzeConsumption, type ItemConsumption, type PeriodKind } from "../../domain/consumption";
import { formatQuantity } from "../../quantity";
import { iso, useInventory } from "../../state/InventoryContext";

const RANGES: Record<PeriodKind, number[]> = { week: [8, 12, 26], month: [3, 6, 12] };

/**
 * Verbrauchsanalyse: Entnahmen je Woche oder Monat, Rangliste der meistverbrauchten Artikel und
 * Vorschläge für den Mindestbestand auf Basis des durchschnittlichen Verbrauchs.
 */
export function ConsumptionSection() {
  const { items, movements, categories, canWrite, person, askConfirm, setNotice, withWriteTransaction, refresh } =
    useInventory();
  const [kind, setKind] = useState<PeriodKind>("week");
  const [count, setCount] = useState(12);
  const [coverWeeks, setCoverWeeks] = useState(2);
  const [category, setCategory] = useState("all");
  const [sortBy, setSortBy] = useState<"count" | "change">("count");
  const [selected, setSelected] = useState("");
  const [showAll, setShowAll] = useState(false);

  const relevantItems = useMemo(
    () =>
      items.filter((i) =>
        category === "all" ? true : category === "__none__" ? !i.category : i.category === category,
      ),
    [items, category],
  );
  const analysis = useMemo(
    () => analyzeConsumption(movements, relevantItems, { kind, count, coverWeeks }),
    [movements, relevantItems, kind, count, coverWeeks],
  );
  const rows = useMemo(() => {
    const sorted = [...analysis.rows];
    if (sortBy === "count") sorted.sort((a, b) => b.count - a.count || b.total - a.total);
    else
      sorted.sort(
        (a, b) =>
          Math.abs(b.suggestion - b.item.minimumStock) - Math.abs(a.suggestion - a.item.minimumStock) ||
          b.count - a.count,
      );
    return sorted;
  }, [analysis.rows, sortBy]);
  const visibleRows = showAll ? rows : rows.slice(0, 12);
  const changes = rows.filter((r) => r.reliable && r.suggestion !== r.item.minimumStock);
  const selectedRow = rows.find((r) => r.item.id === selected);
  const chartValues = selectedRow ? selectedRow.perBucket : analysis.bookingsPerBucket;
  const chartMax = Math.max(1, ...chartValues);
  const per = kind === "week" ? "Woche" : "Monat";

  async function applyMinimum(updates: Array<{ item: Item; minimum: number }>) {
    if (!canWrite) return setNotice("Zum Ändern des Mindestbestands oben auf „Schreiben“ tippen.");
    if (!updates.length) return;
    const raisedTargets = updates.filter((u) => u.item.targetStock < u.minimum).length;
    const text =
      updates.length === 1
        ? `Mindestbestand von „${updates[0].item.name}“ von ${formatQuantity(updates[0].item.minimumStock)} auf ${formatQuantity(updates[0].minimum)} ${updates[0].item.unit} ändern?`
        : `Mindestbestand bei ${updates.length} Artikeln auf den Vorschlag setzen?`;
    if (
      !(await askConfirm(
        `${text}${raisedTargets ? ` Wo der Zielbestand darunter liegt, wird er auf den neuen Mindestbestand angehoben (${raisedTargets}).` : ""}`,
      ))
    )
      return;
    const now = iso();
    const by = person.trim() || undefined;
    const ok = await withWriteTransaction(async () => {
      for (const { item, minimum } of updates) {
        const current = await db.items.get(item.id);
        if (!current) continue;
        await db.items.put({
          ...current,
          minimumStock: minimum,
          targetStock: Math.max(current.targetStock, minimum),
          updatedAt: now,
          updatedBy: by,
        });
      }
    });
    if (!ok) return;
    await refresh();
    setNotice(
      updates.length === 1
        ? `Mindestbestand von „${updates[0].item.name}“ ist jetzt ${formatQuantity(updates[0].minimum)} ${updates[0].item.unit}.`
        : `Mindestbestand bei ${updates.length} Artikeln angepasst.`,
    );
  }

  const trendIcon = (r: ItemConsumption) =>
    r.trend === "steigend" ? (
      <ArrowUp size={14} aria-label="steigend" />
    ) : r.trend === "fallend" ? (
      <ArrowDown size={14} aria-label="fallend" />
    ) : (
      <ArrowRight size={14} aria-label="gleichbleibend" />
    );

  return (
    <details className="analysis-collapsible consumption" open>
      <summary>
        <span>Verbrauch je {per}</span>
        <small>Meistverbrauchte Artikel und Vorschläge für den Mindestbestand</small>
      </summary>
      <div className="analysis-collapsible-body">
        <div className="analysis-chart">
          <div className="consumption-controls">
            <div className="view-switch" role="group" aria-label="Zeiteinheit">
              {(["week", "month"] as const).map((k) => (
                <button
                  key={k}
                  className={kind === k ? "active" : ""}
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setCount(k === "week" ? 12 : 6);
                  }}
                >
                  {k === "week" ? "Wochen" : "Monate"}
                </button>
              ))}
            </div>
            <label>
              Zeitraum
              <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {RANGES[kind].map((n) => (
                  <option key={n} value={n}>
                    Letzte {n} {kind === "week" ? "Wochen" : "Monate"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Kategorie
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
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
              Mindestbestand reicht für
              <select value={coverWeeks} onChange={(e) => setCoverWeeks(Number(e.target.value))}>
                {[1, 2, 3, 4, 6, 8].map((w) => (
                  <option key={w} value={w}>
                    {w} {w === 1 ? "Woche" : "Wochen"}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="analysis-section-title">
            <h3>{selectedRow ? `${selectedRow.item.name} – Verbrauch je ${per}` : `Entnahmen je ${per}`}</h3>
            <span>
              {selectedRow ? (
                <>
                  in {selectedRow.item.unit} ·{" "}
                  <button className="linkbutton" onClick={() => setSelected("")}>
                    alle Artikel anzeigen
                  </button>
                </>
              ) : (
                "Anzahl der Entnahmen · Artikel in der Liste antippen für dessen Mengen"
              )}
            </span>
          </div>
          <div className="consumption-bars" role="img" aria-label={`Verbrauch je ${per}`}>
            {analysis.buckets.map((b, n) => (
              <div className="consumption-bar" key={b.key} title={`${b.label}: ${formatQuantity(chartValues[n])}`}>
                <b>{chartValues[n] ? formatQuantity(chartValues[n]) : ""}</b>
                <i style={{ height: `${(chartValues[n] / chartMax) * 100}%` }} />
                <small>{b.label}</small>
              </div>
            ))}
          </div>
        </div>

        <div className="analysis-chart">
          <div className="analysis-section-title">
            <h3>Meistverbraucht</h3>
            <span>
              Ø = durchschnittlicher Verbrauch je {per} · Vorschlag = Verbrauch für {coverWeeks}{" "}
              {coverWeeks === 1 ? "Woche" : "Wochen"}, aufgerundet (ab 3 Entnahmen über 2 Wochen)
            </span>
          </div>
          {rows.length > 0 && (
            <div className="consumption-actions">
              <label>
                Sortieren
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "count" | "change")}>
                  <option value="count">nach Anzahl Entnahmen</option>
                  <option value="change">nach größter Abweichung zum Mindestbestand</option>
                </select>
              </label>
              <button
                className="primary compact"
                disabled={!canWrite || !changes.length}
                onClick={() => void applyMinimum(changes.map((r) => ({ item: r.item, minimum: r.suggestion })))}
              >
                <Check size={15} /> Alle Vorschläge übernehmen ({changes.length})
              </button>
            </div>
          )}
          {!rows.length && (
            <p className="empty">Im gewählten Zeitraum gibt es keine Entnahmen{category !== "all" ? " in dieser Kategorie" : ""}.</p>
          )}
          <div className="consumption-list">
            {visibleRows.map((r, n) => {
              const diff = r.reliable ? r.suggestion - r.item.minimumStock : 0;
              return (
                <article
                  className={`consumption-row${selected === r.item.id ? " selected" : ""}`}
                  key={r.item.id}
                  onClick={() => setSelected(selected === r.item.id ? "" : r.item.id)}
                >
                  <span className="consumption-rank">{n + 1}</span>
                  <div className="consumption-name">
                    <strong>{r.item.name}</strong>
                    <small>
                      {r.count} Entnahme{r.count === 1 ? "" : "n"} · {formatQuantity(r.total)} {r.item.unit} · Ø{" "}
                      {formatQuantity(r.average)} je {per}{" "}
                      {r.reliable && <span className={`trend trend-${r.trend}`}>{trendIcon(r)}</span>}
                    </small>
                  </div>
                  <div className="consumption-minimum">
                    <small>Mindestbestand</small>
                    {r.reliable ? (
                      <span>
                        {formatQuantity(r.item.minimumStock)} →{" "}
                        <b className={diff > 0 ? "up" : diff < 0 ? "down" : ""}>{formatQuantity(r.suggestion)}</b>
                      </span>
                    ) : (
                      <span title="Für einen Vorschlag braucht es mindestens 3 Entnahmen über 2 Wochen.">
                        {formatQuantity(r.item.minimumStock)} · <em>zu wenig Daten</em>
                      </span>
                    )}
                  </div>
                  <button
                    className="secondary compact"
                    disabled={!canWrite || diff === 0}
                    title={diff === 0 ? "Passt bereits" : `Mindestbestand auf ${formatQuantity(r.suggestion)} setzen`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void applyMinimum([{ item: r.item, minimum: r.suggestion }]);
                    }}
                  >
                    {!r.reliable ? "–" : diff === 0 ? "passt" : diff > 0 ? "anheben" : "senken"}
                  </button>
                </article>
              );
            })}
          </div>
          {rows.length > 12 && (
            <button className="secondary fullbutton" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Weniger anzeigen" : `Alle ${rows.length} Artikel anzeigen`}
            </button>
          )}
          {analysis.idle.length > 0 && (
            <details className="consumption-idle">
              <summary>
                {analysis.idle.length} Artikel mit Mindestbestand, aber ohne Entnahme im Zeitraum
              </summary>
              <p>
                Vielleicht saisonal oder als Reserve gedacht – deshalb nicht in „Alle Vorschläge übernehmen“ enthalten.
              </p>
              {analysis.idle.map((i) => (
                <div className="consumption-idle-row" key={i.id}>
                  <span>
                    {i.name} · Mindestbestand {formatQuantity(i.minimumStock)} {i.unit}
                  </span>
                  <button
                    className="secondary compact"
                    disabled={!canWrite}
                    onClick={() => void applyMinimum([{ item: i, minimum: 0 }])}
                  >
                    auf 0 senken
                  </button>
                </div>
              ))}
            </details>
          )}
          {!canWrite && rows.length > 0 && (
            <p className="analysis-note">Zum Übernehmen der Vorschläge oben auf „Schreiben“ tippen.</p>
          )}
        </div>
      </div>
    </details>
  );
}
