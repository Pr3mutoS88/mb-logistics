// Erzeugt die App-Symbole (PNG) aus den SVG-Vorlagen. Nur nötig, wenn sich das Logo ändert.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const logo = readFileSync(`${root}web/public/logo.svg`, 'utf8');
const fg = readFileSync(`${root}design/icon-foreground.svg`, 'utf8');
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await browser.newPage();
async function render(svg, px, out) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${px}" height="${px}" `)}</body></html>`);
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
}
for (const [d, f] of Object.entries(dens)) {
  const dir = `${root}android/res/mipmap-${d}`;
  mkdirSync(dir, { recursive: true });
  await render(logo, Math.round(48 * f), `${dir}/ic_launcher.png`);
  await render(fg, Math.round(108 * f), `${dir}/ic_launcher_foreground.png`);
}
await browser.close();
console.log('Symbole erzeugt.');
