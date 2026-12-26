/**
 * Barcode-Erkennung ohne Fremdbibliothek (läuft offline auf dem Gerät).
 * Unterstützt EAN-13 / UPC-A und EAN-8 (Produkte) sowie Code 128 (Lagerplatz-Etiketten der App).
 *
 * Vorgehen: Das Kamerabild wird in Graustufen entlang mehrerer waagrechter und senkrechter Linien gelesen,
 * je Linie in Striche/Lücken zerlegt und deren Breitenverhältnisse mit den Mustern verglichen.
 * Ein Ergebnis zählt nur, wenn die Prüfziffer stimmt.
 */

export type BarcodeResult = { format: "ean13" | "ean8" | "code128"; text: string };

// ---------- EAN / UPC ----------

/** Breiten (Lücke, Strich, Lücke, Strich) der Ziffern 0–9 im linken „L“-Satz. */
const EAN_L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map((p) =>
  [...p].map(Number),
);
/** „G“-Satz = L gespiegelt. „R“-Satz hat dieselben Breiten wie L (beginnt aber mit Strich). */
const EAN_G = EAN_L.map((p) => [...p].reverse());
/** Parität der linken sechs Ziffern bestimmt die erste Ziffer eines EAN-13. */
const EAN_FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function eanChecksumOk(digits: string): boolean {
  const n = digits.split("").map(Number);
  const check = n.pop()!;
  let sum = 0;
  n.reverse().forEach((d, i) => (sum += d * (i % 2 === 0 ? 3 : 1)));
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Bestes Muster für vier Breiten; liefert Index und Abweichung (in Modulen).
 * Verglichen werden vor allem Kanten-Abstände (Strich+Lücke), die unempfindlich gegen „verlaufende“
 * Striche bei unscharfen Bildern sind; die Einzelbreiten entscheiden zwischen 1/7 und 2/8.
 */
function bestDigit(widths: number[], patterns: number[][]): [number, number] {
  const total = widths[0] + widths[1] + widths[2] + widths[3];
  const scale = 7 / total;
  const w = widths.map((x) => x * scale);
  let best = -1,
    bestErr = Infinity;
  for (let d = 0; d < 10; d++) {
    const p = patterns[d];
    const edge =
      Math.abs(w[0] + w[1] - p[0] - p[1]) + Math.abs(w[1] + w[2] - p[1] - p[2]) + Math.abs(w[2] + w[3] - p[2] - p[3]);
    let single = 0;
    for (let k = 0; k < 4; k++) single += Math.abs(w[k] - p[k]);
    const err = edge / 3 + single / 8;
    if (err < bestErr) {
      bestErr = err;
      best = d;
    }
  }
  return [best, bestErr];
}

const MAX_DIGIT_ERR = 0.45;

/** Prüft ein Wächtermuster aus n gleich breiten Elementen (Breite ≈ 1 Modul). */
function guardOk(runs: number[], start: number, count: number, module: number): boolean {
  for (let k = 0; k < count; k++) {
    const r = runs[start + k] / module;
    if (r < 0.5 || r > 1.6) return false;
  }
  return true;
}

/**
 * EAN-13 aus Lauflängen ab Index i (runs[i] ist ein Strich, davor eine ausreichend breite Ruhezone).
 * 59 Elemente: 3 Wächter, 6×4 links, 5 Mitte, 6×4 rechts, 3 Wächter.
 */
function decodeEan13(runs: number[], i: number): string | null {
  if (i + 59 > runs.length) return null;
  let total = 0;
  for (let k = 0; k < 59; k++) total += runs[i + k];
  const module = total / 95;
  if (i > 0 && runs[i - 1] < module * 3) return null; // Ruhezone links
  if (!guardOk(runs, i, 3, module) || !guardOk(runs, i + 27, 5, module) || !guardOk(runs, i + 56, 3, module))
    return null;
  let parity = "",
    left = "";
  for (let d = 0; d < 6; d++) {
    const w = runs.slice(i + 3 + d * 4, i + 7 + d * 4);
    const [l, el] = bestDigit(w, EAN_L);
    const [g, eg] = bestDigit(w, EAN_G);
    if (Math.min(el, eg) > MAX_DIGIT_ERR) return null;
    if (el <= eg) {
      parity += "L";
      left += l;
    } else {
      parity += "G";
      left += g;
    }
  }
  const first = EAN_FIRST.indexOf(parity);
  if (first < 0) return null;
  let right = "";
  for (let d = 0; d < 6; d++) {
    const w = runs.slice(i + 32 + d * 4, i + 36 + d * 4);
    const [r, er] = bestDigit(w, EAN_L);
    if (er > MAX_DIGIT_ERR) return null;
    right += r;
  }
  const code = `${first}${left}${right}`;
  return eanChecksumOk(code) ? code : null;
}

/** EAN-8: 43 Elemente: 3 Wächter, 4×4 links (nur L), 5 Mitte, 4×4 rechts, 3 Wächter. */
function decodeEan8(runs: number[], i: number): string | null {
  if (i + 43 > runs.length) return null;
  let total = 0;
  for (let k = 0; k < 43; k++) total += runs[i + k];
  const module = total / 67;
  if (i > 0 && runs[i - 1] < module * 3) return null;
  if (!guardOk(runs, i, 3, module) || !guardOk(runs, i + 19, 5, module) || !guardOk(runs, i + 40, 3, module))
    return null;
  let code = "";
  for (const offset of [3, 24])
    for (let d = 0; d < 4; d++) {
      const w = runs.slice(i + offset + d * 4, i + offset + 4 + d * 4);
      const [digit, err] = bestDigit(w, EAN_L);
      if (err > MAX_DIGIT_ERR) return null;
      code += digit;
    }
  // Ein EAN-8-Treffer mitten in einem EAN-13 wäre zufällig – rechts muss Ruhezone folgen.
  if (i + 43 < runs.length && runs[i + 43] < module * 3) return null;
  return eanChecksumOk(code) ? code : null;
}

// ---------- Code 128 ----------

/** Breiten (Strich, Lücke, …) der Werte 0–106; 106 = Stopp (7 Elemente). */
export const CODE128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
].map((p) => [...p].map(Number));
const C128_START_B = 104;
const C128_STOP = 106;

function patternError(w: number[], p: number[]): number {
  let edge = 0,
    single = 0;
  for (let k = 0; k < w.length - 1; k++) edge += Math.abs(w[k] + w[k + 1] - p[k] - p[k + 1]);
  for (let k = 0; k < w.length; k++) single += Math.abs(w[k] - p[k]);
  return edge / (w.length - 1) + single / (2 * w.length);
}

function bestCode128(widths: number[]): [number, number] {
  const total = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => (x * 11) / total);
  let best = -1,
    bestErr = Infinity;
  for (let v = 0; v < 106; v++) {
    const err = patternError(w, CODE128[v]);
    if (err < bestErr) {
      bestErr = err;
      best = v;
    }
  }
  return [best, bestErr];
}

/** Code 128 (Zeichensatz B, wie ihn die App für Etiketten erzeugt) ab Strich-Index i. */
function decodeCode128(runs: number[], i: number): string | null {
  if (i + 6 + 6 + 7 > runs.length) return null;
  const [start, startErr] = bestCode128(runs.slice(i, i + 6));
  if (start !== C128_START_B || startErr > 0.45) return null;
  const startWidth = runs.slice(i, i + 6).reduce((a, b) => a + b, 0);
  if (i > 0 && runs[i - 1] < (startWidth / 11) * 5) return null; // Ruhezone
  const values = [start];
  let pos = i + 6;
  for (;;) {
    if (pos + 7 <= runs.length) {
      const stop = runs.slice(pos, pos + 7);
      const total = stop.reduce((a, b) => a + b, 0);
      const err = patternError(stop.map((w) => (w * 13) / total), CODE128[C128_STOP]);
      if (err < 0.45 && values.length >= 3) break;
    }
    if (pos + 6 > runs.length || values.length > 60) return null;
    const [value, err] = bestCode128(runs.slice(pos, pos + 6));
    if (err > 0.5 || value >= 103) return null;
    values.push(value);
    pos += 6;
  }
  const check = values.pop()!;
  const sum = values.reduce((s, v, k) => s + v * (k === 0 ? 1 : k), 0);
  if (sum % 103 !== check) return null;
  return values
    .slice(1)
    .map((v) => String.fromCharCode(v + 32))
    .join("");
}

/** Code-128-B-Muster für einen Text (für Etiketten). Nur druckbares ASCII. */
export function encodeCode128(text: string): number[] {
  const data = [...text].map((c) => c.charCodeAt(0) - 32);
  const values = [C128_START_B, ...data];
  if (!data.length || data.some((v) => v < 0 || v > 95)) throw new Error("Nur Buchstaben, Ziffern und einfache Zeichen möglich.");
  const check = values.reduce((s, v, k) => s + v * (k === 0 ? 1 : k), 0) % 103;
  return [...values, check, C128_STOP].flatMap((v) => CODE128[v]);
}

// ---------- Bildzeilen → Lauflängen ----------

/**
 * Wandelt eine Helligkeitslinie in Lauflängen um; das erste Element ist immer hell (Ruhezone).
 * Kanten werden an den stärksten Helligkeitsänderungen gesucht (statt mit einer festen Schwelle) –
 * das bleibt auch bei unscharfen Bildern und schmalen Lücken zuverlässig. Subpixel-genau.
 */
export function lineToRuns(line: Float32Array | number[]): number[] {
  const n = line.length;
  if (n < 20) return [];
  // leicht glätten (1-2-1), dann Steigung
  const smooth = new Float32Array(n);
  for (let k = 0; k < n; k++) smooth[k] = (line[Math.max(0, k - 1)] + 2 * line[k] + line[Math.min(n - 1, k + 1)]) / 4;
  let min = Infinity,
    max = -Infinity;
  for (let k = 0; k < n; k++) {
    if (smooth[k] < min) min = smooth[k];
    if (smooth[k] > max) max = smooth[k];
  }
  if (max - min < 40) return []; // zu kontrastarm
  const grad = new Float32Array(n);
  for (let k = 1; k < n - 1; k++) grad[k] = (smooth[k + 1] - smooth[k - 1]) / 2;
  const minStep = (max - min) * 0.06;
  // lokale Extrema der Steigung = Kanten; negativ = hell→dunkel, positiv = dunkel→hell
  const edges: { pos: number; sign: number; strength: number }[] = [];
  for (let k = 2; k < n - 2; k++) {
    const g = grad[k];
    if (Math.abs(g) < minStep) continue;
    if (Math.abs(g) < Math.abs(grad[k - 1]) || Math.abs(g) < Math.abs(grad[k + 1])) continue;
    if (Math.abs(g) === Math.abs(grad[k - 1]) && edges.length && edges[edges.length - 1].pos > k - 2) continue;
    const a = Math.abs(grad[k - 1]),
      b = Math.abs(g),
      c = Math.abs(grad[k + 1]);
    const denom = a - 2 * b + c;
    const offset = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    const edge = { pos: k + Math.max(-0.5, Math.min(0.5, offset)), sign: Math.sign(g), strength: b };
    const last = edges[edges.length - 1];
    if (last && last.sign === edge.sign) {
      if (edge.strength > last.strength) edges[edges.length - 1] = edge; // gleiche Richtung: die stärkere zählt
    } else edges.push(edge);
  }
  // muss mit hell→dunkel beginnen
  while (edges.length && edges[0].sign > 0) edges.shift();
  const runs: number[] = [];
  let lastPos = 0;
  for (const e of edges) {
    runs.push(e.pos - lastPos);
    lastPos = e.pos;
  }
  runs.push(n - lastPos);
  return runs;
}

/** Alle Formate auf einer Lauflängen-Folge suchen (vorwärts und rückwärts gelesen). */
export function decodeRuns(runs: number[]): BarcodeResult | null {
  for (const seq of [runs, [...runs].reverse()]) {
    // Index-Parität: In runs ist [0] hell, also sind ungerade Indizes Striche. Rückwärts hängt es von der Länge ab.
    const firstDark = seq === runs ? 1 : runs.length % 2 === 0 ? 0 : 1;
    for (let i = firstDark; i < seq.length; i += 2) {
      const ean13 = decodeEan13(seq, i);
      if (ean13) return { format: "ean13", text: ean13 };
      const ean8 = decodeEan8(seq, i);
      if (ean8) return { format: "ean8", text: ean8 };
      const c128 = decodeCode128(seq, i);
      if (c128) return { format: "code128", text: c128 };
    }
  }
  return null;
}

/**
 * Sucht im Graustufenbild nach einem Barcode. Ein Ergebnis gilt erst, wenn es auf mindestens
 * zwei Linien gleich gelesen wurde (schützt vor Zufallstreffern).
 */
export function decodeGray(gray: Uint8ClampedArray | Uint8Array, width: number, height: number): BarcodeResult | null {
  const counts = new Map<string, { result: BarcodeResult; n: number }>();
  const note = (r: BarcodeResult | null) => {
    if (!r) return null;
    const key = `${r.format}:${r.text}`;
    const entry = counts.get(key) || { result: r, n: 0 };
    entry.n++;
    counts.set(key, entry);
    return entry.n >= 2 ? entry.result : null;
  };
  const lines = 24;
  // Waagrecht (Barcode quer gehalten)
  const row = new Float32Array(width);
  for (let s = 0; s < lines; s++) {
    const y = Math.round(height * (0.2 + (0.6 * s) / (lines - 1)));
    for (let x = 0; x < width; x++) row[x] = gray[y * width + x];
    const hit = note(decodeRuns(lineToRuns(row)));
    if (hit) return hit;
  }
  // Senkrecht (Barcode hochkant gehalten)
  const col = new Float32Array(height);
  for (let s = 0; s < lines; s++) {
    const x = Math.round(width * (0.2 + (0.6 * s) / (lines - 1)));
    for (let y = 0; y < height; y++) col[y] = gray[y * width + x];
    const hit = note(decodeRuns(lineToRuns(col)));
    if (hit) return hit;
  }
  return null;
}

/** RGBA-Pixel (Canvas) in Graustufen umrechnen. */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(width * height);
  for (let p = 0, q = 0; p < gray.length; p++, q += 4)
    gray[p] = (rgba[q] * 77 + rgba[q + 1] * 150 + rgba[q + 2] * 29) >> 8;
  return gray;
}

/** Vergleich von Barcodes: UPC-A (12) und EAN-13 mit führender 0 sind derselbe Code. */
export function sameBarcode(a: string, b: string): boolean {
  const norm = (v: string) => {
    const digits = v.trim();
    return /^\d{12}$/.test(digits) ? `0${digits}` : digits;
  };
  return Boolean(a.trim()) && norm(a) === norm(b);
}
