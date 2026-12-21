import type { AmazonClient, DocumentItem, LibraryItem } from './amazon/client.ts';
import { AmazonAuthError, AmazonChallengeError, AmazonHttpError, AmazonRateLimitError, isAmazonPause } from './amazon/http.ts';
import type { Config } from './config.ts';
import { type BookRow, type Db, getBook, kvSet, loadCredentials, loadPollState, type PollState, type SessionRow, updatePollState } from './db.ts';

const FULL_SCAN_EVERY_MS = 24 * 3600_000;
const SYNC_TIME_MAX_AGE_MS = 30 * 24 * 3600_000;
const CLOCK_SKEW_MS = 5 * 60_000;

export type Progress = {
  asin: string;
  percent: number | null;
  position: number | null;
  syncTime: Date | null;
  device: string | null;
};

type Tuning = Pick<Config, 'sessionGapSec' | 'finishedPercent'>;

export function upsertBook(db: Db, item: LibraryItem, now: Date): BookRow {
  db.prepare(
    `INSERT INTO books (asin, title, authors, kind, origin, cover_url, first_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (asin) DO UPDATE SET
       title = excluded.title,
       authors = excluded.authors,
       kind = COALESCE(excluded.kind, kind),
       origin = COALESCE(excluded.origin, origin),
       cover_url = COALESCE(excluded.cover_url, cover_url)`,
  ).run(item.asin, item.title, JSON.stringify(item.authors), item.kind, item.origin, item.coverUrl, now.toISOString());
  return getBook(db, item.asin) as BookRow;
}

// The heart of the tracker. Amazon only exposes "how far is this book", so
// everything else (when a book was started and finished, reading sessions,
// days read) is derived from watching that number move.
//
// Returns true when the progress differs from what was stored.
export function recordProgress(
  db: Db,
  tuning: Tuning,
  progress: Progress,
  now: Date,
  previousPollAt: Date | null = null,
): boolean {
  const book = getBook(db, progress.asin);
  if (!book) throw new Error(`recordProgress: unknown book ${progress.asin}`);
  const percent = progress.percent ?? book.percent;
  const position = progress.position ?? book.position;
  if (percent === book.percent && position === book.position) return false;

  // Amazon's own sync time is the best clock for "when was this read", as long
  // as it is plausible; otherwise the moment the change was noticed.
  const sync = progress.syncTime;
  const syncIsUsable =
    sync !== null &&
    sync.getTime() <= now.getTime() + CLOCK_SKEW_MS &&
    sync.getTime() >= now.getTime() - SYNC_TIME_MAX_AGE_MS;
  const at = syncIsUsable && sync.getTime() <= now.getTime() ? sync : now;
  const atIso = at.toISOString();

  db.prepare(
    'INSERT INTO observations (asin, observed_at, percent, position, sync_time, device) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(progress.asin, now.toISOString(), percent, position, sync ? sync.toISOString() : null, progress.device);

  // The first sighting of a book is only a baseline: it says where the book
  // stands, not that it was read just now.
  // A book stored without a position that now reports one is also a baseline:
  // the position is news about the past, not reading that just happened.
  const baseline =
    book.position === null && (book.percent === null || (book.percent === 0 && position !== null));
  const forward =
    !baseline &&
    ((percent !== null && book.percent !== null && percent > book.percent) ||
      (position !== null && book.position !== null && position > book.position && percent === book.percent));

  let startedAt = book.started_at;
  let finishedAt = book.finished_at;
  let lastReadAt = book.last_read_at;

  if (baseline) {
    // However old: for a baseline, Amazon's sync time is when it was last read.
    if (sync !== null && sync.getTime() <= now.getTime() + CLOCK_SKEW_MS && (percent ?? 0) > 0) {
      lastReadAt = sync.toISOString();
    }
    // Already finished when first seen: the only clue to "when" is the last
    // session of an imported history, if there is one.
    if (!finishedAt && percent !== null && percent >= tuning.finishedPercent) {
      finishedAt = lastSessionEnd(db, progress.asin);
    }
  } else if (forward) {
    lastReadAt = atIso;
    const gapMs = tuning.sessionGapSec * 1000;
    const open = db
      .prepare("SELECT * FROM sessions WHERE asin = ? AND source = 'poll' ORDER BY ended_at DESC LIMIT 1")
      .get(progress.asin) as SessionRow | undefined;
    if (open && at.getTime() - new Date(open.ended_at).getTime() <= gapMs && at.getTime() >= new Date(open.started_at).getTime()) {
      const ended = Math.max(at.getTime(), new Date(open.ended_at).getTime());
      db.prepare('UPDATE sessions SET ended_at = ?, duration_ms = ?, end_percent = ?, device = COALESCE(?, device) WHERE id = ?').run(
        new Date(ended).toISOString(),
        ended - new Date(open.started_at).getTime(),
        percent,
        progress.device,
        open.id,
      );
    } else {
      // The reading happened somewhere between the previous poll and now, so
      // the session starts at the earliest moment that is still certain.
      let start = at.getTime();
      if (previousPollAt && previousPollAt.getTime() < start) {
        start = Math.max(previousPollAt.getTime(), start - gapMs);
      }
      db.prepare(
        `INSERT OR IGNORE INTO sessions (asin, started_at, ended_at, duration_ms, start_percent, end_percent, device, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'poll')`,
      ).run(progress.asin, new Date(start).toISOString(), atIso, at.getTime() - start, book.percent, percent, progress.device);
      startedAt ??= new Date(start).toISOString();
    }
    if (!finishedAt && percent !== null && percent >= tuning.finishedPercent) finishedAt = atIso;
  }

  db.prepare(
    `UPDATE books SET percent = ?, position = ?, last_read_at = ?, last_device = COALESCE(?, last_device),
       started_at = ?, finished_at = ? WHERE asin = ?`,
  ).run(percent, position, lastReadAt, progress.device, startedAt, finishedAt, progress.asin);
  return true;
}

function lastSessionEnd(db: Db, asin: string): string | null {
  const row = db.prepare('SELECT MAX(ended_at) AS ended FROM sessions WHERE asin = ?').get(asin) as { ended: string | null };
  return row.ended;
}

// After importing a history: books the library already reports as finished get
// the end of their last session as their finish date.
export function backfillFinished(db: Db, tuning: Pick<Config, 'finishedPercent'>): number {
  const result = db
    .prepare(
      `UPDATE books SET finished_at = (SELECT MAX(ended_at) FROM sessions WHERE sessions.asin = books.asin)
       WHERE finished_at IS NULL AND percent >= ?
         AND EXISTS (SELECT 1 FROM sessions WHERE sessions.asin = books.asin)`,
    )
    .run(tuning.finishedPercent);
  return Number(result.changes);
}

export type PollResult = { ok: boolean; changed: number; books: number; error?: string };

const VERIFICATION_MESSAGE = 'Amazon requires verification. Complete the check on Amazon, then retry manually.';
const waitMessage = (retryAt: string) => `Amazon asked Leído to wait until ${retryAt} before trying again.`;
type ReadingChecks = { received: number; missed: number };
class NoReadingsError extends Error {}
class PollInterrupted extends Error {}

// Upstream errors can include URLs, tokens, titles and device names. Keep the
// same safe descriptions in the logs, the poll result and the stored status.
function failureMessage(error: unknown): string {
  if (error instanceof AmazonChallengeError) return VERIFICATION_MESSAGE;
  if (error instanceof AmazonAuthError) return 'Amazon rejected the session. Sign in again.';
  if (error instanceof AmazonHttpError) return `Amazon returned HTTP ${error.status}.`;
  if (error instanceof NoReadingsError) return 'None of the requested reading positions could be checked.';
  if (error instanceof Error && error.name === 'TimeoutError') return 'The request timed out.';
  if (error instanceof TypeError && error.message === 'fetch failed') return 'The network request failed. Check the connection.';
  if (error instanceof SyntaxError) return 'The response could not be read.';
  return 'Could not complete the request.';
}

function logSkipped(log: (line: string) => void, operation: string, error: unknown): void {
  if (error instanceof PollInterrupted || isAmazonPause(error)) throw error;
  log(`[poll] ${operation} failed: ${failureMessage(error)}`);
}

function failedPoll(error: string): PollResult {
  return { ok: false, changed: 0, books: 0, error };
}

export function recordPollFailure(db: Db, error: unknown, now = new Date()): PollResult {
  const limit = error instanceof AmazonChallengeError ? error.cause : error;
  const retryAt = limit instanceof AmazonRateLimitError ? limit.retryAt(now) : null;
  const message = retryAt && error instanceof AmazonRateLimitError ? waitMessage(retryAt) : failureMessage(error);
  updatePollState(db, (state) => ({
    ...state,
    lastPollAt: now.toISOString(),
    lastError: message,
    needsLogin: error instanceof AmazonAuthError,
    // A transient failure during an owner retry does not prove the check is over.
    verificationRequired: error instanceof AmazonChallengeError || (state.verificationRequired && !(error instanceof AmazonAuthError)),
    retryAt: state.retryAt && Date.parse(state.retryAt) > (retryAt ? Date.parse(retryAt) : now.getTime()) ? state.retryAt : retryAt,
  }));
  return failedPoll(message);
}

// How many of the most recently opened books get their position read on every
// poll. The rest are only read during the daily full scan.
const RECENT_BOOKS_PER_POLL = 5;
const MAX_BOOKS_PER_FULL_SCAN = 300;

// Some stores report every book at 0% in the library list, so the list is only
// used to know which books exist and which were opened last. Progress comes
// from each book's own position and length.
export function percentFrom(position: number | null, start: number | null, end: number | null): number | null {
  if (position === null || start === null || end === null || end <= start) return null;
  const fraction = (position - start) / (end - start);
  return Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 10;
}

type PollContext = {
  db: Db;
  client: AmazonClient;
  config: Config;
  now: Date;
  log: (line: string) => void;
  checkPause: () => void;
};

export async function pollOnce(deps: {
  db: Db;
  client: AmazonClient;
  config: Config;
  manual?: boolean;
  now?: Date;
  log?: (line: string) => void;
}): Promise<PollResult> {
  const { db, client, config } = deps;
  const now = deps.now ?? new Date();
  const log = deps.log ?? (() => {});
  const state = loadPollState(db);
  // A logout or replacement device can happen in another process while an
  // Amazon request is in flight. Drop its reply, including error state.
  const serial = loadCredentials(db)?.serial;
  const isCurrent = () => loadCredentials(db)?.serial === serial;
  const disconnected = 'The connected device changed. Sync stopped.';
  // Guard every entry point, including startup after a service restart. A
  // skipped poll is not an attempt and must leave the saved timestamps alone.
  if (state.retryAt && Date.parse(state.retryAt) > now.getTime()) return failedPoll(waitMessage(state.retryAt));
  if (state.verificationRequired && !deps.manual) return failedPoll(VERIFICATION_MESSAGE);
  // A probe or another poll may encounter a check while a request is in
  // flight. Only an owner retry of the original pause may clear that pause.
  function checkPause(current = loadPollState(db)): PollState {
    if (!isCurrent()) throw new PollInterrupted(disconnected);
    if (current.verificationRequired && (!state.verificationRequired || current.lastPollAt !== state.lastPollAt)) {
      throw new PollInterrupted(VERIFICATION_MESSAGE);
    }
    if (current.retryAt && current.retryAt !== state.retryAt) throw new PollInterrupted(waitMessage(current.retryAt));
    return current;
  }
  const context = { db, client, config, now, log, checkPause };
  const previousPollAt = state.lastSuccessAt ? new Date(state.lastSuccessAt) : null;
  const fullScan = !state.lastFullScanAt || now.getTime() - new Date(state.lastFullScanAt).getTime() > FULL_SCAN_EVERY_MS;

  try {
    const items = await client.library({ all: fullScan });
    checkPause();
    const budget = fullScan ? MAX_BOOKS_PER_FULL_SCAN : RECENT_BOOKS_PER_POLL;
    const readings: ReadingChecks = { received: 0, missed: 0 };
    let changed = 0;
    for (const [index, item] of items.entries()) {
      const before = getBook(db, item.asin);
      let book = upsertBook(db, item, now);
      let detail: Awaited<ReturnType<AmazonClient['detail']>> | null = null;
      if (index < budget) {
        checkPause();
        try {
          detail = await client.detail(item.asin);
          checkPause();
        } catch (error) {
          if (error instanceof AmazonAuthError) throw error;
          logSkipped(log, 'reading a book position', error);
          readings.missed++;
        }
      }
      if (detail?.metadataUrl && book.end_position === null) {
        checkPause();
        try {
          const meta = await client.metadata(detail.metadataUrl);
          checkPause();
          if (meta) {
            db.prepare('UPDATE books SET start_position = ?, end_position = ? WHERE asin = ?').run(
              meta.startPosition,
              meta.endPosition,
              item.asin,
            );
            book = getBook(db, item.asin) as BookRow;
          }
        } catch (error) {
          logSkipped(log, 'reading book metadata', error);
        }
      }
      checkPause();
      const measured = percentFrom(detail?.position ?? null, book.start_position, book.end_position);
      // The list's own percentage is only trusted when it says something.
      if (detail || (item.percent ?? 0) > 0) readings.received++;
      const percent = measured ?? ((item.percent ?? 0) > 0 ? item.percent : detail ? 0 : null);
      const moved = recordProgress(
        db,
        config,
        {
          asin: item.asin,
          percent,
          position: detail?.position ?? null,
          syncTime: detail?.syncTime ?? null,
          device: detail?.device ?? null,
        },
        now,
        previousPollAt,
      );
      if (moved && before && before.position !== null) changed += 1;
    }

    const documentScan =
      !state.lastDocumentScanAt || now.getTime() - new Date(state.lastDocumentScanAt).getTime() > DOCUMENT_LIST_EVERY_MS;
    changed += await pollDocuments({ ...context, previousPollAt, listAgain: documentScan, readings });
    // Keep useful partial results. A genuinely empty library also succeeds,
    // but no progress at all because every request failed is not a fresh poll.
    if (readings.missed && !readings.received) throw new NoReadingsError();

    // Once a day, together with the full library scan.
    if (fullScan) {
      checkPause();
      await refreshInsights(context);
    }
    await ensureCovers(context);

    updatePollState(db, (current) => ({
      ...checkPause(current),
      lastPollAt: now.toISOString(),
      lastSuccessAt: now.toISOString(),
      lastChangeAt: changed > 0 ? now.toISOString() : current.lastChangeAt,
      lastFullScanAt: fullScan ? now.toISOString() : current.lastFullScanAt,
      lastDocumentScanAt: documentScan ? now.toISOString() : current.lastDocumentScanAt,
      lastError: null,
      needsLogin: false,
      verificationRequired: false,
      retryAt: null,
    }));
    if (changed > 0) log(`[poll] reading progress changed for ${changed} ${changed === 1 ? 'item' : 'items'}`);
    return { ok: true, changed, books: items.length };
  } catch (error) {
    if (!isCurrent()) return failedPoll(disconnected);
    if (error instanceof PollInterrupted) return failedPoll(error.message);
    const result = recordPollFailure(db, error, deps.now);
    log(`[poll] failed: ${result.error}`);
    return result;
  }
}

// Personal documents (files sent to the Kindle) live outside the book library.
// Listing them loads a heavy page, so the list is refreshed every few hours and
// only the documents likely to be in use have their position read on each poll.
const DOCUMENT_LIST_EVERY_MS = 3 * 3600_000;
const ACTIVE_DOCUMENTS_PER_POLL = 6;
// Amazon does not say how long a document is. Its length is estimated from the
// file size and corrected upwards whenever a position goes past the estimate.
// Measured on real documents the ratio ranged from 0.5 to 1.5 (images and
// fonts inflate the file), so this is a rough guess until calibrated.
const POSITIONS_PER_BYTE = 0.9;

// Amazon never says how long a sent document is, so its percentage is a guess
// until someone reads the real one off the Kindle once. From that single
// reading the document's length is known and every later percentage is exact.
export function calibrate(db: Db, asin: string, percent: number): BookRow {
  const book = getBook(db, asin);
  if (!book) throw new Error('unknown book');
  if (!(percent > 0 && percent <= 100)) throw new Error('the percentage must be above 0 and at most 100');
  if (book.position === null || book.position <= 0) {
    throw new Error('this book has no position yet; open it on the Kindle, let it sync, and try again');
  }
  const start = book.kind === 'PDOC' ? 0 : (book.start_position ?? 0);
  const end = Math.round(start + (book.position - start) / (percent / 100));
  db.prepare('UPDATE books SET start_position = ?, end_position = ?, percent = ?, estimated = 0 WHERE asin = ?').run(
    start,
    end,
    percentFrom(book.position, start, end),
    asin,
  );
  return getBook(db, asin) as BookRow;
}

export function estimatedEnd(sizeBytes: number | null, position: number | null, previous: number | null): number | null {
  const fromSize = sizeBytes ? Math.round(sizeBytes * POSITIONS_PER_BYTE) : null;
  const fromPosition = position ? Math.ceil(position * 1.02) : null;
  const candidates = [previous, fromPosition, previous === null ? fromSize : null].filter((value): value is number => value !== null);
  return candidates.length ? Math.max(...candidates) : null;
}

function upsertDocument(db: Db, document: DocumentItem, now: Date): void {
  db.prepare(
    `INSERT INTO books (asin, title, authors, kind, origin, first_seen_at, estimated)
     VALUES (?, ?, ?, 'PDOC', 'PDOC', ?, 1)
     ON CONFLICT (asin) DO UPDATE SET title = excluded.title, authors = excluded.authors, kind = 'PDOC'`,
  ).run(document.asin, document.title, JSON.stringify(document.authors), (document.acquiredAt ?? now).toISOString());
}

async function pollDocuments(deps: PollContext & {
  previousPollAt: Date | null;
  listAgain: boolean;
  readings: ReadingChecks;
}): Promise<number> {
  const { db, client, config, now, log, readings } = deps;
  const sizes = new Map<string, number | null>();
  const markedRead = new Set<string>();
  if (deps.listAgain) {
    deps.checkPause();
    try {
      const documents = await client.documents();
      deps.checkPause();
      for (const document of documents) {
        upsertDocument(db, document, now);
        sizes.set(document.asin, document.sizeBytes);
        if (document.markedRead) markedRead.add(document.asin);
      }
    } catch (error) {
      if (error instanceof AmazonAuthError) throw error;
      logSkipped(log, 'listing personal documents', error);
      readings.missed++;
      return 0;
    }
  }
  const known = db.prepare("SELECT * FROM books WHERE kind = 'PDOC' ORDER BY COALESCE(last_read_at, '') DESC, first_seen_at DESC").all() as BookRow[];
  const targets = deps.listAgain ? known : known.slice(0, ACTIVE_DOCUMENTS_PER_POLL);
  let changed = 0;
  for (const book of targets) {
    deps.checkPause();
    let found: Awaited<ReturnType<AmazonClient['documentPosition']>>;
    try {
      found = await client.documentPosition(book.asin);
      deps.checkPause();
    } catch (error) {
      if (error instanceof AmazonAuthError) throw error;
      logSkipped(log, 'reading a document position', error);
      readings.missed++;
      continue;
    }
    readings.received++;
    const end = estimatedEnd(sizes.get(book.asin) ?? null, found.position, book.end_position);
    if (end !== book.end_position) {
      db.prepare('UPDATE books SET start_position = 0, end_position = ? WHERE asin = ?').run(end, book.asin);
    }
    const finished = markedRead.has(book.asin);
    const percent = finished ? 100 : found.position === null ? 0 : percentFrom(found.position, 0, end);
    const firstSight = book.position === null;
    const moved = recordProgress(
      db,
      config,
      {
        asin: book.asin,
        percent,
        position: found.position,
        // After the first sighting the change itself is the event; the times
        // on the records may belong to an old bookmark.
        syncTime: firstSight ? found.syncTime : null,
        device: null,
      },
      now,
      deps.previousPollAt,
    );
    if (moved && !firstSight) changed += 1;
  }
  return changed;
}

const COVERS_PER_POLL = 8;
const COVER_RETRY_MS = 14 * 24 * 3600_000;

// Prioritize Amazon's own covers and only search by title when enabled.
// Skip ineligible items before applying the per-poll budget. A book
// with no cover to be found is remembered, and tried again two weeks later.
async function ensureCovers({ db, client, config, now, log, checkPause }: PollContext): Promise<void> {
  db.prepare("DELETE FROM covers WHERE content_type = 'none' AND fetched_at < ?").run(new Date(now.getTime() - COVER_RETRY_MS).toISOString());
  const missing = db
    .prepare(
      `SELECT * FROM books WHERE hidden = 0 AND asin NOT IN (SELECT asin FROM covers)
       AND (NULLIF(cover_url, '') IS NOT NULL OR (? AND NULLIF(title, '') IS NOT NULL))
       ORDER BY COALESCE(last_read_at, finished_at, '') DESC, first_seen_at DESC LIMIT ?`,
    )
    .all(Number(config.coverLookup), COVERS_PER_POLL) as BookRow[];
  for (const book of missing) {
    checkPause();
    let cover: { contentType: string; bytes: Uint8Array } | null = null;
    try {
      if (book.cover_url) cover = await client.cover(book.cover_url);
      else if (config.coverLookup && book.title) cover = await client.findCover(book.title, JSON.parse(book.authors) as string[]);
    } catch (error) {
      logSkipped(log, 'fetching a cover', error);
      continue;
    }
    checkPause();
    db.prepare('INSERT OR REPLACE INTO covers (asin, content_type, bytes, fetched_at) VALUES (?, ?, ?, ?)').run(
      book.asin,
      cover?.contentType ?? 'none',
      cover?.bytes ?? new Uint8Array(),
      now.toISOString(),
    );
  }
}

export type AmazonStreak = { days: number; start: string; end: string };
export type Insights = {
  fetchedAt: string;
  finished: { asin: string; finishedAt: string }[];
  currentStreak: AmazonStreak | null;
  longestStreak: AmazonStreak | null;
};

function streakOf(raw: unknown): AmazonStreak | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { duration, start, end } = raw as Record<string, unknown>;
  if (typeof duration !== 'number' || typeof start !== 'string' || typeof end !== 'string') return null;
  return { days: duration, start: start.slice(0, 10), end: end.slice(0, 10) };
}

// Reading Insights is Amazon's own summary: the books it considers finished,
// with the date, and its reading streaks. Its shape is undocumented, so every
// field is read defensively and anything unexpected is simply left out.
export function parseInsights(data: unknown, now: Date): Insights {
  const root = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const goal = (typeof root.goal_info === 'object' && root.goal_info !== null ? root.goal_info : {}) as Record<string, unknown>;
  const titles = Array.isArray(goal.titles_read) ? goal.titles_read : [];
  const finished: Insights['finished'] = [];
  for (const title of titles as Record<string, unknown>[]) {
    if (typeof title?.asin !== 'string' || typeof title.date_read !== 'string') continue;
    const date = new Date(title.date_read);
    if (!Number.isNaN(date.getTime())) finished.push({ asin: title.asin, finishedAt: date.toISOString() });
  }
  return {
    fetchedAt: now.toISOString(),
    finished,
    currentStreak: streakOf(root.current_daily_streak),
    longestStreak: streakOf(root.longest_daily_streak),
  };
}

// Amazon's finish date wins over a guess from the percentage: it is the moment
// the Kindle itself marked the book as read.
export function applyInsights(db: Db, insights: Insights): number {
  let updated = 0;
  const update = db.prepare('UPDATE books SET finished_at = ? WHERE asin = ? AND (finished_at IS NULL OR finished_at != ?)');
  for (const title of insights.finished) {
    updated += Number(update.run(title.finishedAt, title.asin, title.finishedAt).changes);
  }
  kvSet(db, 'insights', insights);
  return updated;
}

async function refreshInsights({ db, client, now, log, checkPause }: PollContext): Promise<void> {
  try {
    const data = await client.insights();
    checkPause();
    const updated = applyInsights(db, parseInsights(data, now));
    if (updated > 0) log(`[poll] ${updated} finish dates taken from Reading Insights`);
  } catch (error) {
    if (error instanceof AmazonAuthError) {
      log('[poll] Reading Insights is not reachable with this session; skipping it');
      return;
    }
    logSkipped(log, 'Reading Insights', error);
  }
}

// Poll often while a book is moving, rarely otherwise. Jitter keeps the
// traffic from looking like a metronome.
export function nextDelayMs(config: Config, lastChangeAt: string | null, now: Date, random = Math.random): number {
  const active = lastChangeAt !== null && now.getTime() - new Date(lastChangeAt).getTime() < config.activeWindowSec * 1000;
  const base = (active ? config.pollActiveSec : config.pollIdleSec) * 1000;
  return Math.round(base * (0.85 + random() * 0.3));
}

// No timer while waiting for the owner. Long Retry-After dates are checked in
// chunks because Node treats timeouts above a signed 32-bit integer as 1 ms.
export function nextPollDelayMs(config: Config, state: PollState, now: Date, random = Math.random): number | null {
  if (state.verificationRequired) return null;
  const usual = state.needsLogin ? 6 * 3600_000 : nextDelayMs(config, state.lastChangeAt, now, random);
  const remaining = state.retryAt ? Date.parse(state.retryAt) - now.getTime() : 0;
  return Math.min(2_147_483_647, Math.max(usual, remaining));
}
