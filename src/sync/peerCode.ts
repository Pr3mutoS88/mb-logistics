// Verbindungscode für den direkten Abgleich: das Nötigste aus dem WebRTC-Angebot, kurz genug für einen gut lesbaren
// QR-Code. Der Fingerabdruck darin legt fest, mit welchem Gerät verschlüsselt gesprochen wird. Weil beide Geräte sich
// gegenseitig scannen, kann sich im WLAN niemand dazwischensetzen.
//
//   Angebot:  MBQR1A * ufrag * pwd * Fingerabdruck (Base64) * Adresse * Port …
//   Antwort:  MBQR1B * ufrag des Angebots * ufrag * pwd * Fingerabdruck * Adresse * Port …

const OFFER = "MBQR1A";
const ANSWER = "MBQR1B";
const MAX_ADDRESSES = 4;
const ICE_TEXT = /^[A-Za-z0-9+/]{4,256}$/;
// IPv4, IPv6 oder der verdeckte Name, den Safari statt der Adresse nennt (….local)
const ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]{3,39}|[0-9a-z-]{1,63}\.local)$/i;

export type PeerCode = {
  kind: "offer" | "answer";
  /** Bei der Antwort: zu welchem Angebot sie gehört. */
  offer: string;
  ufrag: string;
  pwd: string;
  fingerprint: string;
  addresses: { host: string; port: number }[];
};

/** Was wurde gescannt? "offer" und "answer" sind unsere Codes. */
export function kindOfCode(text: string): "offer" | "answer" | "other-app" | "unknown" {
  if (text.startsWith(`${OFFER}*`)) return "offer";
  if (text.startsWith(`${ANSWER}*`)) return "answer";
  if (text.startsWith("MBLAGER1*")) return "other-app";
  return "unknown";
}

export function codeFromSdp(sdp: string, offerUfrag = ""): string {
  const value = (key: string) => {
    const found = sdp.match(new RegExp(`^a=${key}:(.*)$`, "m"))?.[1].trim();
    if (!found) throw new Error(`Verbindungsangaben unvollständig (${key})`);
    return found;
  };
  const bytes = value("fingerprint").replace(/^sha-256\s+/i, "").split(":").map((h) => parseInt(h, 16));
  if (bytes.length !== 32) throw new Error("Unerwarteter Fingerabdruck");
  const addresses = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)]
    .map((m) => ({ host: m[1], port: m[2] }))
    .filter((a) => ADDRESS.test(a.host) && !/^(127\.|::1$|fe80:)/i.test(a.host))
    .sort((a, b) => Number(a.host.includes(":")) - Number(b.host.includes(":")))
    .slice(0, MAX_ADDRESSES);
  if (!addresses.length) throw new Error("Dieses Gerät ist mit keinem WLAN verbunden.");
  return [
    ...(offerUfrag ? [ANSWER, offerUfrag] : [OFFER]),
    value("ice-ufrag"),
    value("ice-pwd"),
    btoa(String.fromCharCode(...bytes)),
    ...addresses.flatMap((a) => [a.host, a.port]),
  ].join("*");
}

export function parseCode(text: string): PeerCode | null {
  const kind = kindOfCode(text.trim());
  if (kind !== "offer" && kind !== "answer") return null;
  const parts = text.trim().split("*").slice(1);
  const offer = kind === "answer" ? parts.shift() || "" : "";
  const [ufrag = "", pwd = "", print = "", ...rest] = parts;
  if (![ufrag, pwd].every((x) => ICE_TEXT.test(x)) || (kind === "answer" && !ICE_TEXT.test(offer))) return null;
  if (!/^[A-Za-z0-9+/]{43}=$/.test(print) || !rest.length || rest.length % 2 || rest.length > MAX_ADDRESSES * 2) return null;
  const addresses = [];
  for (let i = 0; i < rest.length; i += 2) {
    const port = Number(rest[i + 1]);
    if (!ADDRESS.test(rest[i]) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    addresses.push({ host: rest[i], port });
  }
  const fingerprint = [...atob(print)].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()).join(":");
  return { kind, offer, ufrag, pwd, fingerprint, addresses };
}

export function sdpFromCode(code: PeerCode): string {
  return [
    "v=0",
    "o=- 1 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    `a=ice-ufrag:${code.ufrag}`,
    `a=ice-pwd:${code.pwd}`,
    `a=fingerprint:sha-256 ${code.fingerprint}`,
    `a=setup:${code.kind === "offer" ? "actpass" : "active"}`,
    "a=mid:0",
    "a=sctp-port:5000",
    "a=max-message-size:262144",
    ...code.addresses.map((a, i) => `a=candidate:${i + 1} 1 udp ${2113937151 - i * 256} ${a.host} ${a.port} typ host`),
    "",
  ].join("\r\n");
}
