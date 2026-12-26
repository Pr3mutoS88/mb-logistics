// Baut die Produktseite: kopiert docs/ und setzt Version, Dateigrößen und Fingerabdruck ein.
//   node scripts/seite-bauen.mjs docs DOWNLOADS-ORDNER ZIEL FINGERABDRUCK
import { cpSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [quelle, downloads, ziel, fingerabdruck] = process.argv.slice(2);
if (!/^[0-9A-F]{40}$/.test(fingerabdruck ?? "")) throw new Error("Fingerabdruck fehlt");
cpSync(quelle, ziel, { recursive: true });

const version = readFileSync(join(downloads, "VERSION"), "utf8").trim();
const groesse = (datei) => {
  const b = statSync(join(downloads, datei)).size;
  return b < 1e6 ? `${Math.round(b / 1e3)} KB` : `${(b / 1e6).toFixed(1).replace(".", ",")} MB`;
};
const seite = join(ziel, "index.html");
const html = readFileSync(seite, "utf8")
  .replace(/(<span data-version>)[^<]*/g, (_, a) => a + version)
  .replace(/(<span data-groesse="([^"]+)">)[^<]*/g, (_, a, datei) => a + groesse(datei))
  .replace(/(<code data-fingerabdruck>)[^<]*/g, (_, a) => a + fingerabdruck.match(/.{4}/g).join(" "));
writeFileSync(seite, html);
console.log(`✔ Produktseite ${version} in ${ziel}`);
