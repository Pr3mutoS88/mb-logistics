import type { Item, Movement } from "../db";
import { roundQuantity } from "../quantity";
import { reversedIds } from "./reversal";

export type PeriodKind = "week" | "month";
export type Bucket = { key: string; label: string; start: Date; end: Date };

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

/** Montag 0:00 (Ortszeit) der Woche, in der das Datum liegt. */
export function weekStart(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7; // Montag = 0
  d.setDate(d.getDate() - offset);
  return d;
}

/** Kalenderwoche nach ISO 8601 (Woche mit dem ersten Donnerstag ist KW 1). */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // Donnerstag dieser Woche
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { year: d.getUTCFullYear(), week: Math.ceil(((d.getTime() - yearStart) / DAY + 1) / 7) };
}

/** Die letzten n Wochen bzw. Monate bis einschließlich der aktuellen, älteste zuerst. */
export function buildBuckets(kind: PeriodKind, count: number, now = new Date()): Bucket[] {
  const buckets: Bucket[] = [];
  for (let n = count - 1; n >= 0; n--) {
    if (kind === "week") {
      const start = weekStart(now);
      start.setDate(start.getDate() - 7 * n);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const { year, week } = isoWeek(start);
      buckets.push({ key: `${year}-W${week}`, label: `KW ${week}`, start, end });
    } else {
      const start = new Date(now.getFullYear(), now.getMonth() - n, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      buckets.push({
        key: `${start.getFullYear()}-${start.getMonth() + 1}`,
        label: `${MONTHS[start.getMonth()]} ${String(start.getFullYear()).slice(2)}`,
        start,
        end,
      });
    }
  }
  return buckets;
}

/**
 * Verbrauch = Entnahmen. Stornierte Entnahmen zählen nicht; Umlagerungen und Inventurkorrekturen sind kein Verbrauch.
 */
export function consumptionMovements(movements: readonly Movement[]): Movement[] {
  const reversed = reversedIds(movements);
  return movements.filter((m) => m.kind === "issue" && !reversed.has(m.id) && m.quantityDelta < 0);
}

export type ItemConsumption = {
  item: Item;
  /** Menge je Zeitraum (gleiche Reihenfolge wie buckets) */
  perBucket: number[];
  /** Anzahl Entnahmen im gesamten Zeitraum */
  count: number;
  total: number;
  /** Durchschnitt je Woche bzw. Monat – bezogen auf die Zeit, seit der der Artikel im Lager ist */
  average: number;
  /** Durchschnitt je Woche (für den Vorschlag des Mindestbestands) */
  perWeek: number;
  trend: "steigend" | "fallend" | "gleich";
  suggestion: number;
  /** Genug Daten für einen Vorschlag (mind. 3 Entnahmen über mind. 2 Wochen)? */
  reliable: boolean;
};

export const MIN_BOOKINGS = 3;
export const MIN_WEEKS = 2;

/** Mindestbestand-Vorschlag: Verbrauch für die gewünschte Reichweite, aufgerundet (bei Dezimalmengen auf 0,5). */
export function suggestMinimum(perWeek: number, coverWeeks: number, decimals: boolean): number {
  const raw = perWeek * coverWeeks;
  if (raw <= 0) return 0;
  return decimals ? Math.max(0.5, Math.ceil(raw * 2) / 2) : Math.max(1, Math.ceil(raw - 1e-9));
}

export function analyzeConsumption(
  movements: readonly Movement[],
  items: readonly Item[],
  options: { kind: PeriodKind; count: number; coverWeeks: number; now?: Date },
): { buckets: Bucket[]; rows: ItemConsumption[]; bookingsPerBucket: number[]; idle: Item[] } {
  const now = options.now || new Date();
  const buckets = buildBuckets(options.kind, options.count, now);
  const from = buckets[0].start.getTime();
  const to = buckets[buckets.length - 1].end.getTime();
  const firstSeen = new Map<string, number>();
  const hasDecimals = new Set<string>();
  for (const m of movements) {
    const t = Date.parse(m.occurredAt);
    if (Number.isFinite(t) && t < (firstSeen.get(m.itemId) ?? Infinity)) firstSeen.set(m.itemId, t);
    if (!Number.isInteger(m.quantityDelta)) hasDecimals.add(m.itemId);
  }
  const per = new Map<string, { perBucket: number[]; count: number }>();
  const bookingsPerBucket = buckets.map(() => 0);
  for (const m of consumptionMovements(movements)) {
    const t = Date.parse(m.occurredAt);
    if (!(t >= from && t < to)) continue;
    const b = buckets.findIndex((x) => t >= x.start.getTime() && t < x.end.getTime());
    if (b < 0) continue;
    const entry = per.get(m.itemId) || { perBucket: buckets.map(() => 0), count: 0 };
    entry.perBucket[b] = roundQuantity(entry.perBucket[b] + -m.quantityDelta);
    entry.count++;
    bookingsPerBucket[b]++;
    per.set(m.itemId, entry);
  }
  const rows: ItemConsumption[] = [];
  for (const item of items) {
    const entry = per.get(item.id);
    if (!entry) continue;
    const total = roundQuantity(entry.perBucket.reduce((a, b) => a + b, 0));
    // Beobachtungszeit: ab Beginn des Zeitraums oder ab der ersten Buchung des Artikels (neue Artikel nicht unterschätzen)
    const start = Math.max(from, firstSeen.get(item.id) ?? from);
    const weeks = Math.max(1, (Math.min(now.getTime(), to) - start) / (7 * DAY));
    const perWeek = total / weeks;
    const average = options.kind === "week" ? perWeek : (perWeek * 52) / 12;
    // Trend nur über die Zeiträume, in denen es den Artikel schon gab (sonst wirkt jeder neue Artikel „steigend“)
    const known = entry.perBucket.filter((_, b) => buckets[b].end.getTime() > start);
    const half = Math.floor(known.length / 2);
    const older = known.slice(0, half).reduce((a, b) => a + b, 0);
    const newer = known.slice(known.length - half).reduce((a, b) => a + b, 0);
    const trend = half === 0 ? "gleich" : newer > older * 1.2 ? "steigend" : newer < older * 0.8 ? "fallend" : "gleich";
    const reliable = entry.count >= MIN_BOOKINGS && weeks >= MIN_WEEKS;
    rows.push({
      item,
      perBucket: entry.perBucket,
      count: entry.count,
      total,
      average: roundQuantity(Math.round(average * 100) / 100),
      perWeek,
      trend,
      suggestion: suggestMinimum(perWeek, options.coverWeeks, hasDecimals.has(item.id)),
      reliable,
    });
  }
  const idle = items.filter((i) => !per.has(i.id) && i.minimumStock > 0 && (firstSeen.get(i.id) ?? now.getTime()) < from);
  return { buckets, rows, bookingsPerBucket, idle };
}
