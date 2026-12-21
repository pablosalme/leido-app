#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { createAmazonClient } from './amazon/client.ts';
import { AmazonAuthError, isAmazonPause } from './amazon/http.ts';
import { deleteHistory, finishLogin, logout, needsHistoryConfirmation, startLogin } from './account.ts';
import { type Config, loadConfig, type StoredSettings } from './config.ts';
import { type Db, kvGet, loadCredentials, loadPollState, openDb } from './db.ts';
import { addDemoCovers, seedDemo } from './demo.ts';
import { importExport } from './import-export.ts';
import { serveStdio } from './mcp.ts';
import { createPoller } from './poller.ts';
import { regionFor } from './regions.ts';
import { createApp } from './server.ts';
import { backfillFinished, calibrate, pollOnce, recordPollFailure } from './tracker.ts';

const USAGE = `node src/cli.ts [command]

With no command it runs everything: the tracker, the API, the cards, the widget
and the MCP endpoint. The first time, it opens a page to connect your Amazon
account.

  serve            the same as no command
  login            connect your Amazon account from the terminal instead
  login start      print the sign-in address only (for non-interactive setups)
  login finish <address>   finish with the address Amazon landed on
                   add --reuse-history to login or login start only if this
                   account owns a saved history Leído cannot identify
  probe            check what Amazon lets this installation read
  poll             read progress from Amazon once
  import <path>    import the reading history from Amazon's data export
                   (a CSV file or the unzipped export folder)
  mcp              speak the Model Context Protocol on stdin/stdout, for agents
                   that launch a command (remote agents use the /mcp address)
  calibrate <title> <percent>
                   tell Leído the percentage the Kindle shows for a sent
                   document, once, so its progress becomes exact
  demo             open a local demo in memory, without connecting to Amazon
  logout           remove credentials here and keep the local history private
  delete-history --confirm   permanently delete local reading data after logout

Remove the device separately under Manage Your Content and Devices at Amazon.
For another reader, use a separate LEIDO_DATA_DIR to keep both histories.
`;

function printPrivacy(config: Config): void {
  if (config.publicMode) {
    console.warn('WARNING: LEIDO_PUBLIC=1 makes your books, documents, progress and reading times visible to anyone who can reach Leído.');
    console.warn('This includes the website, API, cards, widget and any open MCP tools. Disable public mode before connecting to keep them local.');
  } else {
    console.log('Local mode. Set LEIDO_PUBLIC=1 only if you want to share your reading.');
  }
  if (config.coverLookup) console.warn('Cover lookup is on. Leído sends titles and authors to Open Library to find missing covers.');
}

function clientFor(db: Db, config: Config) {
  const creds = loadCredentials(db);
  if (!creds) throw new Error('not connected to Amazon yet. Run: node src/cli.ts login');
  return createAmazonClient({
    region: regionFor(creds.region), creds, readerOrigin: config.readerOrigin,
    fetchFn: async (url, init) => {
      // Another process may have logged out during a long library scan.
      if (loadCredentials(db)?.serial !== creds.serial) throw new AmazonAuthError('This device is no longer connected.');
      return fetch(url, init);
    },
  });
}

async function connect(db: Db, config: Config, landingUrl: string): Promise<void> {
  await finishLogin(db, config, landingUrl);
  console.log(`\nConnected. This installation now appears as "${config.deviceName}" in your Amazon devices.`);
  console.log('Next: node src/cli.ts probe   (checks what can be read)');
}

async function login(db: Db, config: Config, args: string[]): Promise<void> {
  printPrivacy(config);
  if (args[0] === 'finish') {
    if (!args[1] || args.length !== 2) throw new Error("usage: node src/cli.ts login finish '<address>'");
    await connect(db, config, args[1]);
    return;
  }
  if (args.some((arg) => arg !== 'start' && arg !== '--reuse-history')) {
    throw new Error('usage: node src/cli.ts login [start] [--reuse-history]');
  }
  const reuseHistory = args.includes('--reuse-history');
  if (!reuseHistory && needsHistoryConfirmation(db)) {
    throw new Error('Leído cannot identify the reader who owns this history. If it is yours, add --reuse-history to login or login start. For another reader, use a separate LEIDO_DATA_DIR.');
  }
  const signIn = startLogin(db, config, reuseHistory);
  console.log(`1. Open this address in your browser and sign in to amazon.${config.region.tld}:\n`);
  console.log(signIn);
  console.log('\n2. After signing in you land on a "page not found". That is expected.');
  console.log('   Copy the whole address of that page from the address bar.\n');
  if (args.includes('start')) {
    console.log("3. Run: node src/cli.ts login finish '<that address>'");
    return;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question('3. Paste it here and press Enter:\n> ');
    await connect(db, config, answer);
  } finally {
    prompt.close();
  }
}

// Reports which Amazon interfaces answer for this account, without printing
// any reading data, upstream messages, URLs or document identifiers.
async function probe(db: Db, config: Config): Promise<void> {
  const state = loadPollState(db);
  if (state.retryAt && Date.parse(state.retryAt) > Date.now()) {
    throw new Error('Amazon asked Leído to wait until ' + state.retryAt + '.');
  }
  if (state.verificationRequired) throw new Error('Complete the check on Amazon and run the poll command before probing.');
  const serial = loadCredentials(db)?.serial;
  const client = clientFor(db, config);
  const step = async (name: string, run: () => Promise<string>) => {
    try {
      console.log(`ok    ${name}: ${await run()}`);
      return true;
    } catch (error) {
      if (loadCredentials(db)?.serial !== serial) throw new Error('This device is no longer connected.');
      if (isAmazonPause(error) || error instanceof AmazonAuthError) {
        throw new Error(recordPollFailure(db, error).error);
      }
      console.log('FAIL  ' + name + ': no usable response');
      process.exitCode = 1;
      return false;
    }
  };
  await step('reader host', async () => client.readerOrigin());
  let moving: string | null = null;
  const reachable = await step('library', async () => {
    const items = await client.library();
    const started = items.filter((item) => (item.percent ?? 0) > 0);
    moving = started[0]?.asin ?? null;
    return `${items.length} books on the first page, ${started.length} with progress`;
  });
  if (reachable && moving) {
    const asin = moving;
    await step('position of the most recent book', async () => {
      const detail = await client.detail(asin);
      const meta = detail.metadataUrl ? await client.metadata(detail.metadataUrl) : null;
      return [
        `position ${detail.position === null ? 'missing' : 'present'}`,
        `sync time ${detail.syncTime ? 'present' : 'missing'}`,
        `device name ${detail.device ? 'present' : 'missing'}`,
        `book length ${meta ? 'present' : 'missing'}`,
      ].join(', ');
    });
  }
  await step('reading insights', async () => {
    const data = await client.insights();
    const keys = data && typeof data === 'object' ? Object.keys(data as object) : [];
    return `${keys.length} fields returned`;
  });
}

function openInBrowser(url: string): void {
  if (process.env.LEIDO_NO_OPEN || (!process.stdout.isTTY && process.env.LEIDO_OPEN !== '1')) return;
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {
    // The address is printed too; opening it is only a convenience.
  }
}

// The one command that runs everything: web server, API, cards, widget, MCP
// endpoint, the poller, and the browser setup when no account is connected.
async function serve(db: Db, config: Config): Promise<void> {
  printPrivacy(config);
  const local = 'http://localhost:' + config.port;
  const code = randomBytes(12).toString('base64url');
  const log = (line: string) => console.log(new Date().toISOString() + ' ' + line);
  const retryCode = randomBytes(6).toString('hex');
  const logRetry = () => log(config.publicMode
    ? '[poll] Complete the check on Amazon and run the poll command to resume.'
    : '[poll] Complete the check on Amazon. Enter this local retry code in Leído: ' + retryCode);
  const poller = createPoller({
    db, config, client: () => clientFor(db, config),
    log: (line) => {
      log(line);
      if (loadPollState(db).verificationRequired) logRetry();
    },
  });
  const server = createApp({
    db,
    config,
    pollNow: () => poller.run(true),
    setup: {
      code, retryCode,
      onConnected: () => {
        log('[setup] Amazon account connected. Reading the library.');
        void poller.run();
      },
    },
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });

  const connected = loadCredentials(db) !== null;
  const needsSetup = !connected || loadPollState(db).needsLogin;
  const setupUrl = `${local}/setup#code=${code}`;
  console.log(
    [
      '',
      'Leído is running',
      `  Your reading   ${local}/`,
      ...(config.mcpEnabled ? [`  For AI agents  ${local}/mcp`] : []),
      needsSetup ? `\n  ${connected ? 'Amazon asks you to sign in again' : 'Connect your Amazon account'}: open\n  ${setupUrl}` : '',
      '',
    ].join('\n'),
  );
  if (needsSetup) openInBrowser(setupUrl);
  else if (process.env.LEIDO_OPEN === '1') openInBrowser(local + '/');
  if (connected && !needsSetup) {
    const state = loadPollState(db);
    if (state.verificationRequired) logRetry();
    if (state.retryAt && Date.parse(state.retryAt) > Date.now()) log('[poll] Waiting until ' + state.retryAt + ' at Amazon’s request.');
    void poller.run();
  }

  const stop = () => {
    poller.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function demo(): Promise<void> {
  // Ignore all account and sharing settings, including the real data path.
  const config = loadConfig({
    LEIDO_PORT: process.env.LEIDO_PORT, LEIDO_DATA_DIR: ':memory:',
    LEIDO_MCP: 'off', LEIDO_TZ: 'Europe/Madrid',
  });
  const db = openDb(':memory:');
  const now = new Date('2026-12-21T12:00:00Z');
  seedDemo(db, config, now);
  addDemoCovers(db, now);
  const server = createApp({ db, config, now: () => now, sample: true });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  const url = 'http://localhost:' + config.port + '/';
  console.log('Leído demo · five sample books in memory · ' + url);
  openInBrowser(url);
  const stop = () => server.close(() => db.close());
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

async function main(): Promise<void> {
  const [command = 'serve', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(USAGE);
    return;
  }
  if (command === 'demo') return demo();
  const db = openDb(process.env.LEIDO_DATA_DIR || './data');
  // A bad server setting must never prevent removing credentials.
  if (command === 'logout') {
    if (args.length) throw new Error('usage: node src/cli.ts logout');
    const creds = loadCredentials(db);
    logout(db);
    console.log('Local credentials removed and pending sign-in cancelled. Saved history stays here and is no longer served.');
    console.log('Previously shared copies may remain online. Restart Leído for a new setup code.');
    console.log('Use a separate LEIDO_DATA_DIR for another reader. To permanently erase this local history, stop Leído and run node src/cli.ts delete-history --confirm.');
    const device = creds ? `"${creds.deviceName}"` : 'the Leído device';
    const store = creds ? `amazon.${regionFor(creds.region).tld}` : 'your Amazon store';
    console.log(`Remove ${device} separately at ${store} under Manage Your Content and Devices.`);
    return;
  }
  if (command === 'delete-history') {
    if (args.length !== 1 || args[0] !== '--confirm') {
      throw new Error('This permanently deletes local books, covers, progress, sessions and statistics. Run node src/cli.ts delete-history --confirm after logout.');
    }
    deleteHistory(db);
    console.log('Local history deleted. Your Amazon library and registered devices are unchanged.');
    return;
  }
  const config = loadConfig(process.env, kvGet<StoredSettings>(db, 'settings') ?? {});
  switch (command) {
    case 'login':
      await login(db, config, args);
      break;
    case 'probe':
      await probe(db, config);
      break;
    case 'poll': {
      const result = await pollOnce({ db, client: clientFor(db, config), config, manual: true, log: console.log });
      console.log(result.ok ? `ok: ${result.books} books seen, ${result.changed} moved` : `failed: ${result.error}`);
      if (!result.ok) process.exitCode = 1;
      break;
    }
    case 'serve':
      await serve(db, config);
      break;
    case 'import': {
      if (!args[0]) throw new Error('usage: node src/cli.ts import <csv file or export folder>');
      for (const result of importExport(db, args[0])) {
        console.log(`${result.file}: ${result.imported} sessions imported, ${result.skipped} skipped, ${result.books} books`);
      }
      console.log(`${backfillFinished(db, config)} finished books got their finish date from the history`);
      break;
    }
    case 'mcp': {
      // A long-lived agent must not follow a logout into another library.
      const serial = loadCredentials(db)?.serial;
      if (!serial) throw new Error('No reader is connected. Run node src/cli.ts login first.');
      await serveStdio({ db, config, canRead: () => loadCredentials(db)?.serial === serial });
      break;
    }
    case 'calibrate': {
      const percent = Number(args.at(-1));
      const wanted = args.slice(0, -1).join(' ').trim().toLowerCase();
      if (!wanted || !Number.isFinite(percent)) throw new Error('usage: node src/cli.ts calibrate <title or part of it> <percent>');
      const rows = db.prepare('SELECT asin, title FROM books').all() as { asin: string; title: string | null }[];
      const matches = rows.filter((row) => row.asin.toLowerCase() === wanted || (row.title ?? '').toLowerCase().includes(wanted));
      if (matches.length !== 1) {
        throw new Error(
          matches.length === 0
            ? `no book matches "${wanted}"`
            : `several books match "${wanted}": ${matches.map((row) => row.title).join('; ')}`,
        );
      }
      const book = calibrate(db, (matches[0] as { asin: string }).asin, percent);
      console.log(`"${book.title}" is now at ${book.percent}%, and its progress is exact from here on`);
      break;
    }
    default:
      console.error(USAGE);
      process.exitCode = 2;
  }
}

main().catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : error}`);
  if (error instanceof AmazonAuthError) console.error('Amazon no longer accepts this session. Run: node src/cli.ts login');
  process.exitCode = 1;
});
