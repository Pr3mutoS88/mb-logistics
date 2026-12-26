// Versionsdatei für die Update-Suche der App:  node scripts/version-json.mjs APK > version.json
// Die Neuigkeiten stammen aus dem Abschnitt der aktuellen Version in CHANGELOG.md.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const versionName = process.env.TEST_VERSION || JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const [a, b, c] = versionName.split('.').map(Number);
const apk = readFileSync(process.argv[2]);
const abschnitt = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split(/^## /m).find((s) => s.startsWith(`${versionName} `)) || '';
const notes = abschnitt.split('\n').filter((z) => z.startsWith('- ')).map((z) => z.slice(2).replace(/\*\*/g, ''));
if (!notes.length && !process.env.TEST_VERSION) throw new Error(`CHANGELOG.md: Abschnitt „## ${versionName} (Datum)“ fehlt`);
console.log(JSON.stringify({
  versionCode: a * 10000 + b * 100 + c, versionName, size: apk.length,
  sha256: createHash('sha256').update(apk).digest('hex'), notes,
}, null, 1));
