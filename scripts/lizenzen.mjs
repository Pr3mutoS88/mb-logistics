#!/usr/bin/env node
// Sammelt die Lizenztexte aller fremden Bausteine, die in den Paketen stecken:
//   THIRD-PARTY-NOTICES.md              alles zusammen (Repository, Release)
//   public/THIRD-PARTY-NOTICES.txt      Linux-App, Heimserver und Web-App
//   android/web/src/lizenzen.txt        Android-App (Verwaltung → Anleitung)
// Aufruf nach npm ci (auch in android/):   npm run lizenzen      Braucht Rust (cargo metadata).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NAME = /^(licen[cs]e|copying|notice|copyright|unlicense)/i;
const read = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").trim();
const texts = (dir) => readdirSync(dir).filter((f) => NAME.test(f) && statSync(join(dir, f)).isFile()).sort().map((f) => ({ f, t: read(join(dir, f)) }));

const OWNERS = { "qrcode-generator": "Kazuhiko Arase" };

function npm(base, names) {
  return names.map((n) => {
    const dir = join(ROOT, base, "node_modules", n);
    const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    let files = texts(dir);
    // Ohne beigelegte Datei: Standardtext mit dem Urheber aus dem Kopf der Quelldatei
    const author = OWNERS[n];
    if (!files.length && author && p.license === "MIT")
      files = [{ f: "MIT", t: read(join(ROOT, "scripts/lizenztexte/MIT.txt")).replace("<copyright holders>", author) }];
    if (!files.length) throw new Error(`Kein Lizenztext: ${n}`);
    return { name: n, version: p.version, license: p.license, url: `https://www.npmjs.com/package/${n}`, files };
  });
}

function rust() {
  const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-unknown-linux-gnu"], { cwd: join(ROOT, "src-tauri"), encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }));
  const pkgs = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set(), todo = [meta.resolve.root];
  // Nur, was im fertigen Programm landet: keine Bau-Abhängigkeiten, keine Makro-Pakete
  while (todo.length) {
    const id = todo.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of nodes.get(id).deps)
      if (d.dep_kinds.some((k) => k.kind === null) && !pkgs.get(d.pkg).targets.some((t) => t.kind.includes("proc-macro"))) todo.push(d.pkg);
  }
  seen.delete(meta.resolve.root);
  const list = [...seen].map((id) => pkgs.get(id)).sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    const dir = dirname(p.manifest_path);
    let files = texts(dir);
    if (p.license_file && !files.length) files = [{ f: p.license_file, t: read(join(dir, p.license_file)) }];
    // Bei Wahlmöglichkeit genügt eine Lizenz: MIT, sofern der Text beiliegt
    if (/\bOR\b|\//.test(p.license) && !/\bAND\b/.test(p.license)) { const mit = files.filter((x) => /mit/i.test(x.f)); if (mit.length) files = [...mit, ...files.filter((x) => /^(notice|copyright)/i.test(x.f))]; }
    return { name: p.name, version: p.version, license: p.license, url: `https://crates.io/crates/${p.name}/${p.version}`, files, authors: p.authors, repo: p.repository };
  });
  // Pakete ohne beigelegten Text: Standardtext derselben Lizenz mit den Urhebern des Pakets
  const std = (id) => read(join(ROOT, "scripts/lizenztexte", `${id}.txt`));
  for (const p of list) if (!p.files.length) {
    const id = ["MIT", "Apache-2.0", "MPL-2.0", "BSD-3-Clause", "Zlib"].find((l) => p.license.includes(l));
    if (!id) throw new Error(`Kein Lizenztext: ${p.name} (${p.license})`);
    const who = p.authors.length ? p.authors.map((a) => a.replace(/\s*<.*?>/, "")).join(", ") : `the ${p.name} developers`;
    p.files = [{ f: id, t: std(id).replace("<copyright holders>", who) }];
    p.standard = true;
  }
  const bad = list.filter((p) => /GPL/.test(p.license) && !/\bOR\b/.test(p.license));
  if (bad.length) throw new Error(`Lizenz klären: ${bad.map((p) => `${p.name} ${p.license}`).join(", ")}`);
  const sys = execFileSync("rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
  const ver = execFileSync("rustc", ["--version"], { encoding: "utf8" }).split(" ")[1];
  const doc = [join(sys, "share/doc/rust/LICENSE-MIT"), join(sys, "share/doc/rust/licenses/MIT.txt")].find(existsSync);
  list.unshift({ name: "Rust-Standardbibliothek", version: ver, license: "MIT OR Apache-2.0", url: "https://github.com/rust-lang/rust", files: [{ f: "MIT", t: doc && /LICENSE-MIT/.test(doc) ? read(doc) : std("MIT").replace("<copyright holders>", "The Rust Project Contributors") }] });
  return list;
}

function render(sections) {
  const out = ["Fremde Bausteine in MB Logistics", "", "Diese Liste vergibt keine Lizenz für MB Logistics. Sie nennt die mitgelieferten Bausteine anderer Urheber", "und deren Lizenzbedingungen. Die Bausteine werden unverändert verwendet.", ""];
  const uniq = new Map();
  for (const [title, list] of sections) {
    out.push(title, "-".repeat(title.length), "");
    for (const p of list) {
      const refs = p.files.map(({ t }) => { if (!uniq.has(t)) uniq.set(t, { n: uniq.size + 1, by: [] }); const u = uniq.get(t); u.by.push(p.name); return `[${u.n}]`; });
      out.push(`${p.name} ${p.version} – ${p.license} – Text ${[...new Set(refs)].join(" ")}`, `    ${p.url}`);
    }
    out.push("");
  }
  if (sections.some(([, l]) => l.some((p) => p.license === "MPL-2.0"))) out.push("Der Quellcode der Bausteine unter MPL-2.0 ist unverändert unter den angegebenen Adressen erhältlich.", "");
  out.push("Lizenztexte", "-----------", "");
  for (const [t, u] of uniq) out.push("=".repeat(78), `[${u.n}] ${[...new Set(u.by)].join(", ")}`, "=".repeat(78), "", t, "");
  return out.join("\n");
}

const web = npm("", ["react", "react-dom", "scheduler", "dexie", "lucide-react", "jsqr", "qrcode-generator", "workbox-core", "workbox-precaching", "workbox-routing", "workbox-strategies", "workbox-window", "vite", "vite-plugin-pwa"]);
const android = npm("android", ["preact", "@zxing/library", "ts-custom-error"]);
const desktop = rust();
const W = ["Web-App (in Linux-App und Heimserver)", web], D = ["Linux-App", desktop], A = ["Android-App MB Logistics", android];
writeFileSync(join(ROOT, "public/THIRD-PARTY-NOTICES.txt"), render([W, D]));
writeFileSync(join(ROOT, "android/web/src/lizenzen.txt"), render([A]));
writeFileSync(join(ROOT, "THIRD-PARTY-NOTICES.md"), "```text\n" + render([W, D, A]).replace(/```/g, "'''") + "```\n");
console.log(`Web ${web.length}, Linux ${desktop.length}, Android ${android.length}; ohne eigenen Text: ${desktop.filter((p) => p.standard).map((p) => `${p.name} (${p.license})`).join(", ") || "keine"}`);
