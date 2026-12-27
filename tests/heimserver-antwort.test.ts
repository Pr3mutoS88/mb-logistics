// Antworten des Heimservers: Dateitypen, Zwischenspeichern, gepackter Abgleich, Schreiben nur bei Bedarf.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { get, request, type RequestOptions } from "node:https";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const PORT = 18454;
const base: RequestOptions = { host: "127.0.0.1", port: PORT, rejectUnauthorized: false };
const read = (res: IncomingMessage) =>
  new Promise<Buffer>((ok) => {
    const chunks: Buffer[] = [];
    res.on("data", (c) => chunks.push(c)).on("end", () => ok(Buffer.concat(chunks)));
  });

test("Heimserver: Dateitypen, gepackte Antwort und sparsames Speichern", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mb-antwort-"));
  const data = join(dir, "daten");
  const app = join(dir, "app");
  const certs = join(data, "zertifikate");
  mkdirSync(certs, { recursive: true });
  mkdirSync(join(app, "assets"), { recursive: true });
  for (const f of ["handbuch.pdf", "bild.jpg", "assets/logo-abc.webp"]) writeFileSync(join(app, f), "x");
  const cert = (f: string) => join(certs, f);
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", cert("server.key"), "-out", cert("server.crt")], { stdio: "ignore" });
  writeFileSync(cert("mb-logistics-ca.crt"), readFileSync(cert("server.crt")));
  writeFileSync(join(data, "einstellungen.json"), JSON.stringify({ syncKey: "TEST", hostname: "localhost", httpPort: 18091, httpsPort: PORT }));
  const proc = spawn(process.execPath, ["heimserver/heimserver.mjs"], { env: { ...process.env, MB_DATEN: data, MB_APP: app } });
  try {
    const reachable = () =>
      new Promise<boolean>((ok) => get({ ...base, path: "/handbuch.pdf" }, (res) => ok(Boolean(res.resume()))).on("error", () => ok(false)));
    for (let i = 0; !(await reachable()); i++) {
      assert.ok(i < 100 && proc.exitCode === null, "Heimserver startet nicht");
      await new Promise((r) => setTimeout(r, 100));
    }
    const headers = async (path: string) => {
      const res = await new Promise<IncomingMessage>((ok, fail) => get({ ...base, path }, ok).on("error", fail));
      res.resume();
      return [res.headers["content-type"], String(res.headers["cache-control"]).includes("immutable")];
    };
    assert.deepEqual(await headers("/handbuch.pdf"), ["application/pdf", false]);
    assert.deepEqual(await headers("/bild.jpg"), ["image/jpeg", false]);
    assert.deepEqual(await headers("/assets/logo-abc.webp"), ["image/webp", true]);

    const sync = async (changes: unknown[], encoding: string) => {
      const res = await new Promise<IncomingMessage>((ok, fail) => {
        const req = request({ ...base, method: "POST", path: "/api/sync", headers: { "X-Sync-Key": "TEST", "Accept-Encoding": encoding } }, ok).on("error", fail);
        req.end(JSON.stringify({ deviceId: "d1", deviceName: "Anna", inventoryId: "L", localHasData: true, changes }));
      });
      const body = await read(res);
      const packed = res.headers["content-encoding"] === "gzip";
      return { packed, reply: JSON.parse((packed ? gunzipSync(body) : body).toString()) };
    };
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `i${i}`, sku: `A${i}`, name: `Artikel ${i} äöü`, unit: "Stück", minimumStock: 0, targetStock: 0, createdAt: "2026-01-01T00:00:00.000Z" }));
    const first = await sync(items.map((rec) => ({ t: "items", id: rec.id, op: "put", rec })), "gzip, deflate, br");
    assert.equal(first.packed, true);
    assert.deepEqual(first.reply.state.items, items);
    assert.equal((await sync([], "identity")).packed, false);

    // Abgleich ohne neue Daten schreibt nicht, eine Änderung sofort
    const stored = () => JSON.parse(readFileSync(join(data, "lager.json"), "utf8"));
    const before = stored().devices.d1.lastSync;
    await sync([], "gzip");
    assert.equal(stored().devices.d1.lastSync, before);
    await sync([{ t: "categories", id: "obst", op: "put", rec: { id: "obst", name: "Obst" } }], "gzip");
    assert.equal(stored().tables.categories.obst.name, "Obst");
  } finally {
    proc.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
