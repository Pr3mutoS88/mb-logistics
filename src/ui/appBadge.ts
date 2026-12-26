import { useEffect, useState } from "react";
import { daysFromToday } from "../dateUtils";
import type { ExpiryLot } from "../domain/stock";

/** Ab so vielen Tagen vor Ablauf gilt eine Charge als „bald fällig“ (wie im Reiter MHD). */
export const SOON_DAYS = 30;

type BadgeNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export const badgeSupported = () =>
  typeof navigator !== "undefined" && typeof (navigator as BadgeNavigator).setAppBadge === "function";

export function expiringCount(lots: readonly ExpiryLot[], now = new Date()): number {
  return lots.filter((l) => l.quantity > 0 && daysFromToday(l.expiryDate, now) <= SOON_DAYS).length;
}

/**
 * Zahl der bald ablaufenden Chargen am App-Symbol (Home-Bildschirm). Ohne Push und ohne Anbieter:
 * die Zahl wird aktualisiert, wenn die App geöffnet ist. iPhone/iPad zeigen sie nur mit Mitteilungs-Erlaubnis.
 */
export function useAppBadge(lots: readonly ExpiryLot[]) {
  const count = expiringCount(lots);
  useEffect(() => {
    const nav = navigator as BadgeNavigator;
    if (!badgeSupported()) return;
    const run = count > 0 ? nav.setAppBadge!(count) : nav.clearAppBadge?.();
    void run?.catch(() => undefined);
  }, [count]);
  return count;
}

/** Status der Mitteilungs-Erlaubnis (nötig für die Zahl am Symbol auf iPhone/iPad). */
export function useBadgePermission() {
  const read = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const [permission, setPermission] = useState<string>(read);
  const request = async () => {
    if (typeof Notification === "undefined") return;
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setPermission(read());
    }
  };
  return { permission, request };
}
