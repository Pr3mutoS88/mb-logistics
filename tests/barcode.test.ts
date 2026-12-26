import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeGray, encodeCode128, CODE128 } from "../src/scan/barcode";

const L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const G = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).reverse().join(""));
const R = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).join(""));
const FIRST = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
function ean13Bits(code: string) {
  const d = code.split("").map(Number);
  let bits = "101";
  const par = FIRST[d[0]];
  for (let k = 1; k <= 6; k++) bits += par[k - 1] === "L" ? L[d[k]] : G[d[k]];
  bits += "01010";
  for (let k = 7; k <= 12; k++) bits += R[d[k]];
  return bits + "101";
}
function ean8Bits(code: string) {
  const d = code.split("").map(Number);
  let bits = "101";
  for (let k = 0; k < 4; k++) bits += L[d[k]];
  bits += "01010";
  for (let k = 4; k < 8; k++) bits += R[d[k]];
  return bits + "101";
}
function widthsToBits(w: number[]) { return w.map((n, i) => (i % 2 === 0 ? "1" : "0").repeat(n)).join(""); }
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Bild mit Barcode: Modulbreite m px, Unschärfe, Rauschen, Helligkeitsverlauf, optional hochkant/gespiegelt. */
function render(bits: string, { m = 2.3, blur = 1.2, noise = 18, w = 640, h = 480, vertical = false, flip = false } = {}) {
  const img = new Uint8Array(w * h);
  const len = vertical ? h : w;
  const start = (len - bits.length * m) / 2;
  const prof = new Float32Array(len);
  for (let x = 0; x < len; x++) {
    let s = 0;
    for (let k = -3; k <= 3; k++) {
      const pos = (x + k * blur * 0.5 - start) / m;
      const bi = Math.floor(pos);
      const v = bi >= 0 && bi < bits.length && bits[flip ? bits.length - 1 - bi : bi] === "1" ? 40 : 215;
      s += v * Math.exp(-(k * k) / 4);
    }
    prof[x] = s / [-3,-2,-1,0,1,2,3].reduce((a, k) => a + Math.exp(-(k * k) / 4), 0);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = vertical ? prof[y] : prof[x];
    const light = 0.75 + 0.35 * (x / w);
    img[y * w + x] = Math.max(0, Math.min(255, p * light + (rnd() - 0.5) * noise));
  }
  return { img, w, h };
}
test("EAN-13 in verschiedenen Lagen", () => {
  for (const code of ["4006381333931", "4311501490105", "0012345678905", "9783161484100"]) {
    for (const opt of [{}, { m: 2.4, blur: 1.2, noise: 30 }, { m: 5, blur: 2.4 }, { m: 3.4, noise: 35 }, { vertical: true }, { flip: true }]) {
      const { img, w, h } = render(ean13Bits(code), opt);
      assert.deepEqual(decodeGray(img, w, h), { format: "ean13", text: code }, `${code} ${JSON.stringify(opt)}`);
    }
  }
});
test("EAN-8", () => {
  const { img, w, h } = render(ean8Bits("96385074"));
  assert.deepEqual(decodeGray(img, w, h), { format: "ean8", text: "96385074" });
});
test("Code 128 Etikett", () => {
  for (const text of ["MBL K1", "MBL R-03", "MBL Keller 12"]) {
    const { img, w, h } = render(widthsToBits(encodeCode128(text)), { m: 2.2 });
    assert.deepEqual(decodeGray(img, w, h), { format: "code128", text });
  }
});
test("Code-128-Tabelle ist plausibel", () => {
  assert.equal(new Set(CODE128.map((p) => p.join(""))).size, 107);
  CODE128.slice(0, 106).forEach((p) => assert.equal(p.reduce((a, b) => a + b, 0), 11));
});
test("Rauschen ohne Barcode ergibt nichts", () => {
  const w = 640, h = 480, img = new Uint8Array(w * h);
  for (let n = 0; n < 5; n++) { for (let k = 0; k < img.length; k++) img[k] = rnd() * 255; assert.equal(decodeGray(img, w, h), null); }
});

test("Lagerplatz-Etiketten sind eindeutig, auch bei gleichem Code", async () => {
  const { locationLabelText, findLocationByLabel } = await import("../src/scan/labels");
  const locs = [
    { id: "3f2a9c1b-0000-4000-8000-000000000001", code: "Keller", name: "Regal 1", notes: "" },
    { id: "77aa01ff-0000-4000-8000-000000000002", code: "Keller", name: "Regal 2", notes: "" },
  ];
  assert.equal(locationLabelText(locs[0]), "MBL 3F2A9C1B");
  assert.equal(findLocationByLabel("MBL 77AA01FF", locs)?.id, locs[1].id);
  assert.equal(findLocationByLabel("4006381333931", locs), undefined);
  const { encodeCode128 } = await import("../src/scan/barcode");
  assert.doesNotThrow(() => encodeCode128(locationLabelText(locs[0])));
});

test("Schräg gehaltener Barcode (bis 12°) und ungleichmäßiges Licht", () => {
  const bits = ean13Bits("4006381333931");
  for (const deg of [-12, -6, 5, 12]) {
    const w = 960, h = 720, m = 5, a = (deg * Math.PI) / 180;
    const img = new Uint8Array(w * h);
    const start = (w - bits.length * m) / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // in Barcode-Koordinaten zurückdrehen
        const dx = x - w / 2, dy = y - h / 2;
        const u = dx * Math.cos(a) + dy * Math.sin(a) + w / 2;
        const v = -dx * Math.sin(a) + dy * Math.cos(a) + h / 2;
        const bi = Math.floor((u - start) / m);
        const inCode = v > h * 0.3 && v < h * 0.7 && bi >= 0 && bi < bits.length && bits[bi] === "1";
        const light = 0.6 + 0.5 * (y / h);
        img[y * w + x] = Math.min(255, (inCode ? 40 : 210) * light + (rnd() - 0.5) * 20);
      }
    assert.deepEqual(decodeGray(img, w, h), { format: "ean13", text: "4006381333931" }, `${deg}°`);
  }
});
