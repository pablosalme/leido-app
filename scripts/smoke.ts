// Exercise a local launcher with an empty private profile. Run from source
// in CI or pass the path to an extracted Leido directory before publication.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'leido-launcher-'));
const profile = join(dir, 'clean profile');
const windows = process.platform === 'win32';
const extension = windows ? 'cmd' : process.platform === 'darwin' ? 'command' : 'sh';
const launcher = 'Leido.' + extension;
const cwd = process.argv[2] ? resolve(process.argv[2]) : join(dir, 'Leido beta');
const command = windows ? process.env.ComSpec || 'cmd.exe' : join(cwd, launcher);
const args = windows ? ['/d', '/c', launcher] : [];

async function smoke() {
  const marker = createServer().listen(0, '127.0.0.1');
  await once(marker, 'listening');
  const { port } = marker.address() as AddressInfo;
  marker.close();
  await once(marker, 'close');
  const base = 'http://127.0.0.1:' + port;
  const env = {
    ...process.env, LEIDO_NO_OPEN: '1', LEIDO_PUBLIC: '0', LEIDO_CONTAINER: '0', LEIDO_DATA_DIR: profile,
    LEIDO_PORT: String(port), LEIDO_REGION: '', LEIDO_ADMIN_TOKEN: '', LEIDO_MCP_TOKEN: '',
    LEIDO_COVER_LOOKUP: 'off', LEIDO_MCP_ALLOWED_ORIGINS: '',
  };
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(child, 'close');
  const stop = () => {
    if (child.exitCode !== null || !child.pid) return;
    if (windows) spawnSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill();
  };
  const timeout = setTimeout(stop, 30_000);
  try {
    let code: string | undefined;
    const lines = createInterface({ input: child.stdout });
    for await (const line of lines) {
      code = line.match(/\/setup#code=([\w-]+)/)?.[1];
      if (code) break;
    }
    assert.ok(code, 'No local setup link');
    assert.equal(await (await fetch(base + '/health')).text(), 'ok');
    assert.equal((await fetch(base + '/api/dashboard')).status, 404);
    const response = await fetch(base + '/api/setup/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ code }),
    });
    const data = await response.json() as { publicMode: boolean; coverLookup: boolean };
    assert.deepEqual([response.status, data.publicMode, data.coverLookup], [200, false, false]);
    assert.ok(existsSync(join(profile, 'leido.db')));
  } finally {
    clearTimeout(timeout);
    stop();
    await exit;
  }
  const help = spawnSync(command, [...args, '--help'], { cwd, env, encoding: 'utf8', timeout: 5000 });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /delete-history --confirm/);
  console.log(launcher + ' verified on ' + process.platform + ' ' + process.arch);
}

try {
  if (!process.argv[2]) {
    mkdirSync(cwd);
    for (const name of ['src', 'public', 'assets/demo/covers', 'package.json']) cpSync(join(root, name), join(cwd, name), { recursive: true });
    if (windows) copyFileSync(process.execPath, join(cwd, 'node.exe'));
    else symlinkSync(process.execPath, join(cwd, 'node'));
    copyFileSync(join(root, 'release/launchers', launcher), join(cwd, launcher));
  }
  await smoke();
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
