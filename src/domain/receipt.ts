import type { Item } from "../db";

/**
 * Belege auswerten (Kassenzettel per Live Text, Lieferschein/Rechnung als kopierter PDF-Text).
 * Ergebnis sind Positionen mit Text und Menge; die Zuordnung zu Artikeln lernt die App (Belegtext → Artikel).
 */

export type ReceiptLine = {
  /** Text der Position, wie er auf dem Beleg steht (ohne Preis und Steuerkennzeichen) */
  text: string;
  /** Normalisierter Schlüssel für die gelernte Zuordnung */
  key: string;
  quantity: number;
  /** Gewicht, falls der Beleg „0,512 kg x …“ ausweist */
  weightKg?: number;
};

/** Gelernte Zuordnung eines Belegtexts (wird mit allen Geräten abgeglichen). */
export type ReceiptAlias = {
  id: string;
  text: string;
  itemId?: string;
  ignore?: boolean;
  updatedAt?: string;
  updatedBy?: string;
};

const PRICE = /(-?\d{1,5}[.,]\d{2})\s*(?:€|EUR)?\s*(?:[A-Z]{1,2}\b|\*)?\s*$/i;
const SKIP = new RegExp(
  [
    "summe", "zwischensumme", "zu zahlen", "gesamt", "total", "bar", "gegeben", "rückgeld", "rueckgeld", "wechselgeld",
    "ec[- ]?karte", "girocard", "kreditkarte", "visa", "mastercard", "kartenzahlung", "zahlung", "bezahlt",
    "mwst", "ust", "steuer", "netto", "brutto", "%-satz", "tse", "signatur", "seriennr", "transaktion", "terminal",
    "beleg", "bon[- ]?nr", "kasse", "kassierer", "bediener", "filiale", "markt", "datum", "uhrzeit", "uhr",
    "vielen dank", "danke", "einkauf", "tel\\.?", "telefon", "fax", "www\\.", "http", "@", "iban", "bic", "ust-id",
    "steuer-nr", "st\\.?-nr", "öffnungszeiten", "payback", "punkte", "kundenkarte", "coupon", "gutschein",
    "rabatt", "preisvorteil", "ersparnis", "sie sparen", "aktion", "pfand", "leergut", "rückgabe", "rueckgabe",
    "versand", "lieferung an", "lieferadresse", "rechnungsadresse", "rechnung", "bestellnummer", "bestellung",
    "kundennummer", "seite \\d", "position", "artikelnummer", "art\\.-nr", "einzelpreis", "menge", "betrag",
    "mehrwertsteuer", "versandkosten", "lieferschein", "nr\\.", "uid", "cash", "geg\\.", "eur", "euro", "kontaktlos", "autorisierung", "genehmigungs", "trace", "bitte beleg",
  ].join("|"),
  "i",
);
/** Nur ganze Wörter (sonst träfe „ust“ auch „Wurst“). */
const SKIP_WORDS = new RegExp(`(?<![a-zäöüß])(?:${SKIP.source})(?![a-zäöüß])`, "i");

/** Gleiche Schreibweise für die Zuordnung: Großbuchstaben, ohne doppelte Leerzeichen, Umlaute vereinheitlicht. */
export function receiptKey(text: string): string {
  return text
    .toUpperCase()
    .replace(/Ä/g, "AE")
    .replace(/Ö/g, "OE")
    .replace(/Ü/g, "UE")
    .replace(/ß/g, "SS")
    .replace(/[^A-Z0-9%,.\- ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const num = (s: string) => Number(s.replace(",", "."));

/** Mengenzeile wie „2 x 0,99“, „2 Stk x 0,99 EUR“ oder Gewicht „0,512 kg x 2,99 EUR/kg“. */
function quantityLine(line: string): { quantity?: number; weightKg?: number } | null {
  const weight = line.match(/^(\d+[.,]\d{1,3})\s*kg\s*[x×*]/i);
  if (weight) return { weightKg: num(weight[1]) };
  const count = line.match(/^(\d{1,3})\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*-?\d+[.,]\d{2}/i);
  if (count) return { quantity: Number(count[1]) };
  return null;
}

/** Belegtext in Positionen zerlegen. Gleiche Positionen werden zusammengefasst. */
export function parseReceipt(raw: string): ReceiptLine[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/\t/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // Kassenzettel erkennt man an vielen Zeilen mit Preis am Ende: Dann zählen nur diese als Positionen
  // (Kopfzeilen wie Adresse oder Steuernummer fallen so weg). Lieferscheine haben oft keine Preise.
  const priced = lines.filter((l) => PRICE.test(l) && /[a-zäöü]{3}/i.test(l) && !quantityLine(l)).length;
  const requirePrice = priced >= 3;
  const result: ReceiptLine[] = [];
  let last: ReceiptLine | null = null;
  for (const line of lines) {
    const q = quantityLine(line);
    if (q) {
      // Mengenangabe gehört zur vorherigen Position (übliche Kassenzettel-Darstellung)
      if (last) {
        if (q.quantity) last.quantity = q.quantity;
        if (q.weightKg) last.weightKg = q.weightKg;
      }
      continue;
    }
    if (SKIP_WORDS.test(line)) {
      last = null;
      continue;
    }
    let text = line;
    const price = text.match(PRICE);
    if (price) text = text.slice(0, price.index).trim();
    else if (requirePrice || !/[a-zäöü]{3}/i.test(text)) {
      last = null;
      continue;
    }
    let quantity = 1;
    // Lieferschein-Stil: „3 x Milch“, „3 Stück Milch“, „3 Milch 1L“ (Menge vorne)
    // (eine vorangestellte Positionsnummer wie „1 3 x …“ wird übergangen)
    const lead = text.match(
      /^(?:\d{1,3}\s+)?(\d{1,3})\s*(?:[x×]|stk\.?|st\.?|stück|pck\.?|packung(?:en)?)?\s+(?=[A-Za-zÄÖÜäöü])/i,
    );
    if (lead) {
      quantity = Number(lead[1]);
      text = text.slice(lead[0].length).trim();
    }
    // „Milch 1L x3“ (Menge hinten)
    const tail = text.match(/\s[x×]\s?(\d{1,3})$/i);
    if (tail) {
      quantity = Number(tail[1]);
      text = text.slice(0, tail.index).trim();
    }
    // reine Zahlen-/Code-Zeilen (Artikelnummern, EAN) überspringen
    if (!/[a-zäöü]{2}/i.test(text)) continue;
    if (text.length < 3) continue;
    const entry: ReceiptLine = { text, key: receiptKey(text), quantity: Math.max(1, quantity) };
    result.push(entry);
    last = entry;
  }
  // gleiche Positionen zusammenfassen
  const merged = new Map<string, ReceiptLine>();
  for (const l of result) {
    const m = merged.get(l.key);
    if (m) {
      m.quantity += l.quantity;
      if (l.weightKg) m.weightKg = (m.weightKg || 0) + l.weightKg;
    } else merged.set(l.key, { ...l });
  }
  return [...merged.values()];
}

const fold = (s: string) =>
  s
    .toLocaleLowerCase("de-DE")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
const tokens = (s: string) =>
  fold(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t));

/**
 * Wahrscheinlichste Artikel zu einem Belegtext (für die erste Zuordnung).
 * Kassenzettel kürzen ab („VOLLM“), daher zählen auch Wortanfänge.
 */
export function guessItems(text: string, items: readonly Item[], limit = 5): Array<{ item: Item; score: number }> {
  const lineTokens = tokens(text);
  if (!lineTokens.length) return [];
  const scored = items.map((item) => {
    const itemTokens = tokens(`${item.name} ${item.sku}`);
    let score = 0;
    for (const lt of lineTokens)
      for (const it of itemTokens) {
        if (lt === it) score += 3;
        else if (it.startsWith(lt) || lt.startsWith(it)) score += 2;
        else if (lt.length >= 4 && it.includes(lt)) score += 1;
      }
    return { item, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "de"))
    .slice(0, limit);
}

/** Menge in der Einheit des Artikels: Bei kg-Artikeln zählt das Gewicht vom Beleg. */
export function quantityFor(line: ReceiptLine, item: Item): number {
  if (line.weightKg && /^kg$|kilo/i.test(item.unit.trim())) return line.weightKg;
  if (line.weightKg && /^g$|gramm/i.test(item.unit.trim())) return Math.round(line.weightKg * 1000);
  return line.quantity;
}

/** Braucht der Artikel beim Wareneingang ein MHD? Ausdrückliche Angabe in den Stammdaten, sonst aus bisherigen Buchungen. */
export function itemHasExpiry(item: Item, movements: readonly { itemId: string; expiryDate?: string }[]): boolean {
  if (typeof item.hasExpiry === "boolean") return item.hasExpiry;
  return movements.some((m) => m.itemId === item.id && Boolean(m.expiryDate));
}
