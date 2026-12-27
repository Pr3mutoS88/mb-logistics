// Startet einen echten Heimserver aus ../heimserver mit leerem Datenordner (Ports 8443 und 8080). Nur für Tests.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROGRAMM = fileURLToPath(new URL('../../heimserver/', import.meta.url));

export async function heimserverStarten() {
  const ordner = mkdtempSync(join(tmpdir(), 'heimserver-'));
  execFileSync('bash', [`${PROGRAMM}einrichten.sh`, `--ordner=${ordner}`, '--ohne-autostart'], { stdio: 'pipe' });
  const daten = join(ordner, 'daten');
  const { syncKey } = JSON.parse(readFileSync(join(daten, 'einstellungen.json'), 'utf8'));
  const ca = readFileSync(join(daten, 'zertifikate/mb-logistics-ca.crt'), 'utf8');
  const fingerabdruck = execFileSync('openssl', ['x509', '-noout', '-fingerprint', '-sha256'], { input: ca, encoding: 'utf8' }).trim().replace(/.*=/, '').replaceAll(':', ' ');
  let prozess;
  /** Anfrage wie die Android-Seite (Heimserver.java) */
  const anfrage = ({ path, key = syncKey, body = '' }) => new Promise((ja, nein) => {
    const r = request({ host: '127.0.0.1', port: 8443, path, method: body ? 'POST' : 'GET', ca, headers: { 'X-Sync-Key': key, 'Content-Type': 'application/json' } }, (res) => {
      const teile = [];
      res.on('data', (t) => teile.push(t));
      res.on('end', () => ja({ status: res.statusCode, body: Buffer.concat(teile).toString('utf8') }));
    });
    r.on('error', nein);
    r.end(body);
  });
  const server = {
    ca, fingerabdruck, schluessel: syncKey, anfrage,
    async an() {
      prozess = spawn(process.execPath, [`${PROGRAMM}heimserver.mjs`], { env: { ...process.env, MB_DATEN: daten }, stdio: 'ignore' });
      for (let i = 0; i < 50; i++) {
        try { await anfrage({ path: '/api/status' }); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
      }
      throw new Error('Heimserver startet nicht');
    },
    aus: () => new Promise((r) => { prozess.once('exit', r); prozess.kill(); }),
    lager: () => JSON.parse(readFileSync(join(daten, 'lager.json'), 'utf8')).tables,
    /** Sicherung im Format der PC-App */
    sicherung: async () => JSON.parse((await anfrage({ path: '/api/sicherung' })).body),
    /** Änderungen senden wie die PC- oder iPhone-App */
    senden: async (changes) => {
      const { inventoryId } = JSON.parse((await anfrage({ path: '/api/status' })).body);
      const a = JSON.parse((await anfrage({ path: '/api/sync', body: JSON.stringify({ deviceId: 'pc', deviceName: 'PC', inventoryId, localHasData: true, changes }) })).body);
      if (!a.ok || a.rejected.length) throw new Error(JSON.stringify(a.rejected || a));
    },
    async ende() { await server.aus(); rmSync(ordner, { recursive: true, force: true }); },
  };
  await server.an();
  return server;
}
