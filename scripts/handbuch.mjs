#!/usr/bin/env node
/**
 * Erzeugt das Benutzerhandbuch als PDF: public/handbuch/MB-Logistics-Handbuch.pdf
 *
 *   npm run handbuch
 *
 * Quelle ist public/handbuch/index.html (dieselbe Seite, die in der App unter „Handbuch“ erscheint).
 * Ablauf: 1. PDF erzeugen, 2. Seitenzahlen der Kapitel mit pdftotext ermitteln und ins Inhaltsverzeichnis
 * schreiben, 3. endgültiges PDF erzeugen und prüfen. Kopf- und Fußzeile stehen im Druck-Stil der Seite
 * (@page in index.html, auch die Versionsnummer dort pflegen); die Titelseite bleibt ohne beides.
 *
 * Voraussetzungen: Playwright mit Chromium (npm i -D playwright && npx playwright install chromium)
 * und pdftotext (Paket poppler-utils).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const htmlFile = join(root, "public/handbuch/index.html");
const pdfFile = join(root, "public/handbuch/MB-Logistics-Handbuch.pdf");
const versionFile = join(root, "public/handbuch/pdf-version.txt");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

const html = readFileSync(htmlFile, "utf8");
const docVersion = html.match(/data-version="([^"]+)"/)?.[1];
const headerVersion = html.match(/@top-right \{ content: "Version ([^"]+)"/)?.[1];
if (docVersion !== version || headerVersion !== version) {
  console.error(`✖ Handbuch hat Version ${docVersion} (Kopfzeile ${headerVersion}), package.json ${version}. Bitte zuerst das Handbuch fortführen (index.html).`);
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  // auch eine global installierte Fassung nutzen (require beachtet NODE_PATH)
  try {
    ({ chromium } = createRequire(import.meta.url)("playwright"));
  } catch {
    /* unten melden */
  }
}
if (!chromium) {
  console.error("✖ Playwright fehlt: npm i -D playwright && npx playwright install chromium");
  process.exit(1);
}


const work = mkdtempSync(join(tmpdir(), "mb-handbuch-"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
  await page.emulateMedia({ media: "print" });
  // Titelseite ohne Rand – dort erscheinen weder Kopf- noch Fußzeile
  await page.evaluate((v) => (document.title = `MB Logistics – Benutzerhandbuch ${v}`), version);

  const render = async (file) =>
    page.pdf({ path: file, format: "A4", printBackground: true, preferCSSPageSize: true });

  const ids = await page.$$eval(".toc-page", (els) => els.map((e) => e.dataset.for));
  const headings = await page.$$eval(ids.map((id) => `[id="${id}"]`).join(","), (els) =>
    Object.fromEntries(els.map((e) => [e.id, e.textContent.replace(/\s+/g, " ").trim()])),
  );

  const pagesOf = (file) => {
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    const pages = text.split("\f");
    const tocPage = pages.findIndex((p) => p.includes("Inhaltsverzeichnis"));
    const result = {};
    for (const id of ids) {
      const h = headings[id];
      const n = pages.findIndex((p, i) => i > tocPage && p.split("\n").some((l) => l.trim() === h));
      if (n < 0) throw new Error(`Überschrift „${h}“ nicht im PDF gefunden`);
      result[id] = n + 1;
    }
    return { result, total: pages.filter((p) => p.trim()).length };
  };

  const fill = (map) =>
    page.evaluate((m) => document.querySelectorAll(".toc-page").forEach((e) => (e.textContent = String(m[e.dataset.for]))), map);

  // Durchgang 1: Seiten ermitteln (Platzhalter mit zwei Ziffern, damit sich der Umbruch nicht verschiebt)
  await fill(Object.fromEntries(ids.map((id) => [id, "88"])));
  const first = join(work, "1.pdf");
  await render(first);
  const pass1 = pagesOf(first).result;
  // Durchgang 2: echte Seitenzahlen, dann prüfen
  await fill(pass1);
  await render(pdfFile);
  const check = pagesOf(pdfFile);
  const wrong = ids.filter((id) => check.result[id] !== pass1[id]);
  if (wrong.length) throw new Error(`Seitenzahlen verschoben: ${wrong.join(", ")}`);
  writeFileSync(versionFile, `${version}\n`);
  console.log(`✔ ${pdfFile}\n  Version ${version}, ${check.total} Seiten`);
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
