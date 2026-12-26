import { CalendarClock } from "lucide-react";
import { formatQuantity } from "../../quantity";
import { daysFromToday } from "../../dateUtils";
import { useInventory } from "../../state/InventoryContext";
import { badgeSupported, expiringCount, useBadgePermission } from "../../ui/appBadge";

export function ExpiryPage() {
  const { items, locations, expiryLots } = useInventory();
  const { permission, request } = useBadgePermission();
  const soon = expiringCount(expiryLots);

  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>MHD-Übersicht</h2>
          <p>Chargen und Mindesthaltbarkeitsdaten mit positivem Restbestand</p>
        </div>
        <CalendarClock size={21} />
      </div>
      {badgeSupported() && permission !== "unsupported" && (
        <div className="badge-hint">
          {permission === "granted" ? (
            <span>
              Am App-Symbol steht die Zahl der Chargen, die in 30 Tagen oder früher ablaufen (aktuell {soon}).
            </span>
          ) : permission === "denied" ? (
            <span>
              Die Zahl am App-Symbol ist ausgeschaltet. Einschalten: Einstellungen → Mitteilungen → MB Logistics.
            </span>
          ) : (
            <>
              <span>Bald ablaufende Chargen ({soon}) als Zahl am App-Symbol anzeigen?</span>
              <button className="secondary compact" onClick={() => void request()}>
                Einschalten
              </button>
            </>
          )}
        </div>
      )}
      {expiryLots.map((l) => {
        const item = items.find((i) => i.id === l.itemId),
          loc = locations.find((x) => x.id === l.locationId),
          days = daysFromToday(l.expiryDate),
          status = days < 0 ? "Abgelaufen" : days <= 30 ? "Bald fällig" : "In Ordnung";
        return (
          <article
            className={`order expiry-order${days < 0 ? " expired" : ""}`}
            key={`${l.itemId}-${l.locationId}-${l.expiryDate}`}
          >
            <div>
              <strong>{item?.name || "Unbekannter Artikel"}</strong>
              <span>
                {item?.sku} · {loc?.code} · MHD{" "}
                {new Date(l.expiryDate + "T00:00:00").toLocaleDateString("de-DE")}
              </span>
              <small className={days < 0 ? "expiry-status-expired" : days <= 30 ? "difference" : "match"}>
                {status}
                {days >= 0 ? ` · in ${days} Tagen` : ` · seit ${Math.abs(days)} Tagen`}
              </small>
            </div>
            <div className="orderqty">
              <small>Restbestand</small>
              <b>
                {formatQuantity(l.quantity)} {item?.unit || ""}
              </b>
            </div>
          </article>
        );
      })}
      {!expiryLots.length && (
        <p className="empty">
          Noch keine MHD-Daten vorhanden. Erfasse ein Ablaufdatum beim Wareneingang, um die Ware hier zu
          verfolgen.
        </p>
      )}
      <p className="inventoryhint">
        Die Übersicht basiert auf MHD-Daten, die bei Wareneingängen erfasst wurden. Bei älteren Buchungen ohne
        MHD bleibt das Datum unbekannt.
      </p>
    </section>
  );
}
