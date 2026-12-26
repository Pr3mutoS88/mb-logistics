#!/usr/bin/env node
// Erzeugt tests/fixtures/backup.json: ein frei erfundenes Beispiel-Lager für Tests und Bildschirmfotos.
//   node tests/fixtures/beispieldaten.mjs
import { writeFileSync } from "node:fs";

let seed = 20261226;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
let n = 0;
// Gleichbleibende Kennungen im UUID-Format (Etiketten verwenden den Anfang der Kennung)
const id = (p) => {
  const h = (k) => ((Math.imul(++n * 7919 + p.length * 31 + k, 2654435761) >>> 0).toString(16)).padStart(8, "0");
  const x = h(1) + h(2) + h(3) + h(4);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-8${x.slice(17, 20)}-${x.slice(20, 32)}`;
};
const END = Date.parse("2026-12-25T18:00:00.000Z");
const DAY = 864e5;
const iso = (daysAgo, h = 10) => new Date(END - daysAgo * DAY - (18 - h) * 36e5 + int(0, 50) * 6e4).toISOString();
const date = (days) => new Date(END + days * DAY).toISOString().slice(0, 10);

const locations = [
  ["Keller", "Vorratsregal, oben"], ["Keller", "Vorratsregal, unten"], ["Keller", "Getränkeregal"],
  ["Küche", "Vorratsschrank"], ["Küche", "Kühlschrank"], ["Gefrierschrank", "Fach 1"],
  ["Gefrierschrank", "Fach 2"], ["Bad", "Hochschrank"],
].map(([code, name], i) => ({ id: id("platz"), code, name, notes: "", isFull: i === 6 }));

// Name, Kategorie, Einheit, Mindest-, Zielbestand, Grundmenge, Platz, MHD in Tagen (0 = ohne), Verbrauch je Woche
const rows = [
  ["Apfelsaft", "Getränke", "Flasche", 4, 12, 14, 2, 210, 2],
  ["Backpulver", "Backwaren", "Packung", 2, 6, 5, 3, 320, 0.2],
  ["Basmatireis", "Nudeln & Reis", "Packung", 2, 5, 6, 0, 410, 0.5],
  ["Butter", "Milchprodukte", "Stück", 2, 4, 9, 4, 18, 1],
  ["Cornflakes", "Frühstück", "Packung", 1, 3, 4, 3, 120, 0.4],
  ["Duschgel", "Hygiene", "Flasche", 1, 4, 5, 7, 0, 0.3],
  ["Erbsen, tiefgekühlt", "Gemüse", "Beutel", 2, 4, 5, 5, 240, 0.4],
  ["Gurke", "Gemüse", "Stück", 1, 2, 3, 4, 6, 0.3],
  ["H-Milch", "Milchprodukte", "Packung", 6, 12, 26, 0, 65, 2.4],
  ["Haferflocken", "Frühstück", "Packung", 1, 4, 5, 3, 200, 0.5],
  ["Hackfleisch", "Fleisch", "Packung", 1, 3, 4, 6, 85, 0.4],
  ["Honig", "Frühstück", "Glas", 1, 2, 2, 3, 600, 0.1],
  ["Kaffeebohnen", "Getränke", "Packung", 2, 4, 9, 3, 180, 1],
  ["Kichererbsen", "Konserven", "Dose", 3, 6, 7, 1, 700, 0.4],
  ["Klopapier", "Hygiene", "Packung", 1, 3, 4, 7, 0, 0.4],
  ["Mineralwasser", "Getränke", "Kiste", 2, 4, 14, 2, 260, 1.4],
  ["Olivenöl", "Gewürze & Öle", "Flasche", 1, 2, 3, 3, 390, 0.2],
  ["Reibekäse", "Milchprodukte", "Beutel", 1, 3, 4, 4, 21, 0.5],
  ["Salami", "Wurst", "Packung", 1, 2, 5, 4, 12, 0.5],
  ["Schokolade", "Süßigkeiten", "Tafel", 3, 8, 12, 3, 150, 1],
  ["Spaghetti", "Nudeln & Reis", "Packung", 4, 8, 14, 0, 500, 1.2],
  ["Spülmaschinentabs", "Haushalt", "Packung", 1, 2, 2, 7, 0, 0.1],
  ["Thunfisch", "Fisch", "Dose", 2, 6, 7, 1, 800, 0.5],
  ["Tomaten, gehackt", "Konserven", "Dose", 6, 12, 19, 1, 640, 1.5],
  ["Tomatenmark", "Konserven", "Tube", 1, 3, 3, 1, 300, 0.3],
  ["Waschmittel", "Haushalt", "Packung", 1, 2, 3, 7, 0, 0.1],
  ["Weizenmehl", "Backwaren", "Packung", 2, 5, 7, 0, 160, 0.6],
  ["Zahnpasta", "Hygiene", "Tube", 2, 4, 4, 7, 0, 0.3],
];

const items = [], movements = [];
const mv = (p) => movements.push({ id: id("buchung"), note: "", operatorName: rnd() < 0.5 ? "Anna" : "Ben", ...p });
rows.forEach(([name, category, unit, minimumStock, targetStock, base, place, shelf, perWeek], i) => {
  const start = Math.ceil(base / 3 + perWeek * 12);
  const item = {
    id: id("artikel"), sku: `ART-${String(i + 1).padStart(3, "0")}`, name, unit, barcode: "", minimumStock, targetStock,
    notes: "", createdAt: iso(95), updatedAt: iso(90), updatedBy: "Anna", category, ...(shelf ? { hasExpiry: true } : {}),
  };
  items.push(item);
  const locationId = locations[place].id;
  // Zwei Chargen: ältere und neuere
  const lots = [{ q: Math.ceil(start / 2), e: shelf ? date(shelf) : undefined, at: 88 }, { q: Math.floor(start / 2), e: shelf ? date(shelf + (shelf < 30 ? 4 : 45)) : undefined, at: 40 }];
  for (const l of lots) if (l.q) mv({ itemId: item.id, locationId, kind: "receipt", quantityDelta: l.q, occurredAt: iso(l.at), note: "Einkauf", ...(l.e ? { expiryDate: l.e } : {}) });
  // Verbrauch, älteste Charge zuerst, nie mehr als vorhanden
  let due = 0;
  for (let day = 84; day >= 0; day--) {
    due += (perWeek / 7) * (0.5 + rnd());
    if (due < 1) continue;
    const lot = lots.find((l) => l.q > 0 && l.at > day);
    due -= 1;
    if (!lot) continue;
    lot.q -= 1;
    mv({ itemId: item.id, locationId, kind: "issue", quantityDelta: -1, occurredAt: iso(day, 12), ...(lot.e ? { expiryDate: lot.e } : {}) });
  }
  // Einzelne Umlagerung in die Küche
  if (["H-Milch", "Spaghetti"].includes(name) && lots[1].q > 3) {
    const t = { itemId: item.id, occurredAt: iso(3, 15), expiryDate: lots[1].e, transferId: id("umlagerung"), operatorName: "Anna" };
    mv({ ...t, locationId, kind: "transfer-out", quantityDelta: -2 });
    mv({ ...t, locationId: locations[3].id, kind: "transfer-in", quantityDelta: 2 });
  }
});
movements.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

const inventoryChecks = [[0, 30, 5, 0], [3, 12, 7, 1]].map(([l, d, positions, differences]) => ({
  id: id("inventur"), locationId: locations[l].id, locationCode: locations[l].code, locationName: locations[l].name,
  occurredAt: iso(d), positions, differences, differenceUnits: differences,
}));

const out = {
  format: "private-inventory-snapshot", schemaVersion: 1, inventoryId: "beispiel-lager", version: 1,
  publicationId: "beispiel-1", publishedAt: iso(0), publishedBy: "Anna", items, locations, movements,
  categories: [...new Set([...rows.map((r) => r[1]), "Käse"])].sort((a, b) => a.localeCompare(b, "de")), inventoryChecks,
};
writeFileSync(new URL("./backup.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(`${items.length} Artikel, ${movements.length} Buchungen`);
