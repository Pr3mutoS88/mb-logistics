// Gemeinsames der Browser-Tests: Playwright finden, Test-Heimserver mit Wegwerf-Daten starten.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = join(ROOT, "dist");
export const PW_VERSION = "1.49.1";
// Eigene Ports je Testprogramm, damit beide gleichzeitig laufen können
const APP = process.argv[1]?.endsWith("app.mjs");
export const HTTP_PORT = APP ? 18081 : 18080, HTTPS_PORT = APP ? 18444 : 18443;

// ---------- Playwright finden (lokal, global oder über npx) ----------
export async function loadPlaywright() {
  const candidates = ["playwright"];
  try {
    candidates.push(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "playwright/index.mjs"));
  } catch {}
  for (const entry of (process.env.PATH || "").split(":"))
    if (entry.endsWith("/node_modules/.bin")) candidates.push(join(entry, "../playwright/index.mjs"));
  for (const c of candidates) {
    try {
      return await import(c.startsWith("/") ? pathToFileURL(c).href : c);
    } catch {}
  }
  if (process.env.MB_E2E_NPX) throw new Error("Playwright konnte nicht geladen werden.");
  console.log(`Playwright ${PW_VERSION} wird einmalig über npx geladen …`);
  const r = spawnSync("npx", ["--yes", `--package=playwright@${PW_VERSION}`, "--", "node", process.argv[1]], {
    stdio: "inherit",
    env: { ...process.env, MB_E2E_NPX: "1" },
  });
  process.exit(r.status ?? 1);
}

export function startHeimserver(dataDir) {
  const certs = join(dataDir, "zertifikate");
  mkdirSync(certs, { recursive: true });
  // Wegwerf-Zertifikat nur für den Test
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", join(certs, "server.key"), "-out", join(certs, "server.crt")], { stdio: "ignore" });
  writeFileSync(join(certs, "mb-logistics-ca.crt"), readFileSync(join(certs, "server.crt")));
  writeFileSync(join(dataDir, "einstellungen.json"), JSON.stringify({ syncKey: "TEST-SCHL", hostname: "localhost", httpPort: HTTP_PORT, httpsPort: HTTPS_PORT }));
  const proc = spawn(process.execPath, [join(ROOT, "heimserver/heimserver.mjs")], {
    env: { ...process.env, MB_DATEN: dataDir, MB_APP: DIST },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  return new Promise((ok, fail) => {
    const t = setInterval(() => {
      if (log.includes("läuft")) { clearInterval(t); ok({ proc, log: () => log }); }
    }, 100);
    proc.once("exit", () => { clearInterval(t); fail(new Error(`Heimserver beendet:\n${log}`)); });
  });
}
