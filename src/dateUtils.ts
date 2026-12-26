const DAY_MS = 24 * 60 * 60 * 1000;

/** Compare an ISO date-only value to the local calendar date, independent of DST. */
export function daysFromToday(dateOnly: string, now = new Date()): number {
  const [year, month, day] = dateOnly.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / DAY_MS);
}

/** Use the user's local date in download names rather than the UTC date. */
export function localDateStamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
