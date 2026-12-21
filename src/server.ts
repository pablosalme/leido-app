import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { finishLogin, needsHistoryConfirmation, startLogin } from './account.ts';
import {
  badgeCard,
  currentCard,
  heatmapCard,
  type Lang,
  listCard,
  placeholderCover,
  posterCard,
  shelfCard,
  shelfHeading,
  statsCard,
  type Theme,
  timeCard,
} from './cards.ts';
import { type Config, isTimeZone } from './config.ts';
import { type Db, getBook, kvGet, loadCredentials, loadPollState } from './db.ts';
import { REGIONS, regionFor } from './regions.ts';
import { calibrate } from './tracker.ts';
import { handleMcpText, isSupportedVersion } from './mcp.ts';
import { addDays, calendar, currentBook, dayKey, snapshot, stats } from './stats.ts';
import { bookTime, type Period, readingTime } from './time.ts';

const WIDGET = readFileSync(new URL('../public/widget.js', import.meta.url));
const SHARE = readFileSync(new URL('../public/share.js', import.meta.url));
const HOME = readFileSync(new URL('../public/index.html', import.meta.url));
const SHARED_HOME = Buffer.from(HOME.toString().replace('id="share" data-live="false"', 'id="share" data-live="true"'));
const SETUP = readFileSync(new URL('../public/setup.html', import.meta.url));
const FAVICON = readFileSync(new URL('../public/favicon.svg', import.meta.url));

type Context = {
  db: Db;
  config: Config;
  pollNow?: () => Promise<unknown>;
  sample?: boolean;
  now?: () => Date;
  // Browser setup: `code` is printed in the terminal, so only whoever started
  // the tracker can connect an Amazon account to it.
  setup?: { code: string; retryCode?: string; onConnected: () => void; fetchFn?: typeof fetch };
};

const MAX_SETUP_FAILURES = 10;

function send(
  res: ServerResponse,
  status: number,
  body: string | Uint8Array,
  contentType: string,
  cacheSeconds = 0,
): void {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': res.getHeader('Cache-Control') ?? (cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store'),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

const json = (res: ServerResponse, status: number, body: unknown, cacheSeconds = 0) =>
  send(res, status, JSON.stringify(body), 'application/json; charset=utf-8', cacheSeconds);

function hasToken(req: IncomingMessage, token: string): boolean {
  const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
  const wanted = Buffer.from(token);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

const isAdmin = (req: IncomingMessage, config: Config) => config.adminToken !== null && hasToken(req, config.adminToken);

// Do not trust a forwarded host, a hostname that happens to resolve to
// loopback, or a request with two Host headers. Docker forwards connections
// from its bridge, so its port is published on the host's loopback interface.
function isLocal(req: IncomingMessage, config: Config): boolean {
  // A local tunnel or proxy can rewrite Host to localhost. Do not treat
  // requests it forwards as local administration or private browser traffic.
  if (['forwarded', 'x-forwarded-host', 'x-forwarded-for', 'x-forwarded-proto', 'x-real-ip']
      .some((name) => req.headers[name] !== undefined)) return false;
  const host = req.headers.host?.toLowerCase();
  const localHost = ['localhost', '127.0.0.1', '[::1]'].some(
    (name) => host === name || host === `${name}:${req.socket.localPort}`,
  );
  const peer = req.socket.remoteAddress;
  return localHost && req.headersDistinct.host?.length === 1 &&
    (config.container || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1');
}

function sameOrigin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  // Browsers often omit Origin on GET, including cross-site image loads.
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  const local = `http://${req.headers.host?.toLowerCase().replace(/:80$/, '')}`;
  if (origin !== undefined) return origin === local;
  const referrer = req.headers.referer;
  return referrer === undefined || URL.parse(referrer)?.origin === local;
}

const MAX_BODY_BYTES = 64 * 1024;

class BodyTooLarge extends Error {}

async function readRaw(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLarge('body too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parsed: unknown = JSON.parse((await readRaw(req)) || '{}');
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('expected a JSON object');
  return parsed as Record<string, unknown>;
}

export function createApp(context: Context): Server {
  const { db, config } = context;
  const clock = context.now ?? (() => new Date());

  function yearOf(url: URL, now: Date): number {
    const raw = url.searchParams.get('year');
    const current = Number(dayKey(now, config.timeZone).slice(0, 4));
    if (!raw) return current;
    const year = Number(raw);
    return Number.isInteger(year) && year >= 2007 && year <= current + 1 ? year : current;
  }

  // Older databases may include previously unrestricted media types.
  const safeCover = (type: string) => /^image\/(?:jpeg|jpg|png|gif|webp|avif|svg\+xml)$/.test(type);
  function coverDataUri(asin: string): string | null {
    const row = db.prepare('SELECT content_type, bytes FROM covers WHERE asin = ?').get(asin) as
      | { content_type: string; bytes: Uint8Array }
      | undefined;
    return row && safeCover(row.content_type) ? `data:${row.content_type};base64,${Buffer.from(row.bytes).toString('base64')}` : null;
  }

  let setupFailures = 0;
  const setupNeeded = () => context.setup !== undefined && (loadCredentials(db) === null || loadPollState(db).needsLogin);

  async function handleSetup(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const setup = context.setup;
    const retry = path === '/api/setup/retry';
    // The local retry code is separate from the setup code. It can only
    // resume an existing paused account, never register a new device.
    const allowed = () => retry
      ? !config.publicMode && setup?.retryCode && context.pollNow && loadCredentials(db) && loadPollState(db).verificationRequired
      : setupNeeded();
    if (!setup || !allowed()) return json(res, 404, { error: 'not found' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    if (setupFailures >= MAX_SETUP_FAILURES) {
      return json(res, 429, { error: 'Too many wrong codes. Restart Leído to get a new one.' });
    }
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { error: 'invalid request' });
    }
    if (!allowed()) return json(res, 404, { error: 'not found' });
    if (setupFailures >= MAX_SETUP_FAILURES) return json(res, 429, { error: 'Too many wrong codes. Restart Leído to get a new one.' });
    const given = Buffer.from(typeof body.code === 'string' ? body.code.trim() : '');
    const wanted = Buffer.from(retry ? setup.retryCode! : setup.code);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      setupFailures += 1;
      return json(res, 403, { error: 'That setup code is not right. It is printed in the terminal where Leído started.' });
    }
    try {
      if (retry) {
        const { retryAt } = loadPollState(db);
        if (retryAt && Date.parse(retryAt) > clock().getTime()) return json(res, 429, { retryAt });
        const result = await context.pollNow!();
        return json(res, 200, { ok: (result as { ok?: boolean })?.ok === true });
      }
      if (path === '/api/setup/state') {
        return json(res, 200, {
          publicMode: config.publicMode,
          coverLookup: config.coverLookup,
          mcpSites: config.mcpEnabled && config.mcpAllowedOrigins.length > 0,
          needsHistoryConfirmation: needsHistoryConfirmation(db),
          region: config.region.key,
          regionLocked: config.regionLocked,
          regions: REGIONS.map((region) => ({ key: region.key, store: `amazon.${region.tld}` })),
        });
      }
      if (path === '/api/setup/start') {
        if (config.publicMode && body.publish !== true) {
          return json(res, 400, { error: 'Confirm that you want to make your reading public.' });
        }
        const chosen = { ...config };
        if (!config.regionLocked) {
          if (typeof body.region !== 'string') return json(res, 400, { error: 'Choose your Amazon store.' });
          chosen.region = regionFor(body.region);
        }
        if (!config.timeZoneLocked && typeof body.timeZone === 'string' && isTimeZone(body.timeZone)) {
          chosen.timeZone = body.timeZone;
        }
        const signInUrl = startLogin(db, chosen, body.reuseHistory === true);
        return json(res, 200, { signInUrl, store: `amazon.${chosen.region.tld}` });
      }
      if (path === '/api/setup/finish') {
        if (typeof body.landingUrl !== 'string') return json(res, 400, { error: 'Paste the address of the page Amazon landed on.' });
        await finishLogin(db, config, body.landingUrl, setup.fetchFn);
        setup.onConnected();
        return json(res, 200, { connected: true, deviceName: config.deviceName });
      }
    } catch (error) {
      // These messages are written for the person doing the setup.
      return json(res, 400, { error: error instanceof Error ? error.message : 'setup failed' });
    }
    json(res, 404, { error: 'not found' });
  }

  // Fixed-window request counter per client address, for the MCP endpoint.
  const windows = new Map<string, { start: number; count: number }>();
  function overLimit(address: string, nowMs: number): boolean {
    const window = windows.get(address);
    if (!window || nowMs - window.start >= 60_000) {
      if (windows.size > 10_000) windows.clear();
      windows.set(address, { start: nowMs, count: 1 });
      return false;
    }
    window.count += 1;
    return window.count > config.mcpRatePerMinute;
  }

  // Model Context Protocol over Streamable HTTP. Stateless: every POST is
  // answered with plain JSON, and no server-to-client stream is offered.
  async function handleMcpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const serial = loadCredentials(db)?.serial;
    const fail = (status: number, message: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }));
    };
    const origin = req.headers.origin;
    const cors: Record<string, string> = {};
    const restricted = config.mcpAllowedOrigins.length > 0 || config.mcpToken !== null;
    const open = config.publicMode && !restricted;
    if (origin !== undefined) {
      const allowed = restricted ? config.mcpAllowedOrigins.includes(origin) : open || sameOrigin(req);
      if (!allowed) return fail(403, 'origin not allowed');
      cors['Access-Control-Allow-Origin'] = open ? '*' : origin;
      cors.Vary = 'Origin';
    } else if (!open && !sameOrigin(req)) {
      return fail(403, 'origin not allowed');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id',
        'Access-Control-Max-Age': '86400',
      });
      res.end();
      return;
    }
    if (req.method !== 'POST') return fail(405, 'this endpoint only accepts POST', { ...cors, Allow: 'POST, OPTIONS' });
    if (overLimit(req.socket.remoteAddress ?? 'unknown', Date.now())) return fail(429, 'too many requests', { ...cors, 'Retry-After': '60' });
    if (config.mcpToken && !hasToken(req, config.mcpToken)) {
      return fail(401, 'a bearer token is required', { ...cors, 'WWW-Authenticate': 'Bearer realm="leido"' });
    }
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      return fail(415, 'Content-Type must be application/json', cors);
    }
    const version = req.headers['mcp-protocol-version'];
    if (typeof version === 'string' && !isSupportedVersion(version)) return fail(400, `unsupported protocol version: ${version}`, cors);
    let body: string;
    try {
      body = await readRaw(req);
    } catch (error) {
      if (error instanceof BodyTooLarge) return fail(413, 'request too large', { ...cors, Connection: 'close' });
      throw error;
    }
    const canRead = () => loadCredentials(db)?.serial === serial && kvGet(db, 'signedOut') !== true;
    const answer = handleMcpText({ db, config, now: clock, canRead }, body);
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors };
    if (answer === null) {
      res.writeHead(202, headers);
      res.end();
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(answer));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const now = clock();

    const mcp = path === '/mcp' && config.mcpEnabled;
    const setup = path === '/setup' || path === '/api/setup' || path.startsWith('/api/setup/') || (path === '/' && setupNeeded());
    const localOnly = !config.publicMode || setup || path === '/api/admin' || path.startsWith('/api/admin/');
    if (localOnly) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      if (!isLocal(req, config) || (!mcp && !sameOrigin(req))) {
        return json(res, 403, { error: 'local requests only' });
      }
    }

    // A disconnected installation keeps its history on disk, out of every
    // reading route. An independent demo has no account setup at all.
    const signedOut = context.setup ? !loadCredentials(db) : kvGet(db, 'signedOut') === true;
    if (signedOut && !setup && path !== '/health' && path !== '/favicon.svg' && path !== '/favicon.ico') {
      return json(res, 404, { error: 'not found' });
    }

    if (mcp) return handleMcpRequest(req, res);
    if (!localOnly) res.setHeader('Access-Control-Allow-Origin', '*');

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': localOnly ? 'GET, HEAD, POST, PATCH, OPTIONS' : 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': localOnly ? 'Authorization, Content-Type' : 'Content-Type',
      });
      res.end();
      return;
    }

    if (path.startsWith('/api/setup/')) return handleSetup(req, res, path);

    if (path.startsWith('/api/admin/')) {
      if (!isAdmin(req, config)) {
        json(res, config.adminToken ? 401 : 404, { error: config.adminToken ? 'unauthorized' : 'not found' });
        return;
      }
      if (req.method === 'GET' && path === '/api/admin/status') {
        const creds = loadCredentials(db);
        json(res, 200, {
          registered: creds !== null,
          region: creds?.region ?? config.region.key,
          deviceName: creds?.deviceName ?? null,
          registeredAt: creds?.registeredAt ?? null,
          poll: loadPollState(db),
          books: (db.prepare('SELECT COUNT(*) AS n FROM books').get() as { n: number }).n,
          sessions: (db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n,
          insightsFetchedAt: kvGet<{ fetchedAt: string }>(db, 'insights')?.fetchedAt ?? null,
        });
        return;
      }
      if (req.method === 'POST' && path === '/api/admin/poll' && context.pollNow) {
        json(res, 200, await context.pollNow());
        return;
      }
      const match = path.match(/^\/api\/admin\/books\/([A-Za-z0-9_-]{1,64})$/);
      if (req.method === 'PATCH' && match?.[1]) {
        if (!getBook(db, match[1])) {
          json(res, 404, { error: 'unknown book' });
          return;
        }
        const body = await readBody(req);
        if (typeof body.hidden !== 'boolean' && typeof body.percent !== 'number') {
          json(res, 400, { error: 'expected { "hidden": true | false } or { "percent": number }' });
          return;
        }
        if (typeof body.percent === 'number') {
          try {
            calibrate(db, match[1], body.percent);
          } catch (error) {
            json(res, 400, { error: (error as Error).message });
            return;
          }
        }
        if (typeof body.hidden === 'boolean') {
          db.prepare('UPDATE books SET hidden = ? WHERE asin = ?').run(body.hidden ? 1 : 0, match[1]);
        }
        const updated = getBook(db, match[1]);
        json(res, 200, { asin: match[1], hidden: updated?.hidden === 1, percent: updated?.percent ?? null });
        return;
      }
      json(res, 404, { error: 'not found' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: 'method not allowed' });
      return;
    }

    if (path === '/health') return send(res, 200, 'ok', 'text/plain');
    if (path === '/setup') {
      if (!setupNeeded()) {
        res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      res.setHeader('Referrer-Policy', 'no-referrer');
      return send(res, 200, SETUP, 'text/html; charset=utf-8');
    }
    if (path === '/') {
      if (setupNeeded()) {
        res.writeHead(302, { Location: '/setup', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      return send(res, 200, config.publicMode && !context.sample ? SHARED_HOME : HOME, 'text/html; charset=utf-8', 60);
    }
    if (path === '/favicon.svg' || path === '/favicon.ico') return send(res, 200, FAVICON, 'image/svg+xml', 86_400);
    if (path === '/share.js') return send(res, 200, SHARE, 'text/javascript; charset=utf-8', 300);
    if (path === '/widget.js') return send(res, 200, WIDGET, 'text/javascript; charset=utf-8', 300);

    const cover = path.match(/^\/cover\/([A-Za-z0-9_-]{1,64})$/);
    if (cover?.[1]) {
      const book = getBook(db, cover[1]);
      const row = db.prepare('SELECT content_type, bytes FROM covers WHERE asin = ?').get(cover[1]) as
        | { content_type: string; bytes: Uint8Array }
        | undefined;
      if (!book || book.hidden) return json(res, 404, { error: 'not found' });
      // A book without a cover image still gets something to show.
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
      if (!row || !safeCover(row.content_type)) {
        const author = (JSON.parse(book.authors) as string[])[0] ?? '';
        return send(res, 200, placeholderCover(book.title ?? book.asin, author), 'image/svg+xml; charset=utf-8', 3600);
      }
      return send(res, 200, row.bytes, row.content_type, 86_400);
    }

    // Everything the home page draws, from one moment: one "now" and one
    // committed state of the database, so no two parts of it can disagree.
    // Each part is what its own route returns at the same moment. Not cached:
    // the page asks for it fresh, and a stored copy would show an older moment.
    if (path === '/api/dashboard') {
      const year = yearOf(url, now);
      const today = dayKey(now, config.timeZone);
      // The reads share one read transaction, so a poll or an import that
      // another process commits meanwhile is either all in or all out. They
      // run without a pause, so nothing else on this connection can run until
      // the transaction ends, and in WAL mode it does not hold up writers.
      const read = () => ({ snap: snapshot(db, config, now), poll: loadPollState(db) });
      const own = !db.isTransaction;
      let state: ReturnType<typeof read>;
      if (own) db.exec('BEGIN DEFERRED');
      try {
        state = read();
        if (own) db.exec('COMMIT');
      } catch (error) {
        if (own && db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
      const { snap, poll } = state;
      const retryAt = poll.retryAt && Date.parse(poll.retryAt) > now.getTime() ? poll.retryAt : null;
      const paused = poll.verificationRequired || retryAt !== null;
      // Only give the local owner enough information to explain a pause.
      // Raw upstream errors, identifiers and device tokens stay off this route.
      const sync = !config.publicMode && paused ? { verificationRequired: poll.verificationRequired, retryAt } : null;
      const weekStart = new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
      const touched = (instant: string | null) => instant !== null && dayKey(instant, config.timeZone).startsWith(`${year}-`);
      const current = currentBook(snap, now);
      const books = snap.books.filter((book) => [book.startedAt, book.finishedAt, book.lastReadAt].some(touched));
      const recent = snap.books.filter((book) => book.status !== 'unread').slice(0, 12);
      // The reader's own day of each date of these books, worked out with the
      // calendar's own function, and the time of day they were last read, so
      // a browser with other time-zone rules never has to work them out.
      const localDay = (instant: string | null) => (instant === null ? null : dayKey(instant, config.timeZone));
      const clock = new Intl.DateTimeFormat('en-GB', { timeZone: config.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const dates = Object.fromEntries(
        [...(current ? [current] : []), ...books, ...recent].map((book) => [
          book.asin,
          {
            startedDay: localDay(book.startedAt),
            finishedDay: localDay(book.finishedAt),
            lastReadDay: localDay(book.lastReadAt),
            lastReadTime: book.lastReadAt === null ? null : clock.format(new Date(book.lastReadAt)),
          },
        ]),
      );
      return json(res, 200, {
        timeZone: config.timeZone,
        today,
        year,
        updatedAt: poll.lastSuccessAt,
        ...(sync && { sync }),
        ...(context.sample && { sample: true }),
        current,
        stats: stats(snap, config, year, now),
        calendar: { year, days: calendar(snap, config, year) },
        lastWeek: [...new Set([weekStart.slice(0, 4), today.slice(0, 4)])]
          .flatMap((weekYear) => calendar(snap, config, Number(weekYear)))
          .filter((day) => day.date >= weekStart && day.date <= today),
        books,
        recent,
        dates,
      });
    }

    const snap = snapshot(db, config, now);
    const year = yearOf(url, now);
    // Reading time can also cover everything: ?year=all.
    const period: Period = url.searchParams.get('year') === 'all' ? 'all' : year;

    if (path === '/api/current') return json(res, 200, { book: currentBook(snap, now) }, 60);
    if (path === '/api/stats') return json(res, 200, stats(snap, config, year, now), 60);
    if (path === '/api/calendar') return json(res, 200, { year, days: calendar(snap, config, year) }, 60);
    if (path === '/api/time') return json(res, 200, readingTime(snap, config, period, now), 60);
    if (path === '/api/summary') {
      return json(
        res,
        200,
        {
          current: currentBook(snap, now),
          stats: stats(snap, config, year, now),
          recent: snap.books.filter((book) => book.status !== 'unread').slice(0, 12),
          updatedAt: loadPollState(db).lastSuccessAt,
        },
        60,
      );
    }
    if (path === '/api/books') {
      const status = url.searchParams.get('status');
      const wantsYear = url.searchParams.has('year');
      const books = snap.books.filter(
        (book) =>
          (!status || book.status === status) &&
          (!wantsYear ||
            [book.startedAt, book.finishedAt, book.lastReadAt].some(
              (instant) => instant && dayKey(instant, config.timeZone).startsWith(`${year}-`),
            )),
      );
      return json(res, 200, { books }, 60);
    }
    const detail = path.match(/^\/api\/books\/([A-Za-z0-9_-]{1,64})$/);
    if (detail?.[1]) {
      const book = snap.books.find((candidate) => candidate.asin === detail[1]);
      if (!book) return json(res, 404, { error: 'not found' });
      const own = snap.sessions.filter((session) => session.asin === book.asin);
      const sessions = own
        .map((session) => ({
          startedAt: session.started_at,
          endedAt: session.ended_at,
          minutes: Math.round(Math.min(session.duration_ms, config.maxSessionSec * 1000) / 60_000),
          startPercent: session.start_percent,
          endPercent: session.end_percent,
          pageFlips: session.page_flips,
          device: session.device,
          source: session.source,
        }));
      const progress = db
        .prepare('SELECT observed_at AS at, percent FROM observations WHERE asin = ? AND percent IS NOT NULL ORDER BY observed_at')
        .all(book.asin);
      return json(res, 200, { book, time: bookTime(book, own, config), sessions, progress }, 60);
    }

    const theme = (['light', 'dark'].includes(url.searchParams.get('theme') ?? '') ? url.searchParams.get('theme') : 'auto') as Theme;
    const lang = (url.searchParams.get('lang') === 'es' ? 'es' : 'en') as Lang;
    // Colors come from the address, so only plain hex values are accepted.
    const hex = (url.searchParams.get('accent') ?? '').replace(/^#/, '');
    const accent = /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex) ? `#${hex}` : null;
    const look = { theme, lang, accent, frameless: url.searchParams.get('frame') === '0', timeZone: config.timeZone, now };
    const svg = (body: string) => send(res, 200, body, 'image/svg+xml; charset=utf-8', 300);
    if (path === '/card/current.svg') {
      const book = currentBook(snap, now);
      const coverUri = book ? coverDataUri(book.asin) : null;
      if (url.searchParams.get('style') === 'poster') return svg(posterCard(book, { ...look, coverDataUri: coverUri }));
      // The last seven days, today included, for the habit under the book:
      // only the sessions of the last eight days need placing on the calendar.
      const today = dayKey(now, config.timeZone);
      const from = addDays(today, -6);
      const thisYear = Number(today.slice(0, 4));
      const since = new Date(now.getTime() - 8 * 86_400_000).toISOString();
      const recent = { ...snap, sessions: snap.sessions.filter((session) => session.started_at >= since) };
      const week = [...(from < `${thisYear}-01-01` ? calendar(recent, config, thisYear - 1) : []), ...calendar(recent, config, thisYear)].filter(
        (day) => day.date >= from && day.date <= today,
      );
      return svg(currentCard(book, { ...look, coverDataUri: coverUri, week }));
    }
    if (path === '/card/badge.svg') return svg(badgeCard(currentBook(snap, now), look));
    if (path === '/card/stats.svg') {
      const days = calendar(snap, config, year);
      return svg(statsCard(stats(snap, config, year, now, days), { ...look, days }));
    }
    if (path === '/card/books.svg') {
      const status = url.searchParams.get('status');
      const limit = Math.max(1, Math.min(48, Number(url.searchParams.get('limit')) || 12));
      const columns = Number(url.searchParams.get('columns')) || undefined;
      const wantsYear = url.searchParams.has('year');
      const inYear = (instant: string | null) => instant !== null && dayKey(instant, config.timeZone).startsWith(`${year}-`);
      // Books in progress first, then finished ones by date, then the rest.
      const rank = { reading: 0, finished: 1, unread: 2 };
      const shown = snap.books
        .filter((book) => (status === 'all' ? true : status ? book.status === status : book.status !== 'unread'))
        .filter(
          (book) =>
            !wantsYear ||
            (status === 'finished' ? inYear(book.finishedAt) : [book.startedAt, book.finishedAt, book.lastReadAt].some(inYear)),
        )
        .sort(
          (a, b) =>
            rank[a.status] - rank[b.status] ||
            (b.finishedAt ?? b.lastReadAt ?? '').localeCompare(a.finishedAt ?? a.lastReadAt ?? ''),
        )
        .slice(0, limit)
        .map((book) => ({ book, coverDataUri: coverDataUri(book.asin) }));
      const heading = wantsYear && status === 'finished' ? shelfHeading(lang, year) : undefined;
      const chosen = { ...look, heading, year: wantsYear ? year : undefined };
      if (url.searchParams.get('layout') === 'list') return svg(listCard(shown, chosen));
      return svg(shelfCard(shown, { ...chosen, columns }));
    }
    if (path === '/card/heatmap.svg') return svg(heatmapCard(calendar(snap, config, year), year, look));
    if (path === '/card/time.svg') return svg(timeCard(readingTime(snap, config, period, now), look));

    json(res, 404, { error: 'not found' });
  }

  return createServer((req, res) => {
    handle(req, res).catch(() => {
      console.error('[http] Could not serve request.');
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      else res.end();
    });
  });
}
