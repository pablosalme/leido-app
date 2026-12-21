import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { Worker } from 'node:worker_threads';
import { escapeXml } from '../src/cards.ts';
import { loadConfig } from '../src/config.ts';
import { type Db, kvSet, loadPollState, openDb, savePollState } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';
import { recordProgress, upsertBook } from '../src/tracker.ts';

const now = new Date('2026-12-12T12:00:00Z');
const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid', LEIDO_ADMIN_TOKEN: 'a-long-admin-token', LEIDO_PUBLIC: '1' });
const db = openDb(':memory:');
seedDemo(db, config, now);
db.prepare("UPDATE books SET title = 'Tom & Jerry <script>' WHERE asin = 'DEMO000005'").run();
db.prepare("INSERT INTO covers VALUES ('DEMO000005', 'image/png', ?, ?)").run(new Uint8Array([1, 2, 3]), now.toISOString());

const server = createApp({ db, config, now: () => now });
let base = '';
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const get = (path: string, init?: RequestInit) => fetch(base + path, init);

test('public JSON endpoints describe the reading', async () => {
  const current = (await (await get('/api/current')).json()) as { book: { asin: string; percent: number; cover: string } };
  assert.equal(current.book.asin, 'DEMO000005');
  assert.equal(Math.round(current.book.percent), 42);
  assert.equal(current.book.cover, '/cover/DEMO000005');

  const year = (await (await get('/api/stats?year=2026')).json()) as { booksFinished: number; daysRead: number; minutesRead: number };
  assert.equal(year.booksFinished, 4);
  assert.ok(year.daysRead > 30 && year.minutesRead > 0);

  const cal = (await (await get('/api/calendar')).json()) as { year: number; days: unknown[] };
  assert.equal(cal.year, 2026);
  assert.equal(cal.days.length, 365);

  const finished = (await (await get('/api/books?status=finished')).json()) as { books: unknown[] };
  assert.equal(finished.books.length, 4);

  const detail = (await (await get('/api/books/DEMO000002')).json()) as { book: { daysToFinish: number }; sessions: unknown[]; progress: unknown[] };
  assert.ok(detail.sessions.length > 0 && detail.progress.length > 0 && detail.book.daysToFinish > 0);

  const response = await get('/api/summary');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal((await get('/api/books/NOPE')).status, 404);
});

test('cards are SVG, embed the cover and escape book titles', async () => {
  const response = await get('/card/current.svg?lang=es&theme=dark');
  assert.match(response.headers.get('content-type') ?? '', /^image\/svg\+xml/);
  assert.match(response.headers.get('cache-control') ?? '', /max-age=300/);
  const svg = await response.text();
  assert.ok(svg.includes('Leyendo ahora'));
  assert.ok(svg.includes('Tom &amp; Jerry &lt;script&gt;') && !svg.includes('<script>'));
  assert.ok(svg.includes('data:image/png;base64,AQID'));
  assert.equal(escapeXml(`"'<&>`), '&quot;&#39;&lt;&amp;&gt;');

  for (const path of ['/card/stats.svg', '/card/heatmap.svg?year=2026']) {
    const card = await (await get(path)).text();
    assert.ok(card.startsWith('<svg') && card.trimEnd().endsWith('</svg>'), path);
  }
  // A mark for every day of the year, and the days after today are still to come.
  const heatmap = await (await get('/card/heatmap.svg')).text();
  assert.equal(heatmap.match(/class="d[0-3uf]"/g)?.length, 365);
  assert.equal(heatmap.match(/class="df"/g)?.length, 19);
  // The current card shows the last seven days, and the year card its months.
  const current = await (await get('/card/current.svg')).text();
  assert.equal(current.match(/ font-size="13" class="b mono m"/g)?.length, 7);
  assert.ok((await (await get('/card/stats.svg?year=2026')).text()).includes('>Days per month</text>'));
});

test('the shelf shows every book as a cover, drawn when there is no image', async () => {
  const shelf = await (await get('/card/books.svg?lang=es')).text();
  assert.ok(shelf.startsWith('<svg') && shelf.includes('>LECTURAS</text>'));
  assert.equal(shelf.match(/<g><title>/g)?.length, 5, 'one tile per started or finished book');
  assert.equal(shelf.match(/<image /g)?.length, 1, 'the one book with a cover image');
  assert.ok(shelf.indexOf('Tom &amp; Jerry') < shelf.indexOf('Solaris'), 'the book in progress comes first');
  assert.equal((await (await get('/card/books.svg?status=finished&limit=2')).text()).match(/<g><title>/g)?.length, 2);

  // Other ways to show the same data.
  const list = await (await get('/card/books.svg?layout=list&limit=3')).text();
  assert.ok(list.includes('Tom &amp; Jerry') && list.includes('Miguel de Cervantes'));
  const year = await (await get('/card/books.svg?status=finished&year=2026&lang=es')).text();
  assert.ok(year.includes('Terminados en 2026') && !year.includes('Tom &amp; Jerry'));
  // The year chosen stays in the header, however narrow the grid.
  const narrow = await (await get('/card/books.svg?status=finished&year=2026&columns=3&lang=es')).text();
  assert.ok(/>(4 libros · )?2026<\/text>/.test(narrow) && !narrow.includes('…'));
  assert.equal((await (await get('/card/books.svg?status=finished&year=2019')).text()).includes('No books yet'), true);
  const poster = await (await get('/card/current.svg?style=poster')).text();
  assert.ok(poster.includes('width="260"') && poster.includes('data:image/png;base64,AQID'));
  const badge = await (await get('/card/badge.svg?lang=es')).text();
  assert.ok(badge.includes('height="36"') && badge.includes('>Leyendo</text>') && badge.includes('Tom &amp; Jerry'));

  // Colors from the address are only accepted as plain hex.
  const blue = await (await get('/card/stats.svg?accent=2563eb&frame=0')).text();
  assert.ok(blue.includes('--accent:#2563eb'));
  const framed = await (await get('/card/stats.svg')).text();
  for (const part of ['url(#metal)', 'url(#key)', 'class="led"']) {
    assert.ok(framed.includes(part), `cards are drawn on a reader by default: ${part}`);
    assert.ok(!blue.includes(part), `frame=0 drops the device and leaves its screen: ${part}`);
  }
  const hostile = await (await get('/card/stats.svg?accent=red;}</style><script>')).text();
  assert.ok(!hostile.includes('<script>') && !hostile.includes('red;'));

  const drawn = await get('/cover/DEMO000002');
  assert.match(drawn.headers.get('content-type') ?? '', /^image\/svg\+xml/);
  assert.ok((await drawn.text()).includes('Solaris'));
  assert.equal((await get('/cover/NOPE')).status, 404);
});

test('reading time: a year or all time, each book, and a card', async () => {
  type Time = {
    period: { year: number | null };
    minutes: number;
    averages: { minutesPerReadingDay: number | null };
    books: { finished: number; counted: number; averageDaysToFinish: number | null; fastest: { asin: string } | null };
    rhythm: { byHour: unknown[]; byWeekday: unknown[] };
    notes: string[];
  };
  const response = await get('/api/time?year=2026');
  assert.match(response.headers.get('cache-control') ?? '', /max-age=60/);
  const year = (await response.json()) as Time;
  const summary = (await (await get('/api/stats?year=2026')).json()) as { minutesRead: number; minutesPerDayRead: number };
  assert.equal(year.period.year, 2026);
  assert.equal(year.minutes, summary.minutesRead);
  assert.equal(year.averages.minutesPerReadingDay, summary.minutesPerDayRead);
  assert.deepEqual([year.books.finished, year.books.counted], [4, 4]);
  assert.equal(year.books.fastest?.asin, 'DEMO000004');
  assert.deepEqual([year.rhythm.byHour.length, year.rhythm.byWeekday.length], [24, 7]);
  assert.ok(year.notes.length > 0);
  const all = (await (await get('/api/time?year=all')).json()) as Time;
  assert.equal(all.period.year, null);
  assert.equal(all.minutes, year.minutes, 'every demo session is in 2026');
  assert.equal(((await (await get('/api/time?year=2019')).json()) as Time).averages.minutesPerReadingDay, null);

  const detail = (await (await get('/api/books/DEMO000002')).json()) as {
    book: { readingMinutes: number; daysToFinish: number };
    time: { readFromStart: boolean; minutes: number; calendarDays: number; estimatedTotalMinutes: number; byHour: unknown[] };
  };
  assert.equal(detail.time.minutes, detail.book.readingMinutes);
  assert.equal(detail.time.calendarDays, detail.book.daysToFinish);
  assert.ok(detail.time.readFromStart && detail.time.estimatedTotalMinutes > 0 && detail.time.byHour.length === 24);

  const card = await get('/card/time.svg?lang=es&theme=dark');
  assert.match(card.headers.get('content-type') ?? '', /^image\/svg\+xml/);
  const svg = await card.text();
  assert.ok(svg.startsWith('<svg') && svg.trimEnd().endsWith('</svg>'));
  assert.ok(svg.includes('Tiempo de lectura en 2026') && svg.includes('días por libro'));
  const allTime = await (await get('/card/time.svg?year=all')).text();
  assert.ok(allTime.includes('aria-label="Reading time, all time: ') && allTime.includes('>all time</text>'), 'the period is shown and read aloud');
  assert.ok((await (await get('/card/time.svg?year=2019')).text()).includes('No reading time measured yet'));
});

test('admin endpoints need the token; hiding a book removes it everywhere', async () => {
  assert.equal((await get('/api/admin/status')).status, 401);
  const auth = { Authorization: 'Bearer a-long-admin-token' };
  const status = (await (await get('/api/admin/status', { headers: auth })).json()) as { registered: boolean; books: number };
  assert.deepEqual({ registered: status.registered, books: status.books }, { registered: false, books: 5 });

  const hide = await get('/api/admin/books/DEMO000005', {
    method: 'PATCH',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ hidden: true }),
  });
  assert.equal(hide.status, 200);
  assert.equal(((await (await get('/api/current')).json()) as { book: unknown }).book, null);
  assert.equal((await get('/cover/DEMO000005')).status, 404);
  assert.equal((await get('/api/books/DEMO000005')).status, 404);
  assert.ok(!(await (await get('/card/current.svg')).text()).includes('Tom'));
  assert.ok(!(await (await get('/api/time?year=all')).text()).includes('Tom'));
});

test('the widget and the home page are served', async () => {
  assert.match(await (await get('/widget.js')).text(), /customElements\.define\('leido-widget'/);
  const share = await get('/share.js');
  assert.match(share.headers.get('content-type') ?? '', /^text\/javascript/);
  assert.match(await share.text(), /LeidoShare/);
  assert.match(await (await get('/')).text(), /id="card-list"/);
  assert.equal((await get('/api/current', { method: 'DELETE' })).status, 405);
});

// Assets a page would load from elsewhere: scripts, styles, images, fonts.
const external = /(?:src|href)=["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import/i;

test('the home page draws the reading from the API and keeps every way to share it', async () => {
  const response = await get('/');
  assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
  const html = await response.text();
  assert.ok(!external.test(html), 'everything the page needs is in the page');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html), 'book data is only ever added as text');

  // The dashboard: the reader's four panels, filled from one answer of the public API.
  for (const id of ['now', 'week-bars', 'fig-books', 'month-bars', 'book-groups', 'months', 'notice', 'retry']) {
    assert.ok(html.includes(`id="${id}"`), `dashboard part ${id}`);
  }
  assert.ok(html.includes("const DASHBOARD = '/api/dashboard';"));
  // Without JavaScript only the explanation shows, not a loading message that never ends.
  assert.ok(html.includes('<div id="notice" class="notice" role="status" aria-live="polite" hidden>'));
  assert.deepEqual([...html.matchAll(/getJson\(([^)]*)\)/g)].map((call) => call[1]), ['DASHBOARD', 'path'], 'asks for nothing else');
  // States that need their own mark or message.
  for (const part of ['mark unknown', 'mark future', 'percentEstimated', 'nocover', 'firstTitle', 'errorTitle', 'nothingNow', 'nothingYear']) {
    assert.ok(html.includes(part), `handles ${part}`);
  }
  assert.ok(html.includes('line-clamp: 2'), 'long titles stop after two lines');
  assert.ok(html.includes('prefers-color-scheme: dark') && html.includes('prefers-reduced-motion'));
  assert.ok(html.includes("es: {") && html.includes('?lang=es'), 'English and Spanish');
  // The answer is asked of the server, never of a cache that may hold an older one,
  // and trying again also reloads the gallery's previews.
  assert.ok(html.includes("cache: 'no-store'"));
  assert.match(html, /\$\('retry'\)\.addEventListener\('click', \(\) => \{\s+refreshPreviews\(\);\s+load\(\);/);

  // Sharing: cards, the widget, MCP and the JSON routes, each with its anchor.
  for (const anchor of ['share', 'cards', 'widget', 'agents', 'json']) {
    assert.ok(html.includes(`id="${anchor}"`) && html.includes(`href="#${anchor}"`), anchor);
  }
  for (const part of ['id="widget-list"', 'id="mcp"', 'data-copy="mcp"', 'id="api"', '<script src="/widget.js" crossorigin="anonymous">', "createElement('leido-widget')"]) {
    assert.ok(html.includes(part), part);
  }
  // The embed snippet people copy, as the widget documents it: the script is fetched without cookies.
  assert.ok(html.includes('snippet(`<script src="${base}/widget.js" crossorigin="anonymous" defer><\\/script>`)'));
  for (const card of ['/card/current.svg', '/card/current.svg?style=poster', '/card/badge.svg', '/card/books.svg?layout=list&limit=5', '/card/books.svg?status=all&limit=48&columns=8', '/card/stats.svg', '/card/heatmap.svg', '/card/time.svg', '/card/stats.svg?accent=2563eb&frame=0']) {
    assert.ok(html.includes(`'${card}'`), card);
  }
});

test('the favicon is an SVG that loads nothing else', async () => {
  const response = await get('/favicon.svg');
  assert.match(response.headers.get('content-type') ?? '', /^image\/svg\+xml/);
  const svg = await response.text();
  assert.ok(svg.startsWith('<svg') && svg.trimEnd().endsWith('</svg>') && !external.test(svg));
});

type Day = { date: string; read: boolean; minutes: number; sessions: number };
type ListedBook = { asin: string; status: string; finishedAt: string | null; lastReadAt: string | null; cover: string | null };
type YearStats = { year: number; booksFinished: number; daysRead: number; finished: { asin: string; finishedAt: string }[] };
type PageModel = {
  dayKind(day: Day, today: string): string;
  lastWeek(days: Day[], today: string): { date: string; minutes: number; unknown: boolean }[];
  perMonth(days: Day[], today: string): number[];
  readingOfYear(books: ListedBook[]): ListedBook[];
  finishedOfYear(stats: YearStats, books: ListedBook[]): (ListedBook & { finishedAt: string })[];
  figureSize(text: string): string;
};

// The home page's own arithmetic, run as the browser runs it.
function pageModel(html: string): PageModel {
  const code = html.match(/<script id="leido-model">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(code, 'the page keeps its arithmetic in a script of its own');
  return runInNewContext(`${code}\nLeidoModel`) as PageModel;
}

test('the home page counts the year the way the summary does, even for a book first seen finished', async () => {
  const own = openDb(':memory:');
  seedDemo(own, config, now);
  // Already at 100% when Leído first saw it: Amazon's sync time puts it in
  // 2026, but there is no history to say when it was finished.
  const seen = new Date('2026-06-01T10:00:00Z');
  upsertBook(own, { asin: 'SEEN000001', title: 'Read long ago', authors: ['Someone'], coverUrl: null, percent: 100, kind: 'EBOOK', origin: 'PURCHASE' }, seen);
  recordProgress(own, config, { asin: 'SEEN000001', percent: 100, position: null, syncTime: new Date('2026-05-30T21:00:00Z'), device: null }, seen);
  own.prepare("INSERT INTO covers VALUES ('DEMO000002', 'image/png', ?, ?)").run(new Uint8Array([1, 2, 3]), now.toISOString());
  // A day read for an unknown length of time.
  own.prepare("INSERT INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, source) VALUES ('DEMO000001', '2026-07-15T19:00:00Z', '2026-07-15T19:00:00Z', 0, NULL, NULL, 'poll')").run();
  const app = createApp({ db: own, config, now: () => now });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const read = async <T>(path: string) => (await (await fetch(at + path)).json()) as T;
  try {
    const model = pageModel(await (await fetch(`${at}/`)).text());
    const stats = await read<YearStats>('/api/stats');
    const { books } = await read<{ books: ListedBook[] }>(`/api/books?year=${stats.year}`);
    const { days } = await read<{ days: Day[] }>('/api/calendar');
    const today = (await read<{ period: { to: string } }>('/api/time')).period.to;

    const undated = books.find((book) => book.asin === 'SEEN000001');
    assert.deepEqual([undated?.status, undated?.finishedAt, undated?.lastReadAt?.slice(0, 4)], ['finished', null, '2026'], 'the case from the review');
    const finished = model.finishedOfYear(stats, books);
    assert.equal(finished.length, stats.booksFinished, '"Finished · n" and "books finished" agree');
    assert.ok(finished.every((book) => book.finishedAt.startsWith('2026') && book.status === 'finished'));
    assert.ok(!finished.some((book) => book.asin === 'SEEN000001'), 'a book with no finish date belongs to no year');
    assert.equal(finished.find((book) => book.asin === 'DEMO000002')?.cover, '/cover/DEMO000002', 'covers come from the book list');
    assert.deepEqual(model.readingOfYear(books).map((book) => book.asin), ['DEMO000005']);

    // Every day gets one mark, and the unknown-length day its own.
    const kinds = new Map(days.map((day) => [day.date, model.dayKind(day, today)]));
    assert.equal(kinds.get('2026-07-15'), 'unknown');
    assert.equal(kinds.get('2026-07-14'), 'none');
    assert.ok(days.filter((day) => day.date > today).every((day) => kinds.get(day.date) === 'future'));
    assert.ok(days.filter((day) => day.minutes >= 40).every((day) => kinds.get(day.date) === 'high'));
    assert.equal(model.perMonth(days, today).reduce((sum, count) => sum + count, 0), stats.daysRead, 'months add up to the days read');
    const week = model.lastWeek(days, today);
    assert.deepEqual([week.length, week.at(-1)?.date], [7, today]);
    assert.deepEqual(model.lastWeek([], '2027-01-03').map((day) => day.date)[0], '2026-12-28', 'the week can start the year before');

    assert.deepEqual(['34h 57m', '100h 05m', '1019h 59m'].map(model.figureSize), ['', 'medium', 'small']);
  } finally {
    app.close();
  }
});

// What the home page says, in both languages, as the browser reads it.
function pageText(html: string): Record<'en' | 'es', { nothingYear(year: number): string }> {
  const code = html.match(/<script id="leido-text">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(code, 'the page keeps its words in a script of its own');
  return runInNewContext(`${code}\nLeidoText`) as Record<'en' | 'es', { nothingYear(year: number): string }>;
}

test('an empty book list never says that nothing was read', async () => {
  const own = openDb(':memory:');
  const progress = (percent: number, at: string, previous: string | null = null) =>
    recordProgress(own, config, { asin: 'AGAIN00001', percent, position: null, syncTime: null, device: null }, new Date(at), previous ? new Date(previous) : null);
  // Finished in 2025, then read again for 25 minutes in 2026.
  upsertBook(own, { asin: 'AGAIN00001', title: 'Read twice', authors: ['Someone'], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, new Date('2025-03-01T20:00:00Z'));
  progress(0, '2025-03-01T20:00:00Z');
  progress(50, '2025-03-02T20:30:00Z', '2025-03-02T20:00:00Z');
  progress(100, '2025-03-03T20:30:00Z', '2025-03-03T20:00:00Z');
  progress(3, '2026-12-01T20:00:00Z');
  progress(8, '2026-12-01T20:25:00Z', '2026-12-01T20:00:00Z');
  // And one first seen finished, with no finish date (the earlier review's case).
  const seen = new Date('2026-06-01T10:00:00Z');
  upsertBook(own, { asin: 'SEEN000001', title: 'Read long ago', authors: ['Someone'], coverUrl: null, percent: 100, kind: 'EBOOK', origin: 'PURCHASE' }, seen);
  recordProgress(own, config, { asin: 'SEEN000001', percent: 100, position: null, syncTime: new Date('2026-05-30T21:00:00Z'), device: null }, seen);

  const app = createApp({ db: own, config, now: () => now });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const read = async <T>(path: string) => (await (await fetch(at + path)).json()) as T;
  try {
    const html = await (await fetch(`${at}/`)).text();
    const model = pageModel(html);
    const words = pageText(html);
    const stats = await read<YearStats & { minutesRead: number }>('/api/stats');
    const { books } = await read<{ books: ListedBook[] }>(`/api/books?year=${stats.year}`);
    assert.equal(books.find((book) => book.asin === 'AGAIN00001')?.finishedAt?.slice(0, 4), '2025');
    assert.deepEqual([stats.minutesRead, stats.booksFinished], [25, 0], 'the summary shows the reading again');
    assert.ok(stats.daysRead >= 1);
    // Neither book is in progress or finished this year, so the list is empty...
    assert.deepEqual([model.readingOfYear(books).length, model.finishedOfYear(stats, books).length], [0, 0]);
    // ...and its message says exactly that, without claiming nothing was read.
    assert.equal(words.en.nothingYear(2026), 'No books in progress or finished in 2026.');
    assert.equal(words.es.nothingYear(2026), 'Sin libros en curso ni terminados en 2026.');
    for (const text of [words.en.nothingYear(2026), words.es.nothingYear(2026)]) assert.doesNotMatch(text, /\bread\b|lectura|leído/i);
  } finally {
    app.close();
  }
});

/* ---------- Every panel of the home page agrees with every other ---------- */

type ViewBook = {
  asin: string;
  status: string;
  percent: number | null;
  percentEstimated: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  lastReadAt: string | null;
};
type DatedBook = ViewBook & { ahead: { lastRead: boolean; started: boolean; finished: boolean } };
type FullStats = YearStats & { minutesRead: number; currentStreak: number; longestStreak: number };
type Dashboard = {
  timeZone: string;
  today: string;
  year: number;
  updatedAt: string | null;
  current: ViewBook | null;
  stats: FullStats;
  calendar: { year: number; days: Day[] };
  lastWeek: Day[];
  books: ListedBook[];
  recent: unknown[];
  dates: Record<string, { startedDay: string | null; finishedDay: string | null; lastReadDay: string | null; lastReadTime: string | null }>;
};
type PageView = {
  notice: 'first' | null;
  year: number;
  today: string;
  timeZone: string;
  updatedAt: string | null;
  firstRun: boolean;
  current: DatedBook | null;
  inProgress: DatedBook[];
  finished: DatedBook[];
  week: { date: string; minutes: number; unknown: boolean }[];
  weekMinutes: number;
  weekUnknown: number;
  booksFinished: number;
  daysRead: number;
  minutesRead: number;
  streak: { current: number; best: number; since: string | null };
  months: number[];
  marks: { date: string; kind: string; minutes: number }[];
  activityDays: number;
};
type Shown = { state: 'loading' | 'failed'; view?: undefined } | { state: 'loaded'; view: PageView };
type GetJson = (path: string) => Promise<unknown>;
type FullModel = {
  DASHBOARD: string;
  view(dashboard: Dashboard): PageView;
  loader(getJson: GetJson, show: (shown: Shown) => void): () => Promise<void>;
  galleryLinks(year: number | null): { cards: string[]; api: string[] };
};

const dayIn = (instant: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const wasRead = (day: Day) => day.read || day.minutes > 0 || day.sessions > 0;
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
// Out of the page's context, so the objects compare like this test's own.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// The real app on a clock the test moves, with the page's own model.
async function served(own: Db, clock: { at: Date }) {
  const app = createApp({ db: own, config, now: () => clock.at });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const html = await (await fetch(`${at}/`)).text();
  const getJson: GetJson = async (path) => {
    const response = await fetch(at + path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.json();
  };
  return { model: pageModel(html) as unknown as FullModel, html, at, getJson, close: () => app.close() };
}

// Each part of the dashboard is exactly what its own route says at the same moment.
async function assertSameAsRoutes(label: string, getJson: GetJson, dashboard: Dashboard, query: string): Promise<void> {
  const where = (what: string) => `${label}: ${what}`;
  const read = <T>(path: string) => getJson(path) as Promise<T>;
  const { year, today } = dashboard;
  const thisYear = Number(today.slice(0, 4));
  const [summary, current, stats, calendar, books, timeOfYear, timeNow, ownYear, lastYear] = await Promise.all([
    read<{ current: ViewBook | null; stats: FullStats; recent: unknown[]; updatedAt: string | null }>(`/api/summary${query}`),
    read<{ book: ViewBook | null }>('/api/current'),
    read<FullStats>(`/api/stats${query}`),
    read<{ year: number; days: Day[] }>(`/api/calendar${query}`),
    read<{ books: ListedBook[] }>(`/api/books?year=${year}`),
    read<{ timeZone: string; minutes: number; period: { year: number } }>(`/api/time?year=${year}`),
    read<{ timeZone: string; period: { year: number; to: string } }>('/api/time'),
    read<{ days: Day[] }>(`/api/calendar?year=${thisYear}`),
    read<{ days: Day[] }>(`/api/calendar?year=${thisYear - 1}`),
  ]);
  assert.deepEqual([dashboard.timeZone, dashboard.today, thisYear], [timeNow.timeZone, timeNow.period.to, timeNow.period.year], where('the tracker\'s zone and today'));
  assert.equal(dashboard.year, stats.year, where('the year asked for'));
  assert.deepEqual(dashboard.current, current.book, where('current = /api/current'));
  assert.deepEqual(dashboard.current, summary.current, where('current = summary'));
  assert.deepEqual(dashboard.stats, stats, where('stats = /api/stats'));
  assert.deepEqual(dashboard.stats, summary.stats, where('stats = summary'));
  assert.deepEqual(dashboard.calendar, calendar, where('calendar = /api/calendar'));
  assert.deepEqual(dashboard.books, books.books, where('books = /api/books?year='));
  assert.deepEqual([dashboard.recent, dashboard.updatedAt], [summary.recent, summary.updatedAt], where('recent and updatedAt = summary'));
  assert.equal(dashboard.stats.minutesRead, timeOfYear.minutes, where('minutes = /api/time'));
  const week = [...lastYear.days, ...ownYear.days].filter((day) => day.date > shift(today, -7) && day.date <= today);
  assert.deepEqual(dashboard.lastWeek, week, where('the last seven days = the calendars of their years'));
  // The reader's own days and time of each book's dates, for every book in the answer.
  const listed = [...(dashboard.current ? [dashboard.current] : []), ...dashboard.books, ...dashboard.recent] as ViewBook[];
  assert.deepEqual(Object.keys(dashboard.dates).sort(), [...new Set(listed.map((book) => book.asin))].sort(), where('dates for every book'));
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: dashboard.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const days = new Map([...lastYear.days, ...ownYear.days, ...calendar.days].map((day) => [day.date, day]));
  for (const book of listed) {
    const dates = dashboard.dates[book.asin];
    assert.deepEqual(
      dates,
      {
        startedDay: book.startedAt && dayIn(book.startedAt),
        finishedDay: book.finishedAt && dayIn(book.finishedAt),
        lastReadDay: book.lastReadAt && dayIn(book.lastReadAt),
        lastReadTime: book.lastReadAt && clock.format(new Date(book.lastReadAt)),
      },
      where(`dates of ${book.asin}`),
    );
    // The calendar marks as read the day a book was started, the day it was
    // finished, and the day it was last read once past 0%.
    for (const day of [dates?.startedDay, dates?.finishedDay, (book.percent ?? 0) > 0 ? dates?.lastReadDay : null]) {
      const mark = day ? days.get(day) : undefined;
      if (mark) assert.ok(wasRead(mark), where(`${book.asin}: ${day} is a day read`));
    }
  }
}

// The dashboard at `clock`, checked against the routes it stands for, and what the page makes of it.
async function pageAt(own: Db, clock: Date, label = clock.toISOString(), query = ''): Promise<{ view: PageView; dashboard: Dashboard }> {
  const page = await served(own, { at: clock });
  try {
    const response = await fetch(`${page.at}/api/dashboard${query}`);
    assert.deepEqual(
      [response.status, response.headers.get('cache-control'), response.headers.get('access-control-allow-origin')],
      [200, 'no-store', '*'],
      `${label}: public, and never stored`,
    );
    const dashboard = (await response.json()) as Dashboard;
    await assertSameAsRoutes(label, page.getJson, dashboard, query);
    return { dashboard, view: plain(page.model.view(dashboard)) };
  } finally {
    page.close();
  }
}

// Within one drawn view, every fact two panels share is the same.
function assertDrawnConsistent(label: string, view: PageView): void {
  const where = (what: string) => `${label}: ${what}`;
  if (view.current) {
    const listed = view.inProgress.find((book) => book.asin === view.current?.asin);
    assert.ok(listed, where('the current book is among the books in progress'));
    assert.deepEqual([listed.percent, listed.lastReadAt], [view.current.percent, view.current.lastReadAt], where('with the same figures'));
  }
  assert.equal(view.finished.length, view.booksFinished, where('"Finished · n" matches "books finished"'));
  const read = view.marks.filter((mark) => mark.kind !== 'none' && mark.kind !== 'future');
  assert.equal(read.length, view.daysRead, where('calendar marks match the days read'));
  assert.equal(view.marks.filter((mark) => mark.kind !== 'future').reduce((sum, mark) => sum + mark.minutes, 0), view.minutesRead, where('minutes match'));
  assert.equal(view.months.reduce((sum, count) => sum + count, 0), view.daysRead, where('the months add up to the days read'));
  assert.equal(view.activityDays, view.daysRead, where('the Activity header is the days read'));
}

// Every place where two parts of the page state something about the same fact.
function assertAgrees(label: string, page: { view: PageView; dashboard: Dashboard }): void {
  const { view, dashboard } = page;
  const where = (what: string) => `${label}: ${what}`;
  assertDrawnConsistent(label, view);
  const { stats } = dashboard;
  assert.deepEqual([view.year, view.today, view.timeZone], [dashboard.year, dashboard.today, dashboard.timeZone], where('one year, one today, one zone: the tracker\'s'));

  assert.ok(view.inProgress.every((book) => book.status === 'reading'), where('in progress means being read'));
  assert.deepEqual(view.finished.map((book) => book.asin).sort(), stats.finished.map((book) => book.asin).sort());
  assert.ok(view.finished.every((book) => book.finishedAt && dayIn(book.finishedAt).startsWith(`${view.year}-`)), where('finished this year'));

  // Days: only days after today are days to come; months match their marks.
  assert.ok(view.marks.every((mark) => (mark.kind === 'future') === (mark.date > view.today)), where('days to come'));
  const read = view.marks.filter((mark) => mark.kind !== 'none' && mark.kind !== 'future');
  view.months.forEach((count, month) => {
    assert.equal(count, read.filter((mark) => Number(mark.date.slice(5, 7)) === month + 1).length, where(`month ${month + 1} matches its marks`));
  });

  // The last seven days agree with the calendar on every day.
  const marks = new Map(view.marks.map((mark) => [mark.date, mark]));
  const week = new Map(dashboard.lastWeek.map((day) => [day.date, day]));
  assert.deepEqual([view.week.length, view.week.at(-1)?.date], [7, view.today]);
  for (const day of view.week) {
    const mark = marks.get(day.date);
    const source = mark ? { minutes: mark.minutes } : week.get(day.date);
    assert.ok(source, where(`${day.date} is in a calendar`));
    assert.equal(day.minutes, source.minutes, where(`${day.date} minutes`));
    if (mark) assert.equal(day.unknown, mark.kind === 'unknown', where(`${day.date} time unknown`));
  }

  // Book dates: on a read day when they are not after today, flagged as a
  // clock mismatch when they are.
  const dated = (instant: string | null, flagged: boolean, what: string) => {
    if (!instant) return assert.equal(flagged, false, where(`${what}: nothing to flag`));
    const date = dayIn(instant);
    assert.equal(flagged, date > view.today, where(`${what} on ${date} is flagged only when after ${view.today}`));
    const mark = marks.get(date);
    if (mark && date <= view.today) assert.notEqual(mark.kind, 'none', where(`${what} on ${date} is a read day`));
    const shown = view.week.find((day) => day.date === date);
    if (shown && what.endsWith('last read')) assert.ok(shown.minutes > 0 || shown.unknown, where(`${what} is read in the strip`));
  };
  if (view.current) {
    dated(view.current.lastReadAt, view.current.ahead.lastRead, 'the current book last read');
    dated(view.current.startedAt, view.current.ahead.started, 'the current book started');
  }
  for (const book of view.finished) dated(book.finishedAt, book.ahead.finished, `${book.asin} finished`);

  // Streaks: as the API gives them; a streak longer than the year's reading
  // days says since when, and every day of it is read.
  assert.deepEqual([view.streak.current, view.streak.best], [stats.currentStreak, stats.longestStreak], where('streak and best as the API gives them'));
  if (view.streak.since) assert.ok(view.streak.since < `${view.year}-01-01` && view.streak.current > stats.daysRead, where('"since" only for a streak from last year'));
  else assert.ok(view.streak.current <= stats.daysRead, where('a streak inside the year fits in its days read'));
  const days = new Map([...dashboard.lastWeek, ...dashboard.calendar.days].map((day) => [day.date, day]));
  const todayDay = days.get(view.today);
  const end = todayDay && wasRead(todayDay) ? view.today : shift(view.today, -1);
  for (let back = 0; back < view.streak.current; back += 1) {
    const day = days.get(shift(end, -back));
    if (day) assert.ok(wasRead(day), where(`streak day ${day.date} is read`));
  }
  if (view.streak.since) assert.equal(view.streak.since, shift(end, 1 - view.streak.current), where('"since" is the first day of the streak'));

  if (view.firstRun) assert.deepEqual([view.current, view.inProgress.length, view.finished.length, view.daysRead], [null, 0, 0, 0]);
}

const demoAt = (seededAt: Date) => {
  const own = openDb(':memory:');
  seedDemo(own, config, seededAt);
  return own;
};
const at = (iso: string) => new Date(iso);

test('the dashboard is every route at one moment, and no two panels of the page disagree, in every edge case', async () => {
  const check = async (label: string, own: Db, clock: string, query = '') => {
    const page = await pageAt(own, at(clock), label, query);
    if (page.view.notice !== 'first') assertAgrees(label, page);
    return page;
  };

  await check('the demo', demoAt(now), now.toISOString());
  // Another year, asked for: its own numbers, today's week.
  const past = await check('the year before, asked for', demoAt(now), now.toISOString(), '?year=2025');
  assert.deepEqual([past.dashboard.year, past.dashboard.today, past.view.streak.current], [2025, '2026-12-12', 0]);
  assert.equal((await pageAt(demoAt(now), now, 'a year out of range', '?year=1999')).dashboard.year, 2026, 'the same default as the other routes');

  // Across New Year: the current book is from December.
  const january = await check('3 January', demoAt(now), '2027-01-03T10:00:00Z');
  assert.deepEqual([january.view.year, january.view.current?.asin, january.view.inProgress[0]?.asin], [2027, 'DEMO000005', 'DEMO000005']);
  assert.ok(january.dashboard.lastWeek.some((day) => day.date < '2027-01-01'), 'the week reaches into December');
  const midnight = await check('just past midnight on New Year in Madrid', demoAt(now), '2026-12-31T23:30:00Z');
  assert.deepEqual([midnight.view.year, midnight.view.today], [2027, '2027-01-01']);

  // Readings dated after the clock.
  const later = await check('readings dated after today', demoAt(at('2027-01-03T12:00:00Z')), '2026-12-20T12:00:00Z');
  assert.ok(later.dashboard.calendar.days.some((day) => day.date > later.view.today && wasRead(day)), 'the case is exercised');

  // Sixty days without reading: no current book, the book still in progress.
  const idle = await check('60 days without reading', demoAt(at('2026-09-01T12:00:00Z')), '2026-12-13T12:00:00Z');
  assert.equal(idle.view.current, null);
  assert.deepEqual(idle.view.inProgress.map((book) => book.asin), ['DEMO000005']);

  // A finished book read again, and one first seen finished.
  const reread = openDb(':memory:');
  const progress = (percent: number, when: string, previous: string | null = null) =>
    recordProgress(reread, config, { asin: 'AGAIN00001', percent, position: null, syncTime: null, device: null }, at(when), previous ? at(previous) : null);
  upsertBook(reread, { asin: 'AGAIN00001', title: 'Read twice', authors: [], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, at('2025-03-01T20:00:00Z'));
  progress(0, '2025-03-01T20:00:00Z');
  progress(50, '2025-03-02T20:30:00Z', '2025-03-02T20:00:00Z');
  progress(100, '2025-03-03T20:30:00Z', '2025-03-03T20:00:00Z');
  progress(3, '2026-12-01T20:00:00Z');
  progress(8, '2026-12-01T20:25:00Z', '2026-12-01T20:00:00Z');
  upsertBook(reread, { asin: 'SEEN000001', title: 'Read long ago', authors: [], coverUrl: null, percent: 100, kind: 'EBOOK', origin: 'PURCHASE' }, at('2026-06-01T10:00:00Z'));
  recordProgress(reread, config, { asin: 'SEEN000001', percent: 100, position: null, syncTime: at('2026-05-30T21:00:00Z'), device: null }, at('2026-06-01T10:00:00Z'));
  const again = await check('a reread and a book first seen finished', reread, '2026-12-02T12:00:00Z');
  assert.deepEqual([again.view.current, again.view.inProgress.length, again.view.finished.length, again.view.weekMinutes], [null, 0, 0, 25]);

  // A hidden book is nowhere.
  const hidden = demoAt(now);
  hidden.prepare("UPDATE books SET hidden = 1 WHERE asin = 'DEMO000005'").run();
  const hiddenPage = await check('a hidden book', hidden, now.toISOString());
  assert.ok(!JSON.stringify([hiddenPage.dashboard, hiddenPage.view]).includes('DEMO000005'));

  // A document whose length is a guess: estimated in both places.
  const estimated = demoAt(now);
  estimated.prepare("UPDATE books SET kind = 'PDOC', estimated = 1 WHERE asin = 'DEMO000005'").run();
  const estimatedPage = await check('an estimated document', estimated, now.toISOString());
  assert.deepEqual([estimatedPage.view.current?.percentEstimated, estimatedPage.view.inProgress[0]?.percentEstimated], [true, true]);

  // Days known only from Amazon's streaks: read, for an unknown time.
  const streaks = openDb(':memory:');
  kvSet(streaks, 'insights', { currentStreak: { start: '2026-12-08', end: '2026-12-12' }, longestStreak: null });
  const known = await check("days known only from Amazon's streaks", streaks, now.toISOString());
  assert.deepEqual([known.view.daysRead, known.view.weekUnknown, known.view.streak.current, known.view.firstRun], [5, 5, 5, false]);

  // A streak that began last year: the year's best stays what the API says,
  // the day the streak ends included, and the streak says since when.
  const spanning = openDb(':memory:');
  kvSet(spanning, 'insights', { currentStreak: { start: '2026-12-29', end: '2027-01-02' }, longestStreak: null });
  const streakOn = async (day: string) => (await check(`a streak from last year, on ${day}`, spanning, `${day}T12:00:00Z`)).view.streak;
  assert.deepEqual(await streakOn('2027-01-02'), { current: 5, best: 2, since: '2026-12-29' });
  assert.deepEqual(await streakOn('2027-01-03'), { current: 5, best: 2, since: '2026-12-29' });
  assert.deepEqual(await streakOn('2027-01-04'), { current: 0, best: 2, since: null });

  // Book dates after the tracker's today, from a clock out of step: the
  // API's counts stand, and the dates say they are out of step.
  const ahead = demoAt(now);
  const seen = at('2026-12-12T22:59:00Z');
  upsertBook(ahead, { asin: 'AHEAD00001', title: 'Synced ahead', authors: [], coverUrl: null, percent: 30, kind: 'EBOOK', origin: 'PURCHASE' }, seen);
  recordProgress(ahead, config, { asin: 'AHEAD00001', percent: 30, position: null, syncTime: at('2026-12-12T23:01:00Z'), device: null }, seen);
  const aheadPage = await check('a sync time two minutes ahead, across midnight', ahead, '2026-12-12T22:59:30Z');
  assert.deepEqual([aheadPage.view.today, aheadPage.view.current?.asin, aheadPage.view.current?.ahead.lastRead], ['2026-12-12', 'AHEAD00001', true]);
  const rollback = openDb(':memory:');
  upsertBook(rollback, { asin: 'BACK000001', title: 'Finished later', authors: [], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, at('2026-12-11T20:00:00Z'));
  recordProgress(rollback, config, { asin: 'BACK000001', percent: 0, position: null, syncTime: null, device: null }, at('2026-12-11T20:00:00Z'));
  recordProgress(rollback, config, { asin: 'BACK000001', percent: 100, position: null, syncTime: null, device: null }, at('2026-12-12T20:30:00Z'), at('2026-12-12T20:00:00Z'));
  const back = await check('a clock set back after finishing a book', rollback, '2026-12-10T12:00:00Z');
  assert.deepEqual([back.view.booksFinished, back.view.daysRead, back.view.finished[0]?.ahead.finished], [1, 0, true]);

  // An empty library that has been read, and the very first run.
  const empty = openDb(':memory:');
  savePollState(empty, { ...loadPollState(empty), lastSuccessAt: now.toISOString() });
  const emptyPage = await check('an empty library', empty, now.toISOString());
  assert.deepEqual([emptyPage.view.firstRun, emptyPage.view.inProgress.length, emptyPage.view.daysRead], [false, 0, 0]);
  assert.equal((await check('the first run', openDb(':memory:'), now.toISOString())).view.notice, 'first');
});

// Another process writing to the same database file: each transaction moves
// one book on by 0.01 points and one minute of reading, and records the sync
// in the same transaction, so in every committed state the three agree.
const WRITER = `
const { workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(workerData.path);
db.exec('PRAGMA busy_timeout = 5000');
const flags = new Int32Array(workerData.flags);
const at = (k) => new Date(workerData.t0 + k * 60000).toISOString();
const book = db.prepare("UPDATE books SET percent = ?, last_read_at = ? WHERE asin = 'RACE000001'");
const session = db.prepare("INSERT INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, source) VALUES ('RACE000001', ?, ?, 60000, ?, ?, 'poll')");
const synced = db.prepare("UPDATE kv SET value = json_set(value, '$.lastSuccessAt', ?) WHERE key = 'pollState'");
for (let k = 1; k < 10000 && Atomics.load(flags, 0) === 0; k += 1) {
  db.exec('BEGIN IMMEDIATE');
  book.run(k / 100, at(k));
  session.run(at(k - 1), at(k), (k - 1) / 100, k / 100);
  synced.run(at(k));
  db.exec('COMMIT');
  Atomics.store(flags, 1, k);
}
db.close();
`;

test('the dashboard reads one committed state while another process writes to the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leido-dashboard-'));
  const own = openDb(dir);
  const t0 = Date.parse('2026-12-01T08:00:00Z');
  const minute = (k: number) => new Date(t0 + k * 60_000).toISOString();
  // A large library, so reading it takes long enough for writes to land meanwhile.
  own.exec('BEGIN');
  const add = own.prepare('INSERT INTO books (asin, title, first_seen_at, percent, last_read_at) VALUES (?, ?, ?, ?, ?)');
  for (let index = 0; index < 2200; index += 1) add.run(`SHELF${String(index).padStart(5, '0')}`, `Book ${index}`, minute(-100), null, null);
  add.run('RACE000001', 'Being read', minute(0), 0, minute(0));
  own.exec('COMMIT');
  savePollState(own, { ...loadPollState(own), lastSuccessAt: minute(0) });
  assert.equal((own.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'wal');

  const app = createApp({ db: own, config, now: () => now });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const flags = new Int32Array(new SharedArrayBuffer(8));
  const writer = new Worker(WRITER, { eval: true, workerData: { path: join(dir, 'leido.db'), flags: flags.buffer, t0 } });
  const stopped = once(writer, 'exit');
  try {
    while (Atomics.load(flags, 1) < 3) await new Promise((resolve) => setTimeout(resolve, 5));
    const seen: [number, number, number][] = [];
    for (let request = 0; request < 10; request += 1) {
      const dashboard = (await (await fetch(`${at}/api/dashboard`)).json()) as Dashboard;
      const book = dashboard.books.find((candidate) => candidate.asin === 'RACE000001') as ListedBook & { percent: number; readingMinutes: number };
      seen.push([Math.round(book.percent * 100), book.readingMinutes, (Date.parse(dashboard.updatedAt ?? '') - t0) / 60_000]);
    }
    assert.ok(new Set(seen.map(([moves]) => moves)).size > 1, `the writer committed while the dashboard was read: ${JSON.stringify(seen)}`);
    for (const [moves, minutes, sync] of seen) {
      assert.deepEqual([minutes, sync], [moves, moves], `progress, reading time and sync of one committed state: ${JSON.stringify(seen)}`);
    }
    // Nothing is left open on the tracker's connection.
    assert.equal(own.isTransaction, false);
  } finally {
    Atomics.store(flags, 0, 1);
    await stopped;
    app.close();
    own.close();
    for (const file of ['leido.db', 'leido.db-wal', 'leido.db-shm']) if (existsSync(join(dir, file))) unlinkSync(join(dir, file));
    rmdirSync(dir);
  }
});

test('the dashboard\'s read transaction always ends, and never nests with another', async () => {
  const own = demoAt(now);
  const app = createApp({ db: own, config, now: () => now });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const status = async (path: string) => (await fetch(at + path)).status;
  try {
    assert.equal(await status('/api/dashboard'), 200);
    assert.equal(own.isTransaction, false, 'closed after an answer');

    // A connection already inside a transaction: the route reads within it and leaves it to its owner.
    own.exec('BEGIN');
    assert.equal(await status('/api/dashboard'), 200);
    assert.equal(own.isTransaction, true, 'the outer transaction is not ended by the route');
    own.exec('ROLLBACK');

    // A client that goes away: the reads never wait on the network, so they have already ended.
    const gone = new AbortController();
    const request = fetch(`${at}/api/dashboard`, { signal: gone.signal }).catch(() => null);
    gone.abort();
    await request;
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(own.isTransaction, false, 'closed after a client left');

    // A read that fails half way: rolled back, and the connection works as before.
    own.exec('ALTER TABLE observations RENAME TO observations_away');
    const logged = console.error;
    console.error = () => {};
    try {
      assert.equal(await status('/api/dashboard'), 500);
    } finally {
      console.error = logged;
    }
    assert.equal(own.isTransaction, false, 'rolled back after a failure');
    own.exec('ALTER TABLE observations_away RENAME TO observations');
    kvSet(own, 'after', true);
    assert.deepEqual([await status('/api/dashboard'), await status('/api/summary')], [200, 200]);
  } finally {
    app.close();
  }
});

test('the page draws from exactly one answer, whatever happens between or during requests', async () => {
  // An empty library that has synced, then a poll lands as soon as the
  // dashboard has answered: what is drawn is that one answer, whole.
  const clock = { at: now };
  const own = openDb(':memory:');
  savePollState(own, { ...loadPollState(own), lastSuccessAt: '2026-12-12T09:00:00Z' });
  const page = await served(own, clock);
  try {
    const asked: string[] = [];
    let poll = () => {};
    const getJson: GetJson = async (path) => {
      asked.push(path);
      const answer = await page.getJson(path);
      poll();
      return answer;
    };
    const shown: Shown[] = [];
    const load = page.model.loader(getJson, (state) => shown.push(plain(state)));
    poll = () => {
      upsertBook(own, { asin: 'NEW0000001', title: 'Just started', authors: [], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, at('2026-12-12T11:40:00Z'));
      recordProgress(own, config, { asin: 'NEW0000001', percent: 0, position: null, syncTime: null, device: null }, at('2026-12-12T11:40:00Z'));
      recordProgress(own, config, { asin: 'NEW0000001', percent: 35, position: null, syncTime: null, device: null }, at('2026-12-12T11:59:00Z'), at('2026-12-12T11:45:00Z'));
      poll = () => {};
    };
    await load();
    const before = shown.at(-1)?.view;
    assert.ok(before);
    assertDrawnConsistent('before the poll', before);
    assert.deepEqual([before.current, before.daysRead, before.inProgress.length], [null, 0, 0], 'the moment before the poll, and only it');
    await load();
    const afterPoll = shown.at(-1)?.view;
    assert.ok(afterPoll);
    assertDrawnConsistent('after the poll', afterPoll);
    assert.deepEqual([afterPoll.current?.percent, afterPoll.daysRead, afterPoll.inProgress.map((book) => book.percent)], [35, 1, [35]]);
    assert.deepEqual(shown.map((state) => state.state), ['loading', 'loaded', 'loading', 'loaded']);
    assert.deepEqual(asked, ['/api/dashboard', '/api/dashboard'], 'one request a load');

    // Midnight between two moments: each view has its own today and its own streak.
    const spanning = openDb(':memory:');
    kvSet(spanning, 'insights', { currentStreak: { start: '2026-12-29', end: '2027-01-02' }, longestStreak: null });
    const night = { at: at('2027-01-03T22:59:00Z') };
    const late = await served(spanning, night);
    try {
      const views: PageView[] = [];
      const loadLate = late.model.loader(late.getJson, (state) => { if (state.view) views.push(plain(state.view)); });
      await loadLate();
      night.at = at('2027-01-03T23:00:30Z');
      await loadLate();
      assert.deepEqual(views.map((view) => [view.today, view.streak.current, view.streak.best]), [['2027-01-03', 5, 2], ['2027-01-04', 0, 2]]);
    } finally {
      late.close();
    }
  } finally {
    page.close();
  }
});

test('loading shows one load at a time: a late answer or failure never replaces a newer one', async () => {
  const page = await served(demoAt(now), { at: now });
  try {
    const answer = await page.getJson(page.model.DASHBOARD);
    // Answers that arrive when the test says.
    const pending: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
    const getJson: GetJson = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
    const shown: string[] = [];
    const load = page.model.loader(getJson, (state) => shown.push(state.state === 'loaded' ? `loaded ${state.view.daysRead}` : state.state));

    // A slow answer: only "loading" until it comes, nothing drawn in parts.
    const first = load();
    assert.deepEqual(shown, ['loading']);
    // Trying again before it comes: the newer answer is drawn, the late one ignored.
    const second = load();
    pending[1]?.resolve(plain(answer));
    await second;
    pending[0]?.resolve({ ...plain(answer as Dashboard), stats: { ...(answer as Dashboard).stats, daysRead: 1 } });
    await first;
    assert.deepEqual(shown, ['loading', 'loading', 'loaded 59']);

    // A late failure does not replace a newer view either; a failure that is the latest shows as one.
    shown.length = 0;
    const third = load();
    const fourth = load();
    pending[3]?.resolve(plain(answer));
    await fourth;
    pending[2]?.reject(new Error('500'));
    await third;
    assert.deepEqual(shown, ['loading', 'loading', 'loaded 59']);
    shown.length = 0;
    const fifth = load();
    pending[4]?.reject(new Error('500'));
    await fifth;
    // An answer the page cannot read is a failure too, not a page drawn in parts.
    const sixth = load();
    pending[5]?.resolve({ error: 'internal error' });
    await sixth;
    assert.deepEqual(shown, ['loading', 'failed', 'loading', 'failed']);
  } finally {
    page.close();
  }
});

test('the first run names the tracker\'s year everywhere, across New Year', async () => {
  const page = await served(openDb(':memory:'), { at: at('2027-01-01T10:00:00Z') });
  try {
    const shown: Shown[] = [];
    await page.model.loader(page.getJson, (state) => shown.push(plain(state)))();
    const view = shown.at(-1)?.view;
    assert.deepEqual([view?.notice, view?.year, view?.today], ['first', 2027, '2027-01-01']);
    const links = plain(page.model.galleryLinks(2027));
    assert.equal(links.cards[5], '/card/books.svg?status=finished&year=2027');
    assert.deepEqual(links.api.filter((path) => path.includes('year=')), ['/api/stats?year=2027', '/api/time?year=2027', '/api/calendar?year=2027']);
    // Before the tracker has answered, the gallery names no year at all: the routes use the tracker's own.
    const yearless = plain(page.model.galleryLinks(null));
    assert.deepEqual([yearless.cards[5], yearless.api.filter((path) => path.includes('year='))], ['/card/books.svg?status=finished', []]);
    const names = pageText(page.html) as unknown as Record<'en' | 'es', { cardNames: (string | ((year: number | null) => string))[] }>;
    const finishedIn = (lang: 'en' | 'es', year: number | null) => (names[lang].cardNames[5] as (year: number | null) => string)(year);
    assert.deepEqual([finishedIn('en', 2027), finishedIn('es', 2027), finishedIn('en', null), finishedIn('es', null)], ['Finished in 2027', 'Terminados en 2027', 'Finished books', 'Libros terminados']);
    // The page names the year in the gallery before it shows any notice, and
    // takes every date from the answer: never the browser's clock or zone.
    const drawing = page.html.slice(page.html.indexOf('function show('));
    const named = drawing.indexOf('drawYearParts(view.year)');
    assert.ok(named > 0 && named < drawing.indexOf("view.notice === 'first'"));
    assert.doesNotMatch(page.html, /new Date\(\)|Date\.now\(\)|getFullYear|getTimezoneOffset|resolvedOptions/);
    assert.ok(drawing.indexOf('useZone(view.timeZone)') < drawing.indexOf('shortDate(view.today)'));
  } finally {
    page.close();
  }
});

test('what the page says agrees with what it shows', async () => {
  type Words = {
    nothingNow: string;
    nothingHint: string;
    record: string;
    leftAbout: string;
    booksFinished(n: number): string;
    daysRead(n: number): string;
    days(n: number): string;
    readingDays(n: number): string;
    unknownDays(n: number): string;
    daysYear(n: number, year: number): string;
    mismatch: string;
    mismatchNote: string;
  };
  const words = pageText(await (await get('/')).text()) as unknown as Record<'en' | 'es', Words>;
  // No current book does not mean nothing is in progress or nothing was read.
  assert.equal(words.en.nothingNow, 'No unfinished book read in the last 60 days.');
  assert.equal(words.es.nothingNow, 'No has leído ningún libro pendiente en los últimos 60 días.');
  // Opening a book is not enough: Leído has to see it move.
  for (const lang of ['en', 'es'] as const) assert.doesNotMatch(words[lang].nothingHint, /\bopen|\babre/i);
  // The year's best, under the name the widget and the cards use.
  assert.deepEqual([words.en.record, words.es.record], ['Best this year', 'Mejor del año']);
  // A clock mismatch is marked briefly next to the date and explained in a
  // note of its panel, which the mark points to, so it needs no hover.
  assert.deepEqual([words.en.mismatch, words.es.mismatch], ['clock mismatch', 'desfase de reloj']);
  assert.ok(words.en.mismatchNote.startsWith('Clock mismatch:') && words.es.mismatchNote.startsWith('Desfase de reloj:'));
  const html = await (await get('/')).text();
  for (const id of ['current-clocknote', 'books-clocknote']) assert.ok(html.includes(`id="${id}" class="clocknote" hidden`), id);
  assert.ok(html.includes("el('span', { class: 'mismatch', 'aria-describedby': note"));
  assert.equal([...html.matchAll(/mismatch\(book\.ahead\.\w+, '(\w+-clocknote)'\)/g)].length, 3, 'every mark points to its panel\'s note');
  assert.doesNotMatch(html, /mismatchTitle|tabIndex/);
  // Time left that agrees with minutes and with hours.
  assert.equal(words.es.leftAbout, 'Tiempo restante aprox.');
  // Counted labels agree in number with their count.
  assert.deepEqual([1, 2].map((n) => words.en.booksFinished(n)), ['book finished', 'books finished']);
  assert.deepEqual([1, 2].map((n) => words.en.daysRead(n)), ['day read', 'days read']);
  assert.deepEqual([1, 2].map((n) => words.es.booksFinished(n)), ['libro leído', 'libros leídos']);
  assert.deepEqual([1, 2].map((n) => words.es.daysRead(n)), ['día leído', 'días leídos']);
  for (const lang of ['en', 'es'] as const) {
    for (const key of ['days', 'readingDays', 'unknownDays'] as const) {
      assert.notEqual(words[lang][key](1), words[lang][key](2).replace('2', '1'), `${lang}.${key} has a singular`);
    }
    assert.notEqual(words[lang].daysYear(1, 2026), words[lang].daysYear(2, 2026).replace('2 ', '1 '), `${lang}.daysYear has a singular`);
  }
});
