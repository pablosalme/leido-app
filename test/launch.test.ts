import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { finishLogin, startLogin } from '../src/account.ts';
import { loadConfig } from '../src/config.ts';
import { kvSet, loadPollState, openDb, savePollState } from '../src/db.ts';
import { createApp } from '../src/server.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function temp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'leido-launch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('demo starts immediately without opening the configured data directory or Amazon', { timeout: 20_000 }, async (t) => {
  const dir = temp(t);
  const marker = createServer().listen(0, '127.0.0.1');
  await once(marker, 'listening');
  const { port } = marker.address() as AddressInfo;
  marker.close();
  await once(marker, 'close');
  const stub = "globalThis.fetch = () => { throw new Error('unexpected network request') }";
  const child = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), cli, 'demo'], {
    env: { ...process.env, LEIDO_NO_OPEN: '1', LEIDO_DATA_DIR: dir, LEIDO_PUBLIC: '1', LEIDO_MCP: 'on',
      LEIDO_ADMIN_TOKEN: 'bad', LEIDO_REGION: 'bad', LEIDO_CONTAINER: '1', LEIDO_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000,
  });
  const exit = once(child, 'close');
  t.after(async () => { child.kill(); await exit; });
  let log = '';
  for await (const data of child.stdout) {
    log += String(data);
    if (log.includes('http://localhost:')) break;
  }
  assert.match(log, /five sample books in memory/);
  const base = 'http://127.0.0.1:' + port;
  const response = await fetch(base, { redirect: 'manual' });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Demo · Historial de ejemplo/);
  const dashboard = await (await fetch(base + '/api/dashboard')).json() as {
    sample: boolean; recent: unknown[]; current: { asin: string };
  };
  assert.equal(dashboard.sample, true);
  assert.equal(dashboard.recent.length, 5);
  assert.equal(dashboard.current.asin, 'DEMO000005');
  assert.equal((await fetch(base + '/card/current.svg')).status, 200);
  assert.equal((await fetch(base + '/api/setup/state', { method: 'POST' })).status, 404);
  assert.equal((await fetch(base + '/mcp')).status, 404);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { Origin: 'https://reader.example' } })).status, 403);
  assert.deepEqual(readdirSync(dir), []);
});

for (const shared of [false, true]) test('only a paused private tracker accepts its local retry code, public=' + shared, async (t) => {
  const db = openDb(':memory:');
  const config = loadConfig({ LEIDO_PUBLIC: shared ? '1' : '0' });
  kvSet(db, 'credentials', { serial: 'synthetic-reader' });
  const paused = { ...loadPollState(db), verificationRequired: true, lastError: 'sensitive upstream detail' };
  const retryAt = '2030-01-01T00:00:00Z';
  savePollState(db, { ...paused, retryAt });
  let calls = 0;
  const app = createApp({
    db, config, now: () => new Date('2026-12-20T12:00:00Z'),
    setup: { code: 'registration', retryCode: 'resume', onConnected: () => assert.fail() },
    pollNow: async () => {
      calls++;
      savePollState(db, { ...paused, verificationRequired: false });
      return { ok: true, private: 'do not expose' };
    },
  });
  await once(app.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { app.close(); db.close(); });
  const base = 'http://127.0.0.1:' + (app.address() as AddressInfo).port;
  const dashboard = async () => {
    const body = await (await fetch(base + '/api/dashboard')).text();
    assert.doesNotMatch(body, /sensitive upstream detail|synthetic-reader|registration|resume/);
    return JSON.parse(body);
  };
  const submit = (code: string, origin = base) => fetch(base + '/api/setup/retry', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ code }),
  });
  assert.deepEqual((await dashboard()).sync, shared ? undefined : { verificationRequired: true, retryAt });
  assert.equal((await submit('resume', 'https://reader.example')).status, 403);
  assert.equal((await submit('registration')).status, shared ? 404 : 403);
  assert.equal((await submit('resume')).status, shared ? 404 : 429);
  assert.equal(calls, 0);
  savePollState(db, paused);
  const answer = await submit('resume');
  if (shared) assert.equal(answer.status, 404);
  else assert.deepEqual(await answer.json(), { ok: true });
  assert.equal((await submit('resume')).status, 404);
  assert.equal(calls, shared ? 0 : 1);
  assert.equal((await dashboard()).sync, undefined);
});

test('registration recognises verification and rate limits without repeating a request or exposing upstream data', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const config = loadConfig({ LEIDO_REGION: 'es' });
  const landing = 'https://www.amazon.es/ap/maplanding?openid.oa2.authorization_code=sample';
  startLogin(db, config);
  await assert.rejects(finishLogin(db, config, landing, async () => new Response('<title>Robot Check</title>')), /verification on Amazon/);
  await assert.rejects(finishLogin(db, config, landing, async () =>
    Response.json({ response: { error: { message: 'private upstream detail' } } }, { status: 400 })), /start sign-in again/);
  let requests = 0;
  const limited = async () => {
    requests++;
    return new Response('busy', { status: 429, headers: { 'Retry-After': '300' } });
  };
  await assert.rejects(finishLogin(db, config, landing, limited), /wait until/);
  await assert.rejects(finishLogin(db, config, landing, limited), /wait until/);
  assert.throws(() => startLogin(db, config), /wait until/);
  assert.equal(requests, 1);
});

test('CLI probe stops at a challenge, saves it and cannot resume polling on its own', (t) => {
  const dir = temp(t);
  const db = openDb(dir);
  kvSet(db, 'credentials', { region: 'es', serial: 'sample', refreshToken: 'fictional' });
  db.close();
  const run = (command: string) => {
    const stub = "globalThis.fetch = async () => {console.error('test request'); return new Response('<title>Robot Check</title>', { status: 403 })}";
    return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), cli, command], {
      env: { LEIDO_NO_OPEN: '1', LEIDO_DATA_DIR: dir }, encoding: 'utf8', timeout: 10_000,
    });
  };
  const first = run('probe');
  assert.equal(first.status, 1);
  assert.equal(first.stderr.match(/test request/g)?.length, 1);
  assert.doesNotMatch(first.stderr, /fictional|Robot Check/);
  const persisted = openDb(dir);
  assert.equal(loadPollState(persisted).verificationRequired, true);
  persisted.close();
  const next = run('probe');
  assert.equal(next.status, 1);
  assert.doesNotMatch(next.stderr, /test request/);
  assert.match(run('poll').stderr, /test request/);
});
