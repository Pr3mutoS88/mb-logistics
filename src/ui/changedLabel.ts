/** „Zuletzt geändert am 19.10.2026, 14:05 von Max“ – leer, wenn kein Änderungszeitpunkt bekannt ist. */
export function changedLabel(record: { updatedAt?: string; updatedBy?: string }): string {
  if (!record.updatedAt) return "";
  const date = new Date(record.updatedAt);
  if (Number.isNaN(date.getTime())) return "";
  const when = date.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  return `Zuletzt geändert am ${when}${record.updatedBy ? ` von ${record.updatedBy}` : ""}`;
}
