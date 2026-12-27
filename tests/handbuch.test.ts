import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// Das Handbuch muss mit jeder Version fortgeführt werden (siehe Kommentar oben in public/handbuch/index.html).
const version: string = JSON.parse(readFileSync("package.json", "utf8")).version;
const html = readFileSync("public/handbuch/index.html", "utf8");

test("Handbuch passt zur App-Version", () => {
  assert.equal(html.match(/data-version="([^"]+)"/)?.[1], version, "data-version in index.html");
  assert.match(html, new RegExp(`App-Version</td><td><b>${version.replace(/\./g, "\\.")}</b>`), "Titelseite");
  assert.match(html, new RegExp(`@top-right \\{ content: "Version ${version.replace(/\./g, "\\.")}"`), "Kopfzeile");
  assert.match(html, new RegExp(`<tr><td>${version.replace(/\./g, "\\.")}</td>`), "Eintrag in der Versionsgeschichte");
  assert.ok(html.includes(`MB-Logistics-Handbuch.pdf?v=${version}"`), "PDF-Link mit Version, damit kein altes PDF angezeigt wird");
  assert.match(html, new RegExp(`Benutzerhandbuch, Version ${version.replace(/\./g, "\\.")},`), "Copyright-Zeile");
});

test("Handbuch-PDF wurde für diese Version erzeugt (npm run handbuch)", () => {
  assert.ok(existsSync("public/handbuch/MB-Logistics-Handbuch.pdf"));
  assert.equal(readFileSync("public/handbuch/pdf-version.txt", "utf8").trim(), version);
});

test("Alle Bilder des Handbuchs sind vorhanden", () => {
  for (const [, src] of html.matchAll(/<img src="([^"]+)"/g)) assert.ok(existsSync(`public/handbuch/${src}`), src);
});
