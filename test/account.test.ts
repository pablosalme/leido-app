import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deleteHistory, finishLogin, logout, needsHistoryConfirmation, startLogin } from '../src/account.ts';
import { loadConfig } from '../src/config.ts';
import { type Db, kvGet, kvSet, loadCredentials, loadPollState, openDb, savePollState } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';

const config = () => loadConfig({ LEIDO_TZ: 'UTC' });
const program = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const landing = 'https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=synthetic';
const registration = (info?: Record<string, unknown>) => ({
  response: {
    success: {
      extensions: { customer_info: info },
      tokens: { bearer: { refresh_token: 'fake-refresh' }, mac_dms: { adp_token: 'fake-adp', device_private_key: 'fake-key' } },
    },
  },
});
const reply = (info?: Record<string, unknown>): typeof fetch => async () => Response.json(registration(info));
const readerA = { user_id: 'synthetic-reader-A', name: 'Never save name', email: 'never-save-email@example.test' };
const readerB = { user_id: 'synthetic-reader-B' };

function dataDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'leido-account-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function history(db: Db): void {
  seedDemo(db, config());
  db.exec("UPDATE books SET hidden = 1 WHERE asin = 'DEMO000001'");
  db.exec("INSERT INTO covers VALUES ('DEMO000001', 'image/png', X'01', '2026-01-01')");
  kvSet(db, 'insights', { fetchedAt: '2026-01-01' });
  savePollState(db, { ...loadPollState(db), lastSuccessAt: '2026-01-01T10:00:00Z' });
}

const counts = (db: Db) => ['books', 'sessions', 'observations', 'covers'].map(
  (table) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n,
);

test('the same Amazon reader gets a fresh device and keeps all history, without saving customer details', async () => {
  const db = openDb(':memory:');
  const cfg = config();
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply(readerA));
  const owner = kvGet<string>(db, 'readerFingerprint');
  assert.match(owner!, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM kv').all()), /synthetic-reader|Never save name|never-save-email/);
  const old = loadCredentials(db)!;
  history(db);
  const before = counts(db);
  savePollState(db, { ...loadPollState(db), needsLogin: true, lastError: 'expired' });
  assert.equal(needsHistoryConfirmation(db), false);
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply({ user_id: readerA.user_id, name: 'Changed name' }));
  assert.notEqual(loadCredentials(db)?.serial, old.serial);
  assert.equal(kvGet(db, 'readerFingerprint'), owner);
  assert.deepEqual(counts(db), before);
  assert.equal(loadPollState(db).lastSuccessAt, '2026-01-01T10:00:00Z');
  assert.equal(loadPollState(db).needsLogin, false);
  assert.equal(loadPollState(db).lastError, null);
  db.close();
});

test('a different or unidentified reader cannot reuse a known library, even with confirmation', async () => {
  const db = openDb(':memory:');
  const cfg = config();
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply(readerA));
  history(db);
  const old = loadCredentials(db);
  const before = counts(db);
  const settings = kvGet(db, 'settings');
  for (const info of [readerB, undefined, { email: readerA.email }, { user_id: 123 }, { user_id: '' }, { user_id: 'unknown' }]) {
    const changed = loadConfig({ LEIDO_TZ: 'Europe/Madrid' });
    startLogin(db, changed, true);
    await assert.rejects(finishLogin(db, changed, landing, reply(info)), /Remove the new device manually/);
    assert.deepEqual(loadCredentials(db), old);
    assert.deepEqual(kvGet(db, 'settings'), settings);
    assert.equal(kvGet(db, 'pendingRegistration'), null);
    assert.deepEqual(counts(db), before);
  }
  db.close();
});

test('an older or imported history needs explicit confirmation before registration, even without books', async () => {
  const db = openDb(':memory:');
  const cfg = config();
  kvSet(db, 'insights', { currentStreak: { days: 1 } });
  assert.throws(() => startLogin(db, cfg), /Confirm/);
  assert.equal(kvGet(db, 'pendingRegistration'), null);
  startLogin(db, cfg, true);
  await finishLogin(db, cfg, landing, reply());
  assert.equal(needsHistoryConfirmation(db), true, 'a successful login with no stable ID cannot identify the next reader');
  logout(db);
  assert.throws(() => startLogin(db, cfg), /Confirm/);
  startLogin(db, cfg, true);
  await finishLogin(db, cfg, landing, reply({ customer_id: 'customer-1' }));
  assert.equal(needsHistoryConfirmation(db), false);
  assert.deepEqual(kvGet(db, 'insights'), { currentStreak: { days: 1 } });
  db.close();
});

test('logout and a replacement sign-in invalidate a pending registration while Amazon is answering', async () => {
  const db = openDb(':memory:');
  const cfg = config();
  for (const action of ['logout', 'replace']) {
    startLogin(db, cfg);
    let resolve!: (value: Response) => void;
    const delayed = new Promise<Response>((done) => { resolve = done; });
    const inFlight = finishLogin(db, cfg, landing, async () => delayed);
    if (action === 'logout') logout(db);
    else startLogin(db, cfg);
    const pending = kvGet(db, 'pendingRegistration');
    resolve(Response.json(registration(readerA)));
    await assert.rejects(inFlight, /Start again/);
    assert.equal(loadCredentials(db), null);
    assert.equal(kvGet(db, 'readerFingerprint'), null);
    assert.deepEqual(kvGet(db, 'pendingRegistration'), pending);
  }
  db.close();
});

test('switching to public mode during sign-in requires a fresh start before any registration request', async () => {
  const db = openDb(':memory:');
  startLogin(db, config());
  let called = false;
  await assert.rejects(finishLogin(db, loadConfig({ LEIDO_PUBLIC: '1' }), landing, async () => {
    called = true;
    return Response.json(registration(readerA));
  }), /Start again/);
  assert.equal(called, false);
  db.close();
});

test('a public server does not serve retained history after logout and rejects another reader', async (t) => {
  const db = openDb(':memory:');
  const cfg = loadConfig({ LEIDO_PUBLIC: '1' });
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply(readerA));
  history(db);
  const before = counts(db);
  let reader = readerB;
  let connected = 0;
  const code = 'synthetic-setup-code';
  const app = createApp({
    db, config: cfg,
    setup: { code, onConnected: () => { connected += 1; }, fetchFn: async () => Response.json(registration(reader)) },
  });
  await new Promise<void>((ready) => app.listen(0, '127.0.0.1', ready));
  t.after(() => { app.close(); db.close(); });
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, fields: Record<string, unknown> = {}) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ code, ...fields }),
  });
  assert.match(await (await fetch(base + '/api/books')).text(), /Solaris/);
  startLogin(db, cfg);
  logout(db);
  assert.equal(kvGet(db, 'pendingRegistration'), null);
  assert.equal(loadCredentials(db), null);
  assert.deepEqual(counts(db), before);
  const hidden = async () => {
    for (const path of ['/api/current', '/api/books', '/api/dashboard', '/cover/DEMO000002', '/card/books.svg', '/mcp']) {
      const res = path === '/mcp' ? await post(path) : await fetch(base + path);
      assert.equal(res.status, 404, path);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.doesNotMatch(await res.text(), /Solaris|DEMO|Quijote/);
    }
    assert.equal((await fetch(base + '/', { redirect: 'manual' })).headers.get('location'), '/setup');
    assert.equal((await fetch(base + '/health')).status, 200);
  };
  await hidden();
  const state = await (await post('/api/setup/state')).json() as Record<string, unknown>;
  assert.equal(state.publicMode, true);
  assert.equal(state.needsHistoryConfirmation, false);
  assert.equal((await post('/api/setup/start', { region: 'com' })).status, 400, 'publication requires separate confirmation');
  assert.equal(kvGet(db, 'pendingRegistration'), null);
  const start = () => post('/api/setup/start', { region: 'com', publish: true, reuseHistory: true });
  assert.equal((await start()).status, 200);
  const denied = await post('/api/setup/finish', { landingUrl: landing });
  assert.equal(denied.status, 400);
  const reason = await denied.text();
  assert.match(reason, /different Amazon account/);
  assert.doesNotMatch(reason, /synthetic-reader|fake-refresh|fake-adp|fake-key/);
  assert.equal(connected, 0);
  assert.equal(loadCredentials(db), null);
  await hidden();
  reader = readerA;
  assert.equal((await start()).status, 200);
  assert.deepEqual(await (await post('/api/setup/finish', { landingUrl: landing })).json(), { connected: true, deviceName: 'leido' });
  assert.equal(connected, 1);
  assert.deepEqual(counts(db), before);
  assert.match(await (await fetch(base + '/api/books')).text(), /Solaris/);
});

test('an active tracker or a partial database failure cannot leave a half-erased history', (t) => {
  const dir = dataDir(t);
  const db = openDb(dir);
  const other = openDb(dir);
  history(db);
  logout(db);
  const before = counts(db);
  db.exec('PRAGMA busy_timeout = 10');
  assert.throws(() => deleteHistory(db), /Stop Leído/);
  other.close();
  assert.deepEqual(counts(db), before);
  db.exec("CREATE TRIGGER stop_delete BEFORE DELETE ON books BEGIN SELECT RAISE(ABORT, 'stop'); END");
  assert.throws(() => deleteHistory(db), /stop/);
  assert.deepEqual(counts(db), before);
  assert.equal(db.isTransaction, false);
  db.close();
});

test('a running stdio client loses access on logout and cannot follow a new login', { timeout: 10_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'leido-stdio-'));
  const db = openDb(dir);
  const cfg = config();
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply(readerA));
  history(db);
  const child = spawn(process.execPath, [program, 'mcp'], {
    env: { LEIDO_DATA_DIR: dir, LEIDO_NO_OPEN: '1' },
  });
  const lines = createInterface({ input: child.stdout });
  const closed = once(child, 'close');
  t.after(async () => {
    // Windows requires all SQLite handles, including the child's, to be closed.
    lines.close();
    if (child.exitCode === null) child.kill();
    await closed;
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  const call = async () => {
    const line = once(lines, 'line');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_books' } }) + '\n');
    return String((await line)[0]);
  };
  assert.match(await call(), /Solaris/);
  logout(db);
  assert.match(await call(), /reader disconnected/);
  startLogin(db, cfg);
  await finishLogin(db, cfg, landing, reply(readerA));
  assert.match(await call(), /reader disconnected/);
  const exit = once(child, 'exit');
  child.stdin.end();
  assert.equal((await exit)[0], 0);
});

test('CLI logout, manual device removal and confirmed deletion are separate operations', (t) => {
  const dir = dataDir(t);
  const run = (args: string[], id: { user_id: string } = readerA) => {
    // All process networking is replaced, even on commands that should never fetch.
    const stub = `globalThis.fetch = async (url) => {
      if (${args[0] !== 'login'} || url !== 'https://api.amazon.com/auth/register') throw new Error('unexpected network request');
      return Response.json(${JSON.stringify(registration(id))});
    };`;
    const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), program, ...args], {
      env: { LEIDO_DATA_DIR: dir, LEIDO_NO_OPEN: '1', LEIDO_PUBLIC: '1', LEIDO_TZ: 'UTC',
        LEIDO_ADMIN_TOKEN: args[0] === 'logout' ? 'invalid' : '' },
      encoding: 'utf8', timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /unexpected network request|fake-key|fake-adp|fake-refresh|synthetic-reader/);
    return result;
  };
  const existing = openDb(dir);
  history(existing);
  const before = counts(existing);
  existing.close();
  assert.match(run(['login', 'start']).stderr, /--reuse-history/);
  const confirmed = run(['login', 'start', '--reuse-history']);
  assert.equal(confirmed.status, 0);
  assert.match(confirmed.stderr, /LEIDO_PUBLIC=1.*anyone/);
  assert.equal(run(['login', 'finish', landing]).status, 0);
  assert.match(run(['delete-history', '--confirm']).stderr, /logout first/);
  const out = run(['logout']);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /Manage Your Content and Devices/);
  assert.match(out.stdout, /delete-history --confirm/);
  assert.match(out.stdout, /LEIDO_DATA_DIR/);
  const retained = openDb(dir);
  assert.equal(loadCredentials(retained), null);
  assert.equal(kvGet(retained, 'pendingRegistration'), null);
  assert.deepEqual(counts(retained), before);
  retained.close();
  assert.notEqual(run(['mcp']).status, 0);
  assert.notEqual(run(['delete-history']).status, 0);
  assert.notEqual(run(['delete-history', '--confirm', 'extra']).status, 0);
  assert.equal(run(['login', 'start']).status, 0);
  assert.match(run(['login', 'finish', landing], readerB).stderr, /different Amazon account/);
  const preserved = openDb(dir);
  assert.deepEqual(counts(preserved), before);
  preserved.close();
  assert.equal(run(['delete-history', '--confirm']).status, 0);
  const empty = openDb(dir);
  assert.deepEqual(counts(empty), [0, 0, 0, 0]);
  for (const key of ['readerFingerprint', 'insights', 'pollState', 'credentials', 'pendingRegistration']) assert.equal(kvGet(empty, key), null);
  assert.deepEqual(kvGet(empty, 'settings'), { region: 'com', timeZone: 'UTC' });
  empty.close();
  assert.equal(run(['login', 'start']).status, 0);
  assert.equal(run(['login', 'finish', landing], readerB).status, 0);
  const switched = openDb(dir);
  assert.deepEqual(counts(switched), [0, 0, 0, 0]);
  assert.ok(loadCredentials(switched));
  switched.close();
});
