// Laden der Datenbank und Update-Hinweis, mit nachgebildeter Android-Brücke.
import test from 'node:test';
import assert from 'node:assert/strict';

const stand = (namen, extra = {}) => JSON.stringify({
  app: 'mb-logistics-tablet', schema: 1, categories: [], locations: [], bookings: [], shopping: [], settings: { expiryWarnDays: 7 },
  items: namen.map((name) => ({ id: name, name, unit: 'Stück', barcodes: [] })), ...extra,
});
const namen = (json) => JSON.parse(json).items.map((i) => i.name);

let nr = 0;
/** f = { main, prev, backups: {name: inhalt} } wie im App-Speicher; main undefined = keine Datei */
async function starten(f) {
  const speicher = new Map();
  globalThis.localStorage = { getItem: (k) => speicher.get(k) ?? null, setItem: (k, v) => speicher.set(k, v) };
  f.kopien = [];
  globalThis.window = { MBL: {
    appVersion: () => '1.1.0', appVersionCode: () => 10100, checkUpdate: () => {},
    loadDb: () => f.main ?? '', loadPrevious: () => f.prev ?? '',
    saveDb: (json) => { f.prev = f.main; f.main = json; return ''; },
    preserveDb: () => { f.kopien.push(f.main); return ''; },
    listBackups: () => JSON.stringify(Object.keys(f.backups || {}).map((name) => ({ name, size: 1 }))),
    readBackup: (n) => f.backups[n],
  } };
  // Abhängigkeiten werden je Prozess nur einmal geladen; die Brücke wird deshalb einmal gesetzt und umgeleitet.
  if (!starten.bruecke) { starten.bruecke = { ...window.MBL }; }
  Object.assign(starten.bruecke, window.MBL);
  window.MBL = starten.bruecke;
  const store = await import(`../web/src/store.js?${nr++}`);
  return { store, info: store.load() };
}

test('Erststart: nur ohne jede Datei entsteht ein leeres Lager', async () => {
  const f = {};
  const { info } = await starten(f);
  assert.equal(info.fresh, true);
  assert.deepEqual(namen(f.main), []);
});

test('Leere oder nicht lesbare Datei: Vorstand wird genommen, Original bleibt als Kopie', async () => {
  for (const main of ['', '!nicht lesbar', '{kaputt']) {
    const f = { main, prev: stand(['Reis']) };
    const { info, store } = await starten(f);
    assert.match(info.notice, /Stand davor/);
    assert.deepEqual(namen(f.main), ['Reis']);
    assert.deepEqual(namen(f.prev), ['Reis']);
    assert.deepEqual(f.kopien, [main]);
    assert.equal(store.getStatus().recovery, null);
  }
});

test('Auch der Vorstand fehlt: neueste lesbare Sicherung', async () => {
  const f = { main: '', backups: { 'lager-2026-12-25.json': '{kaputt', 'lager-2026-12-24.json': stand(['Mehl']) } };
  const { info } = await starten(f);
  assert.match(info.notice, /2026-12-24/);
  assert.deepEqual(namen(f.main), ['Mehl']);
});

test('Nichts lesbar: Wiederherstellungsmodus, nichts wird überschrieben', async () => {
  const f = { main: '!nicht lesbar' };
  const { store } = await starten(f);
  store.commit((d) => { d.items.push({ id: 'x', name: 'x', unit: 'kg', barcodes: [] }); });
  store.flush();
  assert.equal(f.main, '!nicht lesbar');
  assert.ok(store.getStatus().recovery);
  store.startFresh();
  assert.deepEqual(namen(f.main), []);
  assert.deepEqual(f.kopien, ['!nicht lesbar']);
});

test('Daten aus einer neueren App-Version bleiben unverändert', async () => {
  const neu = stand(['Neu'], { schema: 2 });
  const f = { main: neu, prev: stand(['Alt']) };
  const { info, store } = await starten(f);
  store.flush();
  assert.match(info.notice, /älter als deine Daten/);
  assert.equal(f.main, neu);
  assert.deepEqual(namen(f.prev), ['Alt']);
});

test('Update-Hinweis: nur neuere, vollständige Versionsangaben', async () => {
  await starten({});
  const { getUpdate, handle, parseVersionInfo } = await import('../web/src/update.js');
  const info = { versionCode: 10101, versionName: '1.1.1', sha256: 'a'.repeat(64), notes: ['Fehler behoben', 5] };
  assert.deepEqual(parseVersionInfo(info, 10100).notes, ['Fehler behoben']);
  assert.equal(parseVersionInfo(info, 10101), null);
  assert.throws(() => parseVersionInfo({ ...info, sha256: 'kurz' }, 10100));
  assert.throws(() => parseVersionInfo(null, 10100));
  handle({ state: 'info', info });
  assert.equal(getUpdate().available.versionName, '1.1.1');
  handle({ state: 'fehler', text: 'Prüfsumme' });
  assert.equal(getUpdate().state, 'fehler');
  assert.equal(getUpdate().available.versionName, '1.1.1');
});
