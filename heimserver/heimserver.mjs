#!/usr/bin/env node
// MB Logistics – Heimserver
// Liefert die Web-App im Heimnetz aus (HTTPS) und führt die Lagerdaten der Geräte zusammen.
// Keine Internetverbindung, keine fremden Pakete – nur Node.js.

import { createServer as createHttpsServer } from "node:https";
import { createServer as createHttpServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, dirname, extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces, hostname as osHostname } from "node:os";
import { timingSafeEqual, X509Certificate } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { datasetToStore, emptyStore, mergeChanges, newEpoch, storeState, storeToDataset, SYNC_TABLES } from "./syncCore.mjs";
import { needsRenewal } from "./zertifikat.mjs";
import { allowedOrigins, createRateLimiter, isAllowedClient, normalizeIp, parseNetworks } from "./sicherheit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(process.env.MB_DATEN || join(HERE, "daten"));
const APP_DIR = resolve(process.env.MB_APP || join(HERE, "app"));
const CONFIG_FILE = join(DATA_DIR, "einstellungen.json");
const STORE_FILE = join(DATA_DIR, "lager.json");
const BACKUP_DIR = join(DATA_DIR, "sicherungen");
const CERT_DIR = join(DATA_DIR, "zertifikate");
const SERVER_VERSION = "1.8.0";
const MAX_BODY = 50 * 1024 * 1024;
const IDLE_SAVE_MS = 15 * 60_000;

function log(...args) {
  console.log(new Date().toLocaleString("de-DE"), "–", ...args);
}

function loadConfig() {
  if (!existsSync(CONFIG_FILE)) {
    console.error(`Keine Einstellungen gefunden (${CONFIG_FILE}). Bitte zuerst mb-logistics-heimserver ausführen.`);
    process.exit(1);
  }
  const config = JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
  return {
    httpsPort: 8443,
    httpPort: 8080,
    hostname: `${osHostname()}.local`,
    keepBackups: 30,
    ...config,
  };
}

// ---------- Datenablage ----------

const PREVIOUS_FILE = `${STORE_FILE}.vorher`;

function readStoreFile(file) {
  const store = JSON.parse(readFileSync(file, "utf8"));
  if (store?.format !== "mb-logistics-heimserver" || typeof store.tables !== "object")
    throw new Error("unbekanntes Format");
  for (const t of SYNC_TABLES) store.tables[t] ||= {};
  store.devices ||= {};
  store.epoch ||= newEpoch();
  return store;
}

/**
 * Lagerstand laden. Ist lager.json beschädigt (z. B. Stromausfall beim Schreiben), wird automatisch
 * der vorherige Stand oder die neueste Tagessicherung geladen. Die beschädigte Datei bleibt zur Analyse erhalten.
 * Der Datenstand bekommt dabei eine neue Kennung (epoch): Alle Geräte senden beim nächsten Abgleich
 * ihren kompletten Stand, sodass nichts verloren geht, was nur noch auf einem Gerät lag.
 */
function loadStore() {
  if (!existsSync(STORE_FILE) && !existsSync(PREVIOUS_FILE)) return emptyStore();
  let problem = "fehlt";
  if (existsSync(STORE_FILE)) {
    try {
      return readStoreFile(STORE_FILE);
    } catch (error) {
      problem = `ist beschädigt (${error instanceof Error ? error.message : error})`;
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const damaged = join(DATA_DIR, `lager-beschaedigt-${stamp}.json`);
      try {
        renameSync(STORE_FILE, damaged);
        log(`ACHTUNG: lager.json ${problem}. Beschädigte Datei aufbewahrt als ${damaged}.`);
      } catch {
        log(`ACHTUNG: lager.json ${problem}.`);
      }
    }
  }
  const candidates = [];
  if (existsSync(PREVIOUS_FILE)) candidates.push({ file: PREVIOUS_FILE, read: readStoreFile });
  if (existsSync(BACKUP_DIR))
    for (const f of readdirSync(BACKUP_DIR)
      .filter((f) => /^lager-\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort()
      .reverse())
      candidates.push({ file: join(BACKUP_DIR, f), read: (file) => datasetToStore(JSON.parse(readFileSync(file, "utf8"))) });
  for (const candidate of candidates) {
    try {
      const store = candidate.read(candidate.file);
      store.epoch = newEpoch();
      writeFileSync(STORE_FILE, JSON.stringify(store));
      log(`Selbstheilung: Lagerstand aus ${candidate.file} wiederhergestellt. Die Geräte gleichen beim nächsten Abgleich alles Fehlende wieder an.`);
      return store;
    } catch (error) {
      log(`Wiederherstellung aus ${candidate.file} nicht möglich: ${error instanceof Error ? error.message : error}`);
    }
  }
  throw new Error(`lager.json ${problem} und es gibt keine lesbare Sicherung. Bitte die Dateien in ${DATA_DIR} prüfen.`);
}

/** Tagessicherung nach lokalem Datum (nicht UTC), damit Abgleiche kurz nach Mitternacht richtig zugeordnet werden. */
function dailyBackupFile(now = new Date()) {
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return join(BACKUP_DIR, `lager-${day}.json`);
}

/** Atomar speichern (erst Zwischendatei, dann umbenennen) und täglich eine Sicherung anlegen. */
function saveStore(store, keepBackups) {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(store));
  // Den bisherigen Stand als „vorher“ aufheben – Rückfallebene für die Selbstheilung.
  if (existsSync(STORE_FILE)) renameSync(STORE_FILE, PREVIOUS_FILE);
  renameSync(tmp, STORE_FILE);
  mkdirSync(BACKUP_DIR, { recursive: true });
  const daily = dailyBackupFile();
  writeFileSync(`${daily}.tmp`, JSON.stringify(storeToDataset(store), null, 1));
  renameSync(`${daily}.tmp`, daily);
  const backups = readdirSync(BACKUP_DIR)
    .filter((f) => /^lager-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  for (const old of backups.slice(0, Math.max(0, backups.length - keepBackups))) rmSync(join(BACKUP_DIR, old));
}

// ---------- HTTP-Helfer ----------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function send(res, status, body, headers = {}) {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(data);
}

const compress = promisify(gzip);

/** Große JSON-Antworten im WLAN gepackt senden: Der komplette Lagerstand schrumpft damit auf etwa ein Zehntel. */
async function sendState(req, res, body, headers, local) {
  const text = JSON.stringify(body);
  if (local || text.length < 2048 || !/\bgzip\b/.test(String(req.headers["accept-encoding"] || "")))
    return send(res, 200, text, { ...headers, "Content-Type": MIME[".json"] });
  return send(res, 200, await compress(text, { level: 1 }), { ...headers, "Content-Type": MIME[".json"], "Content-Encoding": "gzip" });
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("Anfrage zu groß"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function keyMatches(expected, given) {
  const a = Buffer.from(String(expected || "").replace(/[^A-Z0-9]/gi, "").toUpperCase());
  const b = Buffer.from(String(given || "").replace(/[^A-Z0-9]/gi, "").toUpperCase());
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function serveStatic(req, res) {
  const url = new URL(req.url, "http://x");
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, "Ungültige Adresse");
  }
  if (path.includes("\0")) return send(res, 400, "Ungültige Adresse");
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(APP_DIR, path));
  // Nur Dateien innerhalb von app/ ausliefern (auch nicht aus Geschwister-Ordnern wie „app-…“).
  if (file !== APP_DIR && !file.startsWith(APP_DIR + sep)) return send(res, 403, "Verboten");
  let target = file;
  if (!existsSync(target) || !statSync(target).isFile()) {
    // Unbekannte Seiten an die App geben (Single-Page-App), echte Dateien mit Endung nicht.
    if (extname(path)) return send(res, 404, "Nicht gefunden");
    target = join(APP_DIR, "index.html");
  }
  if (!existsSync(target)) return send(res, 503, "Die App-Dateien fehlen. Bitte das Paket mb-logistics-heimserver neu installieren.");
  const ext = extname(target);
  // Nur assets/ trägt eine Prüfsumme im Dateinamen. Alles andere (z. B. das Handbuch) ändert sich unter gleichem Namen.
  const hashed = target.startsWith(join(APP_DIR, "assets") + sep);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(readFileSync(target));
}

// ---------- API ----------

function createApi(config, origins) {
  let store = loadStore();
  let lastSaved = 0;
  const limiter = createRateLimiter();
  return async function api(req, res, { local }) {
    const url = new URL(req.url, "http://x");
    const origin = req.headers.origin;
    // Nur die eigene App (Heimnetz-Adresse, Desktop-App oder eigenständige Web-App) darf die Schnittstelle aus einem Browser aufrufen.
    // Auf dem PC selbst (Loopback) sind zusätzlich App-eigene Schemata erlaubt (z. B. tauri://) – Webseiten
    // haben immer http(s) als Herkunft und bleiben damit ausgeschlossen.
    const appScheme = local && origin && !/^https?:/i.test(origin) && origin !== "null";
    if (origin && !origins.has(origin) && !appScheme) {
      log(`Anfrage von fremder Herkunft abgewiesen: ${String(origin).slice(0, 100)}`);
      return send(res, 403, { ok: false, error: "Herkunft nicht erlaubt." });
    }
    // Die Desktop-App ruft immer von einer eigenen Herkunft aus auf (auch von anderen PCs im Heimnetz über HTTPS).
    const corsHeaders =
      origin
        ? {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers": "Content-Type, X-Sync-Key",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Max-Age": "600",
            Vary: "Origin",
          }
        : {};
    if (req.method === "OPTIONS") return send(res, 204, "", corsHeaders);
    const client = normalizeIp(req.socket.remoteAddress || "");
    if (limiter.isBlocked(client))
      return send(
        res,
        429,
        { ok: false, error: `Zu viele falsche Sync-Schlüssel. Bitte in ${Math.ceil(limiter.retryAfterSeconds(client) / 60)} Minuten erneut versuchen.` },
        { ...corsHeaders, "Retry-After": String(limiter.retryAfterSeconds(client)) },
      );
    if (!keyMatches(config.syncKey, req.headers["x-sync-key"])) {
      const nowBlocked = limiter.fail(client);
      if (nowBlocked) log(`Gegenstelle ${client} nach zu vielen falschen Sync-Schlüsseln für 15 Minuten gesperrt.`);
      await new Promise((r) => setTimeout(r, 400)); // Raten zusätzlich verlangsamen
      return send(res, 401, { ok: false, error: "Falscher Sync-Schlüssel." }, corsHeaders);
    }
    limiter.success(client);

    if (url.pathname === "/api/status" && req.method === "GET") {
      const counts = Object.fromEntries(SYNC_TABLES.map((t) => [t, Object.keys(store.tables[t]).length]));
      return send(res, 200, { ok: true, serverVersion: SERVER_VERSION, inventoryId: store.inventoryId, counts, updatedAt: store.updatedAt }, corsHeaders);
    }

    if (url.pathname === "/api/sicherung" && req.method === "GET") {
      const name = `lager-heimserver-${new Date().toISOString().slice(0, 10)}.json`;
      return send(res, 200, JSON.stringify(storeToDataset(store), null, 2), {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
      });
    }

    if (url.pathname === "/api/sync" && req.method === "POST") {
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return send(res, 400, { ok: false, error: "Ungültige Anfrage." }, corsHeaders);
      }
      const { deviceId, deviceName, inventoryId, localHasData, replaceLocal, changes, epoch } = body || {};
      if (typeof deviceId !== "string" || !Array.isArray(changes))
        return send(res, 400, { ok: false, error: "Ungültige Anfrage." }, corsHeaders);
      const serverHasData = SYNC_TABLES.some((t) => Object.keys(store.tables[t]).length);
      // Anderes Lager auf dem Gerät: nicht vermischen, außer das Gerät ersetzt seine Daten bewusst.
      if (serverHasData && store.inventoryId && inventoryId && inventoryId !== store.inventoryId && localHasData && !replaceLocal)
        return send(res, 409, { ok: false, conflict: "inventory", error: "Auf diesem Gerät ist ein anderes Lager gespeichert als auf dem Heimserver.", serverInventoryId: store.inventoryId }, corsHeaders);
      // Der Server ist auf eine Sicherung zurückgefallen: Das Gerät soll seinen kompletten Stand senden.
      if (typeof epoch === "string" && epoch && epoch !== store.epoch && !replaceLocal && localHasData)
        return send(res, 409, { ok: false, conflict: "epoch", epoch: store.epoch, error: "Der Heimserver wurde aus einer Sicherung wiederhergestellt." }, corsHeaders);
      const next = structuredClone(store);
      if (!next.inventoryId) next.inventoryId = inventoryId || `heimserver-${Date.now()}`;
      const { applied, rejected } = replaceLocal ? { applied: 0, rejected: [] } : mergeChanges(next, changes);
      const now = new Date().toISOString();
      next.devices[deviceId] = { name: String(deviceName || "Unbekanntes Gerät").slice(0, 80), lastSync: now };
      const changed = applied > 0 || !store.inventoryId;
      if (changed) next.updatedAt = now;
      try {
        // Ohne neue Daten genügt es, den Zeitpunkt des Abgleichs ab und zu zu speichern (schont die Festplatte).
        if (changed || !store.devices[deviceId] || Date.now() - lastSaved >= IDLE_SAVE_MS || !existsSync(dailyBackupFile())) {
          saveStore(next, config.keepBackups);
          lastSaved = Date.now();
        }
      } catch (error) {
        log("Speichern fehlgeschlagen:", error);
        return send(res, 500, { ok: false, error: "Der Heimserver konnte die Daten nicht speichern." }, corsHeaders);
      }
      store = next;
      log(`Abgleich mit „${next.devices[deviceId].name}“: ${applied} übernommen, ${rejected.length} abgelehnt, ${changes.length} gesendet.`);
      return await sendState(req, res, { ok: true, inventoryId: store.inventoryId, epoch: store.epoch, serverTime: now, applied, rejected, state: storeState(store) }, corsHeaders, local);
    }
    return send(res, 404, { ok: false, error: "Unbekannte Adresse." }, corsHeaders);
  };
}

// ---------- Einrichtungsseite (unverschlüsselt, nur Anleitung + Zertifikat) ----------

function setupPage(config, fingerprint) {
  const appUrl = `https://${config.hostname}:${config.httpsPort}/`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MB Logistics – Einrichtung</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;background:#101a14;color:#e6efe8;margin:0;padding:20px;line-height:1.5}
main{max-width:620px;margin:0 auto}h1{font-size:22px}h2{font-size:17px;margin-top:28px;color:#9fd3ae}
a.btn{display:block;text-align:center;background:#2f855a;color:#fff;text-decoration:none;padding:14px;border-radius:12px;font-weight:700;margin:12px 0}
li{margin:6px 0}code{background:#1f3327;padding:2px 6px;border-radius:6px}.box{background:#18271f;border:1px solid #2c4a37;border-radius:14px;padding:14px 16px}</style></head>
<body><main><h1>MB Logistics – iPhone / iPad einrichten</h1>
<div class="box"><b>Einmalig pro Gerät.</b> Danach läuft die App offline; der PC wird nur noch zum Synchronisieren gebraucht.</div>
<h2>1. Sicherheitszertifikat laden</h2>
<a class="btn" href="/mb-logistics-zertifikat.crt">Zertifikat herunterladen</a>
<ol><li>Bei „Diese Website versucht, ein Konfigurationsprofil zu laden“ auf <b>Erlauben</b> tippen, dann <b>Schließen</b>.</li>
<li>Zum Home-Bildschirm wechseln und die <b>Einstellungen-App</b> öffnen (graues Zahnrad).</li>
<li>Ganz oben, direkt unter deinem Namen, auf <b>„Profil geladen“</b> tippen.<br><small>Fehlt der Eintrag: <b>Allgemein → VPN und Geräteverwaltung</b> → „MB Logistics Heimnetz“.</small></li>
<li>Oben rechts <b>Installieren</b> → Gerätecode eingeben → bei der Warnung noch zweimal <b>Installieren</b> → <b>Fertig</b>.</li>
<li><b>Einstellungen → Allgemein → Info</b> → ganz unten <b>Zertifikatsvertrauenseinstellungen</b> → Schalter bei <b>„MB Logistics Heimnetz“</b> einschalten → <b>Fortfahren</b>.</li></ol>
<div class="box"><small>Das Profil verschwindet nach etwa 8 Minuten, wenn es nicht installiert wird – dann einfach erneut herunterladen.
Das Zertifikat gilt nur für deinen PC und dein Heimnetz und kann für keine anderen Webseiten verwendet werden.
<b>Ersetzt du ein älteres Zertifikat:</b> unter <b>Allgemein → VPN und Geräteverwaltung</b> das alte Profil „MB Logistics Heimnetz“ zuerst entfernen.</small></div>
<h2>2. App öffnen und zum Home-Bildschirm hinzufügen</h2>
<a class="btn" href="${appUrl}">MB Logistics öffnen</a>
<ol><li>In Safari auf <b>Teilen → Zum Home-Bildschirm</b>, „Als Web-App öffnen“ eingeschaltet lassen → <b>Hinzufügen</b>.</li>
<li>App vom Home-Bildschirm starten → <b>Synchronisieren</b> → Sync-Schlüssel eingeben → <b>Jetzt synchronisieren</b>.</li></ol>
<p>Adresse der App: <code>${appUrl}</code></p>
<div class="box"><b>Du nutzt schon die eigenständige App ohne PC?</b> Dann genügt Schritt 1. Trage danach in der App unter
<b>Sicherung → Mit Heimserver verbinden</b> die Adresse <code>https://${config.hostname}:${config.httpsPort}</code> und den Sync-Schlüssel ein.</div>
<h2>Prüfen (optional)</h2>
<p>Fingerabdruck des echten Zertifikats (SHA-256) – er muss mit der Anzeige im Terminal des PCs (<code>mb-logistics-heimserver --info</code>)
und in den Profildetails auf dem iPhone (Profil → Mehr Details → SHA-256) übereinstimmen:</p>
<p><code style="word-break:break-all">${fingerprint}</code></p></main></body></html>`;
}

// ---------- Serverzertifikat rechtzeitig erneuern ----------

/**
 * Das Serverzertifikat gilt 825 Tage (mehr akzeptiert Apple nicht). Kurz vor Ablauf stellt einrichten.sh mit der
 * vorhandenen Zertifizierungsstelle ein neues aus. iPhone, iPad und weitere PCs müssen nicht neu eingerichtet werden.
 */
function renewCertificate(httpsServer, keyFile, certFile) {
  let current;
  try {
    current = new X509Certificate(readFileSync(certFile));
  } catch (error) {
    return log("Serverzertifikat nicht lesbar:", error);
  }
  if (!needsRenewal(current.validTo)) return;
  log(`Serverzertifikat gilt nur noch bis ${new Date(current.validTo).toLocaleDateString("de-DE")} und wird erneuert.`);
  const args = [join(HERE, "einrichten.sh"), "--nur-zertifikat", `--ordner=${dirname(DATA_DIR)}`];
  execFile("bash", args, { timeout: 60_000 }, (error, stdout, stderr) => {
    if (error) return log("Erneuern fehlgeschlagen, das bisherige Zertifikat bleibt aktiv:", stderr || stdout || error.message);
    try {
      httpsServer.setSecureContext({ key: readFileSync(keyFile), cert: readFileSync(certFile) });
      log("Serverzertifikat erneuert. An den Geräten ist nichts zu tun.");
    } catch (problem) {
      log("Neues Serverzertifikat nicht verwendbar:", problem);
    }
  });
}

// ---------- Start ----------

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal)
    .map((n) => n.address);
}

function main() {
  const config = loadConfig();
  const keyFile = join(CERT_DIR, "server.key");
  const certFile = join(CERT_DIR, "server.crt");
  const caFile = join(CERT_DIR, "mb-logistics-ca.crt");
  for (const f of [keyFile, certFile, caFile])
    if (!existsSync(f)) {
      console.error(`Zertifikat fehlt: ${f}. Bitte mb-logistics-heimserver ausführen.`);
      process.exit(1);
    }
  const networksFile = join(CERT_DIR, "erlaubte-netze.txt");
  const networks = existsSync(networksFile) ? parseNetworks(readFileSync(networksFile, "utf8")) : [];
  const origins = allowedOrigins(config, lanAddresses());
  const fingerprint = new X509Certificate(readFileSync(caFile)).fingerprint256.replace(/:/g, " ");
  const api = createApi(config, origins);
  const rejectedClients = new Set();
  // Verbindungen von außerhalb des Heimnetzes (z. B. fremdes WLAN) sofort trennen.
  const guard = (socket) => {
    if (isAllowedClient(socket.remoteAddress, networks)) return;
    const who = normalizeIp(socket.remoteAddress);
    if (!rejectedClients.has(who)) {
      rejectedClients.add(who);
      log(`Verbindung von außerhalb des Heimnetzes abgewiesen: ${who}`);
    }
    socket.destroy();
  };
  const handle = (opts) => async (req, res) => {
    try {
      const path = new URL(req.url, "http://x").pathname;
      if (path.startsWith("/api/")) {
        if (!opts.api) return send(res, 403, { ok: false, error: "Bitte die HTTPS-Adresse verwenden." });
        return await api(req, res, { local: opts.local });
      }
      if (opts.setupOnly) {
        if (path === "/mb-logistics-zertifikat.crt")
          return send(res, 200, readFileSync(caFile), {
            "Content-Type": "application/x-x509-ca-cert",
            "Content-Disposition": 'attachment; filename="mb-logistics-zertifikat.crt"',
          });
        return send(res, 200, setupPage(config, fingerprint), { "Content-Type": "text/html; charset=utf-8" });
      }
      return serveStatic(req, res);
    } catch (error) {
      log("Fehler:", error);
      if (!res.headersSent) send(res, 500, { ok: false, error: "Interner Fehler im Heimserver." });
    }
  };

  const httpsServer = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, handle({ api: true, local: false }));
  httpsServer.on("connection", guard);
  httpsServer.listen(config.httpsPort, "0.0.0.0");

  const checkCertificate = () => renewCertificate(httpsServer, keyFile, certFile);
  setTimeout(checkCertificate, Number(process.env.MB_ZERTIFIKAT_PRUEFUNG_MS) || 60_000).unref(); // erst, wenn das Netz da ist
  setInterval(checkCertificate, 24 * 60 * 60_000).unref();

  // Unverschlüsselt: im Heimnetz nur Einrichtungsseite; für die Desktop-App auf demselben PC zusätzlich die API.
  const httpServer = createHttpServer((req, res) => {
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress || "");
    const path = new URL(req.url, "http://x").pathname;
    if (local && path.startsWith("/api/")) return handle({ api: true, local: true })(req, res);
    return handle({ setupOnly: true })(req, res);
  });
  httpServer.on("connection", guard);
  httpServer.listen(config.httpPort, "0.0.0.0");

  log(`MB Logistics Heimserver ${SERVER_VERSION} läuft.`);
  log(`App:         https://${config.hostname}:${config.httpsPort}/`);
  log(`Einrichtung: http://${config.hostname}:${config.httpPort}/  (oder http://${lanAddresses()[0] || "IP-des-PCs"}:${config.httpPort}/)`);
  log(`Desktop-App: http://127.0.0.1:${config.httpPort}`);
  log(`Erlaubte Netze: ${networks.length ? networks.map((n) => n.text).join(", ") : "alle (keine Netzliste – mb-logistics-heimserver --neue-zertifizierungsstelle ausführen)"}`);
  log(`Zertifikat-Fingerabdruck (SHA-256): ${fingerprint}`);
  const shutdown = () => {
    log("Heimserver wird beendet.");
    httpsServer.close();
    httpServer.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
