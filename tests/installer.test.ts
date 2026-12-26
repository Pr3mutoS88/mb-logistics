import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const script = readFileSync("installer/installer.sh", "utf8");

test("Installer-Skript ist gültiges Bash", () => {
  execFileSync("bash", ["-n", "installer/installer.sh"]);
  execFileSync("bash", ["-n", "scripts/installer-bauen.sh"]);
});

test("Installer kopiert nur vorhandene Heimserver-Dateien und fasst daten/ nicht an", () => {
  const list = script.match(/for datei in ([^;]+); do/)?.[1].trim().split(/\s+/) ?? [];
  assert.ok(list.includes("heimserver.mjs") && list.includes("syncCore.mjs"));
  for (const f of list) assert.ok(existsSync(`heimserver/${f}`), f);
  assert.doesNotMatch(script, /rm -rf[^\n]*daten/);
});

test("Platzhalter für Version werden beim Bauen ersetzt", () => {
  for (const p of ["__VERSION__", "__SERVER_VERSION__", "__YEAR__"]) assert.ok(script.includes(p), p);
  assert.match(readFileSync("heimserver/heimserver.mjs", "utf8"), /^const SERVER_VERSION = "[\d.]+";/m);
});
