// Erzeugt die App-Symbole (PNG) aus dem Logo der PC-App. Nur nötig, wenn sich das Logo ändert.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const png = (path) => `data:image/png;base64,${readFileSync(`${root}../${path}`).toString('base64')}`;
const icon = png('src-tauri/icons/icon.png'); // fertiges Symbol der PC-App, für Android 7
const logo = png('design/mb-logistics-dark.png');
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const page = await browser.newPage();
async function render(src, width, px, out) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<html><body style="margin:0;height:100vh;display:grid;place-items:center;background:transparent"><img src="${src}" style="width:${width}px"></body></html>`);
  await page.locator('img').evaluate((img) => img.decode());
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
}
for (const [d, f] of Object.entries(dens)) {
  const dir = `${root}android/res/mipmap-${d}`;
  mkdirSync(dir, { recursive: true });
  await render(icon, 48 * f, Math.round(48 * f), `${dir}/ic_launcher.png`);
  // Android schneidet runde Symbole zu, sicher sichtbar ist nur ein Kreis mit 66 von 108 dp
  await render(logo, 61 * f, Math.round(108 * f), `${dir}/ic_launcher_foreground.png`);
}
await browser.close();
console.log('Symbole erzeugt.');
