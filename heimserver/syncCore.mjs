// Gemeinsame Synchronisationslogik für App (Browser) und Heimserver (Node).
// Bewusst ohne Abhängigkeiten und ohne Node-/Browser-spezifische APIs.

/** Tabellen, die synchronisiert werden. */
export const SYNC_TABLES = ["items", "locations", "categories", "movements", "inventoryChecks", "shoppingList", "receiptAliases"];

/** Buchungen und Inventurprotokolle werden nie geändert oder gelöscht – nur ergänzt. */
export const IMMUTABLE_TABLES = new Set(["movements", "inventoryChecks"]);

/** JSON mit sortierten Schlüsseln; undefined-Werte fallen weg (wie bei JSON.stringify). */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : stableStringify(v))).join(",")}]`;
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

/** Schneller, deterministischer Fingerabdruck eines Datensatzes (zwei FNV-1a-32-Hashes). */
export function recordHash(record) {
  const text = stableStringify(record);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + "-" + h2.toString(36);
}

/** Schlüssel einer Kategorie (gleiche Normalisierung wie in der App). */
export const categoryId = (name) => name.trim().toLocaleLowerCase("de-DE");

/** Zufällige Kennung eines Datenstands; ändert sich, wenn der Server auf eine Sicherung zurückfällt. */
export function newEpoch() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyStore() {
  return {
    format: "mb-logistics-heimserver",
    formatVersion: 1,
    inventoryId: "",
    epoch: newEpoch(),
    updatedAt: "",
    tables: { items: {}, locations: {}, categories: {}, movements: {}, inventoryChecks: {}, shoppingList: {}, receiptAliases: {} },
    devices: {},
  };
}

// ---------- Prüfung einzelner Datensätze (gleiche Regeln wie beim Laden einer Sicherung in der App) ----------

const MAX_RECORD_SIZE = 20000;
const MOVEMENT_KINDS = ["receipt", "issue", "adjustment", "transfer-in", "transfer-out"];
const isText = (v) => typeof v === "string" && v.trim().length > 0;
const optText = (v) => v === undefined || typeof v === "string";
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
const optDate = (v) => v === undefined || isDate(v);
const isDateOnly = (v) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const nonNegative = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Prüft einen Datensatz einer Tabelle. Gibt "" zurück, wenn er gültig ist, sonst den Grund.
 * refs (optional): bekannte Artikel- und Lagerplatz-IDs, gegen die Buchungen geprüft werden.
 */
export function validateRecord(t, r, refs) {
  if (!r || typeof r !== "object" || Array.isArray(r) || !isText(r.id)) return "Datensatz ohne gültige ID";
  if (stableStringify(r).length > MAX_RECORD_SIZE) return "Datensatz ist zu groß";
  switch (t) {
    case "items":
      if (!isText(r.sku) || !isText(r.name) || !isText(r.unit)) return "Artikelnummer, Name oder Einheit fehlt";
      if (![r.barcode, r.notes, r.category, r.material, r.illustrationKind, r.imageDataUrl, r.updatedBy].every(optText))
        return "Artikel enthält ungültige Textfelder";
      if (!nonNegative(r.minimumStock) || !nonNegative(r.targetStock)) return "Mindest- oder Zielbestand ungültig";
      if (r.hasExpiry !== undefined && typeof r.hasExpiry !== "boolean") return "MHD-Angabe ungültig";
      if (!isDate(r.createdAt) || !optDate(r.updatedAt)) return "Datum ungültig";
      return "";
    case "locations":
      if (!isText(r.code) || !isText(r.name)) return "Code oder Name des Lagerplatzes fehlt";
      if (![r.notes, r.updatedBy].every(optText) || !optDate(r.updatedAt)) return "Lagerplatz enthält ungültige Felder";
      if (r.isFull !== undefined && typeof r.isFull !== "boolean") return "Lagerplatz enthält ungültige Felder";
      return "";
    case "categories":
      return isText(r.name) && r.id === categoryId(r.name) ? "" : "Kategorie ungültig";
    case "movements":
      if (!isText(r.itemId) || !isText(r.locationId)) return "Artikel oder Lagerplatz fehlt";
      if (refs && (!refs.items.has(r.itemId) || !refs.locations.has(r.locationId))) return "Artikel oder Lagerplatz unbekannt";
      if (!MOVEMENT_KINDS.includes(r.kind)) return "Buchungsart ungültig";
      if (typeof r.quantityDelta !== "number" || !Number.isFinite(r.quantityDelta) || r.quantityDelta === 0) return "Menge ungültig";
      if (((r.kind === "receipt" || r.kind === "transfer-in") && r.quantityDelta < 0) || ((r.kind === "issue" || r.kind === "transfer-out") && r.quantityDelta > 0))
        return "Vorzeichen der Menge passt nicht zur Buchungsart";
      if (!isDate(r.occurredAt) || typeof r.note !== "string" || !optText(r.operatorName)) return "Datum, Notiz oder Person ungültig";
      if (r.expiryDate !== undefined && !isDateOnly(r.expiryDate)) return "MHD ungültig";
      if (r.transferId !== undefined && !isText(r.transferId)) return "Umlagerungs-ID ungültig";
      if (r.reversalOf !== undefined && !isText(r.reversalOf)) return "Storno-Verweis ungültig";
      return "";
    case "inventoryChecks":
      if (!isText(r.locationId) || !isText(r.locationCode) || !isText(r.locationName) || !isDate(r.occurredAt)) return "Inventurprotokoll ungültig";
      if (![r.positions, r.differences].every((n) => Number.isSafeInteger(n) && n >= 0) || !nonNegative(r.differenceUnits)) return "Inventurprotokoll ungültig";
      return "";
    case "shoppingList":
      if (!isText(r.itemId) || !nonNegative(r.quantity) || typeof r.checked !== "boolean") return "Kauflisteneintrag ungültig";
      if (!optDate(r.updatedAt) || !optText(r.updatedBy)) return "Kauflisteneintrag ungültig";
      return "";
    case "receiptAliases":
      if (!isText(r.text) || (r.itemId !== undefined && !isText(r.itemId))) return "Belegzuordnung ungültig";
      if (r.ignore !== undefined && typeof r.ignore !== "boolean") return "Belegzuordnung ungültig";
      if (!r.itemId && !r.ignore) return "Belegzuordnung ohne Artikel";
      if (!optDate(r.updatedAt) || !optText(r.updatedBy)) return "Belegzuordnung ungültig";
      return "";
    default:
      return "Unbekannte Tabelle";
  }
}

/**
 * Änderungen eines Geräts in den Serverstand übernehmen.
 * change = { t: Tabelle, id, op: "put" | "del", rec?, base?: Fingerabdruck des zuletzt synchronisierten Stands }
 *
 * Regeln:
 * - Buchungen/Inventuren: neue werden ergänzt, nichts wird geändert oder gelöscht.
 * - Artikel, Lagerplätze, Kategorien: Hat seit dem letzten Abgleich niemand anderes den Datensatz geändert,
 *   gilt die Änderung. Sonst gewinnt die jüngere Änderung (updatedAt); ohne Zeitstempel bleibt der Serverstand.
 * - Artikel/Lagerplätze mit Buchungen werden nicht gelöscht.
 */
export function mergeChanges(store, changes) {
  const rejected = [];
  let applied = 0;
  const referenced = { items: new Set(), locations: new Set() };
  const collectReferences = () => {
    referenced.items.clear();
    referenced.locations.clear();
    for (const m of Object.values(store.tables.movements)) {
      referenced.items.add(m.itemId);
      referenced.locations.add(m.locationId);
    }
  };
  // Buchungen zuerst, damit Löschsperren auch neue Buchungen anderer Geräte berücksichtigen.
  const ordered = [...changes].sort(
    (a, b) => Number(!IMMUTABLE_TABLES.has(a.t)) - Number(!IMMUTABLE_TABLES.has(b.t)),
  );
  let referencesReady = false;
  // Für die Prüfung von Buchungen: Artikel/Lagerplätze, die es gibt oder die in derselben Sendung mitkommen.
  const known = { items: new Set(Object.keys(store.tables.items)), locations: new Set(Object.keys(store.tables.locations)) };
  for (const c of changes)
    if (c && c.op === "put" && (c.t === "items" || c.t === "locations") && typeof c.id === "string") known[c.t].add(c.id);
  for (const change of ordered) {
    const table = store.tables[change?.t];
    if (!table || typeof change.id !== "string" || !change.id) {
      rejected.push({ t: change?.t, id: change?.id, reason: "Ungültige Änderung" });
      continue;
    }
    const current = table[change.id];
    if (change.op === "put") {
      const problem = change.rec?.id === change.id ? validateRecord(change.t, change.rec, known) : "Ungültiger Datensatz";
      if (problem) {
        rejected.push({ t: change.t, id: change.id, reason: problem, invalid: true });
        continue;
      }
    }
    if (IMMUTABLE_TABLES.has(change.t)) {
      if (change.op === "put" && !current && change.rec && change.rec.id === change.id) {
        table[change.id] = change.rec;
        applied++;
      }
      continue;
    }
    if (change.op === "put") {
      if (!change.rec || change.rec.id !== change.id) {
        rejected.push({ t: change.t, id: change.id, reason: "Ungültiger Datensatz" });
        continue;
      }
      if (!current) {
        table[change.id] = change.rec;
        applied++;
        continue;
      }
      if (recordHash(current) === recordHash(change.rec)) continue;
      const unchangedOnServer = change.base && recordHash(current) === change.base;
      const incomingNewer = String(change.rec.updatedAt || "") > String(current.updatedAt || "");
      if (unchangedOnServer || incomingNewer) {
        table[change.id] = change.rec;
        applied++;
      } else rejected.push({ t: change.t, id: change.id, reason: "Neuere Änderung eines anderen Geräts" });
      continue;
    }
    if (change.op === "del") {
      if (!current) continue;
      if (change.t === "items" || change.t === "locations") {
        if (!referencesReady) {
          collectReferences();
          referencesReady = true;
        }
        if (referenced[change.t].has(change.id)) {
          rejected.push({ t: change.t, id: change.id, reason: "Hat inzwischen Buchungen" });
          continue;
        }
      }
      if (change.base && recordHash(current) !== change.base) {
        rejected.push({ t: change.t, id: change.id, reason: "Wurde auf einem anderen Gerät geändert" });
        continue;
      }
      delete table[change.id];
      applied++;
      continue;
    }
    rejected.push({ t: change.t, id: change.id, reason: "Unbekannte Operation" });
  }
  return { applied, rejected };
}

/** Kompletter Stand als Listen (für die Antwort an ein Gerät). */
export function storeState(store) {
  const state = {};
  for (const t of SYNC_TABLES) state[t] = Object.values(store.tables[t]);
  return state;
}

/** Stand im Format der JSON-Sicherung der App (kann in der App importiert werden). */
export function storeToDataset(store, { version = 0, publishedBy = "Heimserver", now = new Date().toISOString(), publicationId } = {}) {
  const state = storeState(store);
  return {
    format: "private-inventory-snapshot",
    schemaVersion: 1,
    inventoryId: store.inventoryId || "heimserver",
    version,
    publicationId: publicationId || `heimserver-${now}`,
    publishedAt: now,
    publishedBy,
    items: state.items,
    locations: state.locations,
    movements: state.movements,
    categories: state.categories.map((c) => c.name).sort((a, b) => a.localeCompare(b, "de-DE")),
    inventoryChecks: [...state.inventoryChecks].sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt))),
  };
}

/**
 * Eine Sicherung im App-Format (Tagessicherung des Servers oder Sicherungsdatei) in einen Serverstand umwandeln.
 * Wird für die Selbstheilung genutzt, wenn lager.json beschädigt ist. Geräteliste und Zeitstempel beginnen neu.
 */
export function datasetToStore(dataset) {
  if (!dataset || dataset.format !== "private-inventory-snapshot") throw new Error("Keine gültige Sicherung.");
  const store = emptyStore();
  store.inventoryId = String(dataset.inventoryId || "");
  store.updatedAt = String(dataset.publishedAt || "");
  const put = (table, rows) => {
    for (const row of Array.isArray(rows) ? rows : [])
      if (row && typeof row.id === "string" && row.id) store.tables[table][row.id] = row;
  };
  put("items", dataset.items);
  put("locations", dataset.locations);
  put("movements", dataset.movements);
  put("inventoryChecks", dataset.inventoryChecks);
  for (const name of Array.isArray(dataset.categories) ? dataset.categories : [])
    if (typeof name === "string" && name.trim()) store.tables.categories[categoryId(name)] = { id: categoryId(name), name: name.trim() };
  return store;
}
