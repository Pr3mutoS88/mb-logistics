// Barcode-Scan mit der Tablet-Kamera – komplett offline.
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

/**
 * Startet die Kamera im <video>-Element und meldet erkannte Codes.
 * @returns {Promise<{stop: () => void, engine: string, setTorch?: (on:boolean)=>Promise<void>}>}
 */
export async function startScanner(video, onCode) {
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
  const reader = detector ? null : makeZxing();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let stopped = false;
  let busy = false;
  let lastCode = '';
  let lastSeen = 0;
  let confirmCount = 0;

  const report = (code) => {
    const now = Date.now();
    // ZXing: denselben Code zweimal hintereinander verlangen (weniger Fehlerkennungen)
    if (code === lastCode && now - lastSeen < 1500) confirmCount++;
    else confirmCount = 1;
    lastCode = code;
    lastSeen = now;
    if (detector || confirmCount >= 2) {
      confirmCount = -1000; // erst nach Pause erneut melden
      onCode(code);
    }
  };

  const tick = async () => {
    if (stopped) return;
    if (!busy && video.readyState >= 2 && video.videoWidth) {
      busy = true;
      try {
        if (detector) {
          const found = await detector.detect(video);
          if (found && found.length) report(found[0].rawValue);
        } else {
          // Mittleren Bildbereich auswerten (schneller, und dort zielt man hin)
          const vw = video.videoWidth, vh = video.videoHeight;
          const cw = Math.round(vw * 0.8), ch = Math.round(vh * 0.6);
          const scale = Math.min(1, 960 / cw);
          canvas.width = Math.round(cw * scale);
          canvas.height = Math.round(ch * scale);
          ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
          const code = decodeImageData(reader, ctx.getImageData(0, 0, canvas.width, canvas.height));
          if (code) report(code);
        }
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
    rearm: () => { confirmCount = 0; lastCode = ''; },
    setTorch: torchSupported ? (on) => track.applyConstraints({ advanced: [{ torch: !!on }] }) : null,
    stop: () => {
      stopped = true;
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
    },
  };
}
