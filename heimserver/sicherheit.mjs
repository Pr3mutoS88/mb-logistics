// Sicherheitsfunktionen des Heimservers: Netzbeschränkung, Herkunftsprüfung, Sperre nach Fehlversuchen.

const toInt = (ip) => ip.split(".").reduce((sum, part) => (sum << 8) + Number(part), 0) >>> 0;

/** „::ffff:192.168.2.5“ → „192.168.2.5“ */
export function normalizeIp(address = "") {
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}

export function isLoopback(address = "") {
  const ip = normalizeIp(address);
  return ip === "::1" || /^127\./.test(ip);
}

/** Zeilen wie „192.168.2.0/255.255.255.0“ (aus erlaubte-netze.txt) einlesen. */
export function parseNetworks(text = "") {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\d+\.\d+\.\d+\.\d+\/\d+\.\d+\.\d+\.\d+$/.test(line))
    .map((line) => {
      const [net, mask] = line.split("/");
      return { net: toInt(net), mask: toInt(mask), text: line };
    });
}

/** Darf diese Gegenstelle den Server benutzen? Loopback immer, sonst nur aus den Heimnetzen. */
export function isAllowedClient(address, networks) {
  if (isLoopback(address)) return true;
  const ip = normalizeIp(address);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false; // IPv6 aus dem Netz wird nicht bedient
  if (!networks.length) return true; // ältere Einrichtung ohne Netzliste: wie bisher
  const value = toInt(ip);
  return networks.some(({ net, mask }) => ((value & mask) >>> 0) === net);
}

/** Erlaubte Herkunft (Origin) für API-Aufrufe aus dem Browser bzw. der Desktop-App. */
export function allowedOrigins({ hostname, httpsPort }, lanIps = []) {
  const origins = new Set([
    // Eigenständige Web-App von der Produktseite, wenn sie auf Wunsch mit dem Heimserver abgleicht.
    // Der Aufruf kommt vom Gerät im Heimnetz, Netzbeschränkung und Sync-Schlüssel gelten wie sonst.
    "https://pr3mutos88.github.io",
    // Desktop-App (Tauri) unter Linux/Windows/macOS
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    // Entwicklungsmodus der Desktop-App
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]);
  for (const host of [hostname, "localhost", "127.0.0.1", ...lanIps]) origins.add(`https://${host}:${httpsPort}`);
  return origins;
}

/**
 * Sperre nach zu vielen falschen Sync-Schlüsseln:
 * 10 Fehlversuche innerhalb von 15 Minuten → 15 Minuten gesperrt (je Gegenstelle).
 */
export function createRateLimiter({ maxFailures = 10, windowMs = 15 * 60_000, blockMs = 15 * 60_000, now = () => Date.now() } = {}) {
  const entries = new Map();
  const get = (key) => {
    const entry = entries.get(key);
    if (entry && entry.blockedUntil <= now() && entry.windowStart + windowMs <= now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };
  return {
    isBlocked(key) {
      const entry = get(key);
      return Boolean(entry && entry.blockedUntil > now());
    },
    retryAfterSeconds(key) {
      const entry = get(key);
      return entry ? Math.max(0, Math.ceil((entry.blockedUntil - now()) / 1000)) : 0;
    },
    fail(key) {
      let entry = get(key);
      if (!entry || entry.windowStart + windowMs <= now()) entry = { failures: 0, windowStart: now(), blockedUntil: 0 };
      entry.failures++;
      if (entry.failures >= maxFailures) entry.blockedUntil = now() + blockMs;
      entries.set(key, entry);
      return entry.blockedUntil > now();
    },
    success(key) {
      entries.delete(key);
    },
  };
}
