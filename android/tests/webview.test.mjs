// Auf Geräten ohne aktualisierte WebView (ab Chrome 80) fehlen neuere Funktionen. esbuild ersetzt nur Schreibweisen, keine Funktionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('Keine Funktionen, die ältere WebViews nicht kennen', () => {
  const ordner = new URL('../web/src/', import.meta.url);
  const dateien = [...readdirSync(ordner).filter((n) => /\.jsx?$/.test(n)).map((n) => new URL(n, ordner)), new URL('../../heimserver/syncCore.mjs', import.meta.url)];
  for (const datei of dateien) {
    const treffer = readFileSync(datei, 'utf8').match(/\.replaceAll\(|\.at\(|\.findLast\(|structuredClone\(|Object\.hasOwn\(|randomUUID\(|\.toSorted\(|Promise\.any\(/);
    assert.equal(treffer && treffer[0], null, String(datei));
  }
  assert.doesNotMatch(readFileSync(new URL('../web/public/styles.css', import.meta.url), 'utf8'), /[{;]\s*inset:|:has\(|:is\(|dvh/);
});
