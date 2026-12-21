import assert from 'node:assert/strict';
import { request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';

test('sharing and third-party searches require independent explicit opt-ins', () => {
  for (const value of [undefined, '', '0', 'false', 'true', 'yes', 'typo']) {
    const config = loadConfig({ LEIDO_PUBLIC: value, LEIDO_COVER_LOOKUP: value });
    assert.deepEqual([config.host, config.publicMode, config.coverLookup], ['127.0.0.1', false, false]);
  }
  const docker = loadConfig({ LEIDO_CONTAINER: '1' });
  assert.deepEqual([docker.host, docker.publicMode], ['0.0.0.0', false]);
  const shared = loadConfig({ LEIDO_PUBLIC: '1' });
  assert.deepEqual([shared.host, shared.publicMode, shared.coverLookup], ['0.0.0.0', true, false]);
  const covers = loadConfig({ LEIDO_COVER_LOOKUP: 'on' });
  assert.deepEqual([covers.publicMode, covers.coverLookup], [false, true]);
  for (const bad of ['*', 'null', 'file:///tmp/', 'https://reader.example/something', 'https://user@reader.example']) {
    assert.throws(() => loadConfig({ LEIDO_MCP_ALLOWED_ORIGINS: bad }), /LEIDO_MCP_ALLOWED_ORIGINS/);
  }
});

const admin = 'a-long-admin-token';
const remote = 'https://reader.example';
const paths = ['/', '/api/dashboard', '/api/books', '/card/current.svg', '/cover/DEMO000001', '/widget.js', '/share.js'];
const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });

async function fixture(t: TestContext, env: NodeJS.ProcessEnv = {}, sample = false) {
  const db = openDb(':memory:');
  const config = loadConfig({ LEIDO_ADMIN_TOKEN: admin, ...env });
  seedDemo(db, config);
  const app = createApp({ db, config, sample });
  await new Promise<void>((ready) => app.listen(0, '127.0.0.1', ready));
  t.after(() => { app.close(); db.close(); });
  const { port } = app.address() as AddressInfo;
  // Node's fetch may rewrite Host. Use the actual HTTP request headers.
  const call = (path: string, headers: OutgoingHttpHeaders = {}, method = 'GET') =>
    new Promise<{ status: number; headers: IncomingHttpHeaders }>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port, path, method, headers: { 'Content-Type': 'application/json', ...headers },
      }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers }));
      });
      req.on('error', reject);
      req.end(method === 'POST' ? ping : undefined);
    });
  return { port, call };
}

test('only an explicitly shared, non-sample dashboard offers live embeds', async (t) => {
  for (const [mode, sample, expected] of [['0', false, false], ['1', false, true], ['1', true, false]] as const) {
    const { port } = await fixture(t, { LEIDO_PUBLIC: mode }, sample);
    const res = await fetch('http://127.0.0.1:' + port + '/');
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.ok(page.includes('id="share" data-live="' + expected + '"'));
    assert.ok(page.includes('<script src="/share.js"></script>'));
  }
});

test('local reading works from localhost and loopback without public caching or cross-origin embeds', async (t) => {
  const { call, port } = await fixture(t);
  for (const path of paths) {
    for (const name of ['localhost', '127.0.0.1', '[::1]']) {
      const host = `${name}:${port}`;
      const local = await call(path, { Host: host, Origin: `http://${host}` });
      assert.equal(local.status, 200, path);
      assert.equal(local.headers['access-control-allow-origin'], undefined);
      assert.equal(local.headers['cache-control'], 'no-store');
      assert.equal(local.headers['cross-origin-resource-policy'], 'same-origin');
    }
    assert.equal((await call(path, { 'Sec-Fetch-Site': 'cross-site' })).status, 403, path);
    assert.equal((await call(path, { Referer: remote })).status, 403, path);
  }
  assert.equal((await call('/api/current')).status, 200, 'local clients need no Origin header');
  const preflight = await call('/api/books', {}, 'OPTIONS');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], undefined);
  const localMcp = await call('/mcp', { Origin: `http://127.0.0.1:${port}` }, 'POST');
  assert.equal(localMcp.status, 200);
  assert.notEqual(localMcp.headers['access-control-allow-origin'], '*');
});

test('local mode checks Host, Origin and preflights before dispatch, including in Docker', async (t) => {
  const { call, port } = await fixture(t, { LEIDO_CONTAINER: '1' });
  assert.equal((await call('/health')).status, 200);
  for (const path of [...paths, '/setup', '/api/setup/state', '/api/admin/status', '/mcp']) {
    const method = path === '/mcp' || path === '/api/setup/state' ? 'POST' : 'GET';
    for (const host of ['unrelated.example', 'localhost.example', 'localhost@evil.example', '127.0.0.1.example', '0.0.0.0', '192.168.1.1']) {
      const denied = await call(path, { Host: host, Origin: `http://${host}` }, method);
      assert.equal(denied.status, 403, `${path} at ${host}`);
      assert.equal(denied.headers['access-control-allow-origin'], undefined);
    }
    for (const origin of [remote, 'null', '', `http://localhost:${port}`, `https://127.0.0.1:${port}`, 'http://127.0.0.1:1']) {
      const denied = await call(path, { Origin: origin, Authorization: `Bearer ${admin}` }, method);
      assert.equal(denied.status, 403, `${path} from ${origin}`);
      assert.equal(denied.headers['access-control-allow-origin'], undefined);
    }
    assert.equal((await call(path, { Origin: remote }, 'OPTIONS')).status, 403, path);
    assert.equal((await call(path, { 'X-Forwarded-For': '192.0.2.3' }, method)).status, 403, path);
  }
});

test('an explicit MCP origin never authorizes other routes or an unrelated local host', async (t) => {
  const { call } = await fixture(t, { LEIDO_MCP_ALLOWED_ORIGINS: remote + '/' });
  const browser = { Origin: remote, 'Sec-Fetch-Site': 'cross-site' };
  const allowed = await call('/mcp', browser, 'POST');
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['access-control-allow-origin'], remote);
  assert.equal((await call('/mcp', browser, 'OPTIONS')).status, 204);
  assert.equal((await call('/mcp', { ...browser, Host: 'reader.example' }, 'POST')).status, 403);
  assert.equal((await call('/mcp', { Origin: remote + '.invalid' }, 'POST')).status, 403);
  assert.equal((await call('/api/current', browser)).status, 403);
});

test('public mode shares reading routes and open MCP, keeping setup and admin confined to this machine', async (t) => {
  const { call, port } = await fixture(t, { LEIDO_PUBLIC: '1' });
  const visitor = { Host: 'books.example', Origin: remote, 'Sec-Fetch-Site': 'cross-site' };
  for (const path of [...paths, '/mcp']) {
    const shared = await call(path, visitor, path === '/mcp' ? 'POST' : 'GET');
    assert.equal(shared.status, 200, path);
    assert.equal(shared.headers['access-control-allow-origin'], '*', path);
    assert.equal((await call(path, visitor, 'OPTIONS')).headers['access-control-allow-origin'], '*');
  }
  for (const path of ['/setup', '/api/setup/', '/api/setup/state', '/api/setup/start', '/api/setup/finish', '/api/admin/', '/api/admin/status', '/api/admin/poll']) {
    for (const method of ['GET', 'POST', 'OPTIONS']) {
      for (const headers of [{ Host: 'books.example' }, { Origin: remote }, { ...visitor, Origin: 'http://books.example' }, { 'X-Forwarded-Host': 'books.example' }]) {
        const denied = await call(path, { Authorization: `Bearer ${admin}`, ...headers }, method);
        assert.equal(denied.status, 403, path);
        assert.equal(denied.headers['access-control-allow-origin'], undefined);
      }
    }
  }
  const own = await call('/api/admin/status', { Authorization: `Bearer ${admin}`, Origin: `http://127.0.0.1:${port}` });
  assert.equal(own.status, 200);
  assert.equal(own.headers['access-control-allow-origin'], undefined);
});
