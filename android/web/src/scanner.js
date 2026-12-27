// Barcode-Scan mit der Kamera – komplett offline.
// Nutzt die eingebaute Erkennung (BarcodeDetector), wenn das Gerät sie anbietet, sonst ZXing (im Paket enthalten).

import {
  MultiFormatReader, BarcodeFormat, DecodeHintType, RGBLuminanceSource, HybridBinarizer, BinaryBitmap,
} from '@zxing/library';

const FORMATS_NATIVE = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix'];

function makeZxing() {
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  return reader;
}

/** Wandelt ein RGBA-Bild in Graustufen um und versucht es mit ZXing zu lesen. */
export function decodeImageData(reader, imageData) {
  const { data, width, height } = imageData;
  const lum = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) {
    lum[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  }
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, width, height)));
  try {
    return reader.decode(bitmap).getText();
  } catch {
    return null;
  } finally {
    reader.reset();
  }
}

/** So lange muss ein Code aus dem Bild sein, bevor er erneut gemeldet wird. */
const GONE_MS = 1500;
/** Die Geräte-Erkennung gilt nach so vielen Fehlern in Folge als ausgefallen. */
const MAX_DETECT_ERRORS = 3;
/** Antwortet die Geräte-Erkennung so lange nicht, zählt das als Fehler. */
const DETECT_TIMEOUT_MS = 2000;
/** Ab so vielen Bildern ohne Treffer der Geräte-Erkennung sucht ZXing in jedem dritten Bild mit. */
const HELP_AFTER_EMPTY = 12;
/**
 * ZXing übersieht manche QR-Codes in einer bestimmten Größe, bei ruhig gehaltenem Gerät also in jedem Bild.
 * Nach einigen Bildern ohne Treffer wird deshalb jedes zweite Bild verkleinert gelesen. Nach einem Treffer bleibt die Größe.
 */
const RESIZE_AFTER_MISSES = 4;
const SIZES = [1, 0.72, 1, 0.55, 1, 0.8, 1, 0.65];

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('Zeitüberschreitung')), ms);
  promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/**
 * Startet die Kamera im <video>-Element und meldet jeden erkannten Code einmal, solange er im Bild bleibt.
 * Fällt die Geräte-Erkennung aus, übernimmt ZXing; `onEngine` bekommt dann den neuen Namen.
 * @returns {Promise<{stop: () => void, engine: string, setTorch?: (on:boolean)=>Promise<void>}>}
 */
export async function startScanner(video, onCode, onEngine) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Dieses Gerät erlaubt keinen Kamerazugriff.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();

  let detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const formats = FORMATS_NATIVE.filter((f) => supported.includes(f));
      if (formats.length) detector = new window.BarcodeDetector({ formats });
    } catch { detector = null; }
  }
  let reader = null; // ZXing, erst bei Bedarf
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let stopped = false;
  let busy = false;
  let lastCode = '';
  let detectErrors = 0;
  let emptyFrames = 0;
  let misses = 0;
  let size = 0;
  const seen = new Map(); // Code → { at, count, reported }

  /** `needed`: so oft muss der Code hintereinander gelesen werden (ZXing: 2, weniger Fehlerkennungen). */
  const report = (code, needed) => {
    if (stopped) return;
    const now = Date.now();
    let s = seen.get(code);
    if (!s || now - s.at >= GONE_MS) { s = { at: now, count: 0, reported: false }; seen.set(code, s); }
    if (code !== lastCode) s.count = 0;
    lastCode = code;
    s.at = now;
    s.count++;
    if (!s.reported && s.count >= needed) {
      s.reported = true;
      onCode(code);
    }
  };

  const readWithZxing = () => {
    if (!reader) reader = makeZxing();
    // Mittleren Bildbereich auswerten (schneller, und dort zielt man hin)
    const vw = video.videoWidth, vh = video.videoHeight;
    const cw = Math.round(vw * 0.8), ch = Math.round(vh * 0.6);
    const scale = Math.min(1, 960 / cw) * SIZES[size];
    canvas.width = Math.round(cw * scale);
    canvas.height = Math.round(ch * scale);
    ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
    const code = decodeImageData(reader, ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (code) report(code, 2);
    else if (++misses >= RESIZE_AFTER_MISSES) size = (size + 1) % SIZES.length;
  };

  const readWithDetector = async () => {
    let found;
    try {
      found = await withTimeout(detector.detect(video), DETECT_TIMEOUT_MS);
      detectErrors = 0;
    } catch {
      if (++detectErrors >= MAX_DETECT_ERRORS && !stopped) {
        detector = null;
        if (onEngine) onEngine('ZXing');
      }
      return;
    }
    if (found && found.length) {
      emptyFrames = 0;
      report(found[0].rawValue, 1);
    } else if (++emptyFrames >= HELP_AFTER_EMPTY && emptyFrames % 3 === 0 && !stopped) {
      readWithZxing();
    }
  };

  const tick = async () => {
    if (stopped) return;
    if (!busy && video.readyState >= 2 && video.videoWidth) {
      busy = true;
      try {
        if (detector) await readWithDetector();
        else readWithZxing();
      } catch { /* einzelnes Bild nicht lesbar */ }
      busy = false;
    }
    setTimeout(tick, detector ? 100 : 140);
  };
  tick();

  const track = stream.getVideoTracks()[0];
  let torchSupported = false;
  try { torchSupported = !!(track.getCapabilities && track.getCapabilities().torch); } catch { /* egal */ }

  return {
    engine: detector ? 'Geräte-Erkennung' : 'ZXing',
    setTorch: torchSupported ? (on) => track.applyConstraints({ advanced: [{ torch: !!on }] }) : null,
    stop: () => {
      stopped = true;
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
    },
  };
}
