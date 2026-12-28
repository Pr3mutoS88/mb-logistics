import { useEffect, useRef, useState } from "react";
import { Copy, Link2Off, QrCode, ScanLine, X } from "lucide-react";
import { createQrReader, qrPath } from "../../scan/qr";
import { usesHomeServer } from "../../sync/homeSync";
import { linkSupported } from "../../sync/peerLink";
import { useHomeSync } from "../../sync/SyncContext";
import { ConflictList } from "./HomeSyncBox";
import { usePeerSync, type PeerStep } from "./usePeerSync";

/** Abgleich mit einem zweiten iPhone oder iPad im selben WLAN, ohne Heimserver. */
export function PeerBox() {
  const { settings, lastOk } = useHomeSync();
  const homeServer = usesHomeServer(settings, lastOk);
  const peer = usePeerSync(homeServer);
  if (homeServer || !linkSupported()) return null;
  return (
    <div className="homesync peerbox">
      <h3>
        <QrCode size={16} /> Mit anderem Gerät abgleichen (QR-Code)
      </h3>
      {peer.connected ? (
        <>
          <p className="homesync-status ok" role="status">
            Verbunden mit „{peer.peerName}“. Neue Änderungen gehen sofort mit, solange beide Apps offen sind.
          </p>
          <button className="secondary fullbutton" onClick={() => void peer.cancel()}>
            <Link2Off size={16} /> Verbindung trennen
          </button>
        </>
      ) : (
        <>
          <p>
            Zwei iPhones oder iPads gleichen sich direkt im WLAN ab, ohne Heimserver und ohne Internet. Öffne auf beiden
            diese App. Tippe auf einem Gerät auf „Code anzeigen“, auf dem anderen auf „Code scannen“.
          </p>
          <div className="backup-actions">
            <button className="secondary" onClick={() => void peer.showCode()}>
              <QrCode size={16} /> Code anzeigen
            </button>
            <button className="secondary" onClick={() => void peer.scanCode()}>
              <ScanLine size={16} /> Code scannen
            </button>
          </div>
          {peer.last && (
            <p className="backup-hint">
              Zuletzt abgeglichen mit „{peer.last.name}“ am{" "}
              {new Date(peer.last.at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}.
            </p>
          )}
        </>
      )}
      <ConflictList refreshKey={peer.conflictRound} />
      {peer.step && <PeerDialog peer={peer} />}
    </div>
  );
}

const HEADING: Record<Exclude<PeerStep, "">, [title: string, hint: string]> = {
  prepare: ["Einen Moment", "Der Code wird vorbereitet."],
  "show-first": ["Schritt 1 von 2", "Scanne diesen Code mit dem anderen Gerät. Dort auf „Code scannen“ tippen."],
  "scan-second": ["Schritt 2 von 2", "Scanne jetzt den Code, den das andere Gerät zeigt."],
  "scan-first": ["Schritt 1 von 2", "Scanne den Code, den das andere Gerät zeigt."],
  "show-second": ["Schritt 2 von 2", "Halte diesen Code vor das erste Gerät. Danach geht es von selbst weiter."],
  connect: ["Verbinden", "Beide Apps bitte offen lassen."],
  sync: ["Abgleichen", "Beide Apps bitte offen lassen."],
  ask: ["Zwei verschiedene Lager", "Auf beiden Geräten liegen schon Daten."],
  asked: ["Zwei verschiedene Lager", "Bitte auf dem anderen Gerät auswählen, wie es weitergeht."],
  error: ["Abgleich nicht möglich", "Auf diesem Gerät ist nichts verloren gegangen."],
};

function PeerDialog({ peer }: { peer: ReturnType<typeof usePeerSync> }) {
  const step = peer.step as Exclude<PeerStep, "">;
  const [title, hint] = HEADING[step];
  return (
    <div className="modal-backdrop confirm-backdrop" role="presentation">
      <section className="confirm-modal scan-modal" role="dialog" aria-modal="true" aria-labelledby="peer-title">
        <div className="confirm-heading">
          <div className="confirm-mark">
            <QrCode size={21} />
          </div>
          <div>
            <h2 id="peer-title">{title}</h2>
            <p>{hint}</p>
          </div>
          <button className="iconbtn" aria-label="Schließen" onClick={() => void peer.cancel()}>
            <X size={18} />
          </button>
        </div>

        {(step === "show-first" || step === "show-second") && <CodeView text={peer.code} />}
        {step === "show-first" && (
          <button className="primary fullbutton" onClick={() => peer.setStep("scan-second")}>
            <ScanLine size={17} /> Weiter: Code des anderen Geräts scannen
          </button>
        )}
        {(step === "scan-first" || step === "scan-second") && (
          <CodeScanner stream={peer.stream} error={peer.cameraError} onCode={peer.onCode} />
        )}
        {step === "scan-second" && (
          <button className="secondary fullbutton" onClick={() => peer.setStep("show-first")}>
            <QrCode size={16} /> Eigenen Code nochmal zeigen
          </button>
        )}
        {(step === "prepare" || step === "connect" || step === "sync" || step === "asked") && (
          <p className="peer-wait" role="status">
            {step === "asked" ? "Warte auf das andere Gerät …" : step === "connect" ? "Verbinde …" : step === "sync" ? "Gleiche ab …" : "Bereite vor …"}
          </p>
        )}
        {step === "ask" && (
          <>
            <div className="confirm-message">
              {`„Zusammenführen“ macht daraus ein gemeinsames Lager: Alle Buchungen beider Geräte bleiben, die Bestände zählen zusammen. Artikel mit gleichem Barcode oder Namen werden zu einem.\n\n„Dieses Gerät ersetzen“ übernimmt nur das Lager von „${peer.peerName}“. Was nur hier gespeichert ist, geht dabei verloren.\n\nTipp: Vorher eine Sicherung speichern. Rückgängig machen lässt sich beides nicht.`}
            </div>
            <div className="confirm-actions several">
              <button className="secondary" onClick={() => peer.choose("")}>
                Abbrechen
              </button>
              <button className="secondary" onClick={() => peer.choose("replace")}>
                Dieses Gerät ersetzen
              </button>
              <button className="primary" onClick={() => peer.choose("combine")}>
                Zusammenführen
              </button>
            </div>
          </>
        )}
        {step === "error" && (
          <>
            <div className="confirm-message">{peer.error}</div>
            <div className="confirm-actions">
              <button className="primary" onClick={() => void peer.cancel()}>
                OK
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function CodeView({ text }: { text: string }) {
  const { path, size } = qrPath(text);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <svg className="peer-qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="QR-Code zum Verbinden" shapeRendering="crispEdges">
        <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <details className="peer-manual">
        <summary>Scannen klappt nicht?</summary>
        <p>Kopiere den Code und schicke ihn dem anderen Gerät, zum Beispiel per AirDrop oder Nachricht. Er gilt nur für diesen Versuch.</p>
        <button
          className="secondary"
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => undefined)}
        >
          <Copy size={16} /> {copied ? "Kopiert" : "Code kopieren"}
        </button>
      </details>
    </>
  );
}

function CodeScanner({ stream, error, onCode }: { stream: MediaStream | null; error: string; onCode: (text: string) => string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hint, setHint] = useState("");
  const [manual, setManual] = useState("");
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;
    let stopped = false;
    let timer = 0;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    void createQrReader().then((read) => {
      const tick = async () => {
        if (stopped) return;
        const text = video.readyState >= 2 ? await read(video).catch(() => "") : "";
        if (stopped) return;
        if (text) {
          const problem = onCodeRef.current(text);
          if (!problem) {
            navigator.vibrate?.(60);
            return;
          }
          setHint(problem);
        }
        timer = window.setTimeout(() => void tick(), 120);
      };
      void tick();
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <>
      <div className="scan-view peer-scan">
        <video ref={videoRef} playsInline muted />
        {!stream && !error && <p className="scan-status">Kamera wird gestartet …</p>}
        {error && <p className="scan-status scan-error">{error}</p>}
      </div>
      {hint && (
        <p className="homesync-status error" role="status">
          {hint}
        </p>
      )}
      <details className="peer-manual">
        <summary>Scannen klappt nicht?</summary>
        <form
          className="scan-manual"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual.trim()) setHint(onCode(manual));
          }}
        >
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Kopierten Code einfügen"
            aria-label="Kopierten Code einfügen"
          />
          <button className="secondary" type="submit" disabled={!manual.trim()}>
            Übernehmen
          </button>
        </form>
      </details>
    </>
  );
}
