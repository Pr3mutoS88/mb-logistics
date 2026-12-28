/**
 * Dieselbe App gibt es in zwei Ausgaben:
 * - Standard: Desktop-App und die Web-App, die der Heimserver im WLAN ausliefert.
 * - Eigenständig (`npm run build:app`): liegt auf der Produktseite unter /app/, führt ein eigenes Lager auf dem
 *   Gerät und braucht keinen PC. Der Heimserver lässt sich auf Wunsch dazunehmen.
 */
export const EIGENSTAENDIG = import.meta.env?.MODE === "eigenstaendig";
