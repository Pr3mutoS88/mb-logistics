// Setzt die Version in allen Dateien:  npm run version-setzen 2.9.1
// Danach CHANGELOG.md und das Handbuch ergänzen und „npm run handbuch“ ausführen.
import { readFileSync, writeFileSync } from "node:fs";

const neu = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(neu ?? "")) {
  console.error("Aufruf: npm run version-setzen 2.9.1");
  process.exit(1);
}
const alt = JSON.parse(readFileSync("package.json", "utf8")).version;
const setzen = (datei, muster, anzahl) => {
  let n = 0;
  const text = readFileSync(datei, "utf8").replace(muster, (m) => (n++ < anzahl ? m.replace(alt, neu) : m));
  if (n < anzahl) throw new Error(`${datei}: Version ${alt} nicht gefunden`);
  writeFileSync(datei, text);
};
const v = alt.replaceAll(".", "\\.");
setzen("package-lock.json", new RegExp(`"version": "${v}"`, "g"), 2);
setzen("src-tauri/tauri.conf.json", new RegExp(`"version": "${v}"`), 1);
setzen("src-tauri/Cargo.toml", new RegExp(`^version = "${v}"`, "m"), 1);
setzen("src-tauri/Cargo.lock", new RegExp(`name = "app"\nversion = "${v}"`), 1);
setzen("package.json", new RegExp(`"version": "${v}"`), 1);
console.log(`Version ${alt} → ${neu}. Jetzt CHANGELOG.md und Handbuch ergänzen, dann: npm run handbuch`);
