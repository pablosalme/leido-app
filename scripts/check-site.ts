// Check the exact directory the static host will receive, including dotfiles.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist-site/', import.meta.url));
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const assets = new Set([
  '404.html', '_headers', 'index.html', 'robots.txt', 'sitemap.xml', 'share.png', 'favicon.svg', 'grain.svg',
  'landing.js', 'landing.css', 'fonts/inter.woff2', 'fonts/newsreader.woff2', 'fonts/newsreader-italic.woff2',
  'fonts/Inter-OFL.txt', 'fonts/Newsreader-OFL.txt',
  'demo/index.html', 'demo/dashboard.json', 'demo/widget.js', 'demo/demo.js', 'demo/favicon.svg',
  ...[1, 2, 3, 4, 5].map(i => 'demo/covers/DEMO00000' + i + '.svg'),
]);
for (const lang of ['en', 'es']) {
  for (const screen of ['current', 'stats', 'time']) assets.add('screens/' + screen + '-' + lang + '.svg');
  for (const card of ['accent', 'badge', 'books', 'collection', 'current', 'finished', 'heatmap', 'list', 'poster', 'stats', 'time']) {
    assets.add('demo/cards/' + lang + '/' + card + '.svg');
  }
}
const actual = new Set<string>();
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue;
  const name = join(entry.parentPath, entry.name).slice(root.length).replaceAll('\\', '/');
  assert.ok(entry.isFile() && assets.has(name), 'Unexpected output: ' + name);
  assert.ok(statSync(join(root, name)).size > 0, 'Empty asset: ' + name);
  actual.add(name);
}
assert.deepEqual(actual, assets);
const site = 'https://leido.pabsalme.com';
const links = new Set<string>();
for (const file of ['index.html', '404.html', 'demo/index.html']) {
  const page = read(file);
  assert.doesNotMatch(page, /\{\{\w+\}\}|<form\b|\/api\/setup|\/api\/admin|<script(?! [^>]*src=)/i);
  for (const [, path] of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const link = new URL(path!, site + '/' + file);
    if (link.origin !== site) {
      assert.ok(['https://github.com', 'https://pabsalme.com'].includes(link.origin), link.href);
      if (link.origin === 'https://github.com') assert.ok(link.pathname.startsWith('/pablosalme/leido-app'), link.href);
      if (link.pathname.includes('/releases/download/')) links.add(link.href);
      continue;
    }
    const asset = link.pathname.slice(1) + (link.pathname.endsWith('/') ? 'index.html' : '');
    assert.ok(assets.has(asset), 'Broken link: ' + link.href);
    if (link.hash) assert.ok(read(asset).includes('id="' + link.hash.slice(1) + '"'), link.href);
  }
}
for (const doc of ['inicio.md', 'getting-started.md']) assert.ok(existsSync(join(root, '../docs', doc)), doc);
const downloads = new Set<string>();
for (const os of ['windows', 'macos', 'linux']) {
  for (const arch of ['x64', 'arm64']) {
    const ext = os === 'linux' ? '.tar.gz' : '.zip';
    downloads.add('https://github.com/pablosalme/leido-app/releases/download/v' + version + '/leido-' + version + '-' + os + '-' + arch + ext);
  }
}
for (const arch of ['amd64', 'arm64']) {
  downloads.add('https://github.com/pablosalme/leido-app/releases/download/v' + version + '/leido-' + version + '-docker-' + arch + '.tar.gz');
}
downloads.add('https://github.com/pablosalme/leido-app/releases/download/v' + version + '/SHA256SUMS');
assert.deepEqual(links, downloads);
const sample = JSON.parse(read('demo/dashboard.json'));
assert.equal(sample.recent.length, 5);
assert.ok(sample.recent.every((book: { asin: string }) => /^DEMO00000[1-5]$/.test(book.asin)));
assert.equal(Math.round(sample.current.percent), 42);
assert.equal(sample.sync, undefined);
assert.equal(sample.updatedAt, null);
assert.match(read('_headers'), /script-src 'self';/);
console.log(actual.size + ' static files, ' + downloads.size + ' downloads and five sample books verified.');
