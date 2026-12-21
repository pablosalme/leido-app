import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';

// Amazon's "Request my data" export contains every reading session Amazon ever
// recorded (Kindle.Devices.ReadingSession.csv). Its columns are not documented
// and vary between exports, so they are matched by name, loosely.
const COLUMNS = {
  start: ['start_timestamp', 'start_time', 'session_start'],
  end: ['end_timestamp', 'end_time', 'session_end'],
  asin: ['asin'],
  millis: ['total_reading_millis', 'reading_millis', 'total_reading_milliseconds'],
  flips: ['number_of_page_flips', 'page_flips'],
  device: ['device_family', 'device_name', 'device'],
} as const;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^﻿/, '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] as string;
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

const normalize = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');

function parseInstant(value: string | undefined): Date | null {
  if (!value || /not available/i.test(value)) return null;
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value.trim()) ? value.trim() : `${value.trim().replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2007 ? null : date;
}

export type ImportResult = { file: string; rows: number; imported: number; skipped: number; books: number };

export function importSessionsCsv(db: Db, text: string, file = 'csv'): ImportResult {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error(`${file} is empty`);
  const names = header.map(normalize);
  const find = (candidates: readonly string[]) => names.findIndex((name) => candidates.includes(name));
  const at = {
    start: find(COLUMNS.start),
    end: find(COLUMNS.end),
    asin: find(COLUMNS.asin),
    millis: find(COLUMNS.millis),
    flips: find(COLUMNS.flips),
    device: find(COLUMNS.device),
  };
  if (at.asin < 0 || (at.start < 0 && at.end < 0)) {
    throw new Error(
      `${file} does not look like a reading-session export. Columns found: ${header.join(', ')}`,
    );
  }

  const insertSession = db.prepare(
    `INSERT OR IGNORE INTO sessions (asin, started_at, ended_at, duration_ms, page_flips, device, source)
     VALUES (?, ?, ?, ?, ?, ?, 'export')`,
  );
  const insertBook = db.prepare('INSERT OR IGNORE INTO books (asin, first_seen_at) VALUES (?, ?)');
  const touched = new Set<string>();
  let imported = 0;
  let skipped = 0;

  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const asin = row[at.asin]?.trim();
      let start = at.start >= 0 ? parseInstant(row[at.start]) : null;
      let end = at.end >= 0 ? parseInstant(row[at.end]) : null;
      const millis = at.millis >= 0 ? Number(row[at.millis]) : Number.NaN;
      if (!start && end && Number.isFinite(millis)) start = new Date(end.getTime() - millis);
      if (!end && start && Number.isFinite(millis)) end = new Date(start.getTime() + millis);
      const duration = Number.isFinite(millis) ? millis : start && end ? end.getTime() - start.getTime() : Number.NaN;
      // Sub-second sessions are sync noise, not reading.
      if (!asin || !start || !end || !Number.isFinite(duration) || duration < 1000) {
        skipped += 1;
        continue;
      }
      const flips = at.flips >= 0 ? Number(row[at.flips]) : Number.NaN;
      insertBook.run(asin, start.toISOString());
      const result = insertSession.run(
        asin,
        start.toISOString(),
        end.toISOString(),
        Math.round(duration),
        Number.isFinite(flips) ? Math.round(flips) : null,
        at.device >= 0 ? (row[at.device]?.trim() || null) : null,
      );
      if (result.changes > 0) imported += 1;
      else skipped += 1;
      touched.add(asin);
    }
    // The first exported session is the best "started" date there is.
    db.exec(
      `UPDATE books SET started_at = (
         SELECT MIN(started_at) FROM sessions WHERE sessions.asin = books.asin
       ) WHERE EXISTS (
         SELECT 1 FROM sessions WHERE sessions.asin = books.asin
           AND (books.started_at IS NULL OR sessions.started_at < books.started_at)
       )`,
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { file, rows: rows.length, imported, skipped, books: touched.size };
}

function findSessionFiles(path: string, depth = 0): string[] {
  if (statSync(path).isFile()) return [path];
  if (depth > 6) return [];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return findSessionFiles(full, depth + 1);
    return /readingsession.*\.csv$/i.test(entry.name) ? [full] : [];
  });
}

// `path` is a CSV file or the unzipped export folder.
export function importExport(db: Db, path: string): ImportResult[] {
  const files = findSessionFiles(path);
  if (files.length === 0) {
    throw new Error(`no reading-session CSV found under ${path} (expected a file like Kindle.Devices.ReadingSession.csv)`);
  }
  return files.map((file) => importSessionsCsv(db, readFileSync(file, 'utf8'), file));
}
