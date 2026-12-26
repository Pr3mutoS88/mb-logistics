import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const text = readFileSync("public/THIRD-PARTY-NOTICES.txt", "utf8");

test("Lizenztexte passen zu den installierten Paketen (npm run lizenzen)", () => {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
  for (const n of Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies))
    assert.ok(text.includes(`${n} ${lock[`node_modules/${n}`].version} –`), n);
  const rust = readFileSync("src-tauri/Cargo.lock", "utf8").match(/name = "tauri"\nversion = "([^"]+)"/)?.[1];
  assert.ok(text.includes(`\ntauri ${rust} –`), "tauri");
});
