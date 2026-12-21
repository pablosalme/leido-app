// Make portable releases from the same application that runs under Node.
// Use an explicit allowlist, not the working directory (which may contain a library).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const out = join(root, 'dist-release');
const cache = process.env.LEIDO_PACK_CACHE ? resolve(process.env.LEIDO_PACK_CACHE) : join(out, 'cache');
const targets = process.argv.slice(2);
const checksum = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const options = { env: { ...process.env, COPYFILE_DISABLE: '1' }, maxBuffer: 200 * 1024 * 1024 };
const checks = readFileSync(join(root, 'release/node-checksums.txt'), 'utf8').trim().split('\n');

mkdirSync(out, { recursive: true });
mkdirSync(cache, { recursive: true });
const built = new Set<string>();
for (const line of checks) {
  const match = /^([a-f0-9]{64})  (node-(v[\d.]+)-(darwin|linux|win)-(arm64|x64))\.(tar\.gz|zip)$/.exec(line.trim());
  if (!match) throw new Error('Invalid runtime manifest');
  const [, expected, prefix, nodeVersion, os, arch, extension] = match;
  const target = ({ darwin: 'macos', win: 'windows', linux: 'linux' }[os!] + '-' + arch);
  if (targets.length && !targets.includes(target)) continue;
  const archive = prefix + '.' + extension;
  const input = join(cache, archive);
  if (!existsSync(input)) {
    const partial = input + '.part';
    execFileSync('curl', ['--proto', '=https', '--proto-redir', '=https', '--retry', '3', '--max-time', '300',
      '-fsSL', 'https://nodejs.org/dist/' + nodeVersion + '/' + archive, '-o', partial]);
    if (checksum(partial) !== expected) throw new Error('Unexpected checksum for ' + archive);
    renameSync(partial, input);
  }
  if (checksum(input) !== expected) throw new Error('Unexpected checksum for cached ' + archive);
  const work = mkdtempSync(join(tmpdir(), 'leido-build-'));
  const name = 'leido-' + version + '-' + target + (os === 'linux' ? '.tar.gz' : '.zip');
  const dest = join(work, 'Leido');
  try {
    mkdirSync(dest);
    const copy = (file: string, local = file) => {
      const to = join(dest, local);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(root, file), to);
    };
    for (const file of ['package.json', 'LICENSE', 'SECURITY.md', 'README.md', 'site/share.png']) copy(file);
    for (const [dir, allowed] of [
      ['src', /\.ts$/], ['public', /\.(html|svg|js)$/], ['docs', /\.md$/], ['assets', /\.svg$/],
    ] as const) {
      for (const ent of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
        if (ent.isFile() && allowed.test(ent.name)) {
          const path = join(ent.parentPath, ent.name).slice(root.length);
          copy(path);
        }
      }
    }
    const runtime = os === 'win' ? 'node.exe' : 'bin/node';
    for (const file of [runtime, 'LICENSE']) {
      const source = prefix + '/' + file;
      const bytes = extension === 'zip'
        ? execFileSync('unzip', ['-p', input, source], options)
        : execFileSync('tar', ['-xOzf', input, source], options);
      writeFileSync(join(dest, file === 'LICENSE' ? 'LICENSE-node.txt' : basename(file)), bytes, { mode: file === runtime ? 0o755 : 0o644 });
    }
    const launcher = os === 'darwin' ? 'Leido.command' : os === 'win' ? 'Leido.cmd' : 'Leido.sh';
    copy('release/START.txt', 'START.txt');
    copy('release/launchers/' + launcher, launcher);
    if (os === 'win') {
      const path = join(dest, launcher);
      writeFileSync(path, readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n'));
    } else chmodSync(join(dest, launcher), 0o755);
    // Always write a new archive. Updating an old zip can retain obsolete entries.
    if (os === 'linux') {
      // Avoid shipping the builder's login, macOS provenance and extended
      // attributes that GNU tar warns about during extraction on Linux.
      const bsd = execFileSync('tar', ['--version'], options).toString().includes('bsdtar');
      const owners = bsd ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root']
        : ['--owner=0', '--group=0', '--numeric-owner'];
      execFileSync('tar', ['--format=ustar', '--no-xattrs', ...owners, '-czf', name, 'Leido'], { ...options, cwd: work });
    } else execFileSync('zip', ['-Xqr', name, 'Leido'], { ...options, cwd: work });
    copyFileSync(join(work, name), join(out, name));
    console.log(checksum(join(out, name)) + '  ' + name);
    built.add(target);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
if (!built.size || targets.some((name) => !built.has(name))) throw new Error('Unknown platform. Use macos, windows or linux followed by -x64 or -arm64.');
