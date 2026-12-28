import jsQR from "jsqr";
import qrcode from "qrcode-generator";

/** QR-Code als SVG-Pfad (ein Kästchen = eine Einheit). */
export function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(y, x)) continue;
      const start = x;
      while (x + 1 < size && qr.isDark(y, x + 1)) x++;
      path += `M${start} ${y}h${x - start + 1}v1h-${x - start + 1}z`;
    }
  return { path, size };
}

const SIDE = 720;

/** Liest QR-Codes aus dem Kamerabild: mit dem Leser des Browsers, falls vorhanden, sonst mit der eigenen Erkennung. */
export async function createQrReader(): Promise<(video: HTMLVideoElement) => Promise<string>> {
  const Detector = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
  try {
    if (Detector && (await Detector.getSupportedFormats()).includes("qr_code")) {
      const native = new Detector({ formats: ["qr_code"] });
      return async (video) => String((await native.detect(video).catch(() => []))[0]?.rawValue || "");
    }
  } catch {
    /* eigene Erkennung nehmen */
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    // Quadrat aus der Bildmitte – genau der Ausschnitt, den die Vorschau zeigt.
    const cut = Math.min(video.videoWidth, video.videoHeight);
    if (!cut) return "";
    const side = Math.min(SIDE, cut);
    canvas.width = canvas.height = side;
    ctx.drawImage(video, (video.videoWidth - cut) / 2, (video.videoHeight - cut) / 2, cut, cut, 0, 0, side, side);
    return jsQR(ctx.getImageData(0, 0, side, side).data, side, side, { inversionAttempts: "dontInvert" })?.data || "";
  };
}
