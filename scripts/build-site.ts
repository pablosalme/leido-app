import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemo } from './build-demo.ts';
import { buildScreens } from './screens.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const target = join(root, 'dist-site');
const out = mkdtempSync(join(root, '.site-build-'));
// A fixed week keeps the sample year, streaks and cards consistent across builds.
const now = new Date('2026-12-21T12:00:00Z');
try {
  const page = readFileSync(join(root, 'site/index.html'), 'utf8')
    .replaceAll('{{release}}', 'https://github.com/pablosalme/leido-app/releases/download/v' + version + '/leido-' + version)
    .replaceAll('{{version}}', version)
    .replaceAll('{{beta}}', version.split('-beta.')[1] ?? version);
  writeFileSync(join(out, 'index.html'), page);
  for (const asset of ['landing.css', 'landing.js', 'grain.svg', 'fonts', '_headers', '404.html', 'robots.txt', 'sitemap.xml']) {
    cpSync(join(root, 'site', asset), join(out, asset), { recursive: true });
  }
  cpSync(join(root, 'assets/icon.svg'), join(out, 'favicon.svg'));
  cpSync(join(root, 'site/share.png'), join(out, 'share.png'));
  buildScreens(join(out, 'screens'), now);
  await buildDemo(join(out, 'demo'), now);
  // Deploy only this generated directory. Never point a static host at the checkout.
  rmSync(target, { recursive: true, force: true });
  renameSync(out, target);
  console.log('Built ' + target);
} finally {
  rmSync(out, { recursive: true, force: true });
}
