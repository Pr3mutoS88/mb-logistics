import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f: string) => readFileSync(f, "utf8");
const bash = ["installer/installer.sh", "heimserver/einrichten.sh", ...["pakete-bauen", "paketquelle-bauen", "paketquelle-einrichten"].map((n) => `scripts/${n}.sh`)];
const parts = readdirSync("pakete").filter((f) => f.endsWith(".sh")).map((f) => `pakete/${f}`);

test("Installer und Paketskripte sind gültige Shell-Skripte", () => {
  for (const f of bash) execFileSync("bash", ["-n", f]);
  for (const f of parts) execFileSync("sh", ["-n", f]);
});

test("Kein Installations- oder Paketskript löscht Lagerdaten", () => {
  for (const f of [...bash, ...parts]) assert.doesNotMatch(read(f), /\brm\b[^\n]*(daten|DATEN|ORDNER|HEIMSERVER)/, f);
});

test("Paket enthält alle Module, die der Heimserver lädt", () => {
  const build = read("scripts/pakete-bauen.sh");
  for (const f of ["heimserver.mjs", "syncCore.mjs", "sicherheit.mjs", "zertifikat.mjs"]) {
    assert.ok(build.includes(`heimserver/${f}`), f);
    for (const [, dep] of read(`heimserver/${f}`).matchAll(/from "\.\/([^"]+)"/g)) {
      assert.ok(existsSync(`heimserver/${dep}`) && build.includes(`heimserver/${dep}`), dep);
    }
  }
});

test("Platzhalter im Installer werden beim Bauen ersetzt", () => {
  const build = read("scripts/pakete-bauen.sh");
  for (const p of new Set(read("installer/installer.sh").match(/__[A-Z]+__/g))) assert.ok(build.includes(`s/${p}/`), p);
});

test("Alle Versionsangaben stimmen überein", () => {
  const { version } = JSON.parse(read("package.json"));
  assert.equal(JSON.parse(read("package-lock.json")).version, version);
  assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, version);
  assert.equal(read("src-tauri/Cargo.toml").match(/^version = "(.+)"/m)?.[1], version);
  assert.equal(read("src-tauri/Cargo.lock").match(/name = "app"\nversion = "(.+)"/)?.[1], version);
  assert.match(read("CHANGELOG.md"), new RegExp(`## .*${version.replaceAll(".", "\\.")}`));
});
