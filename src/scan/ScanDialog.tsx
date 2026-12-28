import { useEffect, useRef, useState } from "react";
import { Flashlight, ScanLine, X } from "lucide-react";
import { decodeGray, toGray, type BarcodeResult } from "./barcode";

type NativeDetector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string; format: string }>> };

/** Eingebauter Barcode-Leser des Browsers (Chrome/Android), falls vorhanden – sonst die eigene Erkennung. */
async function createNativeDetector(): Promise<NativeDetector | null> {
  const Detector = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported: string[] = (await Detector.getSupportedFormats?.()) || [];
    const wanted = ["ean_13", "ean_8", "upc_a", "code_128"].filter((f) => supported.includes(f));
    return wanted.length ? new Detector({ formats: wanted }) : null;
  } catch {
    return null;
  }
}

export function cameraErrorText(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (!window.isSecureContext)
    return "Die Kamera ist nur über die sichere Heimserver-Adresse (https://…:8443) verfügbar.";
  if (name === "NotAllowedError")
    return "Kein Zugriff auf die Kamera. Bitte erlauben – iPhone/iPad: Einstellungen → Apps → Safari → Kamera → „Fragen“ oder „Erlauben“.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Auf diesem Gerät wurde keine Kamera gefunden.";
  if (name === "NotReadableError") return "Die Kamera wird gerade von einer anderen App benutzt.";
  return "Die Kamera konnte nicht gestartet werden.";
}

/**
 * Kamera-Scanner als Dialog. Liefert den ersten sicher erkannten Code und schließt sich dann.
 * Daneben ist die Eingabe von Hand möglich (z. B. wenn der Code beschädigt ist).
 */
export function ScanDialog({
  title = "Barcode scannen",
  hint = "Barcode quer ins Bild halten – etwa eine Handbreit Abstand.",
  onResult,
  onClose,
}: {
  title?: string;
  hint?: string;
  onResult: (result: BarcodeResult) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<null | boolean>(null);
  const [manual, setManual] = useState("");
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const doneRef = useRef(false);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const finish = (result: BarcodeResult) => {
      if (doneRef.current) return;
      doneRef.current = true;
      navigator.vibrate?.(60);
      resultRef.current(result);
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const caps = (track.getCapabilities?.() || {}) as { torch?: boolean };
        if (caps.torch) setTorch(false);
        setReady(true);
        const native = await createNativeDetector();
        const tick = async () => {
          if (stopped || doneRef.current) return;
          const w = video.videoWidth,
            h = video.videoHeight;
          if (w && h && ctx) {
            if (native) {
              const found = await native.detect(video).catch(() => []);
              const hit = found.find((f) => f.rawValue);
              if (hit)
                return finish({
                  format: hit.format === "code_128" ? "code128" : hit.format === "ean_8" ? "ean8" : "ean13",
                  text: hit.format === "upc_a" ? `0${hit.rawValue}` : hit.rawValue,
                });
            } else {
              // Mittleren Bildbereich in voller Auflösung auswerten (höchstens 1600 Pixel breit).
              const scale = Math.min(1, 1600 / Math.max(w, h));
              const cw = Math.round(w * scale),
                ch = Math.round(h * scale);
              canvas.width = cw;
              canvas.height = ch;
              ctx.drawImage(video, 0, 0, cw, ch);
              const data = ctx.getImageData(0, 0, cw, ch).data;
              const result = decodeGray(toGray(data, cw, ch), cw, ch);
              if (result) return finish(result);
            }
          }
          timer = window.setTimeout(() => void tick(), 90);
        };
        void tick();
      } catch (e) {
        setError(cameraErrorText(e));
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleTorch() {
    const track = trackRef.current;
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="confirm-modal scan-modal" role="dialog" aria-modal="true" aria-labelledby="scan-title">
        <div className="confirm-heading">
          <div className="confirm-mark">
            <ScanLine size={21} />
          </div>
          <div>
            <h2 id="scan-title">{title}</h2>
            <p>{hint}</p>
          </div>
          <button className="iconbtn" aria-label="Schließen" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="scan-view">
          <video ref={videoRef} playsInline muted />
          {ready && <div className="scan-frame" aria-hidden="true" />}
          {!ready && !error && <p className="scan-status">Kamera wird gestartet …</p>}
          {error && <p className="scan-status scan-error">{error}</p>}
        </div>
        <form
          className="scan-manual"
          onSubmit={(e) => {
            e.preventDefault();
            const text = manual.trim();
            if (!text || doneRef.current) return;
            doneRef.current = true;
            onResult({ format: /^\d{8}$/.test(text) ? "ean8" : /^\d{12,13}$/.test(text) ? "ean13" : "code128", text });
          }}
        >
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Oder Code von Hand eingeben"
            aria-label="Code von Hand eingeben"
          />
          <button className="secondary" type="submit" disabled={!manual.trim()}>
            Übernehmen
          </button>
          {torch !== null && (
            <button className="secondary" type="button" onClick={() => void toggleTorch()} aria-pressed={torch}>
              <Flashlight size={16} /> Licht
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
