import type { Dataset } from "./db";

export const normalizeIdentifier = (value: string) => value.trim().toLocaleLowerCase("de-DE");

export function validateSnapshot(value: unknown): asserts value is Dataset {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const isText = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  const isDate = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
  const isDateOnly = (v: unknown) => {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const date = new Date(`${v}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === v;
  };
  const optionalText = (v: unknown) => v === undefined || typeof v === "string";
  const assertUniqueValues = (values: string[], label: string) => {
    const seen = new Set<string>();
    for (const value of values) {
      const normalized = normalizeIdentifier(value);
      if (seen.has(normalized)) fail(`${label}: „${value.trim()}“ ist mehrfach vorhanden.`);
      seen.add(normalized);
    }
  };
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("Die JSON-Datei enthält kein gültiges Objekt.");
  const s = value as any;
  if (s.format !== "private-inventory-snapshot" || s.schemaVersion !== 1)
    fail("Unbekanntes Dateiformat oder nicht unterstützte Schema-Version.");
  if (
    !isText(s.inventoryId) ||
    !Number.isSafeInteger(s.version) ||
    s.version < 0 ||
    !isText(s.publicationId) ||
    !isDate(s.publishedAt) ||
    typeof s.publishedBy !== "string"
  )
    fail("Versionsdaten oder Veröffentlichungsangaben sind ungültig.");
  if (!Array.isArray(s.items) || !Array.isArray(s.locations) || !Array.isArray(s.movements))
    fail("Artikel, Lagerplätze oder Buchungen fehlen oder haben ein ungültiges Format.");
  if (
    s.categories !== undefined &&
    (!Array.isArray(s.categories) || !s.categories.every((c: any) => typeof c === "string"))
  )
    fail("Die Kategorienliste ist ungültig.");
  if (Array.isArray(s.categories)) assertUniqueValues(s.categories, "Kategorien");
  const uniqueIds = (rows: any[], label: string) => {
    const ids = new Set<string>();
    rows.forEach((r, i) => {
      if (!r || typeof r !== "object" || Array.isArray(r) || !isText(r.id))
        fail(`${label}: Eintrag ${i + 1} hat keine gültige ID.`);
      if (ids.has(r.id)) fail(`${label}: doppelte ID „${r.id}“.`);
      ids.add(r.id);
    });
    return ids;
  };
  const itemIds = uniqueIds(s.items, "Artikel"),
    locationIds = uniqueIds(s.locations, "Lagerplätze");
  uniqueIds(s.movements, "Buchungen");
  s.items.forEach((i: any, n: number) => {
    if (
      !isText(i.sku) ||
      !isText(i.name) ||
      !isText(i.unit) ||
      !optionalText(i.barcode) ||
      (i.barcodes !== undefined && !(Array.isArray(i.barcodes) && i.barcodes.every(isText))) ||
      !optionalText(i.notes) ||
      !optionalText(i.category) ||
      !optionalText(i.material) ||
      !optionalText(i.illustrationKind) ||
      !optionalText(i.imageDataUrl) ||
      !optionalText(i.updatedAt) ||
      !optionalText(i.updatedBy) ||
      (i.hasExpiry !== undefined && typeof i.hasExpiry !== "boolean") ||
      !isDate(i.createdAt)
    )
      fail(`Artikel ${n + 1}: Stammdaten oder Erstellungsdatum sind ungültig.`);
    if (
      !Number.isFinite(i.minimumStock) ||
      i.minimumStock < 0 ||
      !Number.isFinite(i.targetStock) ||
      i.targetStock < 0
    )
      fail(`Artikel „${i.name}“: Mindest- und Zielbestand müssen gültige, nicht negative Zahlen sein.`);
  });
  assertUniqueValues(
    s.items.map((i: any) => i.sku),
    "Artikelnummern",
  );
  assertUniqueValues(
    s.items
      .map((i: any) => i.barcode)
      .filter((barcode: any) => typeof barcode === "string" && barcode.trim()),
    "Barcodes",
  );
  s.locations.forEach((l: any, n: number) => {
    if (
      !isText(l.code) ||
      !isText(l.name) ||
      !optionalText(l.notes) ||
      !optionalText(l.updatedAt) ||
      !optionalText(l.updatedBy) ||
      (l.isFull !== undefined && typeof l.isFull !== "boolean")
    )
      fail(`Lagerplatz ${n + 1}: Stammdaten sind ungültig.`);
  });
  const kinds = ["receipt", "issue", "adjustment", "transfer-in", "transfer-out"];
  const transfers = new Map<string, any[]>();
  const unlinkedTransfers: any[] = [];
  s.movements.forEach((m: any, n: number) => {
    if (
      !isText(m.itemId) ||
      !isText(m.locationId) ||
      !itemIds.has(m.itemId) ||
      !locationIds.has(m.locationId)
    )
      fail(`Buchung ${n + 1}: Artikel- oder Lagerplatzreferenz ist unbekannt.`);
    if (
      !kinds.includes(m.kind) ||
      !Number.isFinite(m.quantityDelta) ||
      m.quantityDelta === 0 ||
      !isDate(m.occurredAt) ||
      typeof m.note !== "string"
    )
      fail(`Buchung ${n + 1}: Buchungsart, Menge, Datum oder Notiz ist ungültig.`);
    if (
      ((m.kind === "receipt" || m.kind === "transfer-in") && m.quantityDelta < 0) ||
      ((m.kind === "issue" || m.kind === "transfer-out") && m.quantityDelta > 0)
    )
      fail(`Buchung ${n + 1}: Vorzeichen der Menge passt nicht zur Buchungsart.`);
    if (!optionalText(m.operatorName)) fail(`Buchung ${n + 1}: Name der buchenden Person ist ungültig.`);
    if (!optionalText(m.reversalOf)) fail(`Buchung ${n + 1}: Storno-Verweis ist ungültig.`);
    if (m.expiryDate !== undefined && !isDateOnly(m.expiryDate)) fail(`Buchung ${n + 1}: MHD ist ungültig.`);
    if ((m.kind === "transfer-in" || m.kind === "transfer-out") && m.transferId === undefined)
      unlinkedTransfers.push(m);
    if (m.transferId !== undefined) {
      if (!isText(m.transferId)) fail(`Buchung ${n + 1}: Umlagerungs-ID ist ungültig.`);
      const group = transfers.get(m.transferId) || [];
      group.push(m);
      transfers.set(m.transferId, group);
    }
  });
  for (const [transferId, group] of transfers) {
    const outgoing = group.filter((m) => m.kind === "transfer-out"),
      incoming = group.filter((m) => m.kind === "transfer-in");
    if (group.length !== 2 || outgoing.length !== 1 || incoming.length !== 1)
      fail(`Umlagerung „${transferId}“ muss genau aus einem Abgang und einem Zugang bestehen.`);
    const [from] = outgoing,
      [to] = incoming;
    if (
      from.itemId !== to.itemId ||
      from.locationId === to.locationId ||
      from.quantityDelta + to.quantityDelta !== 0 ||
      from.occurredAt !== to.occurredAt ||
      from.expiryDate !== to.expiryDate
    )
      fail(`Umlagerung „${transferId}“ ist zwischen den beiden Buchungen widersprüchlich.`);
  }
  const unmatched = new Set(unlinkedTransfers);
  for (const from of unlinkedTransfers.filter((m) => m.kind === "transfer-out")) {
    const matches = [...unmatched].filter(
      (to) =>
        to.kind === "transfer-in" &&
        from.itemId === to.itemId &&
        from.locationId !== to.locationId &&
        from.quantityDelta + to.quantityDelta === 0 &&
        from.occurredAt === to.occurredAt &&
        from.expiryDate === to.expiryDate,
    );
    if (matches.length !== 1)
      fail("Eine Umlagerung ohne ID muss genau einen eindeutig zuordenbaren Zugang enthalten.");
    unmatched.delete(from);
    unmatched.delete(matches[0]);
  }
  if (unmatched.size) fail("Eine Umlagerung ohne ID hat keinen passenden Gegenposten.");
  if (s.shoppingList !== undefined) {
    if (!Array.isArray(s.shoppingList)) fail("Die Kaufliste hat ein ungültiges Format.");
    uniqueIds(s.shoppingList, "Kaufliste");
    s.shoppingList.forEach((r: any, n: number) => {
      if (
        !isText(r.itemId) ||
        !Number.isFinite(r.quantity) ||
        r.quantity < 0 ||
        typeof r.checked !== "boolean" ||
        !optionalText(r.name)
      )
        fail(`Kaufliste ${n + 1}: Eintrag ist ungültig.`);
    });
  }
  if (s.receiptAliases !== undefined) {
    if (!Array.isArray(s.receiptAliases)) fail("Die Belegzuordnungen haben ein ungültiges Format.");
    uniqueIds(s.receiptAliases, "Belegzuordnungen");
    s.receiptAliases.forEach((a: any, n: number) => {
      if (!isText(a.text) || !(isText(a.itemId) || a.ignore === true)) fail(`Belegzuordnung ${n + 1} ist ungültig.`);
    });
  }
  if (s.inventoryChecks !== undefined) {
    if (!Array.isArray(s.inventoryChecks)) fail("Die Inventurhistorie hat ein ungültiges Format.");
    uniqueIds(s.inventoryChecks, "Inventurhistorie");
    s.inventoryChecks.forEach((c: any, n: number) => {
      if (
        !isText(c.locationId) ||
        !isText(c.locationCode) ||
        !isText(c.locationName) ||
        !isDate(c.occurredAt) ||
        !Number.isSafeInteger(c.positions) ||
        c.positions < 0 ||
        !Number.isSafeInteger(c.differences) ||
        c.differences < 0 ||
        !Number.isFinite(c.differenceUnits) ||
        c.differenceUnits < 0
      )
        fail(`Inventurhistorie ${n + 1}: Eintrag ist ungültig.`);
    });
  }
}
