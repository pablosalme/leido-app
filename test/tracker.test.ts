import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AmazonClient, DocumentItem, LibraryItem } from '../src/amazon/client.ts';
import { AmazonAuthError, AmazonChallengeError, AmazonHttpError, AmazonRateLimitError } from '../src/amazon/http.ts';
import { loadConfig } from '../src/config.ts';
import { allSessions, getBook, kvDelete, kvSet, loadPollState, openDb, savePollState } from '../src/db.ts';
import { importSessionsCsv, parseCsv } from '../src/import-export.ts';
import { createPoller } from '../src/poller.ts';
import { calendar, currentBook, dayKey, snapshot, stats } from '../src/stats.ts';
import {
  backfillFinished, calibrate, estimatedEnd, nextDelayMs, nextPollDelayMs, percentFrom,
  pollOnce, recordPollFailure, recordProgress, upsertBook,
} from '../src/tracker.ts';

const config = loadConfig({ LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid', LEIDO_COVER_LOOKUP: 'on' });
const item = (percent: number | null, asin = 'B1'): LibraryItem => ({
  asin,
  title: `Book ${asin}`,
  authors: ['An Author'],
  coverUrl: null,
  percent,
  kind: 'EBOOK',
  origin: 'PURCHASE',
});
const at = (iso: string) => new Date(iso);
const progress = (percent: number, asin = 'B1') => ({ asin, percent, position: null, syncTime: null, device: null });

test('the first sighting of a book is a baseline, not a reading session', () => {
  const db = openDb(':memory:');
  upsertBook(db, item(40), at('2026-12-01T10:00:00Z'));
  assert.equal(recordProgress(db, config, progress(40), at('2026-12-01T10:00:00Z')), true);
  assert.equal(allSessions(db).length, 0);
  assert.equal(getBook(db, 'B1')?.started_at, null);
  assert.equal(recordProgress(db, config, progress(40), at('2026-12-01T10:10:00Z')), false, 'no change, nothing stored');
});

test('progress within the gap extends a session; after the gap a new one starts', () => {
  const db = openDb(':memory:');
  upsertBook(db, item(0), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(0), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(2), at('2026-12-01T20:10:00Z'), at('2026-12-01T20:00:00Z'));
  recordProgress(db, config, progress(5), at('2026-12-01T20:25:00Z'), at('2026-12-01T20:10:00Z'));
  recordProgress(db, config, progress(9), at('2026-12-02T08:00:00Z'), at('2026-12-02T07:50:00Z'));

  const sessions = allSessions(db);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0]?.started_at, '2026-12-01T20:00:00.000Z', 'starts at the previous poll');
  assert.equal(sessions[0]?.duration_ms, 25 * 60_000);
  assert.equal(sessions[0]?.start_percent, 0);
  assert.equal(sessions[0]?.end_percent, 5);
  assert.equal(sessions[1]?.duration_ms, 10 * 60_000);
  assert.equal(getBook(db, 'B1')?.started_at, '2026-12-01T20:00:00.000Z');
});

test('a book is finished when it crosses the threshold, and moving backwards is not reading', () => {
  const db = openDb(':memory:');
  upsertBook(db, item(90), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(90), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(98), at('2026-12-03T21:00:00Z'));
  assert.equal(getBook(db, 'B1')?.finished_at, '2026-12-03T21:00:00.000Z');
  recordProgress(db, config, progress(10), at('2026-12-05T21:00:00Z'));
  assert.equal(allSessions(db).length, 1, 'going back to 10% adds no session');
  assert.equal(getBook(db, 'B1')?.finished_at, '2026-12-03T21:00:00.000Z');
});

test('Amazon sync time is used when plausible and ignored when it is not', () => {
  const db = openDb(':memory:');
  upsertBook(db, item(0), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(0), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, { ...progress(3), syncTime: at('2026-12-01T19:42:00Z') }, at('2026-12-01T19:50:00Z'));
  assert.equal(getBook(db, 'B1')?.last_read_at, '2026-12-01T19:42:00.000Z');
  recordProgress(db, config, { ...progress(6), syncTime: at('2031-01-01T00:00:00Z') }, at('2026-12-01T20:05:00Z'));
  assert.equal(getBook(db, 'B1')?.last_read_at, '2026-12-01T20:05:00.000Z', 'a sync time in the future is ignored');
});

// A fake Amazon shaped like the real one on amazon.es: the library list says
// 0% for every book, and the truth is each book's position and length.
function fakeClient(
  library: () => LibraryItem[] | Promise<LibraryItem[]>,
  positions: Record<string, number> = {},
  documents: DocumentItem[] = [],
) {
  const details: string[] = [];
  const asked: string[] = [];
  const client: AmazonClient = {
    findCover: async (title) => (title === 'Reading this' ? { contentType: 'image/jpeg', bytes: new Uint8Array([9, 9]) } : null),
    documents: async () => documents,
    documentPosition: async (asin) => {
      asked.push(asin);
      return positions[asin] === undefined
        ? { position: null, syncTime: null }
        : { position: positions[asin], syncTime: new Date('2026-12-12T17:46:14Z') };
    },
    library: async () => library(),
    detail: async (asin) => {
      details.push(asin);
      return {
        position: positions[asin] ?? null,
        syncTime: positions[asin] === undefined ? null : new Date('2026-06-09T09:50:00Z'),
        device: 'Kindle',
        metadataUrl: `https://cdn.example/${asin}`,
      };
    },
    metadata: async () => ({ startPosition: 0, endPosition: 1000 }),
    insights: async () => ({
      current_daily_streak: { duration: 2, start: '2026-12-11T00:00:00.000Z', end: '2026-12-12T00:00:00.000Z' },
      longest_daily_streak: { duration: 3, start: '2026-06-14T00:00:00.000Z', end: '2026-06-16T00:00:00.000Z' },
      goal_info: { titles_read: [{ asin: 'B3', date_read: '2026-09-12T21:04:11Z' }, { asin: 'GONE', date_read: 'nonsense' }] },
    }),
    cover: async () => null,
    readerOrigin: async () => 'https://leer.amazon.es',
  };
  return { client, details, positions, asked };
}

test('progress is measured from each book position when the library list says 0%', async () => {
  assert.equal(percentFrom(500, 0, 1000), 50);
  assert.equal(percentFrom(1200, 0, 1000), 100);
  assert.equal(percentFrom(null, 0, 1000), null);
  assert.equal(percentFrom(5, 0, 0), null);

  const db = openDb(':memory:');
  // B1 half read in June, B2 never opened, B3 finished in September and reset to the start.
  const fake = fakeClient(() => [item(0), item(0, 'B2'), item(0, 'B3')], { B1: 400, B3: 5 });
  const first = await pollOnce({ db, client: fake.client, config, now: at('2026-12-13T10:00:00Z') });
  assert.deepEqual(first, { ok: true, changed: 0, books: 3 });
  assert.equal(getBook(db, 'B1')?.percent, 40);
  assert.equal(getBook(db, 'B1')?.last_read_at, '2026-06-09T09:50:00.000Z', 'Amazon says when it was last read');
  assert.equal(getBook(db, 'B2')?.percent, 0);
  assert.equal(getBook(db, 'B3')?.finished_at, '2026-09-12T21:04:11.000Z', 'finish date from Reading Insights');
  assert.equal(allSessions(db).length, 0, 'what was read before installing is not a session');

  const now = at('2026-12-13T10:05:00Z');
  const snap = snapshot(db, config, now);
  assert.deepEqual(snap.books.map((book) => [book.asin, book.status]).sort(), [['B1', 'reading'], ['B2', 'unread'], ['B3', 'finished']]);
  const year = stats(snap, config, 2026, now);
  assert.equal(year.booksFinished, 1);
  assert.equal(year.currentStreak, 2, "Amazon's streak of Dec 11-12 is still alive on the 13th");
  assert.equal(year.longestStreak, 3);
  assert.equal(year.daysRead, 7, 'two streaks, the day B1 was last read and the day B3 was finished');
  assert.equal(year.minutesPerDayRead, null, 'no minutes were measured');

  // Reading B1 now: the position moves and a session starts.
  fake.positions.B1 = 460;
  const second = await pollOnce({ db, client: fake.client, config, now: at('2026-12-13T10:10:00Z') });
  assert.equal(second.changed, 1);
  assert.equal(getBook(db, 'B1')?.percent, 46);
  assert.equal(allSessions(db).length, 1);
  assert.equal(loadPollState(db).lastChangeAt, '2026-12-13T10:10:00.000Z');
});

test('a database first filled by the 0% list is corrected without inventing a session', () => {
  const db = openDb(':memory:');
  upsertBook(db, item(0), at('2026-12-13T09:00:00Z'));
  recordProgress(db, config, progress(0), at('2026-12-13T09:00:00Z'));
  recordProgress(db, config, { asin: 'B1', percent: 40, position: 400, syncTime: at('2026-06-09T09:50:00Z'), device: 'Kindle' }, at('2026-12-13T10:00:00Z'));
  assert.equal(getBook(db, 'B1')?.percent, 40);
  assert.equal(allSessions(db).length, 0);
  assert.equal(getBook(db, 'B1')?.started_at, null);
});

test('documents sent to the Kindle are tracked next to bought books, with an estimated length', async () => {
  assert.equal(estimatedEnd(1000, 300, null), 900, 'from the file size');
  assert.equal(estimatedEnd(1000, 2000, 900), 2040, 'a position past the estimate stretches it');
  assert.equal(estimatedEnd(5000, 300, 1200), 1200, 'an estimate never shrinks');
  assert.equal(estimatedEnd(null, null, null), null);

  const doc = (asin: string, title: string, markedRead = false): DocumentItem => ({
    asin,
    title,
    authors: ['Someone'],
    acquiredAt: at('2026-12-01T10:00:00Z'),
    sizeBytes: 1000,
    markedRead,
  });
  const db = openDb(':memory:');
  const fake = fakeClient(() => [], { D1: 300 }, [doc('D1', 'Reading this'), doc('D2', 'Not opened'), doc('D3', 'Done', true)]);
  await pollOnce({ db, client: fake.client, config, now: at('2026-12-13T10:00:00Z') });
  assert.deepEqual(fake.asked.sort(), ['D1', 'D2', 'D3']);
  assert.equal(getBook(db, 'D1')?.percent, 33.3, '300 of an estimated 900');
  assert.equal(getBook(db, 'D1')?.last_read_at, '2026-12-12T17:46:14.000Z');
  assert.equal(allSessions(db).length, 0);

  let snap = snapshot(db, config, at('2026-12-13T10:01:00Z'));
  const reading = snap.books.find((book) => book.asin === 'D1');
  assert.deepEqual([reading?.kind, reading?.status, reading?.percentEstimated], ['document', 'reading', true]);
  assert.equal(snap.books.find((book) => book.asin === 'D2')?.status, 'unread');
  const done = snap.books.find((book) => book.asin === 'D3');
  assert.deepEqual([done?.status, done?.percent, done?.percentEstimated], ['finished', 100, false]);
  assert.equal(currentBook(snap, at('2026-12-13T10:01:00Z'))?.asin, 'D1');

  // Covers: found by title for one document, remembered as missing for the others.
  const covers = db.prepare('SELECT asin, content_type FROM covers ORDER BY asin').all() as { asin: string; content_type: string }[];
  assert.deepEqual(covers.map((row) => `${row.asin}:${row.content_type}`), ['D1:image/jpeg', 'D2:none', 'D3:none']);
  assert.equal(reading?.cover, '/cover/D1');
  assert.equal(done?.cover, null);

  // Reading on: a session starts now, not at the time of an old bookmark.
  fake.positions.D1 = 420;
  const moved = await pollOnce({ db, client: fake.client, config, now: at('2026-12-13T10:10:00Z') });
  assert.equal(moved.changed, 1);
  assert.equal(getBook(db, 'D1')?.percent, 46.7);
  assert.equal(allSessions(db)[0]?.ended_at, '2026-12-13T10:10:00.000Z');
  snap = snapshot(db, config, at('2026-12-13T10:11:00Z'));
  assert.equal(snap.books.find((book) => book.asin === 'D1')?.sessions, 1);

  // The Kindle says 21%: from that one reading the length is known (2000).
  assert.equal(calibrate(db, 'D1', 21).percent, 21);
  assert.equal(getBook(db, 'D1')?.end_position, 2000);
  fake.positions.D1 = 500;
  await pollOnce({ db, client: fake.client, config, now: at('2026-12-13T10:20:00Z') });
  const exact = snapshot(db, config, at('2026-12-13T10:21:00Z')).books.find((book) => book.asin === 'D1');
  assert.deepEqual([exact?.percent, exact?.percentEstimated], [25, false]);
  assert.throws(() => calibrate(db, 'D2', 50), /no position yet/);
  assert.throws(() => calibrate(db, 'D1', 0), /above 0/);
});

test('only the most recent books are asked about on each poll; failures are remembered', async () => {
  const db = openDb(':memory:');
  const many = Array.from({ length: 8 }, (_, index) => item(0, `B${index}`));
  const fake = fakeClient(() => many);
  await pollOnce({ db, client: fake.client, config, now: at('2026-12-01T20:00:00Z') });
  assert.equal(fake.details.length, 8, 'the daily full scan reads every book');
  await pollOnce({ db, client: fake.client, config, now: at('2026-12-01T20:10:00Z') });
  assert.equal(fake.details.length, 13, 'a normal poll reads only the five most recent');

  const failing = fakeClient(() => {
    throw new AmazonAuthError('rejected');
  });
  const result = await pollOnce({ db, client: failing.client, config, now: at('2026-12-01T20:30:00Z') });
  assert.equal(result.ok, false);
  assert.equal(loadPollState(db).needsLogin, true);
  assert.equal(loadPollState(db).verificationRequired, false);
  assert.equal(nextPollDelayMs(config, loadPollState(db), new Date()), 6 * 3600_000);
  assert.equal(loadPollState(db).lastSuccessAt, '2026-12-01T20:10:00.000Z');
});

test('with title lookup off, books without a URL cannot consume the Amazon cover budget', async () => {
  const db = openDb(':memory:');
  const url = 'https://cdn.example/cover.jpg';
  upsertBook(db, { ...item(0), coverUrl: url }, at('2026-11-01T00:00:00Z'));
  for (let n = 0; n < 12; n++) upsertBook(db, item(0, `D${n}`), at('2026-12-01T00:00:00Z'));
  const { client } = fakeClient(() => []);
  const calls: string[] = [];
  client.findCover = async () => { calls.push('title search'); return null; };
  client.cover = async (input) => {
    calls.push(input);
    return { contentType: 'image/jpeg', bytes: new Uint8Array([9]) };
  };
  const off = loadConfig({ LEIDO_COVER_LOOKUP: 'off' });
  assert.equal((await pollOnce({ db, client, config: off })).ok, true);
  assert.deepEqual(calls, [url]);
  assert.deepEqual(db.prepare('SELECT asin FROM covers').all().map((row) => row.asin), ['B1']);
});

for (const stage of ['library', 'detail', 'metadata', 'documents', 'documentPosition', 'insights', 'cover', 'findCover']) {
  test(`verification during ${stage} stops all requests and keeps the previous successful poll`, async () => {
    const db = openDb(':memory:');
    const now = at('2026-12-13T10:00:00Z');
    const previous = '2026-12-01T09:00:00.000Z';
    const state = {
      ...loadPollState(db),
      lastSuccessAt: previous, lastChangeAt: previous, lastFullScanAt: previous, lastDocumentScanAt: previous,
    };
    savePollState(db, state);
    const calls: string[] = [];
    const logs: string[] = [];
    const request = <T>(name: keyof AmazonClient, value: T): T => {
      calls.push(name);
      if (stage === name) throw new AmazonChallengeError('private-token');
      return value;
    };
    const client: AmazonClient = {
      readerOrigin: async () => 'https://reader.example',
      library: async () => request('library', ['B1', 'B2'].map((asin) => ({
        ...item(0, asin), title: 'private-title', coverUrl: 'https://cdn.example/private-url',
      }))),
      detail: async () => request('detail', {
        position: 100, syncTime: null, device: 'private-device', metadataUrl: 'https://cdn.example/private-url',
      }),
      metadata: async () => request('metadata', { startPosition: 0, endPosition: 1000 }),
      documents: async () => request('documents', ['D1', 'D2'].map((asin) => ({
        asin, title: 'private-document', authors: [], acquiredAt: null, sizeBytes: 1000, markedRead: false,
      }))),
      documentPosition: async () => request('documentPosition', { position: 123, syncTime: null }),
      insights: async () => request('insights', {}),
      cover: async () => request('cover', null),
      findCover: async () => request('findCover', null),
    };
    const result = await pollOnce({ db, client, config, now, log: (line) => logs.push(line) });
    assert.equal(result.ok, false);
    assert.match(result.error ?? '', /verification/i);
    assert.equal(calls.at(-1), stage);
    assert.equal(calls.filter((name) => name === stage).length, 1);
    assert.deepEqual(loadPollState(db), {
      ...state, lastPollAt: now.toISOString(), lastError: result.error, verificationRequired: true,
    });
    assert.doesNotMatch(JSON.stringify({ result, logs, state: loadPollState(db) }), /private-/);
  });
}

test('verification survives a restart and only a successful owner retry resumes automatic polls', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'leido-pause-'));
  const original = openDb(dir);
  let opened = original;
  t.after(() => {
    if (opened.isOpen) opened.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  kvSet(original, 'pollState', { lastSuccessAt: '2026-12-01T10:00:00.000Z' });
  assert.equal(loadPollState(original).verificationRequired, false, 'old databases have a safe default');
  assert.equal(loadPollState(original).retryAt, null);
  const now = at('2026-12-02T10:00:00Z');
  recordPollFailure(original, new AmazonChallengeError('private-token'), now);
  const paused = loadPollState(original);
  original.close();

  const db = openDb(dir);
  opened = db;
  let calls = 0;
  const { client } = fakeClient(() => {
    calls++;
    if (calls === 1) throw new AmazonChallengeError('still challenged');
    if (calls === 2) throw new Error('private-network-error');
    return [];
  });
  const later = at('2026-12-16T10:00:00Z');
  const run = (manual = false) => pollOnce({ db, client, config, now: later, manual });
  assert.equal(nextPollDelayMs(config, loadPollState(db), later), null);
  assert.equal((await run()).ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(loadPollState(db), paused, 'a skipped poll does not touch timestamps or errors');
  for (let n = 1; n <= 2; n++) {
    assert.equal((await run(true)).ok, false);
    assert.equal(loadPollState(db).verificationRequired, true);
    assert.equal((await run()).ok, false);
    assert.equal(calls, n);
  }
  assert.equal((await run(true)).ok, true);
  const resumed = loadPollState(db);
  assert.equal(resumed.verificationRequired, false);
  assert.equal(resumed.lastError, null);
  assert.equal(resumed.lastSuccessAt, later.toISOString());
  assert.equal(nextPollDelayMs(config, resumed, later, () => 0.5), 600_000);
  assert.equal((await run()).ok, true);
  assert.equal(calls, 4);
});

test('a rate limit stops further requests and neither startup nor a manual poll can retry early', async () => {
  const db = openDb(':memory:');
  const start = at('2026-12-01T10:00:00Z');
  const { client, details } = fakeClient(() => [item(0), item(0, 'B2')]);
  const metadata = client.metadata;
  client.metadata = async () => { throw new AmazonRateLimitError('1200'); };
  assert.equal((await pollOnce({ db, client, config, now: start })).ok, false);
  const state = loadPollState(db);
  assert.equal(state.needsLogin, false);
  assert.equal(state.verificationRequired, false);
  assert.equal(state.lastSuccessAt, null);
  assert.equal(state.retryAt, '2026-12-01T10:20:00.000Z');
  assert.equal(nextPollDelayMs(config, state, start), 1200_000);
  assert.deepEqual(details, ['B1']);
  let calls = 0;
  client.metadata = metadata;
  client.library = async () => { calls++; return []; };
  for (const manual of [true, false]) {
    const now = at('2026-12-01T10:19:59Z');
    assert.equal((await pollOnce({ db, client, config, manual, now })).ok, false);
  }
  assert.equal(calls, 0);
  assert.deepEqual(loadPollState(db), state);
  assert.equal((await pollOnce({ db, client, config, now: at(state.retryAt) })).ok, true);
  assert.equal(calls, 1);
  assert.equal(loadPollState(db).retryAt, null);
});

test('no delayed library or error from a signed-out device reaches the next reader', async () => {
  for (const fail of [true, false]) {
    const db = openDb(':memory:');
    kvSet(db, 'credentials', { serial: 'one' });
    const { client, details } = fakeClient(() => {
      kvDelete(db, 'credentials');
      if (fail) {
        kvSet(db, 'credentials', { serial: 'two' });
        throw new AmazonChallengeError();
      }
      return [item(50)];
    });
    const state = loadPollState(db);
    const result = await pollOnce({ db, client, config });
    assert.equal(result.ok, false);
    assert.deepEqual(loadPollState(db), state);
    assert.deepEqual(details, []);
    assert.equal(getBook(db, 'B1'), undefined);
    db.close();
  }
});

test('the poller re-arms after verification, coalesces retries and observes an external resume', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 1) });
  const db = openDb(':memory:');
  kvSet(db, 'credentials', { serial: 'one' });
  let calls = 0;
  const { client } = fakeClient(() => {
    if (++calls === 1) throw new AmazonChallengeError();
    return [];
  });
  const poller = createPoller({ db, config, client: () => client, log: () => {} });
  t.after(() => { poller.stop(); db.close(); });
  assert.equal((await poller.run()).ok, false);
  assert.equal(loadPollState(db).verificationRequired, true);
  t.mock.timers.tick(7200_000);
  assert.equal(calls, 1);
  const retry = poller.run(true);
  assert.equal(poller.run(true), retry);
  assert.equal((await retry).ok, true);
  assert.equal(calls, 2);
  t.mock.timers.tick(700_000);
  assert.equal(calls, 3);
  await poller.run();
  recordPollFailure(db, new AmazonChallengeError());
  assert.equal((await poller.run()).ok, false);
  assert.equal(calls, 3);
  await pollOnce({ db, config, client, manual: true });
  assert.equal(calls, 4);
  t.mock.timers.tick(30_000);
  assert.equal(calls, 4);
  t.mock.timers.tick(700_000);
  assert.equal(calls, 5);
  await poller.run();
  poller.stop();
  t.mock.timers.tick(3600_000);
  assert.equal(calls, 5);
});

test('a concurrent probe can pause an in-flight poll, even during the last request', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'leido-probe-'));
  const db = openDb(dir);
  const probe = openDb(dir);
  t.after(() => {
    probe.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const now = at('2026-12-01T10:00:00Z');
  const later = at('2026-12-01T10:00:01Z');
  const { client, details } = fakeClient(() => {
    recordPollFailure(probe, new AmazonChallengeError(), later);
    return [item(0)];
  });
  assert.equal((await pollOnce({ db, client, config, now })).ok, false);
  assert.deepEqual(details, []);
  assert.equal(loadPollState(db).lastPollAt, later.toISOString());
  assert.equal(loadPollState(db).verificationRequired, true);

  client.library = async () => [item(0)];
  client.findCover = async () => {
    recordPollFailure(probe, new AmazonRateLimitError('900'), later);
    return null;
  };
  const retry = await pollOnce({ db, client, config, now: later, manual: true });
  assert.equal(retry.ok, false);
  assert.equal(loadPollState(db).retryAt, '2026-12-01T10:15:01.000Z');
  assert.equal(loadPollState(db).lastSuccessAt, null);
  assert.equal(db.isTransaction, false);
});

test('ordinary partial failures and progress produce useful logs without reading data or raw errors', async () => {
  const db = openDb(':memory:');
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const error = new Error('https://cdn.example/private-asin?token=private-token\nprivate-device');
  const { client, positions } = fakeClient(() => [item(0, 'private-asin')], { 'private-asin': 123 });
  const detail = client.detail;
  client.detail = async (asin) => ({ ...await detail(asin), device: 'private-device' });
  client.findCover = async () => { throw error; };
  client.insights = async () => { throw new AmazonHttpError(502); };
  const first = await pollOnce({ db, client, config, log, now: at('2026-12-01T10:00:00Z') });
  assert.equal(first.ok, true);
  positions['private-asin'] = 234;
  const second = await pollOnce({ db, client, config, log, now: at('2026-12-01T10:05:00Z') });
  assert.equal(second.changed, 1);
  assert.match(logs.join(' '), /fetching a cover/);
  assert.match(logs.join(' '), /Reading Insights.*HTTP 502/);
  assert.match(logs.join(' '), /progress changed/);
  client.library = async () => { throw error; };
  const failed = await pollOnce({ db, client, config, log, now: at('2026-12-01T10:10:00Z') });
  assert.equal(failed.ok, false);
  const state = loadPollState(db);
  assert.equal(state.verificationRequired, false);
  assert.equal(state.needsLogin, false);
  assert.equal(state.lastSuccessAt, '2026-12-01T10:05:00.000Z');
  assert.doesNotMatch(JSON.stringify({ failed, logs, state }), /private-|cdn.example|12\.3%|23\.4%/);
});

test('one missed position is recoverable, a poll that lost every reading cannot claim success', async () => {
  const db = openDb(':memory:');
  const { client } = fakeClient(() => [item(0), item(0, 'B2')], { B2: 300 });
  const detail = client.detail;
  const unavailable = async (): Promise<never> => { throw new AmazonHttpError(502); };
  client.detail = async (asin) => asin === 'B1' ? unavailable() : detail(asin);
  const first = at('2026-12-01T10:00:00Z');
  assert.equal((await pollOnce({ db, client, config, now: first })).ok, true);
  assert.equal(getBook(db, 'B2')?.percent, 30);
  client.detail = unavailable;
  const now = at('2026-12-01T10:10:00Z');
  const failed = await pollOnce({ db, client, config, now });
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /reading positions/);
  assert.equal(loadPollState(db).lastSuccessAt, first.toISOString());
  assert.equal(loadPollState(db).verificationRequired, false);
  assert.equal(loadPollState(db).needsLogin, false);
  assert.equal(getBook(db, 'B2')?.percent, 30);

  const empty = openDb(':memory:');
  client.library = async () => [];
  client.documents = unavailable;
  assert.equal((await pollOnce({ db: empty, client, config, now })).ok, false);
  assert.equal(loadPollState(empty).lastDocumentScanAt, null);
  client.documents = async () => [];
  assert.equal((await pollOnce({ db: empty, client, config, now })).ok, true);
});

test('polling is frequent after a change and slow otherwise', () => {
  const now = at('2026-12-01T20:00:00Z');
  assert.equal(nextDelayMs(config, '2026-12-01T19:55:00Z', now, () => 0.5), 90_000);
  assert.equal(nextDelayMs(config, '2026-12-01T12:00:00Z', now, () => 0.5), 600_000);
  assert.equal(nextDelayMs(config, null, now, () => 0.5), 600_000);
});

test('days are counted in the configured time zone', () => {
  assert.equal(dayKey('2026-06-30T22:30:00Z', 'Europe/Madrid'), '2026-07-01');
  assert.equal(dayKey('2026-06-30T22:30:00Z', 'UTC'), '2026-06-30');
});

test('stats: finished books, days read, streaks and hidden books', () => {
  const db = openDb(':memory:');
  for (const asin of ['B1', 'B2']) {
    upsertBook(db, item(0, asin), at('2026-11-30T10:00:00Z'));
    recordProgress(db, config, progress(0, asin), at('2026-11-30T10:00:00Z'));
  }
  // B1: read on Dec 1, 2 and 3, finished on the 3rd. B2: read on Dec 3.
  const days: [string, number][] = [['01', 30], ['02', 70], ['03', 100]];
  for (const [day, percent] of days) {
    recordProgress(db, config, progress(percent - 10), at(`2026-12-${day}T20:00:00Z`), at(`2026-12-${day}T19:50:00Z`));
    recordProgress(db, config, progress(percent), at(`2026-12-${day}T20:20:00Z`), at(`2026-12-${day}T20:00:00Z`));
  }
  recordProgress(db, config, progress(5, 'B2'), at('2026-12-03T22:00:00Z'), at('2026-12-03T21:50:00Z'));

  const now = at('2026-12-04T09:00:00Z');
  const snap = snapshot(db, config, now);
  const year = stats(snap, config, 2026, now);
  assert.equal(year.booksFinished, 1);
  assert.equal(year.finished[0]?.daysToFinish, 3);
  assert.equal(year.daysRead, 3);
  assert.equal(year.currentStreak, 3, 'still alive: yesterday was read');
  assert.equal(year.longestStreak, 3);
  assert.equal(year.minutesRead, 100);
  assert.equal(calendar(snap, config, 2026).find((day) => day.date === '2026-12-03')?.books, 2);
  assert.equal(currentBook(snap, now)?.asin, 'B2');
  const b1 = snap.books.find((book) => book.asin === 'B1');
  assert.equal(b1?.status, 'finished');
  assert.equal(b1?.percentPerHour, 66.7, '100% in 90 measured minutes');

  db.prepare("UPDATE books SET hidden = 1 WHERE asin = 'B2'").run();
  const hidden = snapshot(db, config, now);
  assert.equal(hidden.books.length, 1);
  assert.equal(currentBook(hidden, now), null);
  assert.equal(calendar(hidden, config, 2026).find((day) => day.date === '2026-12-03')?.books, 1);
});

test('the Amazon export is imported once, noise is dropped, and start dates are backfilled', () => {
  const csv = [
    '"start_timestamp","end_timestamp","ASIN","total_reading_millis","number_of_page_flips","device_family"',
    '2024-03-01T20:00:00Z,2024-03-01T20:30:00Z,B1,1800000,41,"Kindle, E-reader"',
    '2024-03-02T20:00:00Z,2024-03-02T20:00:00Z,B1,400,0,Kindle',
    'Not Available,2024-03-05T21:00:00Z,B9,600000,12,Kindle',
    '',
  ].join('\r\n');
  assert.equal(parseCsv('a,"b ""c"", d"\n1,2')[0]?.[1], 'b "c", d');

  const db = openDb(':memory:');
  upsertBook(db, item(50), at('2026-12-01T10:00:00Z'));
  const first = importSessionsCsv(db, csv);
  assert.deepEqual({ imported: first.imported, skipped: first.skipped, books: first.books }, { imported: 2, skipped: 1, books: 2 });
  assert.equal(importSessionsCsv(db, csv).imported, 0, 'importing twice adds nothing');
  assert.equal(getBook(db, 'B1')?.started_at, '2024-03-01T20:00:00.000Z');
  assert.equal(allSessions(db).find((session) => session.asin === 'B9')?.started_at, '2024-03-05T20:50:00.000Z');
  assert.equal(allSessions(db)[0]?.device, 'Kindle, E-reader');
  assert.throws(() => importSessionsCsv(db, 'a,b\n1,2'), /does not look like/);
});

test('finish dates come from the imported history when a book was finished before installing', () => {
  const csv = 'start_timestamp,end_timestamp,ASIN,total_reading_millis\n2024-03-01T20:00:00Z,2024-03-01T20:30:00Z,B1,1800000\n2024-03-09T20:00:00Z,2024-03-09T21:00:00Z,B2,3600000';
  // History first, then the library reports the book as finished.
  const db = openDb(':memory:');
  importSessionsCsv(db, csv);
  upsertBook(db, item(100), at('2026-12-01T10:00:00Z'));
  recordProgress(db, config, progress(100), at('2026-12-01T10:00:00Z'));
  assert.equal(getBook(db, 'B1')?.finished_at, '2024-03-01T20:30:00.000Z');
  assert.equal(getBook(db, 'B1')?.title, 'Book B1', 'the library fills in the title');
  assert.equal(snapshot(db, config).books.find((book) => book.asin === 'B2')?.status, 'unread', 'no progress known yet');

  // Library first, then the history.
  const other = openDb(':memory:');
  upsertBook(other, item(100, 'B2'), at('2026-12-01T10:00:00Z'));
  recordProgress(other, config, progress(100, 'B2'), at('2026-12-01T10:00:00Z'));
  assert.equal(getBook(other, 'B2')?.finished_at, null);
  importSessionsCsv(other, csv);
  assert.equal(backfillFinished(other, config), 1);
  assert.equal(getBook(other, 'B2')?.finished_at, '2024-03-09T21:00:00.000Z');
  assert.equal(stats(snapshot(other, config), config, 2024, at('2026-12-01T10:00:00Z')).booksFinished, 1);
});

test('a book barely opened is not being read, unless it was seen moving', () => {
  const db = openDb(':memory:');
  for (const [asin, percent] of [['B1', 1], ['B2', 4], ['B3', 9.7]] as const) {
    upsertBook(db, item(0, asin), at('2026-12-01T10:00:00Z'));
    recordProgress(db, config, { asin, percent, position: 10, syncTime: at('2026-09-13T11:42:00Z'), device: null }, at('2026-12-01T10:00:00Z'));
  }
  const status = () => Object.fromEntries(snapshot(db, config, at('2026-12-01T12:00:00Z')).books.map((book) => [book.asin, book.status]));
  assert.deepEqual(status(), { B1: 'unread', B2: 'unread', B3: 'reading' });
  // B1 moves while Leído is watching: now it is being read, however early.
  recordProgress(db, config, { asin: 'B1', percent: 1.4, position: 14, syncTime: null, device: null }, at('2026-12-01T11:00:00Z'), at('2026-12-01T10:50:00Z'));
  assert.equal(status().B1, 'reading');
});
