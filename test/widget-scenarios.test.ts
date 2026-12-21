import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { type Db, kvSet, openDb } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { createApp } from '../src/server.ts';
import { addDays, dayKey } from '../src/stats.ts';
import { applyInsights, recordProgress, upsertBook } from '../src/tracker.ts';
import { all, create, FakeElement, gate, mount, one, pause, settle, spoken, visible, type Widget } from './widget-dom.ts';

// The widget against the real app, with the clock set to awkward moments.
// Each load asks for one answer, /api/dashboard, and draws every view from it.
// Several places in the widget state the same fact; in every scenario each
// pair must agree, and now does by construction:
//   P1  the book read now and its entry among the books in progress
//   P2  a percentage and its estimated mark (text, scale, screen reader, list)
//   P3  days read in the year and the days marked on the calendar
//   P4  the streak and the best run this year, and the calendar
//   P5  time read in the year and the minutes on the calendar
//   P6  the last seven days and the calendar, also across the new year
//   P7  books finished this year and the finished books dated this year
//   P8  the day and time last read, as the tracker worked them out, and the
//       mark for that day: named only once it has come and the calendar marks it
//   P9  the day a book was started and the mark for that day
//   P10 the days books were finished and the marks for those days
const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid' });
const ZONE = 'Europe/Madrid';
const realFetch = globalThis.fetch;
const realNow = Date.now;
// One endpoint can be made to fail, for every tracker in this file, and the
// next answer for one can be held back after the tracker has given it.
let failing: string | null = null;
let holding: { path: string; until: Promise<void> } | null = null;
// Every request the widget makes to a tracker, and every answer it is given.
const asked: string[] = [];
const given: Answer[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  if (path.startsWith('/api/')) asked.push(path);
  if (failing && path === failing) return new Response('{"error":"down"}', { status: 500 });
  const response = await realFetch(input, init);
  if (path === '/api/dashboard' && response.ok) given.push((await response.clone().json()) as Answer);
  if (holding?.path === path) {
    const { until } = holding;
    holding = null;
    await until;
  }
  return response;
}) as typeof fetch;
after(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (date: string) => `${Number(date.slice(8))}\u00a0${MONTHS[Number(date.slice(5, 7)) - 1]}`;
const pad = (value: number) => String(value).padStart(2, '0');

const minutesIn = (text: string): number => {
  const match = text.trim().match(/^(?:(\d+)\s?h)?\s?(?:(\d+)\s?m(?:in)?)?$/);
  assert.ok(match && (match[1] || match[2]), `not a duration: ${text}`);
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
};

type Mark = { read: boolean; minutes: number };
const markOf = (detail: string): Mark =>
  detail === 'no reading' ? { read: false, minutes: 0 } : detail === 'read, time not measured' ? { read: true, minutes: 0 } : { read: true, minutes: minutesIn(detail) };

type Item = { title: string; state: string; spoken: string; est: boolean | null };
type Drawn = {
  unavailable: string[];
  current?: {
    title: string | null;
    pct: string | null;
    spokenPct: string | null;
    est: boolean;
    valueNow: string | null;
    valueText: string | null;
    lastRead: string | null;
    lastReadTime: string | null;
    started: string | null;
    strip: Mark[] | null;
    summary: string[];
  };
  stats?: { year: number; books: number; days: number; minutes: number; streak: number; best: number | null; labels: string[] };
  heatmap?: { year: number; count: number; monthTotal: number; days: Map<string, Mark & { future: boolean }> };
  books?: { empty: boolean; groups: string[]; reading: Item[]; finished: Item[] };
};

// What the widget drew, read back from its elements.
function readDrawn(root: FakeElement, today: string): Drawn {
  const drawn: Drawn = { unavailable: [] };
  for (const section of all(root, 'sec')) {
    const view = section.className.split(' ')[1] as string;
    const note = all(section, 'note')[0];
    if (note && /unavailable/.test(visible(note))) {
      drawn.unavailable.push(view);
      continue;
    }
    if (view === 'current') {
      const title = all(section, 'title')[0];
      const aside = all(section, 'aside')[0];
      const lastRead = aside ? visible(aside).match(/^Last read · (\d+\u00a0\w+), (\d\d:\d\d)$/) : null;
      if (aside) assert.ok(lastRead, `last read: ${visible(aside)}`);
      const started = all(section, 'facts').flatMap((facts) => facts.childNodes.map((node) => visible(node))).find((text) => text.startsWith('Started'));
      const scale = all(section, 'scale')[0];
      const days = all(section, 'day');
      const strip = days.length
        ? days.map((day, index) => {
            const date = addDays(today, index - 6);
            const tip = day.getAttribute('title') ?? '';
            assert.ok(tip.startsWith(`${label(date)}: `), `strip day ${index} is ${tip}, not ${date}`);
            return markOf(tip.slice(label(date).length + 2));
          })
        : null;
      const pct = all(section, 'pct')[0];
      drawn.current = {
        title: title ? title.textContent : null,
        pct: pct ? visible(pct) : null,
        spokenPct: pct ? spoken(pct) : null,
        est: Boolean(scale?.classList.contains('est')),
        valueNow: scale?.getAttribute('aria-valuenow') ?? null,
        valueText: scale?.getAttribute('aria-valuetext') ?? null,
        lastRead: lastRead?.[1] ?? null,
        lastReadTime: lastRead?.[2] ?? null,
        started: started ? (started.match(/^Started · (\d+\u00a0\w+ \d{4})$/)?.[1] ?? 'unreadable') : null,
        strip,
        summary: days.length ? all(one(section, 'week'), 'v').map((line) => visible(line)) : [],
      };
    }
    if (view === 'stats') {
      const figs = all(section, 'fig').map((fig) => fig.childNodes.map((node) => visible(node)));
      const streak = visible(one(section, 'streak'));
      const count = (index: number) => Number((figs[index]?.[0] ?? '').replace(/[^\d]/g, ''));
      drawn.stats = {
        year: Number(visible(one(section, 'aside'))),
        books: count(0),
        days: count(1),
        minutes: minutesIn(figs[2]?.[0] ?? ''),
        streak: streak.startsWith('No streak') ? 0 : Number(streak.match(/^(\d+)-day streak/)?.[1] ?? Number.NaN),
        best: streak.includes('Best this year') ? Number(streak.match(/Best this year: (\d+) days?$/)?.[1] ?? Number.NaN) : null,
        labels: figs.map((fig) => fig[1] ?? ''),
      };
    }
    if (view === 'heatmap') {
      const aside = visible(one(section, 'aside')).match(/^(\d+) days? · (\d{4})$/);
      assert.ok(aside);
      const year = Number(aside[2]);
      const days = new Map<string, Mark & { future: boolean }>();
      let monthTotal = 0;
      all(section, 'month').forEach((month, index) => {
        monthTotal += Number(visible(one(month, 'mh')).replace(/^\D+/, ''));
        one(month, 'cells').childNodes.forEach((node, day) => {
          const cell = node as FakeElement;
          const date = `${year}-${pad(index + 1)}-${pad(day + 1)}`;
          const kind = cell.className;
          const tip = cell.getAttribute('title');
          if (kind === 'c fut') {
            assert.ok(date > today && tip === null, `${date} drawn as to come`);
            days.set(date, { future: true, read: false, minutes: 0 });
            return;
          }
          assert.ok(date <= today, `${date} drawn as past`);
          assert.ok(tip?.startsWith(`${label(date)}: `), `${date}: ${tip}`);
          const mark = markOf((tip as string).slice(label(date).length + 2));
          const expected = !mark.read ? 'c' : mark.minutes === 0 ? 'c un' : mark.minutes < 20 ? 'c lo' : mark.minutes < 40 ? 'c mid' : 'c hi';
          assert.equal(kind, expected, `${date} ${tip}`);
          days.set(date, { future: false, ...mark });
        });
      });
      drawn.heatmap = { year, count: Number(aside[1]), monthTotal, days };
    }
    if (view === 'books') {
      const groups = all(section, 'group').map((group) => visible(group));
      const lists = section.childNodes.filter((node) => node instanceof FakeElement && ['shelf', 'rows'].includes(node.className)) as FakeElement[];
      const items = (list: FakeElement | undefined): Item[] =>
        (list?.childNodes ?? []).map((node) => {
          const item = node as FakeElement;
          const state = one(item, 'state');
          const mini = all(item, 'mini')[0];
          return { title: one(item, 't').textContent, state: visible(state), spoken: spoken(state), est: mini ? mini.classList.contains('est') : null };
        });
      const reading = groups[0]?.startsWith('In progress') ? items(lists.shift()) : [];
      const finished = items(lists.shift());
      drawn.books = { empty: /No books yet/.test(visible(section)), groups, reading, finished };
    }
  }
  return drawn;
}

type ApiBook = { asin: string; title: string; status: string; percent: number | null; lastReadAt: string | null };
type BookDays = { startedDay: string | null; finishedDay: string | null; lastReadDay: string | null; lastReadTime: string | null };
// The answer the widget draws from, as the tracker gives it.
type Answer = {
  today: string;
  current: ApiBook | null;
  recent: ApiBook[];
  dates: Record<string, BookDays>;
  calendar: { days: (Mark & { date: string })[] };
  lastWeek: (Mark & { date: string })[];
};
type Tracker = {
  base: string;
  today: string;
  calendarOf(year: number): Promise<Map<string, Mark>>;
  answer: Answer;
};

// Checks every pair the drawing has both sides of, and says which.
async function checkPairs(drawn: Drawn, tracker: Tracker, clock: Date): Promise<string[]> {
  const { today } = tracker;
  const { current, stats, heatmap, books } = drawn;
  const pairs = new Set<string>();
  // A day's mark: as drawn, else as the answer gives it, else, for days before
  // the answer reaches, from the tracker's calendar of that year.
  const given = new Map([...tracker.answer.calendar.days, ...tracker.answer.lastWeek].map((day) => [day.date, { read: day.read, minutes: day.minutes }]));
  const markOn = async (date: string): Promise<Mark | undefined> =>
    heatmap && date.startsWith(`${heatmap.year}-`)
      ? heatmap.days.get(date)
      : (given.get(date) ?? (await tracker.calendarOf(Number(date.slice(0, 4)))).get(date));
  const percentShown = (text: string, est: boolean) => {
    const number = text.replace(/^~/, '').replace(/%$/, '');
    assert.match(number, /^\d+$/);
    assert.equal(text.startsWith('~'), est, text);
    return number;
  };

  if (current?.title) {
    const number = percentShown(current.pct ?? '', current.est);
    assert.equal(current.valueNow, number);
    assert.equal(current.valueText, current.est ? `about ${number}%` : `${number}%`);
    assert.equal(current.spokenPct, current.valueText);
    pairs.add('P2');
    if (books) {
      const listed = books.reading.find((item) => item.title === current.title);
      assert.ok(listed, `${current.title} is not among the books in progress`);
      assert.equal(listed.state, current.pct);
      assert.equal(listed.spoken, current.spokenPct);
      assert.equal(listed.est, current.est);
      assert.ok(!books.finished.some((item) => item.title === current.title));
      pairs.add('P1');
    }
  } else if (current && books) {
    // Nothing read now: whatever is in progress was last read more than 60 days ago.
    for (const item of books.reading) {
      const book = tracker.answer.recent.find((candidate) => candidate.title === item.title);
      assert.ok(book && (book.lastReadAt === null || clock.getTime() - Date.parse(book.lastReadAt) > 60 * 86_400_000), item.title);
    }
    pairs.add('P1');
  }
  for (const item of books?.reading ?? []) {
    percentShown(item.state, Boolean(item.est));
    assert.equal(item.spoken, item.est ? `about ${item.state.slice(1)}` : item.state);
    pairs.add('P2');
  }
  if (books && !books.empty) {
    assert.deepEqual(books.groups, [
      ...(books.reading.length ? [`In progress · ${books.reading.length}`] : []),
      ...(books.finished.length ? [`Finished · ${books.finished.length}`] : []),
    ]);
  }

  if (stats) {
    assert.deepEqual(stats.labels, [stats.books === 1 ? 'book finished' : 'books finished', stats.days === 1 ? 'day read' : 'days read', 'of reading']);
    assert.equal(stats.year, Number(today.slice(0, 4)));
  }
  if (heatmap) assert.equal(heatmap.year, Number(today.slice(0, 4)));
  if (stats && heatmap) {
    const past = [...heatmap.days].filter(([, day]) => !day.future);
    const read = past.filter(([, day]) => day.read);
    assert.equal(heatmap.count, read.length);
    assert.equal(heatmap.monthTotal, read.length);
    assert.equal(stats.days, read.length, 'days read');
    pairs.add('P3');
    assert.equal(stats.minutes, read.reduce((sum, [, day]) => sum + day.minutes, 0), 'time read');
    pairs.add('P5');
    let best = 0;
    let run = 0;
    for (const [, day] of past) {
      run = day.read ? run + 1 : 0;
      best = Math.max(best, run);
    }
    assert.equal(stats.best ?? 0, best, 'best run this year');
    let cursor = (await markOn(today))?.read ? today : addDays(today, -1);
    let streak = 0;
    while ((await markOn(cursor))?.read && streak < 1000) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    assert.equal(stats.streak, streak, 'streak');
    pairs.add('P4');
  }

  if (current?.strip) {
    let minutes = 0;
    let untimed = 0;
    for (const [index, mark] of current.strip.entries()) {
      const date = addDays(today, index - 6);
      const day = await markOn(date);
      assert.ok(day, `no calendar has ${date}`);
      assert.deepEqual(mark, { read: day.read, minutes: day.minutes }, date);
      minutes += mark.minutes;
      if (mark.read && !mark.minutes) untimed += 1;
    }
    const summary = [];
    if (minutes) summary.push(`${minutesIn(current.summary[0]?.replace(/ of reading$/, '') ?? '') === minutes ? current.summary[0] : 'wrong total'}`);
    if (untimed) summary.push(`${untimed} ${untimed === 1 ? 'day' : 'days'} untimed`);
    if (!minutes && !untimed) summary.push('No reading');
    assert.deepEqual(current.summary, summary);
    pairs.add('P6');
  }

  // The calendar's marks, as the answer gives them: a day of a book is named
  // only once it has come and is not shown without reading.
  const { answer } = tracker;
  const marks = new Map([...answer.calendar.days, ...answer.lastWeek].map((day) => [day.date, day]));
  const named = (day: string | null) => (day && day <= today && (!marks.has(day) || marks.get(day)?.read) ? day : null);
  const shownAs = (day: string) => (day.slice(0, 4) === today.slice(0, 4) ? label(day) : `${label(day)} ${day.slice(0, 4)}`);
  // A day the widget draws a mark for: in the year's calendar or the last seven days.
  const stripStart = addDays(today, -6);
  const drawnMark = (date: string): Mark | undefined => {
    if (heatmap && date.startsWith(`${heatmap.year}-`) && date <= today) return heatmap.days.get(date);
    if (current?.strip && date >= stripStart && date <= today) return current.strip[(Date.parse(date) - Date.parse(stripStart)) / 86_400_000];
    return undefined;
  };

  // Every book finished this year is in the list when the list holds every book read.
  if (stats && books && answer.recent.length < 12) {
    const finishedThisYear = answer.recent.filter((book) => book.status === 'finished' && answer.dates[book.asin]?.finishedDay?.startsWith(today.slice(0, 5)));
    assert.equal(finishedThisYear.length, stats.books, 'books finished');
    assert.equal(books.finished.filter((item) => finishedThisYear.some((book) => book.title === item.title)).length, stats.books);
    pairs.add('P7');
  }
  // Each finished book: its day as the tracker worked it out, or the plain word.
  for (const item of books?.finished ?? []) {
    const book = [...answer.recent, ...(answer.current ? [answer.current] : [])].find((candidate) => candidate.title === item.title);
    assert.ok(book, item.title);
    const day = named(answer.dates[book.asin]?.finishedDay ?? null);
    assert.equal(item.state, day ? shownAs(day) : 'finished', item.title);
    const mark = day ? drawnMark(day) : undefined;
    if (mark) {
      assert.ok(mark.read, `${item.title} finished on ${day}, not marked`);
      pairs.add('P10');
    }
  }
  if (current?.title && answer.current) {
    const days = answer.dates[answer.current.asin];
    assert.ok(days);
    const lastRead = named(days.lastReadDay);
    assert.equal(current.lastRead, lastRead ? label(lastRead) : null, 'last read');
    if (lastRead) assert.equal(current.lastReadTime, days.lastReadTime);
    const mark = lastRead ? drawnMark(lastRead) : undefined;
    if (mark) assert.ok(mark.read);
    // Only a book at 0% can be read on a day the calendar leaves unmarked.
    if (days.lastReadDay && days.lastReadDay <= today && !lastRead) assert.equal(answer.current.percent ?? 0, 0);
    if (days.lastReadDay) pairs.add('P8');
    const started = named(days.startedDay);
    assert.equal(current.started, started ? `${label(started)} ${started.slice(0, 4)}` : null, 'started');
    if (started && drawnMark(started)) {
      assert.ok(drawnMark(started)?.read, `started on ${started}, not marked`);
      pairs.add('P9');
    }
  }
  return [...pairs].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

type Scenario = {
  name: string;
  // The moment it is, for the tracker and for the visitor alike.
  at: string;
  seed(db: Db, at: Date): void;
  fail?: string;
  unavailable?: string[];
  expect?(drawn: Drawn): void;
};

const demo = (when?: string) => (db: Db, at: Date) => void seedDemo(db, config, when ? new Date(when) : at);
const minutesBefore = (instant: Date, minutes: number) => new Date(instant.getTime() - minutes * 60_000);
// A reading session as polling records it: progress noticed at `at`, the poll before it `minutes` earlier.
const readAt = (db: Db, asin: string, percent: number, at: string, minutes = 25) => {
  const when = new Date(at);
  recordProgress(db, config, { asin, percent, position: null, syncTime: when, device: 'Kindle' }, when, minutesBefore(when, minutes));
};
const addBook = (db: Db, asin: string, title: string, at: string, percent = 0, extra: { kind?: string; syncTime?: string } = {}) => {
  const when = new Date(at);
  upsertBook(db, { asin, title, authors: ['Someone'], coverUrl: null, percent, kind: extra.kind ?? 'EBOOK', origin: 'PURCHASE' }, when);
  recordProgress(db, config, { asin, percent, position: null, syncTime: extra.syncTime ? new Date(extra.syncTime) : null, device: null }, when);
};

const SCENARIOS: Scenario[] = [
  {
    name: 'the demo as it is',
    at: '2026-12-12T12:00:00Z',
    seed: demo(),
    expect(drawn) {
      assert.equal(drawn.current?.title, 'Don Quijote de la Mancha');
      assert.ok(drawn.current?.strip);
      assert.equal(drawn.stats?.books, 4);
    },
  },
  {
    name: 'January 3 of the next year, with reading on both sides of it',
    at: '2027-01-03T12:00:00Z',
    seed(db) {
      seedDemo(db, config, new Date('2026-12-12T12:00:00Z'));
      readAt(db, 'DEMO000005', 45, '2026-12-30T20:00:00Z');
      readAt(db, 'DEMO000005', 48, '2027-01-02T20:00:00Z');
    },
    expect(drawn) {
      assert.deepEqual(drawn.current?.strip?.map((day) => day.minutes), [0, 0, 25, 0, 0, 25, 0]);
      assert.deepEqual([drawn.stats?.year, drawn.stats?.days, drawn.stats?.streak, drawn.stats?.best], [2027, 1, 1, 1]);
      assert.equal(drawn.books?.finished[0]?.state, '18\u00a0Nov 2026');
    },
  },
  {
    name: 'just after midnight on New Year in the reader\'s time zone',
    // 00:05 on 1 January 2027 in Madrid, still 31 December in UTC.
    at: '2026-12-31T23:05:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      // Reading until 00:04 in Madrid: one session that began on 31 December.
      readAt(db, 'DEMO000005', 44, '2026-12-31T22:58:00Z', 18);
      readAt(db, 'DEMO000005', 45, '2026-12-31T23:04:00Z', 6);
    },
    expect(drawn) {
      assert.deepEqual([drawn.stats?.year, drawn.heatmap?.year, drawn.stats?.days, drawn.stats?.minutes], [2027, 2027, 1, 0]);
      assert.ok((drawn.stats?.streak ?? 0) > 1);
      assert.deepEqual(drawn.current?.strip?.slice(-2), [{ read: true, minutes: 24 }, { read: true, minutes: 0 }]);
      assert.equal(drawn.current?.lastRead, '1\u00a0Jan');
    },
  },
  {
    name: 'a book read at 0% from 23:30 to 00:05',
    // 00:10 on 12 December in Madrid. The session began on the 11th, and a
    // book at 0% does not make its last day a day read.
    at: '2026-12-11T23:10:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      const asin = 'ZERO000001';
      const when = (iso: string) => new Date(iso);
      upsertBook(db, { asin, title: 'Read at 0%', authors: ['Someone'], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, when('2026-12-11T20:00:00Z'));
      recordProgress(db, config, { asin, percent: 0, position: 1000, syncTime: null, device: null }, when('2026-12-11T20:00:00Z'));
      for (const [position, iso, previous] of [[1100, '2026-12-11T22:55:00Z', '2026-12-11T22:30:00Z'], [1200, '2026-12-11T23:05:00Z', '2026-12-11T22:55:00Z']] as const) {
        recordProgress(db, config, { asin, percent: 0, position, syncTime: when(iso), device: 'Kindle' }, when(iso), when(previous));
      }
    },
    expect(drawn) {
      assert.equal(drawn.current?.title, 'Read at 0%');
      assert.equal(drawn.current?.lastRead, null);
      assert.deepEqual(drawn.current?.strip?.slice(-2), [{ read: true, minutes: 35 }, { read: false, minutes: 0 }]);
      assert.equal(drawn.heatmap?.days.get('2026-12-12')?.read, false);
    },
  },
  {
    name: 'readings dated after the clock',
    at: '2026-12-12T12:00:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      const future = db.prepare(
        "INSERT INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, source) VALUES ('DEMO000005', ?, ?, ?, 42, 44, 'export')",
      );
      future.run('2026-12-13T20:00:00.000Z', '2026-12-13T20:30:00.000Z', 30 * 60_000);
      future.run('2026-12-20T20:00:00.000Z', '2026-12-20T20:45:00.000Z', 45 * 60_000);
      db.prepare("UPDATE books SET last_read_at = '2026-12-13T20:30:00.000Z' WHERE asin = 'DEMO000005'").run();
    },
    expect(drawn) {
      // The last read is not dated after today; the calendar keeps those days to come.
      assert.equal(drawn.current?.title, 'Don Quijote de la Mancha');
      assert.equal(drawn.current?.lastRead, null);
      assert.ok(drawn.heatmap?.days.get('2026-12-13')?.future);
      assert.ok(drawn.heatmap?.days.get('2026-12-20')?.future);
    },
  },
  {
    name: 'more than 60 days without reading',
    at: '2026-12-12T12:00:00Z',
    seed: demo('2026-10-01T12:00:00Z'),
    expect(drawn) {
      assert.equal(drawn.current?.title, null);
      assert.deepEqual(drawn.books?.groups, ['In progress · 1', 'Finished · 4']);
      assert.equal(drawn.stats?.streak, 0);
      assert.deepEqual(drawn.current?.summary, ['No reading']);
    },
  },
  {
    name: 'a finished book read again, and a book first seen at 100%',
    at: '2026-12-12T12:00:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      recordProgress(db, config, { asin: 'DEMO000001', percent: 2, position: null, syncTime: null, device: null }, minutesBefore(at, 50 * 60));
      readAt(db, 'DEMO000001', 6, minutesBefore(at, 26 * 60).toISOString());
      addBook(db, 'DEMO000009', 'Ficciones', minutesBefore(at, 70 * 60).toISOString(), 100, { syncTime: minutesBefore(at, 72 * 60).toISOString() });
    },
    expect(drawn) {
      const finished = drawn.books?.finished ?? [];
      assert.equal(finished.find((item) => item.title === 'The Left Hand of Darkness')?.state.match(/\u00a0/) !== null, true);
      assert.equal(finished.find((item) => item.title === 'Ficciones')?.state, 'finished');
      assert.equal(drawn.stats?.books, 4);
    },
  },
  {
    name: 'the book being read is hidden',
    at: '2026-12-12T12:00:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      db.prepare("UPDATE books SET hidden = 1 WHERE asin = 'DEMO000005'").run();
    },
    expect(drawn) {
      assert.equal(drawn.current?.title, null);
      assert.ok(![...(drawn.books?.reading ?? []), ...(drawn.books?.finished ?? [])].some((item) => item.title.startsWith('Don Quijote')));
      assert.equal(drawn.stats?.streak, 0);
    },
  },
  {
    name: 'a personal document whose percentage is an estimate',
    at: '2026-12-12T12:00:00Z',
    seed(db, at) {
      seedDemo(db, config, at);
      addBook(db, 'DEMO000006', 'Field notes', minutesBefore(at, 300).toISOString(), 0, { kind: 'PDOC' });
      db.prepare("UPDATE books SET estimated = 1 WHERE asin = 'DEMO000006'").run();
      readAt(db, 'DEMO000006', 12.4, minutesBefore(at, 60).toISOString(), 20);
    },
    expect(drawn) {
      assert.equal(drawn.current?.title, 'Field notes');
      assert.equal(drawn.current?.pct, '~12%');
      assert.equal(drawn.books?.reading.find((item) => item.title === 'Field notes')?.est, true);
      assert.equal(drawn.books?.reading.find((item) => item.title === 'Don Quijote de la Mancha')?.est, false);
    },
  },
  {
    name: 'days known only from Amazon\'s streaks',
    at: '2026-12-12T12:00:00Z',
    seed(db) {
      addBook(db, 'DEMO000007', 'Stoner', '2026-12-12T08:00:00Z', 30, { syncTime: '2026-12-11T21:00:00Z' });
      kvSet(db, 'insights', { currentStreak: { start: '2026-12-05', end: '2026-12-11' }, longestStreak: { start: '2026-03-01', end: '2026-03-20' } });
    },
    expect(drawn) {
      assert.deepEqual([drawn.stats?.days, drawn.stats?.minutes, drawn.stats?.streak, drawn.stats?.best], [27, 0, 7, 20]);
      assert.deepEqual(drawn.current?.summary, ['6 days untimed']);
      assert.equal(drawn.current?.title, 'Stoner');
    },
  },
  {
    name: 'a streak that crosses the new year',
    at: '2027-01-01T18:00:00Z',
    seed(db) {
      addBook(db, 'DEMO000008', 'Middlemarch', '2026-12-20T12:00:00Z', 0);
      ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].forEach((day, index) => readAt(db, 'DEMO000008', 5 + index * 5, `${day}T19:00:00Z`));
      readAt(db, 'DEMO000008', 40, '2027-01-01T10:00:00Z');
    },
    expect(drawn) {
      assert.deepEqual([drawn.stats?.streak, drawn.stats?.best, drawn.stats?.days], [6, 1, 1]);
      assert.deepEqual(drawn.current?.strip?.map((day) => day.read), [false, true, true, true, true, true, true]);
    },
  },
  {
    name: 'a synced library with nothing read',
    at: '2026-12-12T12:00:00Z',
    seed(db) {
      for (const [asin, title] of [['DEMO000011', 'Unread one'], ['DEMO000012', 'Unread two'], ['DEMO000013', 'Unread three']] as const) {
        addBook(db, asin, title, '2026-12-01T10:00:00Z');
      }
    },
    expect(drawn) {
      assert.equal(drawn.current?.title, null);
      assert.ok(drawn.books?.empty);
      assert.deepEqual([drawn.stats?.books, drawn.stats?.days, drawn.stats?.minutes, drawn.stats?.streak, drawn.heatmap?.count], [0, 0, 0, 0, 0]);
    },
  },
  {
    name: 'the first run, with nothing at all',
    at: '2026-12-12T12:00:00Z',
    seed() {},
    expect(drawn) {
      assert.equal(drawn.current?.title, null);
      assert.ok(drawn.books?.empty);
      assert.deepEqual(drawn.current?.summary, ['No reading']);
    },
  },
  {
    name: 'a book finished at midnight, by a session that ends after the clock',
    // 23:59:30 on 13 December in Madrid. An imported session runs from 23:59
    // to 00:01, and the book is first seen at 100%: it finished on the 14th,
    // a day still to come.
    at: '2026-12-13T22:59:30Z',
    seed(db, at) {
      seedDemo(db, config, at);
      const asin = 'MIDNIGHT01';
      upsertBook(db, { asin, title: 'Finished at midnight', authors: ['Someone'], coverUrl: null, percent: 100, kind: 'EBOOK', origin: 'PURCHASE' }, at);
      db.prepare(
        "INSERT INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, source) VALUES (?, '2026-12-13T22:59:00.000Z', '2026-12-13T23:01:00.000Z', 120000, 98, 100, 'export')",
      ).run(asin);
      recordProgress(db, config, { asin, percent: 100, position: null, syncTime: null, device: null }, at);
    },
    expect(drawn) {
      assert.equal(drawn.books?.finished.find((item) => item.title === 'Finished at midnight')?.state, 'finished');
      assert.ok(drawn.heatmap?.days.get('2026-12-14')?.future);
      assert.equal(drawn.stats?.books, 5);
    },
  },
  {
    name: 'the dashboard failing',
    at: '2026-12-12T12:00:00Z',
    seed: demo(),
    fail: '/api/dashboard',
    unavailable: ['current'],
  },
  {
    name: 'another route failing, which the widget does not ask',
    at: '2026-12-12T12:00:00Z',
    seed: demo(),
    fail: '/api/current',
    expect(drawn) {
      assert.equal(drawn.current?.title, 'Don Quijote de la Mancha');
    },
  },
];

// The real app at `clock`, and the answer to check a drawing against.
async function serve(db: Db, clock: Date, tuning = config) {
  const server = createApp({ db, config: tuning, now: () => clock });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api = async <T>(path: string): Promise<T> => (await (await realFetch(`${base}${path}`)).json()) as T;
  const calendars = new Map<number, Promise<Map<string, Mark>>>();
  const trackerWith = (answer: Answer): Tracker => ({
    base,
    today: answer.today,
    calendarOf(year) {
      let found = calendars.get(year);
      if (!found) {
        found = api<{ days: { date: string; read: boolean; minutes: number }[] }>(`/api/calendar?year=${year}`).then(
          (calendar) => new Map(calendar.days.map((day) => [day.date, { read: day.read, minutes: day.minutes }])),
        );
        calendars.set(year, found);
      }
      return found;
    },
    answer,
  });
  return { base, api, trackerWith, close: () => server.close() };
}
// A widget put on the page, once it has drawn or given up.
async function placed(attributes: Record<string, string>): Promise<Widget> {
  const widget = create(attributes);
  for (let round = 0; round < 400; round += 1) {
    await pause();
    const screen = one(widget.shadow as FakeElement, 'screen');
    if (screen.getAttribute('aria-busy') === null && screen.firstChild) break;
  }
  return widget;
}

for (const scenario of SCENARIOS) {
  test(`scenario: ${scenario.name}`, async (t) => {
    const clock = new Date(scenario.at);
    const db = openDb(':memory:');
    scenario.seed(db, clock);
    const app = await serve(db, clock);
    const { base } = app;
    Date.now = () => clock.getTime();
    failing = scenario.fail ?? null;
    try {
      asked.length = 0;
      given.length = 0;
      const widget = await placed({ src: base, view: 'all' });
      // One request for the whole widget.
      assert.deepEqual(asked, ['/api/dashboard']);
      const tracker = app.trackerWith(given[0] ?? (await app.api<Answer>('/api/dashboard')));
      assert.equal(tracker.today, dayKey(clock, ZONE));
      const whole = readDrawn(widget.shadow as FakeElement, tracker.today);
      assert.deepEqual(whole.unavailable, scenario.unavailable ?? []);
      const pairs = await checkPairs(whole, tracker, clock);
      scenario.expect?.(whole);
      // A change of view, language, layout or theme draws the same answer again, without asking.
      for (const [name, value] of [['view', 'current'], ['lang', 'es'], ['layout', 'list'], ['theme', 'dark'], ['lang', 'en'], ['view', 'all']]) {
        widget.setAttribute(name as string, value as string);
        await settle(2);
      }
      assert.deepEqual(asked, ['/api/dashboard']);
      assert.deepEqual(readDrawn(widget.shadow as FakeElement, tracker.today).unavailable, scenario.unavailable ?? []);
      // Each view on its own draws the same as in the combined one, from one request.
      for (const view of ['current', 'stats', 'heatmap', 'books'] as const) {
        asked.length = 0;
        const alone = readDrawn(await mount({ src: base, view, ...(view === 'books' ? { layout: 'list' } : {}) }), tracker.today);
        assert.deepEqual(asked, ['/api/dashboard'], view);
        if (scenario.fail === '/api/dashboard') assert.deepEqual(alone.unavailable, [view]);
        else assert.deepEqual(alone[view], whole[view], view);
      }
      const { current, stats, heatmap, books } = whole;
      t.diagnostic(`pairs checked: ${pairs.join(' ')}`);
      t.diagnostic(
        [
          current ? `current: ${current.title ? `${current.title} ${current.pct}` : 'nothing'}${current.lastRead ? `, last read ${current.lastRead} ${current.lastReadTime}` : ''}, 7 days ${current.summary.join(' / ')}` : 'unavailable',
          stats ? `stats ${stats.year}: ${stats.books} books, ${stats.days} days, ${stats.minutes} min, streak ${stats.streak}, best ${stats.best ?? '-'}` : '',
          heatmap ? `calendar: ${heatmap.count} days` : '',
          books ? `books: ${books.empty ? 'none' : books.groups.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      );
    } finally {
      failing = null;
      Date.now = realNow;
      app.close();
    }
  });
}

test('a load whose answer is held back draws that one moment, whatever the view by then', async () => {
  // 22:00 on 12 December in Madrid. The heatmap's answer is given at once but
  // held back; there is new reading, then the view changes to the current book.
  const clock = new Date('2026-12-12T21:00:00Z');
  const db = openDb(':memory:');
  seedDemo(db, config, clock);
  const app = await serve(db, clock);
  const held = gate();
  holding = { path: '/api/dashboard', until: held.promise };
  Date.now = () => clock.getTime();
  try {
    asked.length = 0;
    given.length = 0;
    const widget = create({ src: app.base, view: 'heatmap' });
    await settle(4);
    readAt(db, 'DEMO000005', 45, '2026-12-12T20:50:00Z', 20);
    widget.setAttribute('view', 'current');
    await settle(10);
    held.resolve();
    await settle();
    // No second request: the answer on its way is drawn, all of it from its own moment.
    assert.deepEqual(asked, ['/api/dashboard']);
    const tracker = app.trackerWith(given[0] as Answer);
    const drawn = readDrawn(widget.shadow as FakeElement, tracker.today);
    assert.equal(drawn.current?.pct, '42%');
    assert.deepEqual(drawn.current?.strip?.at(-1), { read: false, minutes: 0 });
    assert.deepEqual(await checkPairs(drawn, tracker, clock), ['P2', 'P6', 'P8']);
  } finally {
    holding = null;
    Date.now = realNow;
    app.close();
  }
});

test('a book read in between: each load shows its own moment, whole', async () => {
  const clock = new Date('2026-12-12T12:00:00Z');
  const db = openDb(':memory:');
  seedDemo(db, config, clock);
  const app = await serve(db, clock);
  Date.now = () => clock.getTime();
  try {
    asked.length = 0;
    given.length = 0;
    const before = await placed({ src: app.base, view: 'all' });
    // Another book is read: it becomes the book read now.
    addBook(db, 'DEMO000006', 'A new book', '2026-12-12T10:00:00Z', 0);
    readAt(db, 'DEMO000006', 25, '2026-12-12T11:30:00Z', 20);
    const after = await placed({ src: app.base, view: 'all' });
    assert.deepEqual(asked, ['/api/dashboard', '/api/dashboard']);
    const [first, second] = [readDrawn(before.shadow as FakeElement, '2026-12-12'), readDrawn(after.shadow as FakeElement, '2026-12-12')];
    assert.deepEqual([first.current?.title, second.current?.title], ['Don Quijote de la Mancha', 'A new book']);
    assert.deepEqual(second.books?.reading.map((item) => item.title), ['A new book', 'Don Quijote de la Mancha']);
    await checkPairs(first, app.trackerWith(given[0] as Answer), clock);
    await checkPairs(second, app.trackerWith(given[1] as Answer), clock);
  } finally {
    Date.now = realNow;
    app.close();
  }
});

test('a tracker in Vancouver: the days drawn are the tracker\'s, whatever the browser\'s rules', async () => {
  // A browser whose time-zone rules differ from the tracker's (Chrome 158 and
  // Node 26 disagree on Vancouver in December 2026). Any date the widget
  // formatted itself in that zone would come out an hour later, and here a day later.
  const vancouver = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'America/Vancouver' });
  const clock = new Date('2026-12-13T20:00:00Z');
  const db = openDb(':memory:');
  const reading = '2026-12-11T07:30:00.000Z';
  // A baseline last read, a session start and a finish from Reading Insights, all at that instant.
  upsertBook(db, { asin: 'VANCOUVER1', title: 'Last read then', authors: ['Someone'], coverUrl: null, percent: 30, kind: 'EBOOK', origin: 'PURCHASE' }, clock);
  recordProgress(db, vancouver, { asin: 'VANCOUVER1', percent: 30, position: null, syncTime: new Date(reading), device: null }, new Date('2026-12-11T09:00:00Z'));
  upsertBook(db, { asin: 'VANCOUVER2', title: 'Started then', authors: ['Someone'], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, new Date('2026-12-10T12:00:00Z'));
  recordProgress(db, vancouver, { asin: 'VANCOUVER2', percent: 0, position: null, syncTime: null, device: null }, new Date('2026-12-10T12:00:00Z'));
  recordProgress(db, vancouver, { asin: 'VANCOUVER2', percent: 10, position: null, syncTime: new Date('2026-12-11T07:50:00Z'), device: 'Kindle' }, new Date('2026-12-11T07:50:00Z'), new Date(reading));
  upsertBook(db, { asin: 'VANCOUVER3', title: 'Finished then', authors: ['Someone'], coverUrl: null, percent: 100, kind: 'EBOOK', origin: 'PURCHASE' }, new Date('2026-12-01T12:00:00Z'));
  recordProgress(db, vancouver, { asin: 'VANCOUVER3', percent: 100, position: null, syncTime: null, device: null }, new Date('2026-12-01T12:00:00Z'));
  applyInsights(db, { fetchedAt: clock.toISOString(), finished: [{ asin: 'VANCOUVER3', finishedAt: reading }], currentStreak: null, longestStreak: null });
  const app = await serve(db, clock, vancouver);
  const fromWidget: string[] = [];
  const RealFormat = Intl.DateTimeFormat;
  // Asked from inside the widget, the zone follows the browser's other rules.
  const OtherRules = function (this: unknown, locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
    const real = new RealFormat(locales, options);
    if (!/widget\.js:\d/.test(new Error().stack ?? '')) return real;
    fromWidget.push(String(options?.timeZone));
    const later = (date?: Date | number) => new Date(Number(date ?? Date.now()) + 3_600_000);
    return Object.assign(Object.create(real), { format: (date?: Date | number) => real.format(later(date)), formatToParts: (date?: Date | number) => real.formatToParts(later(date)) });
  } as unknown as typeof Intl.DateTimeFormat;
  Date.now = () => clock.getTime();
  Intl.DateTimeFormat = OtherRules;
  try {
    asked.length = 0;
    given.length = 0;
    const widget = await placed({ src: app.base, view: 'all' });
    const answer = given[0] as Answer;
    const tracker = app.trackerWith(answer);
    const drawn = readDrawn(widget.shadow as FakeElement, answer.today);
    assert.deepEqual(drawn.unavailable, []);
    assert.deepEqual(asked, ['/api/dashboard']);
    assert.deepEqual(fromWidget, []);
    // The days as the tracker worked them out, on this tracker's own rules.
    const day = dayKey(reading, 'America/Vancouver');
    assert.deepEqual(
      ['VANCOUVER1', 'VANCOUVER2', 'VANCOUVER3'].map((asin) => answer.dates[asin]),
      [
        { startedDay: null, finishedDay: null, lastReadDay: day, lastReadTime: answer.dates.VANCOUVER1?.lastReadTime },
        { startedDay: day, finishedDay: null, lastReadDay: dayKey('2026-12-11T07:50:00Z', 'America/Vancouver'), lastReadTime: answer.dates.VANCOUVER2?.lastReadTime },
        { startedDay: null, finishedDay: day, lastReadDay: null, lastReadTime: null },
      ],
    );
    assert.equal(drawn.books?.finished.find((item) => item.title === 'Finished then')?.state, label(day));
    assert.ok(drawn.heatmap?.days.get(day)?.read);
    await checkPairs(drawn, tracker, clock);
  } finally {
    Intl.DateTimeFormat = RealFormat;
    Date.now = realNow;
    app.close();
  }
});
