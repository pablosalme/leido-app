import { once } from 'node:events';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { runInNewContext } from 'node:vm';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { addDemoCovers, seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';
import type { PublicBook } from '../src/stats.ts';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const cardNames = ['current', 'poster', 'badge', 'books', 'list', 'finished', 'collection', 'stats', 'heatmap', 'time', 'accent'];

// Use the actual gallery's requests, including its filters, order and year.
// Only the self-contained model from our own source runs here.
function cardRoutes(home: string, year: number): string[] {
  const model = home.match(/<script id="leido-model">([\s\S]*?)<\/script>/)?.[1];
  if (!model) throw new Error('Missing gallery model');
  const routes: string[] = runInNewContext(`${model}\nLeidoModel.galleryLinks(year).cards`, { year });
  if (routes.length !== cardNames.length) throw new Error('Update the demo card filenames for the new gallery');
  return routes;
}

// Only the shared reader sections go into the public build. The tracker's
// first-run instructions and private tracker routes stay in the app.
function readerTemplate(home: string, cards: string) {
  const blocks = new Map([['cards', `const cards = ${cards};`]]);
  for (const match of home.matchAll(/(?:<!--|\/\*) reader:(\w+) (?:-->|\*\/)([\s\S]*?)(?:<!--|\/\*) \/reader (?:-->|\*\/)/g)) {
    blocks.set(match[1]!, match[2]!);
  }
  return (file: string) => read(file).replace(/(?:<!--|\/\*) reader:(\w+) (?:-->|\*\/)/g, (_, name: string) => {
    const block = blocks.get(name);
    if (!block) throw new Error(`Missing reader section: ${name}`);
    return block;
  });
}

// Keep the real custom element, including its validation, drawing and redraws.
// This copy can only read the exported files, even if a src attribute is set.
function demoWidget(): string {
  const widget = read('../public/widget.js');
  const paths = /\/\* tracker:paths \*\/[\s\S]*?\/\* \/tracker \*\//;
  if (!paths.test(widget)) throw new Error('Missing widget paths');
  return widget.replace(/^(?:\/\/[^\n]*\n)+/, '').replace(paths, `const files = new URL('.', document.currentScript.src);
  const dashboardUrl = () => new URL('./dashboard.json', files).href;
  const coverUrl = (_, asin) => new URL('./covers/' + encodeURIComponent(asin) + '.svg', files).href;`);
}

// Match the sample year in assets/demo on every build, even in early January.
export async function buildDemo(outDir: string, now = new Date('2026-12-13T12:00:00Z')): Promise<void> {
  const config = loadConfig({
    LEIDO_DATA_DIR: ':memory:', LEIDO_TZ: 'Europe/Madrid', LEIDO_REGION: 'es',
    LEIDO_COVER_LOOKUP: 'off', LEIDO_MCP: 'off',
  });
  const db = openDb(':memory:');
  const app = createApp({ db, config, now: () => now });
  try {
    seedDemo(db, config, now);
    addDemoCovers(db, now);
    // Ephemeral loopback only. Direct HTTP with no proxy, redirects or user
    // configuration. No setup, credentials, polling or external book lookup.
    const host = '127.0.0.1';
    await once(app.listen(0, host), 'listening');
    const { port } = app.address() as AddressInfo;
    const render = async (path: string) => {
      const request = get({ host, port, path, agent: false });
      const [response] = await once(request, 'response') as [IncomingMessage];
      const body = await text(response);
      if (response.statusCode !== 200) throw new Error(`Rendering ${path} returned ${response.statusCode}`);
      return body;
    };

    const home = read('../public/index.html');
    const dashboard: { year: number; current: PublicBook | null; books: PublicBook[]; recent: PublicBook[] } =
      JSON.parse(await render('/api/dashboard'));
    const files = new Map<string, string>();
    // The same five original, local covers appear on the dashboard,
    // gallery and widget. The demo has no external image provider.
    for (const book of [dashboard.current, ...dashboard.books, ...dashboard.recent]) {
      if (!book) continue;
      if (!/^DEMO\d{6}$/.test(book.asin)) throw new Error('Unexpected non-sample book');
      const path = `covers/${book.asin}.svg`;
      if (!files.has(path)) files.set(path, await render(`/cover/${book.asin}`));
      book.cover = `./${path}`;
    }
    files.set('dashboard.json', JSON.stringify(dashboard));
    files.set('widget.js', demoWidget());
    files.set('favicon.svg', read('../public/favicon.svg'));

    const cards: Record<string, { src: string; width: number; height: number }[]> = { es: [], en: [] };
    const routes = cardRoutes(home, dashboard.year);
    for (const [lang, gallery] of Object.entries(cards)) {
      for (const [index, path] of routes.entries()) {
        const svg = await render(`${path}${path.includes('?') ? '&' : '?'}lang=${lang}`);
        const size = svg.match(/^<svg [^>]*width="([\d.]+)" height="([\d.]+)"/);
        if (!size) throw new Error(`Expected an SVG card for ${path}`);
        const name = `cards/${lang}/${cardNames[index]}.svg`;
        files.set(name, svg);
        gallery.push({ src: `./${name}`, width: Number(size[1]), height: Number(size[2]) });
      }
    }
    const renderTemplate = readerTemplate(home, JSON.stringify(cards));
    files.set('demo.js', read('../public/share.js') + '\n' + renderTemplate('./demo.js'));
    files.set('index.html', renderTemplate('./demo.html'));

    // Publish only the allowlisted outputs. Never follow a stale output link.
    for (const subdir of ['', 'covers', 'cards', 'cards/es', 'cards/en']) {
      const dir = join(outDir, subdir);
      mkdirSync(dir, { recursive: true });
      if (!lstatSync(dir).isDirectory()) throw new Error(`Expected an output directory at ${dir}`);
    }
    for (const [name, body] of files) {
      const target = join(outDir, name);
      const old = lstatSync(target, { throwIfNoEntry: false });
      if (old && (!old.isFile() || old.nlink > 1)) throw new Error(`Unexpected link or special file at ${target}`);
      writeFileSync(target, body);
    }
  } finally {
    app.close();
    db.close();
  }
}
