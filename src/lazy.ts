import { lazy, type ComponentType } from "react";

const RELOAD_KEY = "mb-logistics-chunk-reload";

/**
 * Programmteile erst beim ersten Öffnen laden (schnellerer Start, vor allem auf dem iPhone).
 * Offline kein Problem: Alle Teile liegen im Zwischenspeicher der App bzw. in der Desktop-App.
 * Falls ein Teil nach einem Update nicht mehr gefunden wird, lädt die Seite einmal neu.
 */
export function lazyNamed<P extends object>(
  loader: () => Promise<Record<string, unknown>>,
  name: string,
) {
  return lazy(async () => {
    try {
      const module = await loader();
      sessionStorageSafe(() => sessionStorage.removeItem(RELOAD_KEY));
      return { default: module[name] as ComponentType<P> };
    } catch (error) {
      const alreadyReloaded = sessionStorageSafe(() => sessionStorage.getItem(RELOAD_KEY)) === "1";
      if (!alreadyReloaded) {
        sessionStorageSafe(() => sessionStorage.setItem(RELOAD_KEY, "1"));
        location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });
}

function sessionStorageSafe<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}
