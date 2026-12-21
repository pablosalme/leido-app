import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { buildDemo } from '../scripts/build-demo.ts';
import type { PublicBook } from '../src/stats.ts';
import { all, connect, FakeElement, one, visible, walk, type Widget } from './widget-dom.ts';

const dir = mkdtempSync(join(tmpdir(), 'leido-static-demo-'));
const out = join(dir, 'demo');
const read = (file: string) => readFileSync(join(out, file), 'utf8');
before(() => buildDemo(out));
after(() => rmSync(dir, { recursive: true, force: true }));

test('only synthetic books, original covers and the real gallery are published', () => {
  const snapshot = JSON.parse(read('dashboard.json'));
  assert.equal(snapshot.today, '2026-12-13');
  assert.equal(snapshot.timeZone, 'Europe/Madrid');
  assert.equal(snapshot.current.title, 'Don Quijote de la Mancha');
  assert.deepEqual([snapshot.stats.booksFinished, snapshot.stats.daysRead, snapshot.stats.minutesRead], [4, 59, 2097]);
  assert.equal(snapshot.calendar.days.length, 365);
  assert.equal(snapshot.lastWeek.length, 7);
  assert.equal(snapshot.recent.length, 5);
  assert.deepEqual(snapshot.recent, snapshot.books);
  for (const book of [snapshot.current, ...snapshot.books] as PublicBook[]) {
    assert.match(book.asin, /^DEMO00000[1-5]$/);
    assert.equal(book.cover, `./covers/${book.asin}.svg`);
    assert.ok(read(book.cover!).includes(`aria-label="${book.title}"`));
  }
  const names = ['accent', 'badge', 'books', 'collection', 'current', 'finished', 'heatmap', 'list', 'poster', 'stats', 'time'];
  for (const lang of ['en', 'es']) {
    assert.deepEqual(readdirSync(join(out, 'cards', lang)).sort(), names.map((name) => name + '.svg'));
    for (const name of names) {
      const card = read(`cards/${lang}/${name}.svg`);
      assert.match(card, /^<svg [^>]+role="img" aria-label="[^"]+">/);
      assert.match(card, /<\/svg>\s*$/);
      assert.notEqual(card, read(`cards/${lang === 'es' ? 'en' : 'es'}/${name}.svg`));
    }
  }
  assert.match(read('cards/es/current.svg'), /Leyendo ahora: Don Quijote de la Mancha, de Miguel de Cervantes, 42%/);
  assert.match(read('cards/en/current.svg'), /Reading now: Don Quijote de la Mancha, by Miguel de Cervantes, 42%/);
  assert.match(read('cards/es/finished.svg'), /Terminados en 2026/);
  assert.match(read('cards/en/finished.svg'), /Finished in 2026/);
});

test('static assets and links stay under the demo, apart from navigation back to the site', () => {
  assert.deepEqual(readdirSync(out).sort(), ['cards', 'covers', 'dashboard.json', 'demo.js', 'favicon.svg', 'index.html', 'widget.js']);
  const html = read('index.html');
  assert.doesNotMatch(html + read('demo.js'), /reader:\w+|data-copy|clipboard\.read|<pre>|<form/);
  assert.match(read('demo.js'), /clipboard\.writeText/);
  assert.match(html, /connect-src 'self'/);
  for (const [, href] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(href);
    if (href.startsWith('#')) assert.ok(html.includes(`id="${href.slice(1)}"`));
    else if (!/^\/?\?lang=(es|en)(#install)?$/.test(href)) {
      assert.match(href, /^\.\/[\w./-]+$/);
      assert.ok(existsSync(join(out, href)), href);
    }
  }
  for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const source = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    assert.doesNotMatch(source, /\/api\/|\/mcp\b|\/admin\b|\/setup\b|amazon|registerDevice|localhost|127\.0\.0\.1|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
    assert.doesNotMatch(source, /(?:src|href)=["']?\/\/|url\(\s*["']?\/\/|@import/i);
  }
});

test('the build ignores tracker settings and honours the supplied clock across New Year', async (t) => {
  const target = join(dir, 'new-year');
  const personal = join(dir, 'fixture');
  const env = {
    LEIDO_DATA_DIR: personal, LEIDO_TZ: 'not/a-zone', LEIDO_REGION: 'missing', LEIDO_ADMIN_TOKEN: 'short',
    LEIDO_MCP_TOKEN: 'short', LEIDO_DEVICE_NAME: 'not-a-demo-device', LEIDO_READER_ORIGIN: 'https://never.invalid',
  };
  const saved = new Map(Object.keys(env).map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  const external = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected fetch'); });
  await buildDemo(target, new Date('2026-12-31T23:30:00Z'));
  assert.equal(external.mock.callCount(), 0);
  assert.ok(!existsSync(personal));
  const output = readFileSync(join(target, 'dashboard.json'), 'utf8');
  assert.doesNotMatch(output, /not-a-demo-device|never\.invalid/);
  const data = JSON.parse(output);
  assert.equal(data.today, '2027-01-01');
  assert.equal(data.lastWeek[0].date, '2026-12-26');
  assert.equal(data.lastWeek.at(-1).date, data.today);
  assert.equal(data.current.asin, 'DEMO000005');
  assert.equal(data.recent.length, 5);
  assert.match(readFileSync(join(target, 'cards/es/stats.svg'), 'utf8'), /Mi año 2027/);
  assert.match(readFileSync(join(target, 'cards/en/finished.svg'), 'utf8'), /Finished in 2027/);
});

test('a stale output link cannot send a write outside the build folder', async () => {
  const outside = join(dir, 'untouched');
  const root = mkdtempSync(join(dir, 'link-'));
  writeFileSync(outside, 'untouched');
  symlinkSync(outside, join(root, 'index.html'));
  await assert.rejects(buildDemo(root), /Unexpected link/);
  assert.equal(readFileSync(outside, 'utf8'), 'untouched');
});

// Run the exported page and its actual custom elements on the small DOM
// already used by the widget suite. Only the files in the build are available.
class PageElement extends FakeElement {
  dataset: Record<string, string> = {};
  selectedIndex = 0;
  checked = true;
  hidden = false;
  href = '';
  scrolled = false;
  scrollIntoView() { this.scrolled = true; }
  focus() {}
}

for (const [lang, target] of [['es', ''], ['en', ''], ['es', '&to=x'], ['en', '&to=site']] as const)
test(`the complete ${lang}${target} demo draws its panels, cards and five switchable widgets`, async () => {
  const html = read('index.html');
  const ids = new Map<string, PageElement>();
  const translated: PageElement[] = [];
  const installs: PageElement[] = [];
  for (const [, name, attrs] of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const node = new PageElement(name);
    const id = attrs!.match(/\bid="([^"]+)"/)?.[1];
    if (id) ids.set(id, node);
    if (attrs!.includes('class="install"')) installs.push(node);
    const key = attrs!.match(/data-i18n="([^"]+)"/)?.[1];
    if (key) {
      node.dataset.i18n = key;
      translated.push(node);
    }
  }
  const element = (id: string) => {
    const node = ids.get(id);
    assert.ok(node, `missing #${id}`);
    return node;
  };
  const widgets = () => element('widget-list').childNodes as (Widget & { hidden: boolean })[];
  let WidgetClass: new () => Widget;
  const theme = { value: 'auto' };
  const document = {
    currentScript: { src: 'https://site.invalid/demo/widget.js' },
    documentElement: { lang: '' },
    getElementById: element,
    createElement: (tag: string) => tag === 'leido-widget' ? new WidgetClass() : new PageElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    querySelector: () => theme,
    querySelectorAll: (selector: string) => {
      if (selector === '#widget-list leido-widget') return widgets();
      if (selector === '[data-i18n]') return translated;
      if (selector === '.install') return installs;
      return [];
    },
  };
  const requests: string[] = [];
  const code = [...html.matchAll(/<script src="([^"]+)"/g)].map(([, src]) => read(src!)).join('\n');
  runInNewContext(code, {
    document, URL, URLSearchParams, setTimeout, clearTimeout, AbortController, queueMicrotask,
    location: { search: `?lang=${lang}${target}`, href: `https://site.invalid/demo/?lang=${lang}${target}` },
    navigator: { language: lang === 'es' ? 'en' : 'es' },
    HTMLElement: Reflect.get(globalThis, 'HTMLElement'),
    customElements: { get: () => undefined, define: (_tag: string, ctor: typeof WidgetClass) => { WidgetClass = ctor; } },
    fetch: async (url: string) => {
      requests.push(url);
      assert.ok(url === './dashboard.json' || url === 'https://site.invalid/demo/dashboard.json');
      return { ok: true, json: async () => JSON.parse(read('dashboard.json')) };
    },
  });
  assert.equal(widgets().length, 5);
  for (const widget of widgets()) connect(widget);
  await setImmediate();

  assert.equal(document.documentElement.lang, lang);
  assert.equal(element('home').href, `/?lang=${lang}`);
  assert.equal(element('other-lang').href, (lang === 'es' ? '?lang=en' : '?lang=es') + target);
  assert.deepEqual(installs.map((link) => link.href), [`/?lang=${lang}#install`, `/?lang=${lang}#install`]);
  assert.match(translated.find((el) => el.dataset.i18n === 'sample')!.textContent, lang === 'es' ? /Datos de ejemplo/ : /Sample data/);
  assert.equal(element('panels').hidden, false);
  assert.equal(one(element('now'), 'title').textContent, 'Don Quijote de la Mancha');
  assert.equal(element('fig-books').textContent, '4');
  assert.equal(all(element('months'), 'mark').length, 365);
  const sharing = element('share');
  assert.equal(sharing.hidden, false);
  const byId = (id: string) => {
    const found: PageElement[] = [];
    walk(sharing, node => { if (node.getAttribute('id') === id) found.push(node as PageElement); });
    assert.equal(found.length, 1, id);
    return found[0]!;
  };
  if (target === '&to=x') {
    assert.equal(byId('share-x').getAttribute('aria-pressed'), 'true');
    assert.equal(byId('share-format').selectedIndex, 3);
    assert.equal(byId('share-svg').href, './cards/es/books.svg');
    assert.equal(byId('share-copy').hidden, true);
  } else if (target === '&to=site') {
    assert.equal(byId('share-web').getAttribute('aria-pressed'), 'true');
    assert.ok(byId('share-code').textContent.includes('/demo/widget.js'));
  } else {
    assert.match(sharing.textContent, new RegExp('https://site.invalid/demo/cards/' + lang + '/current.svg'));
  }
  byId('share-github').dispatch('click');
  byId('share-format').selectedIndex = 3;
  byId('share-format').dispatch('change');
  assert.ok(byId('share-code').textContent.endsWith('/' + lang + '/books.svg)'));
  byId('share-x').dispatch('click');
  assert.equal(byId('share-png').hidden, false);
  assert.equal(byId('share-copy').hidden, true);
  assert.equal(byId('share-code').textContent, '');
  byId('share-web').dispatch('click');
  assert.equal(byId('share-png').hidden, true);
  assert.ok(byId('share-code').textContent.includes('src="https://site.invalid/demo/widget.js"'));
  byId('share-format').selectedIndex = 3;
  byId('share-format').dispatch('change');
  assert.ok(byId('share-code').textContent.includes('layout="list"'));
  byId('share-github').dispatch('click');
  assert.equal(byId('share-format').selectedIndex, 3);
  assert.ok(byId('share-code').textContent.endsWith('/' + lang + '/books.svg)'));
  const links = all(element('card-list'), 'card');
  assert.equal(links.length, 11);
  const entries = all(element('card-list'), 'card-shell');
  assert.equal(entries.length, 11);
  (entries[1]!.childNodes[1] as PageElement).dispatch('click');
  assert.equal(sharing.scrolled, true);
  assert.equal(byId('share-format').selectedIndex, 1);
  assert.ok(byId('share-code').textContent.endsWith('/' + lang + '/poster.svg)'));
  for (const link of links) {
    const path = link.getAttribute('href')!;
    assert.ok(path.startsWith(`./cards/${lang}/`) && existsSync(join(out, path)));
    assert.equal((link.childNodes[1] as FakeElement).src, path);
  }

  for (const [index, widget] of widgets().entries()) {
    element('view').selectedIndex = index;
    theme.value = 'dark';
    element('frame').checked = false;
    element('controls').dispatch('change');
    assert.deepEqual(widgets().filter((item) => !item.hidden), [widget]);
    assert.equal(widget.getAttribute('theme'), 'dark');
    assert.equal(widget.getAttribute('frame'), '0');
    assert.equal(widget.getAttribute('lang'), lang);
    const embed = element('widget-code').textContent;
    assert.ok(embed.includes('src="https://site.invalid/demo/widget.js"'));
    assert.ok(embed.includes('lang="' + lang + '"'));
    assert.ok(embed.includes('theme="dark" frame="0"'));
    assert.equal(embed.includes('layout="list"'), index === 3);
    const root = widget.shadow!;
    assert.ok(one(root, 'ready').classList.contains(['current', 'stats', 'books', 'books', 'heatmap'][index]!));
    if (index === 0) assert.match(visible(root), /Don Quijote de la Mancha/);
    if (index === 2 || index === 3) assert.equal(all(root, index === 2 ? 'tile' : 'row').length, 5);
    walk(root, (node) => {
      if (node.tagName === 'IMG') {
        const image = new URL(node.src);
        assert.equal(image.origin, 'https://site.invalid');
        assert.match(image.pathname, /^\/demo\/covers\/DEMO\d{6}\.svg$/);
        assert.ok(existsSync(join(out, image.pathname.slice('/demo/'.length))));
      }
    });
  }
  await setImmediate();
  assert.deepEqual(requests, ['./dashboard.json', 'https://site.invalid/demo/dashboard.json'], 'one request for the page and one shared by all widgets');
});
