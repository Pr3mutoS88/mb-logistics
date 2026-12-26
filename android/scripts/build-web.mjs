// Baut die Oberfläche nach dist/www (ein einziges Skript, keine Module – läuft auch unter file://)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const out = new URL('../dist/www/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(new URL('../web/public/', import.meta.url).pathname, out, { recursive: true });
await build({
  entryPoints: [new URL('../web/src/app.jsx', import.meta.url).pathname],
  bundle: true,
  format: 'iife',
  minify: process.argv.includes('--dev') ? false : true,
  sourcemap: false,
  target: ['chrome80'],
  loader: { '.txt': 'text' },
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  outfile: `${out}app.js`,
  logLevel: 'warning',
  legalComments: 'none',
});
console.log(`Oberfläche gebaut: dist/www (Version ${pkg.version})`);
