import { useRef } from "react";

/** Schutz gegen Doppeltippen beim Speichern: Solange die Aktion noch läuft, startet sie kein zweites Mal. */
export function useOnce() {
  const running = useRef(false);
  return async (action: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    try {
      await action();
    } finally {
      running.current = false;
    }
  };
}
