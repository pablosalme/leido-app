import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';
import { all, connect, create, disconnect, FakeElement, FakeText, gate, mount, one, registry, settle, source, spoken, visible, walk, type Widget } from './widget-dom.ts';

// A fake tracker for answers the demo data does not give. A route given as a
// function is asked again on every request; it can wait, to hold an answer
// back after the tracker has given it.
const realFetch = globalThis.fetch;
const requests: string[] = [];
const inits: (RequestInit | undefined)[] = [];
function fakeTracker(base: string, routes: Record<string, unknown>): void {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(base)) return previous(input, init);
    requests.push(url);
    inits.push(init);
    const route = routes[url.slice(base.length)];
    const body = typeof route === 'function' ? await route() : route;
    if (body === undefined) return new Response('{"error":"down"}', { status: 500 });
    return Response.json(body);
  }) as typeof fetch;
}
const asked = (site: string) => requests.filter((url) => url.startsWith(site)).length;

// The real API, with the demo data.
const now = new Date('2026-12-12T12:00:00Z');
const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid', LEIDO_PUBLIC: '1' });
const db = openDb(':memory:');
seedDemo(db, config, now);
db.prepare("INSERT INTO covers VALUES ('DEMO000005', 'image/png', ?, ?)").run(new Uint8Array([1, 2, 3]), now.toISOString());
const server = createApp({ db, config, now: () => now });
let base = '';
const realNow = Date.now;
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Date.now = () => now.getTime();
});
after(() => {
  Date.now = realNow;
  globalThis.fetch = realFetch;
  server.close();
});

type Book = Record<string, unknown> & { asin: string; title: string };
const book: Book = {
  asin: 'B0LONG0001',
  title: 'A title',
  authors: ['Someone'],
  status: 'reading',
  kind: 'book',
  percent: 50,
  percentEstimated: false,
  startedAt: null,
  finishedAt: null,
  lastReadAt: '2026-12-11T20:00:00.000Z',
  percentPerHour: null,
  minutesLeft: null,
  cover: null,
};
type Marks = Record<string, { minutes: number; read: boolean }>;
const calendar = (year: number, days: Marks = {}) => {
  const list = [];
  for (let date = new Date(`${year}-01-01T12:00:00Z`); date.getUTCFullYear() === year; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    const day = days[key] ?? { minutes: 0, read: false };
    list.push({ date: key, ...day, sessions: day.minutes ? 1 : 0, books: day.read ? 1 : 0 });
  }
  return { year, days: list };
};
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
// Days and times in the tracker's zone, as the tracker works them out.
const madridDay = (instant: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const madridTime = (instant: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));

// An answer of /api/dashboard as Leído gives it: figures that follow from the
// calendar, the last seven days from it, and every book's days worked out.
function dashboard(parts: { today?: string; days?: Marks; current?: Book | null; recent?: Book[]; stats?: Record<string, number> } = {}) {
  const today = parts.today ?? '2026-12-12';
  const year = Number(today.slice(0, 4));
  const days = parts.days ?? {};
  const own = calendar(year, days);
  const known = new Map([...calendar(year - 1, days).days, ...own.days].map((day) => [day.date, day]));
  const current = parts.current ?? null;
  const recent = parts.recent ?? (current ? [current] : []);
  const past = own.days.filter((day) => day.date <= today);
  let best = 0;
  let run = 0;
  for (const day of past) {
    run = day.read ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let streak = 0;
  for (let day = known.get(today)?.read ? today : shift(today, -1); known.get(day)?.read; day = shift(day, -1)) streak += 1;
  const read = past.filter((day) => day.read);
  const local = (instant: unknown) => (typeof instant === 'string' ? madridDay(instant) : null);
  const listed = [...(current ? [current] : []), ...recent];
  return {
    timeZone: 'Europe/Madrid',
    today,
    year,
    updatedAt: null,
    current,
    stats: {
      year,
      booksFinished: recent.filter((each) => local(each.finishedAt)?.startsWith(`${year}-`)).length,
      daysRead: read.length,
      minutesRead: read.reduce((sum, day) => sum + day.minutes, 0),
      currentStreak: streak,
      longestStreak: best,
      ...parts.stats,
    },
    calendar: own,
    lastWeek: Array.from({ length: 7 }, (_, index) => known.get(shift(today, index - 6))),
    books: listed,
    recent,
    dates: Object.fromEntries(
      listed.map((each) => [
        each.asin,
        {
          startedDay: local(each.startedAt),
          finishedDay: local(each.finishedAt),
          lastReadDay: local(each.lastReadAt),
          lastReadTime: typeof each.lastReadAt === 'string' ? madridTime(each.lastReadAt) : null,
        },
      ]),
    ),
  };
}
// The days the tracker marks for these books: started, finished and last read.
const marked = (...books: Book[]): Marks =>
  Object.fromEntries(
    books
      .flatMap((each) => [each.startedAt, each.finishedAt, each.lastReadAt])
      .filter((instant): instant is string => typeof instant === 'string')
      .map((instant) => [madridDay(instant), { minutes: 0, read: true }]),
  );
const screenOf = (widget: Widget) => one(widget.shadow as FakeElement, 'screen');

test('the element is defined once and observes the documented attributes', () => {
  const widget = registry.get('leido-widget') as unknown as { observedAttributes: string[] };
  assert.ok(widget);
  assert.deepEqual([...widget.observedAttributes].sort(), ['lang', 'layout', 'src', 'theme', 'view']);
  runInThisContext(source);
  assert.equal(registry.get('leido-widget'), widget as unknown);
});

test('the script stays self-contained and never parses data as markup', () => {
  for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\(/, /new Function/, /@import/]) {
    assert.doesNotMatch(source, pattern);
  }
  // The only addresses are the SVG namespace, also inside the inline grain image.
  const addresses = source.match(/https?:\/\/[^\s'"`)]+/g) ?? [];
  assert.ok(addresses.length > 0);
  for (const address of addresses) assert.match(address, /^http:\/\/www\.w3\.org\/2000\/svg$|^https:\/\/your-tracker\.example\/widget\.js$/);
});

test('the current book, from the real API', async () => {
  const root = await mount({ src: base, view: 'current' });
  const shown = visible(root);
  assert.match(shown, /Reading now/);
  assert.match(shown, /Don Quijote de la Mancha/);
  assert.match(shown, /Miguel de Cervantes/);
  assert.match(shown, /42%/);
  assert.match(shown, /11 h 51 min left/);
  // The tracker's day and clock, not the visitor's.
  assert.match(shown, /Last read · 11\u00a0Dec, 21:57/);
  assert.match(shown, /Started · 22\u00a0Nov 2026/);
  assert.match(shown, /Pace · 4\.9%\/h/);
  assert.match(shown, /Last 7 days/);

  const scale = one(root, 'scale');
  assert.equal(scale.getAttribute('role'), 'progressbar');
  assert.equal(scale.getAttribute('aria-valuenow'), '42');
  assert.equal(scale.getAttribute('aria-valuetext'), '42%');
  assert.equal(all(scale, 'tick').length, 9);
  assert.equal(all(scale, 'on').length, 4);

  const days = all(root, 'day');
  assert.equal(days.length, 7);
  // Today, 12 December 2026, is a Saturday and comes last.
  assert.deepEqual(days.map((day) => visible(day)), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  assert.match(one(root, 'bars').getAttribute('aria-label') ?? '', /^Last 7 days\. Sunday: /);

  const cover = one(root, 'cover');
  const [image] = cover.childNodes as FakeElement[];
  assert.equal(image?.tagName, 'IMG');
  assert.equal(image?.getAttribute('src'), `${base}/cover/DEMO000005`);
  assert.equal(image?.getAttribute('alt'), '');
});

test('the year, in Spanish', async () => {
  const root = await mount({ src: base, view: 'stats', lang: 'es' });
  const shown = visible(root);
  assert.match(shown, /Mi año/);
  assert.match(shown, /2026/);
  assert.match(shown, /4libros leídos/);
  assert.match(shown, /de lectura/);
  assert.match(shown, /Racha de \d+ días?/);
  assert.match(shown, /Mejor del año: \d+ días?/);
});

test('every view together, on one screen', async () => {
  const root = await mount({ src: base, view: 'all', lang: 'es' });
  const sections = all(root, 'sec');
  assert.deepEqual(sections.map((section) => section.className.split(' ')[1]), ['current', 'stats', 'heatmap', 'books']);
  for (const section of sections) {
    const label = section.getAttribute('aria-labelledby');
    assert.ok(label);
    let found = false;
    walk(section, (element) => {
      if (element.getAttribute('id') === label) found = true;
    });
    assert.ok(found);
  }
});

test('an unknown view falls back to the current book', async () => {
  const root = await mount({ src: base, view: 'nonsense' });
  assert.equal(all(root, 'sec')[0]?.className.split(' ')[1], 'current');
});

test('the calendar marks unmeasured days and the days still to come', async () => {
  const site = 'https://calendar.example';
  fakeTracker(site, {
    '/api/dashboard': dashboard({
      days: {
        '2026-12-01': { minutes: 12, read: true },
        '2026-12-02': { minutes: 25, read: true },
        '2026-12-03': { minutes: 70, read: true },
        '2026-12-04': { minutes: 0, read: true },
      },
    }),
  });
  const root = await mount({ src: site, view: 'heatmap' });
  assert.match(visible(root), /4 days · 2026/);
  assert.equal(all(root, 'month').length, 12);
  assert.equal(all(root, 'c').filter((cell) => cell.parentNode && (cell.parentNode as FakeElement).className === 'cells').length, 365);
  const cells = all(root, 'cells')[11]?.childNodes as FakeElement[];
  assert.deepEqual(cells.slice(0, 5).map((cell) => cell.className), ['c lo', 'c mid', 'c hi', 'c un', 'c']);
  // Every day is placed from its date: 1 December 2026 is a Tuesday, 12 December a Saturday.
  assert.deepEqual([cells[0]?.style['grid-column'], cells[0]?.style['grid-row']], ['2', '1']);
  assert.deepEqual([cells[11]?.style['grid-column'], cells[11]?.style['grid-row']], ['6', '2']);
  assert.equal(cells[4]?.getAttribute('title'), '5 Dec: no reading');
  // From 13 December on the days have not happened yet.
  assert.ok(cells.slice(12).every((cell) => cell.className === 'c fut'));
  assert.ok(cells.slice(0, 12).every((cell) => cell.className !== 'c fut'));
  const december = all(root, 'month')[11]?.getAttribute('aria-label') ?? '';
  assert.match(december, /^December 2026: 4 reading days\. 1 December, 12 min\. 2 December, 25 min\. 3 December, 1 h 10 min\. 4 December, read, time not measured\.$/);
  assert.match(visible(one(root, 'legend')), /untimed/);
  assert.match(visible(one(root, 'legend')), /future/);
});

test('a week with a day read but not timed shows it apart', async () => {
  const site = 'https://week.example';
  const reading = { ...book, percent: 8.4, percentEstimated: true, lastReadAt: '2026-12-12T09:00:00.000Z' };
  fakeTracker(site, {
    '/api/dashboard': dashboard({
      current: reading,
      days: { '2026-12-08': { minutes: 30, read: true }, '2026-12-10': { minutes: 0, read: true }, '2026-12-12': { minutes: 60, read: true } },
    }),
  });
  const root = await mount({ src: site, view: 'current' });
  const marks = all(root, 'slot').map((slot) => (slot.childNodes[0] as FakeElement).className);
  assert.deepEqual(marks, ['zero', 'zero', '', 'zero', 'untimed', 'zero', '']);
  assert.match(visible(root), /1 h 30 min of reading/);
  assert.match(visible(root), /1 day untimed/);
  assert.match(one(root, 'bars').getAttribute('aria-label') ?? '', /Thursday: read, time not measured/);
  // The day and time last read, as the tracker worked them out.
  assert.match(visible(root), /Last read · 12 Dec, 10:00/);
  // An estimated position stays marked as one, to the eye and to a screen reader.
  assert.match(visible(one(root, 'pct')), /^~8%$/);
  assert.equal(spoken(one(root, 'pct')), 'about 8%');
  assert.ok(one(root, 'scale').classList.contains('est'));
  assert.equal(one(root, 'scale').getAttribute('aria-valuetext'), 'about 8%');
  // No cover image: an outline, and nothing is requested.
  assert.equal(one(root, 'cover').className, 'cover none');
  assert.ok(!requests.some((url) => url.includes('/cover/')));
});

test('the last seven days can reach into last year, from the same answer', async () => {
  const site = 'https://newyear.example';
  fakeTracker(site, {
    '/api/dashboard': dashboard({ today: '2027-01-02', days: { '2027-01-02': { minutes: 30, read: true }, '2026-12-28': { minutes: 40, read: true } } }),
  });
  requests.length = 0;
  const root = await mount({ src: site, view: 'current' });
  assert.match(visible(root), /Not reading anything right now/);
  assert.match(visible(root), /1 h 10 min of reading/);
  assert.deepEqual(requests, [`${site}/api/dashboard`]);
});

test('book titles stay text, however they are written', async () => {
  const site = 'https://evil.example';
  const evil = '<img src=x onerror=alert(1)></style><script>alert(2)</script>';
  const titled = { ...book, title: evil, authors: [evil] };
  fakeTracker(site, { '/api/dashboard': dashboard({ current: titled, days: marked(titled) }) });
  const root = await mount({ src: site, view: 'all' });
  const titles = [...all(root, 'title'), ...all(root, 't')];
  assert.equal(titles.length, 2);
  for (const title of titles) {
    assert.equal(title.childNodes.length, 1);
    assert.ok(title.childNodes[0] instanceof FakeText);
    assert.equal(title.textContent, evil);
  }
  let scripts = 0;
  walk(root, (element) => {
    if (element.tagName === 'SCRIPT' || (element.tagName === 'IMG' && element.getAttribute('src') === 'x')) scripts += 1;
  });
  assert.equal(scripts, 0);
});

test('long titles keep their full text for tooltips and screen readers', async () => {
  const site = 'https://long.example';
  const title = 'La psicología del dinero: Cómo piensan los ricos, por qué los pobres no lo hacen y otras lecciones atemporales';
  fakeTracker(site, { '/api/dashboard': dashboard({ recent: [{ ...book, title }] }) });
  const root = await mount({ src: site, view: 'books', layout: 'list' });
  const name = one(root, 't');
  assert.equal(name.textContent, title);
  assert.equal(name.getAttribute('title'), title);
});

test('the books: unread ones left out, those in progress first, at most twelve', async () => {
  const site = 'https://books.example';
  const many: Book[] = Array.from({ length: 20 }, (_, index) => ({
    ...book,
    asin: `B${String(index).padStart(9, '0')}`,
    title: `Book ${index}`,
    status: index % 3 === 0 ? 'unread' : index % 3 === 1 ? 'finished' : 'reading',
    finishedAt: index % 3 === 1 ? `2026-0${(index % 9) + 1}-10T20:00:00.000Z` : null,
    lastReadAt: null,
    cover: index === 2 ? '/cover/B000000002' : null,
  }));
  fakeTracker(site, { '/api/dashboard': dashboard({ recent: many, days: marked(...many) }) });
  const root = await mount({ src: site, view: 'books' });
  const tiles = all(root, 'tile');
  assert.equal(tiles.length, 12);
  const names = tiles.map((tile) => one(tile, 't').textContent);
  assert.ok(names.every((name) => Number(name.slice(5)) % 3 !== 0));
  const groups = all(root, 'group').map((group) => group.textContent);
  assert.deepEqual(groups, ['In progress · 6', 'Finished · 6']);
  assert.ok(names.slice(0, 6).every((name) => Number(name.slice(5)) % 3 === 2));
  // Finished ones by date, latest first.
  assert.deepEqual(names.slice(6), ['Book 7', 'Book 16', 'Book 4', 'Book 13', 'Book 1', 'Book 10']);
  assert.deepEqual(tiles.slice(6, 8).map((tile) => visible(one(tile, 'state'))), ['10 Aug', '10 Aug']);
  const [image] = one(tiles[0] as FakeElement, 'cover').childNodes as FakeElement[];
  assert.equal(image?.getAttribute('src'), `${site}/cover/B000000002`);
  // A cover that fails to load turns into the outline.
  image?.dispatch('error');
  assert.equal(one(tiles[0] as FakeElement, 'cover').className, 'cover none');

  const list = await mount({ src: site, view: 'books', layout: 'list' });
  assert.equal(all(list, 'row').length, 12);
});

test('empty states: nothing being read, an empty library, a tracker that is down', async () => {
  const site = 'https://empty.example';
  fakeTracker(site, { '/api/dashboard': dashboard() });
  assert.match(visible(await mount({ src: site, view: 'current' })), /Not reading anything right now/);
  assert.match(visible(await mount({ src: site, view: 'books' })), /No books yet/);
  assert.match(visible(await mount({ src: site, view: 'books', lang: 'es' })), /Todavía no hay libros/);
  fakeTracker('https://down.example', {});
  const down = await mount({ src: 'https://down.example', view: 'stats' });
  assert.match(visible(down), /Reading data is unavailable right now/);
  const downEs = await mount({ src: 'https://down.example', view: 'current', lang: 'es' });
  assert.match(visible(downEs), /Los datos de lectura no están disponibles ahora/);
});

test('every view asks for one answer, and widgets that load together share it', async () => {
  const site = 'https://share.example';
  fakeTracker(site, { '/api/dashboard': dashboard({ stats: { booksFinished: 1, daysRead: 2, minutesRead: 61, currentStreak: 0, longestStreak: 0 } }) });
  requests.length = 0;
  await Promise.all([mount({ src: site, view: 'stats' }), mount({ src: `${site}/`, view: 'all', lang: 'es' })]);
  assert.deepEqual(requests, [`${site}/api/dashboard`]);
  for (const view of ['current', 'stats', 'heatmap', 'books', 'all']) {
    requests.length = 0;
    await mount({ src: site, view });
    assert.deepEqual(requests, [`${site}/api/dashboard`], view);
  }
  const root = await mount({ src: site, view: 'stats' });
  assert.match(visible(root), /1h 1m/);
  assert.match(visible(root), /No streak right now/);
  assert.doesNotMatch(visible(root), /Best this year/);
});
// The stylesheet the widget would adopt. The simulated DOM cannot lay out CSS,
// so these checks guard the rules that the browser checks relied on.
const stylesheet = async (): Promise<string> => {
  const root = await mount({ src: base, view: 'stats' });
  const style = root.childNodes.find((node) => node instanceof FakeElement && node.tagName === 'STYLE');
  assert.ok(style);
  return style.textContent;
};
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector}{`);
  assert.ok(start >= 0, `no rule for ${selector}`);
  return css.slice(start + selector.length + 2, css.indexOf('}', start));
};

test('an answer that is not Leído\'s, or is not whole, shows the notice, not made-up numbers', async () => {
  // A `src` that points at another endpoint gets an unrelated answer.
  const site = 'https://wrong.example';
  fakeTracker(site, { '/api/dashboard': { books: [book] } });
  for (const view of ['current', 'stats', 'heatmap', 'books']) {
    const shown = visible(await mount({ src: site, view }));
    assert.match(shown, /Reading data is unavailable right now/, view);
    assert.doesNotMatch(shown, /undefined|NaN|Not reading|No books/, view);
  }
  type Answer = ReturnType<typeof dashboard> & Record<string, unknown>;
  const whole = dashboard({ current: book, days: marked(book) }) as Answer;
  const cases: [string, (answer: Answer) => unknown][] = [
    ['no current at all', ({ current, ...rest }) => rest],
    ['a book that is not one', (answer) => ({ ...answer, current: { ...book, percent: '50' } })],
    ['figures that are not numbers', (answer) => ({ ...answer, stats: { ...answer.stats, booksFinished: '4' } })],
    ['figures of another year', (answer) => ({ ...answer, stats: { ...answer.stats, year: 2025 } })],
    ['a calendar of another year', (answer) => ({ ...answer, calendar: calendar(2025) })],
    ['a calendar that says another year', (answer) => ({ ...answer, calendar: { ...answer.calendar, year: 2025 } })],
    ['a year that is not today\'s', (answer) => ({ ...answer, year: 2025 })],
    // Another year, whole: what the widget did not ask for.
    ['all of another year', (answer) => ({ ...answer, year: 2025, stats: { ...answer.stats, year: 2025 }, calendar: calendar(2025) })],
    ['today that is not a date', (answer) => ({ ...answer, today: '2026-13-45' })],
    ['six days in the week', (answer) => ({ ...answer, lastWeek: answer.lastWeek.slice(1) })],
    ['a week without today', (answer) => ({ ...answer, lastWeek: answer.lastWeek.slice(0, 6) })],
    ['a week that ends before today', (answer) => ({ ...answer, lastWeek: dashboard({ today: '2026-12-11' }).lastWeek })],
    ['a list entry without a title', (answer) => ({ ...answer, recent: [{ ...book, title: undefined }] })],
    ['a day of a book that is not a date', (answer) => ({ ...answer, dates: { [book.asin]: { ...answer.dates[book.asin], lastReadDay: 'yesterday' } } })],
    ['a time of day that is not one', (answer) => ({ ...answer, dates: { [book.asin]: { ...answer.dates[book.asin], lastReadTime: '25:00' } } })],
    ['no days of the books', ({ dates, ...rest }) => rest],
  ];
  for (const [name, change] of cases) {
    const odd = `https://odd-${name.replace(/\W+/g, '-')}.example`;
    fakeTracker(odd, { '/api/dashboard': change(whole) });
    assert.match(visible(await mount({ src: odd, view: 'all' })), /^\s*Reading nowReading data is unavailable right now$/, name);
  }
});

test('requests keep the browser\'s default credentials and skip its cache', async () => {
  const site = 'https://cookies.example';
  fakeTracker(site, { '/api/dashboard': dashboard() });
  inits.length = 0;
  requests.length = 0;
  await mount({ src: site, view: 'stats' });
  assert.deepEqual(requests, [`${site}/api/dashboard`]);
  assert.equal(inits[0]?.credentials, undefined);
  assert.doesNotMatch(source, /credentials/);
  assert.equal(inits[0]?.cache, 'no-store');
});

test('dates finished another year can wrap, but only before the year', async () => {
  const site = 'https://lastyear.example';
  fakeTracker(site, {
    '/api/dashboard': dashboard({ recent: [{ ...book, title: 'Ubik', status: 'finished', percent: 100, finishedAt: '2024-09-10T20:00:00.000Z', lastReadAt: null }] }),
  });
  const root = await mount({ src: site, view: 'books' });
  assert.equal(visible(one(root, 'state')), '10 Sep 2024');
  assert.match(rule(await stylesheet(), '.tile .state:not(.num)'), /white-space:normal/);
});

test('the widget never sets a minimum width on the page around it', async () => {
  const css = await stylesheet();
  assert.match(rule(css, '.frame'), /width:100%;max-width:460px/);
  assert.match(css.slice(css.indexOf(':host{'), css.indexOf('}', css.indexOf(':host{'))), /min-width:0/);
  // The strut gives the natural width: 20 pieces of 23 px that can wrap.
  assert.match(rule(css, '.strut i'), /display:inline-block;width:23px/);
  const root = await mount({ src: base, view: 'stats' });
  const strut = one(root, 'strut');
  assert.equal(strut.getAttribute('aria-hidden'), 'true');
  assert.equal(strut.childNodes.filter((node) => node instanceof FakeElement).length, 20);
});

test('text stays left to right inside, and titles keep their own direction', async () => {
  assert.match(rule(await stylesheet(), '.device'), /direction:ltr;unicode-bidi:isolate/);
  const site = 'https://rtl.example';
  const arabic = { ...book, title: 'كتاب', authors: ['مؤلف'] };
  fakeTracker(site, { '/api/dashboard': dashboard({ current: arabic, days: marked(arabic) }) });
  const current = await mount({ src: site, view: 'current' });
  assert.equal(one(current, 'title').getAttribute('dir'), 'auto');
  const list = await mount({ src: site, view: 'books', layout: 'list' });
  assert.equal(one(list, 't').getAttribute('dir'), 'auto');
  const names: string[] = [];
  walk(list, (element) => {
    if (element.tagName === 'BDI') names.push(element.textContent);
  });
  assert.deepEqual(names, ['مؤلف']);
});

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

test('days without reading and days to come reach 3:1 in both themes', async () => {
  const css = await stylesheet();
  const themes = [css.slice(css.indexOf(':host{')), css.slice(css.indexOf(':host([theme=dark]){'))];
  for (const theme of themes) {
    const value = (name: string) => theme.match(new RegExp(`--${name}:(#[0-9a-f]{6})`))?.[1] as string;
    assert.ok(contrast(value('idle'), value('bg')) >= 3, `${value('idle')} on ${value('bg')}`);
    assert.ok(contrast(value('fg'), value('idle')) >= 3, `${value('fg')} on ${value('idle')}`);
  }
  assert.match(themes[0] as string, /--idle:#71756f/);
  assert.match(themes[1] as string, /--idle:#797d77/);
  for (const selector of ['.c', '.slot i.zero', '.c.fut::before']) assert.match(rule(css, selector), /var\(--idle\)/, selector);
  // Every past day is a grey square that reading inks over.
  assert.doesNotMatch(rule(css, '.c.lo'), /background:none/);
  assert.match(rule(css, '.c.un'), /var\(--idle\)/);
});

test('the documented colors all reach the widget, and the bezel stays out from behind the screen', async () => {
  const css = await stylesheet();
  const docs = readFileSync(new URL('../docs/embedding.md', import.meta.url), 'utf8');
  const example = docs.slice(docs.indexOf('leido-widget {'), docs.indexOf('}', docs.indexOf('leido-widget {')));
  const names = [...example.matchAll(/--([a-z-]+):/g)].map((match) => match[1]);
  assert.ok(names.length >= 7);
  for (const name of names) assert.match(css, new RegExp(`var\\(--${name}\\b`), name);
  // With --bg: transparent the page must show through the glass: the bezel is a
  // ring painted around the screen, not a background behind it.
  assert.doesNotMatch(rule(css, '.device'), /background/);
  const ring = rule(css, '.device::before');
  assert.match(ring, /linear-gradient\(115deg/);
  assert.match(ring, /mask:linear-gradient\(#000 0 0\) content-box exclude,linear-gradient\(#000 0 0\)/);
});

test('without mask compositing the bezel is flat bands around the screen, never behind it', async () => {
  const css = await stylesheet();
  // The gradient ring only exists where masks can be composited.
  const supports = css.indexOf('@supports (mask-composite:exclude) or (-webkit-mask-composite:xor){');
  assert.ok(supports >= 0);
  const ring = css.indexOf('\n.device::before{');
  assert.ok(ring > supports && ring < css.indexOf('\n}', supports), 'the ring is inside @supports');
  assert.equal(css.split('linear-gradient(115deg').length, 2, 'the gradient appears only in the ring');
  // Elsewhere: four inset bands as wide as the bezel (plus the 4 px under the
  // screen's rounded corners), painted inside the case and not under the glass.
  const device = rule(css, '.device');
  for (const band of ['inset 0 calc(var(--top) + 4px)', 'inset 0 calc(-4px - var(--bottom))', 'inset calc(var(--left) + 4px) 0', 'inset calc(-4px - var(--right)) 0']) {
    assert.ok(device.includes(band), band);
  }
  assert.doesNotMatch(device, /background/);
});

test('covers and the script go anonymously to another origin', async () => {
  const root = await mount({ src: base, view: 'current' });
  const [image] = one(root, 'cover').childNodes as FakeElement[];
  assert.equal(image?.getAttribute('crossorigin'), 'anonymous');
  // Set before src, so the very first request is already anonymous.
  const order = [...(image?.attributes.keys() ?? [])];
  assert.ok(order.indexOf('crossorigin') < order.indexOf('src'));
  for (const file of ['../docs/embedding.md', '../README.md']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    const tags = text.match(/<script src="[^"]*widget\.js"[^>]*>/g) ?? [];
    assert.ok(tags.length > 0, file);
    for (const tag of tags) assert.match(tag, /crossorigin="anonymous"/, file);
  }
});

test('the script and every cover answer CORS requests, without redirects or 304s', async () => {
  const conditional = { headers: { 'If-None-Match': '"x"', 'If-Modified-Since': new Date(0).toUTCString(), Origin: 'https://elsewhere.example' } };
  // A cover image, a drawn placeholder for a book without one, and an unknown book.
  for (const [path, status] of [
    ['/widget.js', 200],
    ['/cover/DEMO000005', 200],
    ['/cover/DEMO000001', 200],
    ['/cover/UNKNOWN000', 404],
  ] as const) {
    const response = await realFetch(base + path, { ...conditional, redirect: 'manual' });
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', path);
    assert.equal(response.headers.get('access-control-allow-credentials'), null, path);
    await response.arrayBuffer();
  }
});

test('both documented palettes keep text and marks readable on their pages', () => {
  const docs = readFileSync(new URL('../docs/embedding.md', import.meta.url), 'utf8');
  const blocks = [...docs.matchAll(/```css\n(leido-widget \{[\s\S]*?\})\n```/g)].map((match) => match[1] as string);
  assert.equal(blocks.length, 2);
  const values = (block: string) => Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]));
  const light = values(blocks[0] as string);
  const dark = { ...light, ...values(blocks[1] as string) };
  // The example sets every property of the widget's own palettes, so neither
  // `theme` nor the visitor's light or dark mode can change any of them.
  const own = (name: string) => [...(source.match(new RegExp(`const ${name} = '([^']+)'`))?.[1] ?? '').matchAll(/--([a-z-]+):/g)].map((match) => match[1]).sort();
  assert.deepEqual(own('LIGHT'), own('DARK'));
  assert.ok(own('LIGHT').length >= 9);
  assert.deepEqual([...(blocks[0] as string).matchAll(/--([a-z-]+):/g)].map((match) => match[1]).sort(), own('LIGHT'));
  assert.match(blocks[0] as string, /--shade: transparent;/);
  assert.deepEqual(Object.keys(values(blocks[1] as string)).sort(), ['border', 'idle', 'muted', 'track']);
  for (const [palette, page, text] of [
    [light, '#ffffff', '#111111'],
    [dark, '#111111', '#ffffff'],
  ] as const) {
    assert.ok(contrast(palette.muted as string, page) >= 4.5, `muted on ${page}`);
    assert.ok(contrast(palette.idle as string, page) >= 3, `idle on ${page}`);
    assert.ok(contrast(text, palette.idle as string) >= 3, `ink on idle, ${page}`);
    assert.ok(contrast(text, palette.track as string) >= 3, `fill against track, ${page}`);
  }
});

test('repeated widgets add no duplicate landmarks', async () => {
  const root = await mount({ src: base, view: 'all' });
  for (const section of all(root, 'sec')) assert.equal(section.tagName, 'ARTICLE');
});

test('a calendar must have every day of its year, in order, each one consistent', async () => {
  type Day = Record<string, unknown>;
  // A whole 2026 answer with one change to its calendar.
  const edited = (change: (days: Day[]) => Day[], today = '2026-12-12') => {
    const answer = dashboard({ today });
    return { ...answer, calendar: { ...answer.calendar, days: change(answer.calendar.days as Day[]) } };
  };
  const at = (date: string) => (day: Day) => day.date === date;
  const replace = (date: string, by: Day) => (days: Day[]) => days.map((day) => (at(date)(day) ? by : day));
  const cases: [string, unknown, RegExp][] = [
    ['minutes only', edited(replace('2026-03-15', { date: '2026-03-15', minutes: 37 })), /unavailable/],
    ['not a date', edited(replace('2026-01-31', { date: '2026-01-42', read: true, minutes: 12 })), /unavailable/],
    ['read as text', edited(replace('2026-02-13', { date: '2026-02-13', read: 'false', minutes: 0 })), /unavailable/],
    ['last year first', edited((days) => [{ date: '2025-12-31', read: true, minutes: 5 }, ...days.slice(0, -1)]), /unavailable/],
    ['minutes on an unread day', edited(replace('2026-02-13', { date: '2026-02-13', read: false, minutes: 30 })), /unavailable/],
    ['sessions on an unread day', edited(replace('2026-02-13', { date: '2026-02-13', read: false, minutes: 0, sessions: 2 })), /unavailable/],
    ['neither read nor sessions', edited(replace('2026-02-13', { date: '2026-02-13', minutes: 0 })), /unavailable/],
    ['a day twice', edited(replace('2026-02-14', { date: '2026-02-13', read: true, minutes: 1 })), /unavailable/],
    // A day left out would move every later one to the wrong weekday.
    ['a day missing', edited((days) => days.filter((day) => !at('2026-12-03')(day))), /unavailable/],
    ['out of order', edited((days) => days.map((day, index) => days[index === 43 ? 44 : index === 44 ? 43 : index] as Day)), /unavailable/],
    ['no days', edited(() => []), /unavailable/],
    // Legitimate: a day read with no measured time, days given only by their sessions.
    ['untimed day', dashboard({ days: { '2026-02-13': { minutes: 0, read: true } } }), /1 day · 2026/],
    [
      'sessions only',
      edited((days) => days.map(({ read, ...day }) => (day.date === '2026-02-13' ? { ...day, minutes: 20, sessions: 1 } : { ...day, sessions: 0 }))),
      /1 day · 2026/,
    ],
    // A leap year has its 29 February, and needs it.
    ['leap year', dashboard({ today: '2028-03-01' }), /0 days · 2028/],
    ['leap year without 29 February', edited((days) => days.filter((day) => !at('2028-02-29')(day)), '2028-03-01'), /unavailable/],
  ];
  for (const [name, answer, expected] of cases) {
    const site = `https://calendar-${name.replace(/\W+/g, '-')}.example`;
    fakeTracker(site, { '/api/dashboard': answer });
    assert.match(visible(await mount({ src: site, view: 'heatmap' })), expected, name);
  }
  // The real calendar passes, every day of it.
  assert.match(visible(await mount({ src: base, view: 'heatmap' })), /\d+ days · 2026/);
});

test('counts read right with one, and long totals fit in both languages', async () => {
  const site = 'https://one.example';
  fakeTracker(site, {
    '/api/dashboard': dashboard({
      days: { '2026-12-12': { minutes: 0, read: true } },
      stats: { booksFinished: 1, daysRead: 1, minutesRead: 1234 * 60 + 56, currentStreak: 1, longestStreak: 1 },
    }),
  });
  const en = visible(await mount({ src: site, view: 'stats' }));
  assert.match(en, /1book finished1day read1234h 56mof reading1-day streak · Best this year: 1 day/);
  const es = visible(await mount({ src: site, view: 'stats', lang: 'es' }));
  assert.match(es, /1libro leído1día leído1234h 56mde lecturaRacha de 1 día · Mejor del año: 1 día/);
  const heatmap = await mount({ src: site, view: 'heatmap' });
  assert.match(visible(heatmap), /1 day · 2026/);
  assert.match(all(heatmap, 'month')[11]?.getAttribute('aria-label') ?? '', /^December 2026: 1 reading day\./);
  // A long total wraps below the others rather than being cut off.
  const css = await stylesheet();
  assert.match(rule(css, '.figs'), /flex-wrap:wrap/);
  assert.match(rule(css, '.fig b'), /white-space:nowrap/);
  assert.doesNotMatch(rule(css, '.fig'), /overflow|ellipsis/);
});

test('the book read now is always among the books listed with it', async () => {
  const site = 'https://busy.example';
  const reading = { ...book, asin: 'B0READING1', title: 'Still reading', lastReadAt: '2026-11-20T20:00:00.000Z' };
  // The twelve latest books, all finished since the one being read was last read.
  const finished = Array.from({ length: 12 }, (_, index) => {
    const at = `2026-12-${String(12 - index).padStart(2, '0')}T08:00:00.000Z`;
    return { ...book, asin: `B0FINISH${String(index).padStart(2, '0')}`, title: `Done ${index}`, status: 'finished', percent: 100, finishedAt: at, lastReadAt: at };
  });
  fakeTracker(site, { '/api/dashboard': dashboard({ current: reading, recent: finished, days: marked(reading, ...finished) }) });
  for (const view of ['all', 'books']) {
    const root = await mount({ src: site, view });
    assert.deepEqual(all(root, 'group').map((group) => visible(group)), ['In progress · 1', 'Finished · 11'], view);
    assert.equal(one(one(root, 'shelf'), 't').textContent, 'Still reading', view);
  }
});

test('a day of a book is named only once it has come and the calendar marks it', async () => {
  const site = 'https://days.example';
  // Read at 0% on a day the tracker does not mark, started on a marked day.
  const zero = { ...book, percent: 0, startedAt: '2026-12-01T20:00:00.000Z', lastReadAt: '2026-12-11T23:30:00.000Z' };
  const finishedLater = { ...book, asin: 'B0LATER001', title: 'Finished tomorrow', status: 'finished', percent: 100, finishedAt: '2026-12-13T08:00:00.000Z', lastReadAt: null };
  const finishedUnmarked = { ...book, asin: 'B0UNMARK01', title: 'Finished, not marked', status: 'finished', percent: 100, finishedAt: '2026-12-05T20:00:00.000Z', lastReadAt: null };
  const finishedLongAgo = { ...book, asin: 'B0LONGAGO1', title: 'Finished long ago', status: 'finished', percent: 100, finishedAt: '2025-03-05T20:00:00.000Z', lastReadAt: null };
  const finishedMarked = { ...book, asin: 'B0MARKED01', title: 'Finished, marked', status: 'finished', percent: 100, finishedAt: '2026-12-06T20:00:00.000Z', lastReadAt: null };
  fakeTracker(site, {
    '/api/dashboard': dashboard({
      current: zero,
      recent: [zero, finishedLater, finishedUnmarked, finishedMarked, finishedLongAgo],
      days: { '2026-12-01': { minutes: 30, read: true }, '2026-12-06': { minutes: 0, read: true }, '2026-12-13': { minutes: 0, read: true } },
    }),
  });
  const root = await mount({ src: site, view: 'all' });
  const shown = visible(root);
  assert.doesNotMatch(shown, /Last read/);
  assert.match(shown, /Started · 1 Dec 2026/);
  const states = Object.fromEntries(all(root, 'tile').map((tile) => [one(tile, 't').textContent, visible(one(tile, 'state'))]));
  assert.deepEqual(
    [states['Finished tomorrow'], states['Finished, not marked'], states['Finished, marked'], states['Finished long ago']],
    ['finished', 'finished', '6 Dec', '5 Mar 2025'],
  );
});

test('the widget never works out a day or a time from an instant', () => {
  // Every day and time drawn comes from the tracker: no time zones, no local formats.
  for (const pattern of [/DateTimeFormat/, /timeZone/, /toLocale/, /getTimezoneOffset/, /getHours|getMinutes|getDate\(\)|getMonth\(\)|getFullYear\(\)/]) {
    assert.doesNotMatch(source, pattern);
  }
  // A Date is only ever made for a calendar date at noon UTC, to count days.
  const dates = source.match(/new Date\([^)]*\)/g) ?? [];
  assert.ok(dates.length > 0);
  for (const date of dates) assert.match(date, /new Date\(`\$\{\w+\}T12:00:00Z`\)|new Date\(Date\.UTC\(/, date);
});

// Loads that overlap. One answer per load, and one rule: a widget draws and
// keeps only the answer of its latest load, for the `src` it still has,
// arriving while it is on the page.
const pctOf = (widget: Widget) => visible(all(screenOf(widget), 'pct')[0] ?? new FakeElement());
// A tracker whose reading can move on, and whose next answer can be held back.
function movingTracker(site: string) {
  const state = { percent: 42, held: null as Promise<void> | null };
  fakeTracker(site, {
    '/api/dashboard': async () => {
      const reading = { ...book, percent: state.percent };
      const answer = dashboard({ current: reading, days: marked(reading) });
      const held = state.held;
      state.held = null;
      if (held) await held;
      return answer;
    },
  });
  // Holds the next answer, as the tracker gives it now, until released.
  const hold = () => {
    const opened = gate();
    state.held = opened.promise;
    return opened.resolve;
  };
  return { state, hold };
}

test('a new src clears the screen at once, and says it is loading, in the language asked for', async () => {
  const site = 'https://first.example';
  const other = 'https://second.example';
  movingTracker(site);
  const second = movingTracker(other);
  second.state.percent = 72;
  const widget = create({ src: site, view: 'current' });
  await settle();
  assert.equal(pctOf(widget), '42%');
  const release = second.hold();
  widget.setAttribute('src', other);
  widget.setAttribute('lang', 'es');
  await settle(2);
  assert.equal(screenOf(widget).getAttribute('aria-busy'), 'true');
  assert.match(visible(screenOf(widget)), /^\s*LeyendoCargando…$/);
  assert.equal(pctOf(widget), '');
  release();
  await settle();
  assert.equal(screenOf(widget).getAttribute('aria-busy'), null);
  assert.match(pctOf(widget), /^72\s?%$/);
});

test('an answer for a src no longer asked for is dropped, and changes of look never ask', async () => {
  const site = 'https://overlap.example';
  const other = 'https://overlap-other.example';
  const first = movingTracker(site);
  const second = movingTracker(other);
  second.state.percent = 72;
  const release = first.hold();
  const widget = create({ src: site, view: 'all' });
  await settle(3);
  widget.setAttribute('src', other);
  await settle();
  assert.equal(pctOf(widget), '72%');
  // The first answer arrives: its load was replaced, so nothing of it is kept.
  release();
  await settle();
  assert.equal(pctOf(widget), '72%');
  // View, theme, language and layout draw the same answer again, without asking, at any age.
  requests.length = 0;
  Date.now = () => now.getTime() + 3_600_000;
  try {
    for (const [name, value] of [['theme', 'dark'], ['view', 'current'], ['lang', 'es'], ['layout', 'list'], ['view', 'books'], ['view', 'all']]) {
      widget.setAttribute(name as string, value as string);
      await settle(2);
    }
  } finally {
    Date.now = () => now.getTime();
  }
  assert.deepEqual(requests, []);
  assert.match(pctOf(widget), /^72\s?%$/);
  assert.equal(all(screenOf(widget), 'row').length, 1);
});

test('changes of look leave a notice or a drawing as it is, without asking', async () => {
  // A tracker that does not answer: the notice is said again in the new language.
  fakeTracker('https://gone.example', {});
  const gone = create({ src: 'https://gone.example', view: 'all' });
  await settle();
  requests.length = 0;
  for (const [name, value] of [['theme', 'dark'], ['lang', 'es'], ['layout', 'list'], ['view', 'stats']]) {
    gone.setAttribute(name as string, value as string);
    await settle(2);
  }
  assert.deepEqual(requests, []);
  assert.match(visible(screenOf(gone)), /^\s*Mi añoLos datos de lectura no están disponibles ahora$/);
  // A drawn widget whose tracker then stops answering keeps every section.
  let up = true;
  fakeTracker('https://flaky.example', { '/api/dashboard': () => (up ? dashboard({ current: book, days: marked(book) }) : undefined) });
  const flaky = create({ src: 'https://flaky.example', view: 'all' });
  await settle();
  up = false;
  for (const [name, value] of [['theme', 'dark'], ['lang', 'es'], ['layout', 'list'], ['view', 'current'], ['view', 'all']]) {
    flaky.setAttribute(name as string, value as string);
    await settle(2);
  }
  assert.equal(asked('https://flaky.example'), 1);
  assert.equal(all(screenOf(flaky), 'sec').length, 4);
  assert.doesNotMatch(visible(screenOf(flaky)), /disponibles/);
});

test('a change of language or view while loading is drawn by that load, without asking again', async () => {
  const site = 'https://lang.example';
  const { hold } = movingTracker(site);
  const release = hold();
  requests.length = 0;
  const widget = create({ src: site, view: 'current' });
  await settle(3);
  widget.setAttribute('lang', 'es');
  widget.setAttribute('view', 'stats');
  await settle(3);
  assert.match(visible(screenOf(widget)), /^\s*Mi añoCargando…$/);
  release();
  await settle();
  assert.match(visible(screenOf(widget)), /Mi año/);
  assert.equal(asked(site), 1);
});

test('a widget taken off the page keeps nothing that arrives, and asks again when put back', async () => {
  const site = 'https://removed.example';
  const { hold } = movingTracker(site);
  let release = hold();
  requests.length = 0;
  const widget = create({ src: site, view: 'all' });
  await settle(3);
  disconnect(widget);
  release();
  await settle();
  assert.equal(asked(site), 1);
  assert.match(visible(screenOf(widget)), /Loading/);
  connect(widget);
  await settle();
  assert.equal(asked(site), 2);
  assert.equal(pctOf(widget), '42%');
  // Taken off and put back: drawn as it was, nothing asked.
  disconnect(widget);
  connect(widget);
  await settle();
  assert.equal(asked(site), 2);
  // Taken off and put back while its answer is on the way: that answer is drawn, once.
  const again = movingTracker('https://moved.example');
  release = again.hold();
  const moved = create({ src: 'https://moved.example', view: 'current' });
  await settle(3);
  disconnect(moved);
  connect(moved);
  await settle(3);
  release();
  await settle();
  assert.equal(asked('https://moved.example'), 1);
  assert.equal(pctOf(moved), '42%');
});

test('widgets that mount together share one request; one that mounts later asks again', async () => {
  const site = 'https://together.example';
  const { state, hold } = movingTracker(site);
  const release = hold();
  requests.length = 0;
  const first = create({ src: site, view: 'all' });
  const second = create({ src: site, view: 'current' });
  // A third one put on the page by a later task, while the first answer is
  // still on its way: it gets an answer of its own moment.
  let third: Widget | null = null;
  setTimeout(() => {
    state.percent = 72;
    third = create({ src: site, view: 'current' });
  }, 0);
  await settle(3);
  release();
  await settle();
  assert.equal(asked(site), 2);
  assert.deepEqual([pctOf(first), pctOf(second), pctOf(third as unknown as Widget)], ['42%', '42%', '72%']);
});

test('of two loads for one src, the earlier answer never replaces the later one', async () => {
  const site = 'https://back-and-forth.example';
  const other = 'https://back-and-forth-other.example';
  const first = movingTracker(site);
  movingTracker(other);
  // The first answer, at 42%, is held back; the widget goes to another src and back.
  const release = first.hold();
  const widget = create({ src: site, view: 'current' });
  await settle(3);
  widget.setAttribute('src', other);
  await settle(3);
  first.state.percent = 72;
  widget.setAttribute('src', site);
  await settle();
  assert.equal(pctOf(widget), '72%');
  release();
  await settle();
  assert.equal(pctOf(widget), '72%');
  // Drawn again in another language: still the later answer.
  widget.setAttribute('lang', 'es');
  await settle();
  assert.match(visible(screenOf(widget)), /Leyendo/);
  assert.equal(pctOf(widget), '72%');
  assert.equal(asked(site), 2);
});
