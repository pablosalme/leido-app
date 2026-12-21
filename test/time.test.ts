import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { type Db, kvSet, openDb } from '../src/db.ts';
import { type PublicBook, snapshot, stats } from '../src/stats.ts';
import { bookTime, readingTime } from '../src/time.ts';
import { upsertBook } from '../src/tracker.ts';

const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid' });

function addBook(db: Db, asin: string, fields: { percent?: number; startedAt?: string; finishedAt?: string } = {}): void {
  upsertBook(
    db,
    { asin, title: `Book ${asin}`, authors: ['An Author'], coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' },
    new Date('2026-01-01T00:00:00Z'),
  );
  db.prepare('UPDATE books SET percent = ?, started_at = ?, finished_at = ? WHERE asin = ?').run(
    fields.percent ?? 0,
    fields.startedAt ?? null,
    fields.finishedAt ?? null,
    asin,
  );
}

// A session of `minutes` starting at `start` (UTC), with the progress it made.
function addSession(
  db: Db,
  asin: string,
  start: string,
  minutes: number,
  options: { source?: 'poll' | 'export'; from?: number; to?: number } = {},
): void {
  const begin = new Date(start);
  db.prepare(
    'INSERT INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    asin,
    begin.toISOString(),
    new Date(begin.getTime() + minutes * 60_000).toISOString(),
    minutes * 60_000,
    options.from ?? null,
    options.to ?? null,
    options.source ?? 'poll',
  );
}

// The moment Leído first looked at a book: from then on it measures time.
const watch = (db: Db, asin: string, at: string) =>
  db.prepare('INSERT INTO observations (asin, observed_at, percent) VALUES (?, ?, 0)').run(asin, at);

test('minutes land on the hours and weekdays of the configured time zone', () => {
  const db = openDb(':memory:');
  addBook(db, 'B1', { percent: 30 });
  // Monday 20:50 to 21:30 in Madrid.
  addSession(db, 'B1', '2026-12-07T19:50:00Z', 40);
  // Saturday 23:30 in UTC is already Sunday 00:30 in Madrid.
  addSession(db, 'B1', '2026-12-12T23:30:00Z', 20);
  const now = new Date('2026-12-13T12:00:00Z');
  const snap = snapshot(db, config, now);
  const book = snap.books[0];
  assert.ok(book);
  const time = bookTime(book, snap.sessions, config);
  const hours = Object.fromEntries(time.byHour.filter((slot) => slot.minutes > 0).map((slot) => [slot.hour, slot.minutes]));
  assert.deepEqual(hours, { 0: 20, 20: 10, 21: 30 });
  assert.equal(time.byHour[20]?.sessions, 1, 'a session counts in the hour it started');
  assert.equal(time.byHour[21]?.sessions, 0);
  const weekdays = Object.fromEntries(time.byWeekday.filter((slot) => slot.days > 0).map((slot) => [slot.weekday, slot.minutes]));
  assert.deepEqual(weekdays, { Monday: 40, Sunday: 20 });

  const year = readingTime(snap, config, 2026, now);
  assert.equal(year.rhythm.peakHour, 21);
  assert.equal(year.rhythm.busiestWeekday, 'Monday');
  assert.equal(year.rhythm.byMonth.find((month) => month.month === '2026-12')?.readingDays, 2);

  // Half-hour offsets work too: 20:15 to 21:15 in Kolkata.
  const india = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Asia/Kolkata' });
  const other = openDb(':memory:');
  addBook(other, 'B1', { percent: 30 });
  addSession(other, 'B1', '2026-12-07T14:45:00Z', 60);
  const indian = snapshot(other, india, now);
  const slots = bookTime(indian.books[0] as PublicBook, indian.sessions, india).byHour.filter((slot) => slot.minutes > 0);
  assert.deepEqual(slots.map((slot) => [slot.hour, slot.minutes]), [[20, 45], [21, 15]]);
});

test('averages leave out untimed sessions and days with no measured minutes', () => {
  const db = openDb(':memory:');
  addBook(db, 'B1', { percent: 30 });
  watch(db, 'B1', '2026-12-01T08:00:00Z');
  addSession(db, 'B1', '2026-12-02T20:00:00Z', 30);
  // The Kindle synced late: a jump with no time to it.
  addSession(db, 'B1', '2026-12-03T20:00:00Z', 0);
  addSession(db, 'B1', '2026-12-04T09:00:00Z', 20);
  addSession(db, 'B1', '2026-12-04T20:00:00Z', 10);
  // Two more days known only from Amazon's streak.
  kvSet(db, 'insights', { currentStreak: null, longestStreak: { days: 2, start: '2026-12-05', end: '2026-12-06' } });

  const now = new Date('2026-12-10T12:00:00Z');
  const snap = snapshot(db, config, now);
  const year = readingTime(snap, config, 2026, now);
  assert.equal(year.minutes, 60);
  assert.equal(year.readingDays, 5);
  assert.equal(year.timedDays, 2);
  assert.deepEqual([year.sessions, year.timedSessions], [4, 3]);
  assert.equal(year.averages.minutesPerReadingDay, 30, '60 minutes over the 2 days that have minutes, not over 5');
  assert.equal(year.averages.sessionMinutes, 20, 'the untimed session is left out');
  assert.equal(year.averages.sessionsPerReadingDay, 1.3, '4 sessions on 3 days with sessions');
  assert.equal(year.period.measuredDays, 10, 'only the days since Leído started watching');
  assert.equal(year.averages.minutesPerDay, 6);
  assert.equal(year.averages.minutesPerWeek, 42);
  assert.equal(year.averages.minutesPerMonth, 183);
  assert.equal(year.longestSession?.minutes, 30);
  assert.ok(year.notes.some((note) => note.startsWith('3 reading days have no measured minutes')));
  assert.ok(year.notes.some((note) => note.includes('10 of the 344 days')));

  // The same numbers as the yearly stats.
  const summary = stats(snap, config, 2026, now);
  assert.equal(year.minutes, summary.minutesRead);
  assert.equal(year.averages.minutesPerReadingDay, summary.minutesPerDayRead);
  assert.equal(year.readingDays, summary.daysRead);

  // A period with nothing measured has nothing to average: null, not 0.
  const empty = readingTime(snap, config, 2025, now);
  assert.equal(empty.minutes, 0);
  assert.deepEqual(Object.values(empty.averages), [null, null, null, null, null, null]);
  assert.deepEqual([empty.books.averageDaysToFinish, empty.books.averageMinutesPerBook, empty.longestSession], [null, null, null]);
  assert.deepEqual([empty.rhythm.peakHour, empty.rhythm.busiestWeekday, empty.rhythm.busiestMonth], [null, null, null]);
  assert.ok(empty.notes.includes('No reading time could be measured in this period.'));
});

test('book averages only count books read from the start; long sessions are capped', () => {
  const db = openDb(':memory:');
  watch(db, 'B1', '2026-10-01T08:00:00Z');
  // B1: watched from 0% to the end, 5 days, 2 hours.
  addBook(db, 'B1', { percent: 100, startedAt: '2026-11-01T19:00:00Z', finishedAt: '2026-11-05T20:00:00Z' });
  addSession(db, 'B1', '2026-11-01T19:00:00Z', 60, { from: 0, to: 50 });
  addSession(db, 'B1', '2026-11-05T19:00:00Z', 60, { from: 50, to: 100 });
  // B2: from Amazon's export, 10 days; one session left open for 10 hours.
  addBook(db, 'B2', { percent: 100, startedAt: '2026-11-10T19:00:00Z', finishedAt: '2026-11-19T20:00:00Z' });
  addSession(db, 'B2', '2026-11-10T19:00:00Z', 600, { source: 'export' });
  // B3: already at 40% when Leído first saw it move.
  addBook(db, 'B3', { percent: 100, startedAt: '2026-11-20T19:00:00Z', finishedAt: '2026-11-21T20:00:00Z' });
  addSession(db, 'B3', '2026-11-20T19:00:00Z', 30, { from: 40, to: 100 });
  // B4: finished, but nothing is known about how.
  addBook(db, 'B4', { percent: 100, finishedAt: '2026-11-25T20:00:00Z' });

  const now = new Date('2026-12-01T12:00:00Z');
  const snap = snapshot(db, config, now);
  const year = readingTime(snap, config, 2026, now);
  assert.deepEqual([year.books.finished, year.books.counted], [4, 2]);
  assert.equal(year.books.averageDaysToFinish, 7.5);
  assert.equal(year.books.medianDaysToFinish, 7.5);
  assert.equal(year.books.averageDaysRead, 1.5);
  assert.equal(year.books.averageMinutesPerBook, 180, 'B2 counts 240 minutes, the cap, not 600');
  assert.deepEqual([year.books.fastest?.asin, year.books.slowest?.asin], ['B1', 'B2']);
  assert.deepEqual([year.longestSession?.asin, year.longestSession?.minutes], ['B2', 240]);
  assert.deepEqual([year.minutes, year.minutesExact, year.minutesApproximate], [390, 240, 150]);
  assert.deepEqual(year.byBook.map((book) => [book.asin, book.minutes]), [['B2', 240], ['B1', 120], ['B3', 30]]);
  assert.equal(year.rhythm.byMonth.find((month) => month.month === '2026-11')?.booksFinished, 4);
  assert.ok(year.notes.includes('2 of the 4 finished books are left out of the book averages: Leído did not see them from the start, or measured no time for them.'));

  const time = (asin: string) => {
    const book = snap.books.find((candidate) => candidate.asin === asin);
    assert.ok(book);
    return bookTime(book, snap.sessions.filter((session) => session.asin === asin), config);
  };
  const b1 = time('B1');
  assert.deepEqual([b1.readFromStart, b1.calendarDays, b1.daysRead, b1.minutes, b1.minutesPerReadingDay], [true, 5, 2, 120, 60]);
  assert.deepEqual([b1.percentPerHour, b1.estimatedTotalMinutes], [50, 120], 'the whole book at 50% an hour');
  assert.deepEqual([b1.averageSessionMinutes, b1.longestSessionMinutes], [60, 60]);
  const b2 = time('B2');
  assert.deepEqual([b2.readFromStart, b2.minutesExact, b2.minutesApproximate], [true, 240, 0]);
  assert.equal(b2.estimatedTotalMinutes, null, 'no pace without progress to measure it on');
  assert.equal(time('B3').readFromStart, false);
  const b4 = time('B4');
  assert.deepEqual([b4.readFromStart, b4.calendarDays, b4.minutes, b4.minutesPerReadingDay, b4.averageSessionMinutes], [false, null, 0, null, null]);

  // Hidden books leave no trace.
  db.prepare("UPDATE books SET hidden = 1 WHERE asin = 'B2'").run();
  const hidden = readingTime(snapshot(db, config, now), config, 2026, now);
  assert.equal(hidden.minutes, 150);
  assert.ok(!JSON.stringify(hidden).includes('B2'));
});

test('all time starts with the first thing known and only averages over measured days', () => {
  const db = openDb(':memory:');
  addBook(db, 'B1', { percent: 100, startedAt: '2024-03-01T19:00:00Z', finishedAt: '2024-03-10T20:00:00Z' });
  addSession(db, 'B1', '2024-03-01T19:00:00Z', 30, { source: 'export' });
  addSession(db, 'B1', '2024-03-10T19:00:00Z', 30, { source: 'export' });
  addBook(db, 'B2', { percent: 20 });
  watch(db, 'B2', '2026-12-01T08:00:00Z');
  addSession(db, 'B2', '2026-12-05T19:00:00Z', 40, { from: 0, to: 20 });

  const now = new Date('2026-12-10T12:00:00Z');
  const all = readingTime(snapshot(db, config, now), config, 'all', now);
  assert.deepEqual([all.period.year, all.period.from, all.period.to], [null, '2024-03-01', '2026-12-10']);
  assert.equal(all.period.measuredDays, 20, 'the 10 days of the export and the 10 since Leído started watching');
  assert.equal(all.averages.minutesPerDay, 5, '100 minutes over 20 measured days');
  assert.equal(all.rhythm.byMonth.length, 34);
  assert.equal(all.rhythm.busiestMonth, '2024-03');
  assert.equal(all.books.counted, 1);
});
