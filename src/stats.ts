import type { Config } from './config.ts';
import { allBooks, allSessions, type BookRow, type Db, kvGet, type SessionRow } from './db.ts';

type Tuning = Pick<Config, 'timeZone' | 'finishedPercent' | 'maxSessionSec' | 'startedPercent'>;

const formatters = new Map<string, Intl.DateTimeFormat>();

// Calendar day (YYYY-MM-DD) of an instant in the configured time zone.
export function dayKey(instant: string | Date, timeZone: string): string {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timeZone, formatter);
  }
  return formatter.format(typeof instant === 'string' ? new Date(instant) : instant);
}

export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export type BookStatus = 'unread' | 'reading' | 'finished';

export type PublicBook = {
  asin: string;
  title: string;
  authors: string[];
  status: BookStatus;
  // 'document' is a file sent to the Kindle; its percentage is an estimate.
  kind: 'book' | 'document';
  percent: number | null;
  percentEstimated: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  lastReadAt: string | null;
  lastDevice: string | null;
  daysToFinish: number | null;
  daysReading: number | null;
  daysRead: number;
  readingMinutes: number;
  sessions: number;
  percentPerHour: number | null;
  minutesLeft: number | null;
  cover: string | null;
};

// A book counts as being read once it is past the first few pages, or as soon
// as Leído itself has seen it move. Opening a book to look at it is not reading.
export function statusOf(book: BookRow, tuning: Tuning, hasSessions = false): BookStatus {
  if (book.finished_at || (book.percent ?? 0) >= tuning.finishedPercent) return 'finished';
  if (hasSessions || ((book.percent ?? 0) > 0 && (book.percent ?? 0) >= tuning.startedPercent)) return 'reading';
  return 'unread';
}

// Session durations are capped everywhere, so a book left open on the Kindle
// does not count as hours of reading.
export function minutesOf(session: SessionRow, tuning: Tuning): number {
  return Math.min(Math.max(session.duration_ms, 0), tuning.maxSessionSec * 1000) / 60_000;
}

function daysBetween(from: string, to: string, timeZone: string): number {
  const a = new Date(`${dayKey(from, timeZone)}T12:00:00Z`).getTime();
  const b = new Date(`${dayKey(to, timeZone)}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}

export function toPublicBook(
  book: BookRow,
  sessions: SessionRow[],
  tuning: Tuning,
  hasCover: boolean,
  now: Date,
): PublicBook {
  // Only sessions Leído witnessed count: an imported history says a book was
  // read once, not that it is being read now.
  const status = statusOf(book, tuning, sessions.some((session) => session.source === 'poll'));
  const readingMinutes = sessions.reduce((sum, session) => sum + minutesOf(session, tuning), 0);
  // Pace only from sessions that measured both time and progress.
  let pacedMinutes = 0;
  let pacedPercent = 0;
  for (const session of sessions) {
    const minutes = minutesOf(session, tuning);
    const delta = (session.end_percent ?? 0) - (session.start_percent ?? 0);
    if (minutes >= 1 && session.start_percent !== null && session.end_percent !== null && delta > 0) {
      pacedMinutes += minutes;
      pacedPercent += delta;
    }
  }
  const percentPerHour = pacedMinutes >= 10 ? (pacedPercent / pacedMinutes) * 60 : null;
  const startedAt = book.started_at ?? sessions[0]?.started_at ?? null;
  return {
    asin: book.asin,
    title: book.title ?? book.asin,
    authors: JSON.parse(book.authors) as string[],
    status,
    kind: book.kind === 'PDOC' ? 'document' : 'book',
    percent: book.percent,
    percentEstimated: book.estimated === 1 && status === 'reading',
    startedAt,
    finishedAt: book.finished_at,
    lastReadAt: book.last_read_at ?? sessions.at(-1)?.ended_at ?? null,
    lastDevice: book.last_device,
    daysToFinish: startedAt && book.finished_at ? daysBetween(startedAt, book.finished_at, tuning.timeZone) : null,
    daysReading: startedAt && status === 'reading' ? daysBetween(startedAt, now.toISOString(), tuning.timeZone) : null,
    daysRead: new Set(sessions.map((session) => dayKey(session.started_at, tuning.timeZone))).size,
    readingMinutes: Math.round(readingMinutes),
    sessions: sessions.length,
    percentPerHour: percentPerHour === null ? null : Math.round(percentPerHour * 10) / 10,
    minutesLeft:
      percentPerHour && status === 'reading' && book.percent !== null
        ? Math.round(((100 - book.percent) / percentPerHour) * 60)
        : null,
    cover: hasCover ? `/cover/${book.asin}` : null,
  };
}

export type Snapshot = {
  books: PublicBook[];
  sessions: SessionRow[];
  // Days known to have had reading even though no session was measured: the
  // days of Amazon's own streaks, and the days books were last read or finished.
  knownDays: Set<string>;
  // When Leído first looked at a visible book: from then on, polling measures
  // reading time. Before it, only an imported history does.
  watchedSince: string | null;
};

type StoredInsights = { currentStreak?: { start: string; end: string } | null; longestStreak?: { start: string; end: string } | null };

function knownDaysOf(db: Db, books: PublicBook[], timeZone: string): Set<string> {
  const days = new Set<string>();
  const insights = kvGet<StoredInsights>(db, 'insights');
  for (const streak of [insights?.currentStreak, insights?.longestStreak]) {
    if (!streak || !/^\d{4}-\d\d-\d\d$/.test(streak.start) || !/^\d{4}-\d\d-\d\d$/.test(streak.end)) continue;
    let date = streak.start;
    for (let count = 0; date <= streak.end && count < 1000; count += 1) {
      days.add(date);
      date = addDays(date, 1);
    }
  }
  for (const book of books) {
    if (book.finishedAt) days.add(dayKey(book.finishedAt, timeZone));
    if (book.lastReadAt && (book.percent ?? 0) > 0) days.add(dayKey(book.lastReadAt, timeZone));
  }
  return days;
}

// Everything the public endpoints show. Hidden books never leave this function.
export function snapshot(db: Db, tuning: Tuning, now = new Date()): Snapshot {
  const visible = allBooks(db).filter((book) => !book.hidden);
  const visibleAsins = new Set(visible.map((book) => book.asin));
  const sessions = allSessions(db).filter((session) => visibleAsins.has(session.asin));
  const byBook = new Map<string, SessionRow[]>();
  for (const session of sessions) {
    const list = byBook.get(session.asin) ?? [];
    list.push(session);
    byBook.set(session.asin, list);
  }
  const covers = new Set(
    (db.prepare("SELECT asin FROM covers WHERE content_type != 'none'").all() as { asin: string }[]).map((row) => row.asin),
  );
  const books = visible
    .map((book) => toPublicBook(book, byBook.get(book.asin) ?? [], tuning, covers.has(book.asin), now))
    .sort((a, b) => (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? ''));
  const firstLooks = db.prepare('SELECT asin, MIN(observed_at) AS at FROM observations GROUP BY asin').all() as
    { asin: string; at: string }[];
  const watchedSince = firstLooks.filter((row) => visibleAsins.has(row.asin)).map((row) => row.at).sort()[0] ?? null;
  return { books, sessions, knownDays: knownDaysOf(db, books, tuning.timeZone), watchedSince };
}

// `read` is true for a day with measured sessions or otherwise known to have
// had reading; such a day can have zero minutes.
export type Day = { date: string; read: boolean; minutes: number; sessions: number; books: number };

export function calendar(snap: Snapshot, tuning: Tuning, year: number): Day[] {
  const days = new Map<string, { minutes: number; sessions: number; books: Set<string> }>();
  for (const session of snap.sessions) {
    const date = dayKey(session.started_at, tuning.timeZone);
    if (!date.startsWith(`${year}-`)) continue;
    const day = days.get(date) ?? { minutes: 0, sessions: 0, books: new Set<string>() };
    day.minutes += minutesOf(session, tuning);
    day.sessions += 1;
    day.books.add(session.asin);
    days.set(date, day);
  }
  const result: Day[] = [];
  for (let date = `${year}-01-01`; date.startsWith(`${year}-`); date = addDays(date, 1)) {
    const day = days.get(date);
    result.push({
      date,
      read: (day?.sessions ?? 0) > 0 || snap.knownDays.has(date),
      minutes: Math.round(day?.minutes ?? 0),
      sessions: day?.sessions ?? 0,
      books: day?.books.size ?? 0,
    });
  }
  return result;
}

export type Stats = {
  year: number;
  booksFinished: number;
  booksStarted: number;
  booksReading: number;
  daysRead: number;
  daysInPeriod: number;
  minutesRead: number;
  minutesPerDayRead: number | null;
  averageDaysToFinish: number | null;
  currentStreak: number;
  longestStreak: number;
  finished: { asin: string; title: string; authors: string[]; finishedAt: string; daysToFinish: number | null }[];
};

// `days` is the year's calendar, for a caller that has it already.
export function stats(snap: Snapshot, tuning: Tuning, year: number, now = new Date(), days = calendar(snap, tuning, year)): Stats {
  const inYear = (instant: string | null) => instant !== null && dayKey(instant, tuning.timeZone).startsWith(`${year}-`);
  const today = dayKey(now, tuning.timeZone);
  const elapsed = days.filter((day) => day.date <= today);
  const read = elapsed.filter((day) => day.read);
  const measured = read.filter((day) => day.minutes > 0);
  const minutesRead = read.reduce((sum, day) => sum + day.minutes, 0);

  let longest = 0;
  let run = 0;
  for (const day of elapsed) {
    run = day.read ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  // The streak is still alive if today has no reading yet but yesterday had.
  const allDays = new Set([...snap.knownDays, ...snap.sessions.map((session) => dayKey(session.started_at, tuning.timeZone))]);
  let current = 0;
  let cursor = allDays.has(today) ? today : addDays(today, -1);
  while (allDays.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  const finished = snap.books
    .filter((book) => inYear(book.finishedAt))
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));
  const durations = finished.map((book) => book.daysToFinish).filter((value): value is number => value !== null);
  return {
    year,
    booksFinished: finished.length,
    booksStarted: snap.books.filter((book) => inYear(book.startedAt)).length,
    booksReading: snap.books.filter((book) => book.status === 'reading').length,
    daysRead: read.length,
    daysInPeriod: elapsed.length,
    minutesRead,
    minutesPerDayRead: measured.length ? Math.round(minutesRead / measured.length) : null,
    averageDaysToFinish: durations.length
      ? Math.round((durations.reduce((sum, value) => sum + value, 0) / durations.length) * 10) / 10
      : null,
    currentStreak: year === Number(today.slice(0, 4)) ? current : 0,
    longestStreak: longest,
    finished: finished.map((book) => ({
      asin: book.asin,
      title: book.title,
      authors: book.authors,
      finishedAt: book.finishedAt as string,
      daysToFinish: book.daysToFinish,
    })),
  };
}

// The book shown as "reading now": the most recently read unfinished book,
// as long as it was touched in the last `maxAgeDays` days.
export function currentBook(snap: Snapshot, now = new Date(), maxAgeDays = 60): PublicBook | null {
  const book = snap.books.find((candidate) => candidate.status === 'reading' && candidate.lastReadAt !== null);
  if (!book?.lastReadAt) return null;
  return now.getTime() - new Date(book.lastReadAt).getTime() <= maxAgeDays * 86_400_000 ? book : null;
}
