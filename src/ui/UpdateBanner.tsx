import { useEffect, useRef } from "react";
import { RefreshCw } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";

const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Neue Versionen werden im Hintergrund geladen, aber erst nach Bestätigung aktiviert –
 * so startet die App nie mitten in einer Eingabe neu.
 */
export function UpdateBanner() {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      registrationRef.current = registration || null;
    },
  });
  useEffect(() => {
    // Beim Zurückkehren in die App und regelmäßig nach einer neuen Version fragen (nur wenn der Heimserver erreichbar ist).
    const check = () => {
      if (document.visibilityState === "visible") void registrationRef.current?.update().catch(() => undefined);
    };
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  if (!needRefresh) return null;
  return (
    <div className="update-banner" role="status">
      <span>
        <RefreshCw size={16} /> Neue Version verfügbar.
      </span>
      <div>
        <button className="primary" onClick={() => void updateServiceWorker(true)}>
          Jetzt aktualisieren
        </button>
        <button className="secondary" onClick={() => setNeedRefresh(false)}>
          Später
        </button>
      </div>
    </div>
  );
}
