import type { Movement } from "../db";
import { roundQuantity } from "../quantity";
import { buildStockIndex, formatDateOnly, movementKindLabel } from "./stock";

export type ReversalPlan = { ok: true; movements: Movement[]; summary: string } | { ok: false; reason: string };

/** IDs aller Buchungen, die bereits storniert wurden. */
export function reversedIds(movements: readonly Movement[]): Set<string> {
  return new Set(movements.filter((m) => m.reversalOf).map((m) => m.reversalOf!));
}

/**
 * Gegenbuchung(en) für eine Fehlbuchung erstellen. Die ursprüngliche Buchung bleibt unverändert in der
 * Historie; die Gegenbuchung verweist auf sie (reversalOf). Umlagerungen werden als Ganzes zurückgebucht.
 */
export function planReversal(
  target: Movement,
  movements: readonly Movement[],
  options: { now: string; operatorName?: string; newId: () => string; itemName?: string },
): ReversalPlan {
  if (target.reversalOf) return { ok: false, reason: "Eine Storno-Buchung kann nicht nochmals storniert werden." };
  const done = reversedIds(movements);
  const group = target.transferId
    ? movements.filter((m) => m.transferId === target.transferId)
    : target.kind === "transfer-in" || target.kind === "transfer-out"
      ? movements.filter(
          (m) =>
            !m.transferId &&
            m.itemId === target.itemId &&
            m.occurredAt === target.occurredAt &&
            m.expiryDate === target.expiryDate &&
            (m.kind === "transfer-in" || m.kind === "transfer-out") &&
            Math.abs(m.quantityDelta) === Math.abs(target.quantityDelta),
        )
      : [target];
  if (group.length === 0 || (target.kind.startsWith("transfer") && group.length !== 2))
    return { ok: false, reason: "Zu dieser Umlagerung fehlt die Gegenbuchung – bitte stattdessen per Inventur korrigieren." };
  if (group.some((m) => done.has(m.id))) return { ok: false, reason: "Diese Buchung wurde bereits storniert." };

  const transferId = target.kind.startsWith("transfer") ? options.newId() : undefined;
  const label = target.kind.startsWith("transfer") ? "Umlagerung" : movementKindLabel(target.kind);
  const when = new Date(target.occurredAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  const reversal: Movement[] = group.map((m) => ({
    id: options.newId(),
    itemId: m.itemId,
    locationId: m.locationId,
    kind: m.kind === "transfer-in" ? "transfer-out" : m.kind === "transfer-out" ? "transfer-in" : "adjustment",
    quantityDelta: roundQuantity(-m.quantityDelta),
    note: `Storno: ${label} vom ${when}${m.note ? ` („${m.note}“)` : ""}`,
    occurredAt: options.now,
    ...(options.operatorName ? { operatorName: options.operatorName } : {}),
    ...(m.expiryDate ? { expiryDate: m.expiryDate } : {}),
    ...(transferId ? { transferId } : {}),
    reversalOf: m.id,
  }));

  // Bestand darf durch das Storno nicht negativ werden (z. B. Wareneingang stornieren, der schon entnommen wurde).
  const after = buildStockIndex([...movements, ...reversal]);
  for (const m of reversal) {
    if (m.quantityDelta >= 0) continue;
    const balance = m.expiryDate
      ? (after.allExpiryLots.find(
          (l) => l.itemId === m.itemId && l.locationId === m.locationId && l.expiryDate === m.expiryDate,
        )?.quantity ?? 0)
      : (after.undatedByPosition.get(m.itemId)?.get(m.locationId) ?? 0);
    if (balance < 0)
      return {
        ok: false,
        reason: `Storno nicht möglich: Davon ist nicht mehr genug am Lagerplatz${m.expiryDate ? ` (MHD ${formatDateOnly(m.expiryDate)})` : ""}. Wurde schon etwas entnommen oder umgelagert, bitte stattdessen den Lagerplatz per Inventur zählen.`,
      };
  }
  const qty = Math.abs(target.quantityDelta);
  return {
    ok: true,
    movements: reversal,
    summary: `${label} von ${options.itemName || "Artikel"} (${qty}) wird durch eine Gegenbuchung aufgehoben.`,
  };
}
