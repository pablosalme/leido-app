import type { Config } from './config.ts';
import type { SessionRow } from './db.ts';
import { addDays, dayKey, minutesOf, type PublicBook, type Snapshot } from './stats.ts';

// Reading time: how long books take and where the minutes go.
//
// Minutes are only as good as the sessions behind them: exact for sessions
// imported from Amazon's export, approximate (and usually low) for sessions
// Leído noticed by polling, and missing altogether on days known to have had
// reading only from Amazon's streaks. So averages say what they were computed
// over, a figure with nothing behind it is null rather than 0, and figures
// extrapolated from a pace are named "estimated".

type Tuning = Pick<Config, 'timeZone' | 'finishedPercent' | 'maxSessionSec' | 'startedPercent'>;

// A calendar year, or everything there is.
export type Period = number | 'all';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const DAYS_PER_MONTH = 365.25 / 12;
const HOUR_MS = 3_600_000;

const round1 = (value: number) => Math.round(value * 10) / 10;
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
const mean = (values: number[]) => (values.length ? total(values) / values.length : null);

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

// A session counts as timed when it lasted at least a minute. Shorter ones are
// mostly a late sync that Leído saw as a single jump, with no time to it. The
// same threshold decides which sessions give a book its pace.
const isTimed = (minutes: number) => minutes >= 1;

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

// The wall-clock time of an instant in the configured time zone, written as if
// it were UTC, so that its date, hour and weekday can be read with getUTC*.
function wallClock(instant: Date, timeZone: string): number {
  let formatter = wallFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    wallFormatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  return (
    Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) +
    instant.getUTCMilliseconds()
  );
}

// One session on the reader's clock. It belongs to the day it started on, as
// in the calendar; its minutes are spread over the hours it covered, so a
// session from 20:50 to 21:30 gives 10 minutes to 20h and 30 to 21h. The clock
// is read once, at the start: a session across a daylight-saving change puts
// the minutes after it an hour off, which is rare and harmless.
type Placed = {
  session: SessionRow;
  day: string;
  weekday: number;
  hour: number;
  minutes: number;
  spread: [hour: number, minutes: number][];
};

function place(session: SessionRow, tuning: Tuning): Placed {
  const start = wallClock(new Date(session.started_at), tuning.timeZone);
  const minutes = minutesOf(session, tuning);
  const end = start + minutes * 60_000;
  const spread: [number, number][] = [];
  let cursor = start;
  while (cursor < end) {
    const next = Math.min(end, (Math.floor(cursor / HOUR_MS) + 1) * HOUR_MS);
    spread.push([new Date(cursor).getUTCHours(), (next - cursor) / 60_000]);
    cursor = next;
  }
  const date = new Date(start);
  return {
    session,
    day: date.toISOString().slice(0, 10),
    weekday: (date.getUTCDay() + 6) % 7,
    hour: date.getUTCHours(),
    minutes,
    spread,
  };
}

const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

export type WeekdaySlot = { weekday: string; minutes: number; sessions: number; days: number };
export type HourSlot = { hour: number; minutes: number; sessions: number };

// `days` are the reading days to count per weekday, including any known only
// from Amazon's streaks, which have days but no minutes.
function byWeekday(placed: Placed[], days: Iterable<string>): WeekdaySlot[] {
  const slots = WEEKDAYS.map((weekday) => ({ weekday: weekday as string, minutes: 0, sessions: 0, days: 0 }));
  for (const item of placed) {
    const slot = slots[item.weekday] as WeekdaySlot;
    slot.minutes += item.minutes;
    slot.sessions += 1;
  }
  for (const day of days) (slots[weekdayOf(day)] as WeekdaySlot).days += 1;
  return slots.map((slot) => ({ ...slot, minutes: Math.round(slot.minutes) }));
}

// Sessions are counted in the hour they started; minutes where they fell.
function byHour(placed: Placed[]): HourSlot[] {
  const slots = Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: 0, sessions: 0 }));
  for (const item of placed) {
    (slots[item.hour] as HourSlot).sessions += 1;
    for (const [hour, minutes] of item.spread) (slots[hour] as HourSlot).minutes += minutes;
  }
  return slots.map((slot) => ({ ...slot, minutes: Math.round(slot.minutes) }));
}

function minutesByDay(placed: Placed[]): Map<string, number> {
  const days = new Map<string, number>();
  for (const item of placed) days.set(item.day, (days.get(item.day) ?? 0) + item.minutes);
  return days;
}

// A day is timed when it has at least one measured minute, as in the stats.
const timedDaysOf = (days: Map<string, number>) => [...days.values()].filter((minutes) => Math.round(minutes) > 0).length;

// The slot with the most minutes, or null when nothing was timed.
function busiest<T extends { minutes: number }>(slots: T[]): T | null {
  let best: T | null = null;
  for (const slot of slots) if (slot.minutes > 0 && (!best || slot.minutes > best.minutes)) best = slot;
  return best;
}

// Leído saw this book from its first pages: its first session was imported
// from Amazon's history, or began before the book was past the first few
// percent. Otherwise the book was already under way when Leído first saw it,
// and its dates and minutes only cover the part that came after.
export function readFromStart(sessions: SessionRow[], tuning: Pick<Config, 'startedPercent'>): boolean {
  const first = sessions[0];
  if (!first) return false;
  return first.source === 'export' || (first.start_percent !== null && first.start_percent <= tuning.startedPercent);
}

export type BookTime = {
  readFromStart: boolean;
  firstSessionAt: string | null;
  lastSessionAt: string | null;
  calendarDays: number | null;
  daysRead: number;
  daysTimed: number;
  minutes: number;
  minutesExact: number;
  minutesApproximate: number;
  minutesPerReadingDay: number | null;
  sessions: number;
  timedSessions: number;
  averageSessionMinutes: number | null;
  longestSessionMinutes: number | null;
  percentPerHour: number | null;
  estimatedTotalMinutes: number | null;
  estimatedMinutesLeft: number | null;
  byWeekday: WeekdaySlot[];
  byHour: HourSlot[];
};

// The time one book took. `sessions` are that book's sessions, oldest first.
export function bookTime(book: PublicBook, sessions: SessionRow[], tuning: Tuning): BookTime {
  const placed = sessions.map((session) => place(session, tuning));
  const days = minutesByDay(placed);
  const daysTimed = timedDaysOf(days);
  const timed = placed.map((item) => item.minutes).filter(isTimed);
  const minutes = book.readingMinutes;
  const exact = Math.min(minutes, Math.round(total(placed.filter((item) => item.session.source === 'export').map((item) => item.minutes))));
  return {
    readFromStart: readFromStart(sessions, tuning),
    firstSessionAt: sessions[0]?.started_at ?? null,
    lastSessionAt: sessions.at(-1)?.ended_at ?? null,
    calendarDays: book.daysToFinish ?? book.daysReading,
    daysRead: days.size,
    daysTimed,
    minutes,
    minutesExact: exact,
    minutesApproximate: minutes - exact,
    minutesPerReadingDay: daysTimed ? Math.round(minutes / daysTimed) : null,
    sessions: sessions.length,
    timedSessions: timed.length,
    averageSessionMinutes: timed.length ? Math.round(total(timed) / timed.length) : null,
    longestSessionMinutes: timed.length ? Math.round(Math.max(...timed)) : null,
    percentPerHour: book.percentPerHour,
    // The whole book at the pace measured on it.
    estimatedTotalMinutes: book.percentPerHour ? Math.round((100 / book.percentPerHour) * 60) : null,
    estimatedMinutesLeft: book.minutesLeft,
    byWeekday: byWeekday(placed, days.keys()),
    byHour: byHour(placed),
  };
}

type BookRef = { asin: string; title: string; authors: string[] };
type FinishedBook = BookRef & { finishedAt: string; daysToFinish: number; daysRead: number; minutes: number };
export type MonthSlot = { month: string; minutes: number; sessions: number; readingDays: number; booksFinished: number };

export type TimeReport = {
  timeZone: string;
  period: { year: number | null; from: string; to: string; days: number; measuredDays: number };
  minutes: number;
  minutesExact: number;
  minutesApproximate: number;
  readingDays: number;
  timedDays: number;
  sessions: number;
  timedSessions: number;
  averages: {
    minutesPerDay: number | null;
    minutesPerWeek: number | null;
    minutesPerMonth: number | null;
    minutesPerReadingDay: number | null;
    sessionMinutes: number | null;
    sessionsPerReadingDay: number | null;
  };
  longestSession: (BookRef & { startedAt: string; minutes: number }) | null;
  books: {
    finished: number;
    counted: number;
    averageDaysToFinish: number | null;
    medianDaysToFinish: number | null;
    averageDaysRead: number | null;
    averageMinutesPerBook: number | null;
    medianMinutesPerBook: number | null;
    fastest: FinishedBook | null;
    slowest: FinishedBook | null;
  };
  byBook: (BookRef & { status: PublicBook['status']; minutes: number; sessions: number; days: number; totalMinutes: number })[];
  rhythm: {
    busiestWeekday: string | null;
    peakHour: number | null;
    busiestMonth: string | null;
    byWeekday: WeekdaySlot[];
    byHour: HourSlot[];
    byMonth: MonthSlot[];
  };
  notes: string[];
};

function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
}

function countDays(from: string, to: string): number {
  if (from > to) return 0;
  return Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000) + 1;
}

// "All time" starts on the first day anything is known about: a session, a
// book's start or finish, or a day known from Amazon's streaks.
function rangeOf(snap: Snapshot, placed: Placed[], period: Period, today: string, timeZone: string): { from: string; to: string } {
  if (period !== 'all') {
    const end = `${period}-12-31`;
    return { from: `${period}-01-01`, to: end < today ? end : today };
  }
  let from = today;
  const consider = (day: string) => {
    if (day < from) from = day;
  };
  if (placed[0]) consider(placed[0].day);
  for (const day of snap.knownDays) consider(day);
  for (const book of snap.books) {
    if (book.startedAt) consider(dayKey(book.startedAt, timeZone));
    if (book.finishedAt) consider(dayKey(book.finishedAt, timeZone));
  }
  return { from, to: today };
}

// Reading time over a year or all time, up to today.
export function readingTime(snap: Snapshot, tuning: Tuning, period: Period, now = new Date()): TimeReport {
  const timeZone = tuning.timeZone;
  const today = dayKey(now, timeZone);
  const placed = snap.sessions.map((session) => place(session, tuning));
  const range = rangeOf(snap, placed, period, today, timeZone);
  const inRange = (day: string) => day >= range.from && day <= range.to;
  const here = placed.filter((item) => inRange(item.day));
  const books = new Map(snap.books.map((book) => [book.asin, book]));
  const refOf = (asin: string): BookRef => {
    const book = books.get(asin);
    return { asin, title: book?.title ?? asin, authors: book?.authors ?? [] };
  };

  // Days on which time could have been measured: those covered by the
  // imported history, and every day since Leído started watching. Daily,
  // weekly and monthly rates are over these days, so a year that began before
  // Leído was installed is not diluted by months it could not see.
  const exported = placed.filter((item) => item.session.source === 'export');
  const exportFrom = exported[0]?.day ?? null;
  const exportTo = exported.at(-1)?.day ?? null;
  const watchedFrom = snap.watchedSince ? dayKey(snap.watchedSince, timeZone) : null;
  const days = countDays(range.from, range.to);
  let measuredDays = 0;
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    const inExport = exportFrom !== null && exportTo !== null && day >= exportFrom && day <= exportTo;
    if (inExport || (watchedFrom !== null && day >= watchedFrom)) measuredDays += 1;
  }

  const dayMinutes = minutesByDay(here);
  const timedDays = timedDaysOf(dayMinutes);
  // Rounded per day and then added up, exactly like the stats and the calendar.
  const minutes = total([...dayMinutes.values()].map(Math.round));
  const exact = Math.min(minutes, Math.round(total(here.filter((item) => item.session.source === 'export').map((item) => item.minutes))));
  const readingDays = new Set(dayMinutes.keys());
  for (const day of snap.knownDays) if (inRange(day)) readingDays.add(day);
  const timed = here.filter((item) => isTimed(item.minutes));
  const longest = timed.reduce<Placed | null>((best, item) => (!best || item.minutes > best.minutes ? item : best), null);
  const rate = timedDays && measuredDays ? minutes / measuredDays : null;

  // Book averages only count books Leído saw from the start, with both dates
  // and some measured time: for the others the days and minutes are partial.
  const sessionsByBook = new Map<string, SessionRow[]>();
  for (const session of snap.sessions) {
    const list = sessionsByBook.get(session.asin) ?? [];
    list.push(session);
    sessionsByBook.set(session.asin, list);
  }
  const finished = snap.books.filter((book) => book.finishedAt !== null && inRange(dayKey(book.finishedAt, timeZone)));
  const counted: FinishedBook[] = finished
    .filter(
      (book) => book.daysToFinish !== null && book.readingMinutes >= 1 && readFromStart(sessionsByBook.get(book.asin) ?? [], tuning),
    )
    .map((book) => ({
      ...refOf(book.asin),
      finishedAt: book.finishedAt as string,
      daysToFinish: book.daysToFinish as number,
      daysRead: book.daysRead,
      minutes: book.readingMinutes,
    }));
  const bySpeed = [...counted].sort((a, b) => a.daysToFinish - b.daysToFinish || a.minutes - b.minutes);
  const nullable = (value: number | null, round: (value: number) => number) => (value === null ? null : round(value));

  const perBook = new Map<string, { minutes: number; sessions: number; days: Set<string> }>();
  for (const item of here) {
    const entry = perBook.get(item.session.asin) ?? { minutes: 0, sessions: 0, days: new Set<string>() };
    entry.minutes += item.minutes;
    entry.sessions += 1;
    entry.days.add(item.day);
    perBook.set(item.session.asin, entry);
  }
  const byBook = [...perBook]
    .map(([asin, entry]) => ({
      ...refOf(asin),
      status: books.get(asin)?.status ?? 'unread',
      minutes: Math.round(entry.minutes),
      sessions: entry.sessions,
      days: entry.days.size,
      totalMinutes: books.get(asin)?.readingMinutes ?? 0,
    }))
    .sort((a, b) => b.minutes - a.minutes || b.sessions - a.sessions);

  const months = new Map<string, MonthSlot>();
  if (range.from <= range.to) {
    for (let month = range.from.slice(0, 7); month <= range.to.slice(0, 7); month = nextMonth(month)) {
      months.set(month, { month, minutes: 0, sessions: 0, readingDays: 0, booksFinished: 0 });
    }
  }
  const monthOf = (day: string) => months.get(day.slice(0, 7)) as MonthSlot;
  for (const [day, value] of dayMinutes) monthOf(day).minutes += Math.round(value);
  for (const item of here) monthOf(item.day).sessions += 1;
  for (const day of readingDays) monthOf(day).readingDays += 1;
  for (const book of finished) monthOf(dayKey(book.finishedAt as string, timeZone)).booksFinished += 1;
  const weekdays = byWeekday(here, readingDays);
  const hours = byHour(here);

  const notes = [
    "Minutes are measured reading time: exact for sessions imported from Amazon's export, approximate and usually low for sessions Leído noticed by polling.",
  ];
  const untimed = readingDays.size - timedDays;
  if (untimed > 0) {
    const count = plural(untimed, 'reading day has', 'reading days have');
    notes.push(
      `${count} no measured minutes, because the Kindle synced late or the day is only known from Amazon's streaks. Averages per reading day leave ${untimed === 1 ? 'it' : 'them'} out.`,
    );
  }
  if (measuredDays === 0) notes.push('No reading time could be measured in this period.');
  else if (measuredDays < days) {
    notes.push(
      `Time could only be measured on ${measuredDays} of the ${days} days in this period: the days of the imported history and those since Leído started watching. Averages per day, week and month are over those days.`,
    );
  }
  const left = finished.length - counted.length;
  if (left > 0) {
    const them = left === 1 ? 'it' : 'them';
    const which =
      finished.length === 1 ? 'The one finished book is' : `${left} of the ${finished.length} finished books ${left === 1 ? 'is' : 'are'}`;
    notes.push(`${which} left out of the book averages: Leído did not see ${them} from the start, or measured no time for ${them}.`);
  }

  return {
    timeZone,
    period: { year: period === 'all' ? null : period, from: range.from, to: range.to, days, measuredDays },
    minutes,
    minutesExact: exact,
    minutesApproximate: minutes - exact,
    readingDays: readingDays.size,
    timedDays,
    sessions: here.length,
    timedSessions: timed.length,
    averages: {
      minutesPerDay: nullable(rate, round1),
      minutesPerWeek: nullable(rate, (value) => Math.round(value * 7)),
      minutesPerMonth: nullable(rate, (value) => Math.round(value * DAYS_PER_MONTH)),
      minutesPerReadingDay: timedDays ? Math.round(minutes / timedDays) : null,
      sessionMinutes: nullable(mean(timed.map((item) => item.minutes)), Math.round),
      sessionsPerReadingDay: dayMinutes.size ? round1(here.length / dayMinutes.size) : null,
    },
    longestSession: longest
      ? { ...refOf(longest.session.asin), startedAt: longest.session.started_at, minutes: Math.round(longest.minutes) }
      : null,
    books: {
      finished: finished.length,
      counted: counted.length,
      averageDaysToFinish: nullable(mean(counted.map((book) => book.daysToFinish)), round1),
      medianDaysToFinish: median(counted.map((book) => book.daysToFinish)),
      averageDaysRead: nullable(mean(counted.map((book) => book.daysRead)), round1),
      averageMinutesPerBook: nullable(mean(counted.map((book) => book.minutes)), Math.round),
      medianMinutesPerBook: nullable(median(counted.map((book) => book.minutes)), Math.round),
      fastest: bySpeed[0] ?? null,
      slowest: bySpeed.at(-1) ?? null,
    },
    byBook,
    rhythm: {
      busiestWeekday: busiest(weekdays)?.weekday ?? null,
      peakHour: busiest(hours)?.hour ?? null,
      busiestMonth: busiest([...months.values()])?.month ?? null,
      byWeekday: weekdays,
      byHour: hours,
      byMonth: [...months.values()],
    },
    notes,
  };
}
