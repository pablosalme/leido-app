import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { handleMcp, serveStdio } from '../src/mcp.ts';
import { createApp } from '../src/server.ts';

const now = new Date('2026-12-12T12:00:00Z');
const base = { LEIDO_REGION: 'es', LEIDO_TZ: 'Europe/Madrid' };
const config = loadConfig(base);
const db = openDb(':memory:');
seedDemo(db, config, now);
const context = { db, config, now: () => now };

type Rpc = { id?: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } };
let nextId = 1;
const rpc = (method: string, params?: unknown) => handleMcp(context, { jsonrpc: '2.0', id: nextId++, method, params }) as Rpc;
const call = (name: string, args: Record<string, unknown> = {}) => {
  const result = rpc('tools/call', { name, arguments: args }).result as {
    isError: boolean;
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
  };
  return result;
};

test('initialize negotiates a version the client knows, or offers the latest', () => {
  const old = rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'x', version: '1' } }).result;
  assert.equal(old?.protocolVersion, '2024-11-05');
  assert.deepEqual(old?.capabilities, { tools: { listChanged: false } });
  assert.equal(rpc('initialize', { protocolVersion: '1999-01-01' }).result?.protocolVersion, '2025-11-25');
  assert.deepEqual(rpc('ping').result, {});
});

test('every tool is read-only, described and has a closed input schema', () => {
  const tools = rpc('tools/list').result?.tools as { name: string; description: string; inputSchema: { type: string; additionalProperties: boolean }; annotations: { readOnlyHint: boolean } }[];
  assert.deepEqual(tools.map((tool) => tool.name), ['get_current_book', 'list_books', 'get_book', 'get_reading_stats', 'get_reading_time', 'get_reading_calendar']);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(tool.description.length > 40);
  }
});

test('tools answer what is being read, what is left, and the history', () => {
  const current = call('get_current_book');
  assert.equal(current.isError, false);
  const book = current.structuredContent?.book as { title: string; percentRead: number; percentLeft: number; estimatedMinutesLeft: number };
  assert.equal(book.title, 'Don Quijote de la Mancha');
  assert.equal(Math.round(book.percentRead + book.percentLeft), 100);
  assert.ok(book.estimatedMinutesLeft > 0);
  assert.deepEqual(JSON.parse(current.content[0]?.text ?? ''), current.structuredContent, 'text and structured answers agree');

  const finished = call('list_books', { status: 'finished', limit: 2 }).structuredContent as { total: number; returned: number; books: unknown[] };
  assert.deepEqual([finished.total, finished.returned, finished.books.length], [4, 2, 2]);

  const found = call('get_book', { title: 'solaris' }).structuredContent as { found: boolean; book: { daysToFinish: number }; sessionCount: number };
  assert.ok(found.found && found.book.daysToFinish > 0 && found.sessionCount > 0);
  const ambiguous = call('get_book', { title: 'the' }).structuredContent as { found: boolean; candidates: unknown[] };
  assert.equal(ambiguous.found, false);
  assert.equal(ambiguous.candidates.length, 2);

  const year = call('get_reading_stats', { year: 2026 }).structuredContent as { booksFinished: number; timeZone: string };
  assert.deepEqual([year.booksFinished, year.timeZone], [4, 'Europe/Madrid']);

  const november = call('get_reading_calendar', { year: 2026, month: 11 }).structuredContent as { daysRead: number; daysNotRead: number; readingDays: { date: string }[] };
  assert.equal(november.daysRead + november.daysNotRead, 30);
  assert.ok(november.readingDays.every((day) => day.date.startsWith('2026-11-')));
});

test('reading time answers how long a book takes, overall and for each book', () => {
  type Time = {
    period: { year: number | null };
    minutes: number;
    averages: { minutesPerReadingDay: number | null; sessionMinutes: number | null };
    books: { finished: number; averageDaysToFinish: number; averageMinutesPerBook: number };
    byBook: unknown[];
    byBookTotal: number;
    notes: string[];
  };
  const all = call('get_reading_time');
  assert.equal(all.isError, false);
  const time = all.structuredContent as Time;
  assert.equal(time.period.year, null, 'all time when no year is given');
  assert.equal(time.books.finished, 4);
  assert.ok(time.books.averageDaysToFinish > 0 && time.books.averageMinutesPerBook > 0);
  assert.ok((time.averages.minutesPerReadingDay ?? 0) > 0 && (time.averages.sessionMinutes ?? 0) > 0);
  assert.deepEqual([time.byBook.length, time.byBookTotal], [5, 5]);
  assert.ok(time.notes[0]?.includes('approximate'));
  assert.deepEqual(JSON.parse(all.content[0]?.text ?? ''), all.structuredContent);

  const before = call('get_reading_time', { year: 2025 }).structuredContent as Time;
  assert.deepEqual([before.period.year, before.minutes, before.averages.minutesPerReadingDay], [2025, 0, null]);

  const book = call('get_book', { title: 'solaris' }).structuredContent as { book: { minutesRead: number }; time: { minutes: number; readFromStart: boolean; daysRead: number } };
  assert.equal(book.time.minutes, book.book.minutesRead);
  assert.ok(book.time.readFromStart && book.time.daysRead > 0);
});

test('bad arguments come back as readable tool errors; protocol mistakes as JSON-RPC errors', () => {
  for (const [name, args] of [
    ['list_books', { status: 'burned' }],
    ['list_books', { limit: 5000 }],
    ['get_reading_stats', { year: '2026' }],
    ['get_reading_time', { year: 1990 }],
    ['get_reading_time', { period: 'all' }],
    ['get_book', {}],
    ['get_current_book', { extra: true }],
  ] as const) {
    assert.equal(call(name, args).isError, true, `${name} ${JSON.stringify(args)}`);
  }
  assert.equal(rpc('tools/call', { name: 'delete_everything' }).error?.code, -32602);
  assert.equal(rpc('resources/list').error?.code, -32601);
  assert.equal(rpc('tools/call', { name: 'list_books', arguments: [] }).error?.code, -32602);
  assert.equal((handleMcp(context, 'nonsense') as Rpc).error?.code, -32600);
  assert.equal(handleMcp(context, { jsonrpc: '2.0', method: 'notifications/initialized' }), null, 'notifications get no answer');
  assert.equal((handleMcp(context, []) as Rpc).error?.code, -32600);
  assert.equal((handleMcp(context, [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]) as unknown[]).length, 1);
});

test('hidden books are invisible to agents', () => {
  db.prepare("UPDATE books SET hidden = 1 WHERE asin = 'DEMO000005'").run();
  try {
    assert.equal(call('get_current_book').structuredContent?.reading, false);
    assert.equal((call('get_book', { asin: 'DEMO000005' }).structuredContent as { found: boolean }).found, false);
    assert.ok(!JSON.stringify(call('list_books', { limit: 100 })).includes('Quijote'));
    assert.ok(!JSON.stringify(call('get_reading_time')).includes('Quijote'));
  } finally {
    db.prepare("UPDATE books SET hidden = 0 WHERE asin = 'DEMO000005'").run();
  }
});

test('stdio: one message per line in, one per line out, nothing else on stdout', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = serveStdio(context, input as unknown as typeof process.stdin, output as unknown as typeof process.stdout);
  input.end(
    [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      '',
      '{ broken',
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_current_book' } }),
    ].join('\n'),
  );
  await done;
  const lines = Buffer.concat(chunks).toString().trim().split('\n').map((line) => JSON.parse(line) as Rpc);
  assert.deepEqual(lines.map((line) => line.id), [1, null, 2]);
  assert.equal(lines[1]?.error?.code, -32700);
});

// --- HTTP transport ---

const open = createApp({ db, config: loadConfig({ ...base, LEIDO_PUBLIC: '1' }), now: () => now });
const locked = createApp({
  db,
  config: loadConfig({ ...base, LEIDO_MCP_TOKEN: 'a-long-secret-token', LEIDO_MCP_ALLOWED_ORIGINS: 'https://pablo.example/', LEIDO_MCP_RATE_PER_MINUTE: '6' }),
  now: () => now,
});
const off = createApp({ db, config: loadConfig({ ...base, LEIDO_MCP: 'off' }), now: () => now });
const urls: string[] = [];
before(async () => {
  for (const server of [open, locked, off]) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    urls.push(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  }
});
after(() => [open, locked, off].forEach((server) => server.close()));

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('HTTP: public mode allows a full session from any origin without a token', async () => {
  const url = urls[0] as string;
  const init = await post(url, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.status, 200);
  assert.match(init.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(((await init.json()) as Rpc).result?.protocolVersion, '2025-06-18');

  const notified = await post(url, { jsonrpc: '2.0', method: 'notifications/initialized' }, { 'Mcp-Protocol-Version': '2025-06-18' });
  assert.equal(notified.status, 202);
  assert.equal(await notified.text(), '');

  const answer = (await (await post(url, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_current_book' } })).json()) as Rpc;
  assert.ok(JSON.stringify(answer.result).includes('Quijote'));

  assert.equal((await fetch(url)).status, 405, 'no event stream is offered');
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 405);
  assert.equal((await post(url, '{ broken')).status, 200);
  assert.equal((await post(url, { jsonrpc: '2.0', id: 3, method: 'ping' }, { 'Mcp-Protocol-Version': '1999-01-01' })).status, 400);
  assert.equal((await post(url, { jsonrpc: '2.0', id: 3, method: 'ping' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(url, JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'ping', params: { pad: 'x'.repeat(70_000) } }))).status, 413);
  const browser = await post(url, { jsonrpc: '2.0', id: 5, method: 'ping' }, { Origin: 'https://anything.example' });
  assert.equal(browser.headers.get('access-control-allow-origin'), '*');
});

test('HTTP: with a token set, callers need it, browsers need an allowed origin, and floods are cut off', async () => {
  const url = urls[1] as string;
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const auth = { Authorization: 'Bearer a-long-secret-token' };

  const anonymous = await post(url, ping);
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers.get('www-authenticate') ?? '', /^Bearer/);
  assert.equal((await post(url, ping, { Authorization: 'Bearer a-long-secret-tokeX' })).status, 401);
  assert.equal((await post(url, ping, auth)).status, 200);

  assert.equal((await post(url, ping, { ...auth, Origin: 'https://evil.example' })).status, 403);
  const allowed = await post(url, ping, { ...auth, Origin: 'https://pablo.example' });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://pablo.example');
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://pablo.example' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Mcp-Protocol-Version/);

  // Limit is 6 per minute; the requests above already used most of it.
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await post(url, ping, auth)).status);
  assert.ok(statuses.includes(429) && statuses.at(-1) === 429);
});

test('HTTP: the endpoint disappears when MCP is turned off', async () => {
  assert.equal((await post(urls[2] as string, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 405);
});
