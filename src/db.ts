import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS books (
  asin TEXT PRIMARY KEY,
  title TEXT,
  authors TEXT NOT NULL DEFAULT '[]',
  kind TEXT,
  origin TEXT,
  cover_url TEXT,
  start_position INTEGER,
  end_position INTEGER,
  percent REAL,
  position INTEGER,
  last_read_at TEXT,
  last_device TEXT,
  first_seen_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  estimated INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY,
  asin TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  percent REAL,
  position INTEGER,
  sync_time TEXT,
  device TEXT
);
CREATE INDEX IF NOT EXISTS observations_asin ON observations (asin, observed_at);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY,
  asin TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  start_percent REAL,
  end_percent REAL,
  page_flips INTEGER,
  device TEXT,
  source TEXT NOT NULL,
  UNIQUE (asin, started_at, source)
);
CREATE INDEX IF NOT EXISTS sessions_started ON sessions (started_at);
CREATE TABLE IF NOT EXISTS covers (
  asin TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  fetched_at TEXT NOT NULL
);
`;

// Columns added after the first release, for databases created before them.
function migrate(db: Db): void {
  const columns = (db.prepare('PRAGMA table_info(books)').all() as { name: string }[]).map((column) => column.name);
  if (!columns.includes('estimated')) db.exec('ALTER TABLE books ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0');
}

export function openDb(dataDir: string): Db {
  if (dataDir === ':memory:') {
    const memory = new DatabaseSync(':memory:');
    memory.exec(SCHEMA);
    return memory;
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = join(dataDir, 'leido.db');
  const db = new DatabaseSync(path);
  // The database holds the Amazon device credentials: keep it owner-only.
  try {
    chmodSync(path, 0o600);
  } catch {
    // Not fatal on filesystems without POSIX permissions.
  }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function kvGet<T>(db: Db, key: string): T | null {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
}

export function kvSet(db: Db, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, JSON.stringify(value));
}

export function kvDelete(db: Db, key: string): void {
  db.prepare('DELETE FROM kv WHERE key = ?').run(key);
}

export type Credentials = {
  region: string;
  serial: string;
  deviceName: string;
  refreshToken: string;
  adpToken: string;
  devicePrivateKey: string;
  registeredAt: string;
};

export type PendingRegistration = {
  region: string;
  serial: string;
  verifier: string;
  clientId: string;
};

export const loadCredentials = (db: Db) => kvGet<Credentials>(db, 'credentials');
export const saveCredentials = (db: Db, creds: Credentials) => kvSet(db, 'credentials', creds);

export type PollState = {
  lastPollAt: string | null;
  lastSuccessAt: string | null;
  lastChangeAt: string | null;
  lastFullScanAt: string | null;
  lastDocumentScanAt: string | null;
  lastError: string | null;
  needsLogin: boolean;
  verificationRequired: boolean;
  retryAt: string | null;
};

export const EMPTY_POLL_STATE: PollState = {
  lastPollAt: null,
  lastSuccessAt: null,
  lastChangeAt: null,
  lastFullScanAt: null,
  lastDocumentScanAt: null,
  lastError: null,
  needsLogin: false,
  verificationRequired: false,
  retryAt: null,
};

export const loadPollState = (db: Db): PollState => ({
  ...EMPTY_POLL_STATE,
  ...kvGet<Partial<PollState>>(db, 'pollState'),
});
export const savePollState = (db: Db, state: PollState) => kvSet(db, 'pollState', state);

// A probe or manual poll can update the same database from another process.
// Only hold the write lock for this synchronous read/modify/write.
export function updatePollState(db: Db, update: (state: PollState) => PollState): void {
  const own = !db.isTransaction;
  if (own) db.exec('BEGIN IMMEDIATE');
  try {
    savePollState(db, update(loadPollState(db)));
    if (own) db.exec('COMMIT');
  } catch (error) {
    if (own && db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export type BookRow = {
  asin: string;
  title: string | null;
  authors: string;
  kind: string | null;
  origin: string | null;
  cover_url: string | null;
  start_position: number | null;
  end_position: number | null;
  percent: number | null;
  position: number | null;
  last_read_at: string | null;
  last_device: string | null;
  first_seen_at: string;
  started_at: string | null;
  finished_at: string | null;
  hidden: number;
  // 1 when the book's length, and so its percentage, is an estimate.
  estimated: number;
};

export type SessionRow = {
  id: number;
  asin: string;
  started_at: string;
  ended_at: string;
  duration_ms: number;
  start_percent: number | null;
  end_percent: number | null;
  page_flips: number | null;
  device: string | null;
  source: string;
};

export const getBook = (db: Db, asin: string) =>
  db.prepare('SELECT * FROM books WHERE asin = ?').get(asin) as BookRow | undefined;

export const allBooks = (db: Db) => db.prepare('SELECT * FROM books').all() as BookRow[];

export const allSessions = (db: Db) =>
  db.prepare('SELECT * FROM sessions ORDER BY started_at').all() as SessionRow[];
