// Laufzeit des Serverzertifikats

/** So viele Tage vor Ablauf wird erneuert. Der PC läuft nicht ständig, deshalb mit viel Vorlauf. */
export const RENEW_DAYS = 90;

/** validTo wie von X509Certificate, z. B. „Mar 30 12:00:00 2029 GMT“. */
export function needsRenewal(validTo, now = Date.now()) {
  const end = Date.parse(validTo);
  return Number.isFinite(end) && end - now < RENEW_DAYS * 24 * 60 * 60_000;
}
