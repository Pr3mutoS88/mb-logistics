export const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPadOS gibt sich als Mac aus, hat aber einen Touchscreen
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Safari auf iPhone und iPad vergrößert die Seite, sobald man ein Feld mit einer Schrift unter 16 px antippt.
 * Mit maximum-scale=1 unterbleibt das. Nur auf diesen Geräten, denn anderswo ließe sich die Seite sonst nicht mehr
 * mit zwei Fingern vergrößern.
 */
export function preventInputZoom() {
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (isIos() && viewport) viewport.content += ", maximum-scale=1";
}
