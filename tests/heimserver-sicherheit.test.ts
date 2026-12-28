import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowedOrigins,
  createRateLimiter,
  isAllowedClient,
  parseNetworks,
} from "../heimserver/sicherheit.mjs";

test("Nur Heimnetz und Loopback werden bedient", () => {
  const nets = parseNetworks("192.168.2.0/255.255.255.0\n");
  assert.ok(isAllowedClient("192.168.2.40", nets));
  assert.ok(isAllowedClient("::ffff:192.168.2.199", nets));
  assert.ok(isAllowedClient("127.0.0.1", nets));
  assert.ok(isAllowedClient("::1", nets));
  assert.ok(!isAllowedClient("192.168.178.20", nets), "fremdes WLAN");
  assert.ok(!isAllowedClient("10.0.0.5", nets));
  assert.ok(!isAllowedClient("fe80::1", nets), "IPv6 aus dem Netz");
});

test("Nur eigene Herkunft und Desktop-App sind erlaubt", () => {
  const o = allowedOrigins({ hostname: "mein-pc.local", httpsPort: 8443 }, ["192.168.2.20"]);
  for (const ok of [
    "https://mein-pc.local:8443",
    "https://192.168.2.20:8443",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://pr3mutos88.github.io",
  ])
    assert.ok(o.has(ok), ok);
  for (const bad of [
    "https://evil.example",
    "https://evil.github.io",
    "http://pr3mutos88.github.io",
    "http://mein-pc.local:8443",
    "https://mein-pc.local:9999",
    "null",
  ])
    assert.ok(!o.has(bad), bad);
});

test("Sperre nach 10 falschen Schlüsseln, Aufhebung nach 15 Minuten", () => {
  let t = 0;
  const rl = createRateLimiter({ now: () => t });
  for (let i = 0; i < 9; i++) assert.equal(rl.fail("a"), false);
  assert.equal(rl.fail("a"), true);
  assert.ok(rl.isBlocked("a"));
  assert.ok(!rl.isBlocked("b"), "andere Geräte nicht betroffen");
  t += 14 * 60_000;
  assert.ok(rl.isBlocked("a"));
  t += 2 * 60_000;
  assert.ok(!rl.isBlocked("a"));
  // Erfolg setzt Zähler zurück
  for (let i = 0; i < 9; i++) rl.fail("c");
  rl.success("c");
  assert.equal(rl.fail("c"), false);
});
