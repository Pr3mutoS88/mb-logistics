// Baut die Produktseite: kopiert docs/ und setzt Version, Dateigrößen und Fingerabdruck ein.
//   node scripts/seite-bauen.mjs docs DOWNLOADS-ORDNER ZIEL FINGERABDRUCK
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const [quelle, downloads, ziel, fingerabdruck] = process.argv.slice(2);
if (!/^[0-9A-F]{40}$/.test(fingerabdruck ?? "")) throw new Error("Fingerabdruck fehlt");
cpSync(quelle, ziel, { recursive: true });

const version = readFileSync(join(downloads, "VERSION"), "utf8").trim();
const groesse = (datei) => {
  const b = statSync(join(downloads, datei)).size;
  return b < 1e6 ? `${Math.round(b / 1e3)} KB` : `${(b / 1e6).toFixed(1).replace(".", ",")} MB`;
};
// Update-Adresse der Tablet-App (android/res/values/strings.xml): …/android/version.json und die APK
let tablet = "1.0.1"; // letzte Version ohne Versionsdatei
if (existsSync(join(downloads, "MB-Lager-Tablet.json"))) {
  tablet = JSON.parse(readFileSync(join(downloads, "MB-Lager-Tablet.json"), "utf8")).versionName;
  mkdirSync(join(ziel, "android"), { recursive: true });
  cpSync(join(downloads, "MB-Lager-Tablet.apk"), join(ziel, "android/MB-Lager-Tablet.apk"));
  cpSync(join(downloads, "MB-Lager-Tablet.json"), join(ziel, "android/version.json"));
}
// Eigenständige Web-App für iPhone und iPad, gebaut zusammen mit den Paketen derselben Version
const web = join(downloads, "MB-Logistics-Web.tar.gz");
if (existsSync(web)) {
  mkdirSync(join(ziel, "app"), { recursive: true });
  execFileSync("tar", ["-xzf", web, "-C", join(ziel, "app"), "--no-same-owner"]);
}
const seite = join(ziel, "index.html");
const html = readFileSync(seite, "utf8")
  .replace(/(<span data-version>)[^<]*/g, (_, a) => a + version)
  .replace(/(<span data-tablet-version>)[^<]*/g, (_, a) => a + tablet)
  .replace(/(<span data-groesse="([^"]+)">)[^<]*/g, (_, a, datei) => a + groesse(datei))
  .replace(/(<code data-fingerabdruck>)[^<]*/g, (_, a) => a + fingerabdruck.match(/.{4}/g).join(" "));
writeFileSync(seite, html);
console.log(`✔ Produktseite ${version} in ${ziel}, Tablet-App ${tablet}`);
