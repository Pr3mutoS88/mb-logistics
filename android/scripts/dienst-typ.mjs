// Android ab 14 verlangt am Dienst das Attribut foregroundServiceType. Die Bauwerkzeuge aus Ubuntu kennen nur Attribute bis
// Android 6. Deshalb steht im Manifest maxRecents als Platzhalter, und hier wird in der übersetzten Fassung dessen Kennung getauscht.
//   node scripts/dienst-typ.mjs <übersetztes AndroidManifest.xml>
import { readFileSync, writeFileSync } from 'node:fs';

const MAX_RECENTS = 0x01010446;
const FOREGROUND_SERVICE_TYPE = 0x01010599;
const RESOURCE_MAP = 0x0180;

const datei = process.argv[2];
const b = readFileSync(datei);
let getauscht = 0;
for (let pos = b.readUInt16LE(2); pos < b.length; pos += b.readUInt32LE(pos + 4)) {
  if (b.readUInt16LE(pos) !== RESOURCE_MAP) continue;
  for (let i = pos + b.readUInt16LE(pos + 2); i < pos + b.readUInt32LE(pos + 4); i += 4) {
    if (b.readUInt32LE(i) === MAX_RECENTS) { b.writeUInt32LE(FOREGROUND_SERVICE_TYPE, i); getauscht++; }
  }
}
if (getauscht !== 1) throw new Error(`Platzhalter für foregroundServiceType ${getauscht}-mal gefunden, erwartet: 1`);
writeFileSync(datei, b);
