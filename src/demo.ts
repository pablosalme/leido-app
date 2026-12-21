import { readFileSync } from 'node:fs';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { recordProgress, upsertBook } from './tracker.ts';

const SAMPLE = [
  { asin: 'DEMO000001', title: 'The Left Hand of Darkness', authors: ['Ursula K. Le Guin'], days: 16, done: true },
  { asin: 'DEMO000002', title: 'Solaris', authors: ['Stanisław Lem'], days: 9, done: true },
  { asin: 'DEMO000003', title: 'The Name of the Rose', authors: ['Umberto Eco'], days: 31, done: true },
  { asin: 'DEMO000004', title: 'A Wizard of Earthsea', authors: ['Ursula K. Le Guin'], days: 6, done: true },
  { asin: 'DEMO000005', title: 'Don Quijote de la Mancha', authors: ['Miguel de Cervantes'], days: 20, done: false },
];

// Original demo artwork only. This is separate from the progress fixtures
// so tests and embedders can exercise the no-cover case without image files.
export function addDemoCovers(db: Db, now: Date): void {
  const insert = db.prepare("INSERT INTO covers (asin, content_type, bytes, fetched_at) VALUES (?, 'image/svg+xml', ?, ?)");
  for (const { asin } of SAMPLE) {
    const svg = readFileSync(new URL('../assets/demo/covers/' + asin + '.svg', import.meta.url));
    insert.run(asin, svg, now.toISOString());
  }
}

// Deterministic pseudo-random numbers, so the demo looks the same every time.
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Sample data is produced by replaying fake progress through the real tracker,
// so the demo exercises the same code a live installation runs.
export function seedDemo(db: Db, config: Config, now = new Date()): number {
  const existing = (db.prepare('SELECT COUNT(*) AS n FROM books').get() as { n: number }).n;
  if (existing > 0) throw new Error('the database already has books; demo data only goes into an empty one');
  const random = generator(7);
  // The last sample session is yesterday evening, so the demo shows a live streak.
  const totalDays = SAMPLE.reduce((sum, book) => sum + book.days + 3, 0) - 3;
  let cursor = new Date(now.getTime() - totalDays * 86_400_000);

  for (const book of SAMPLE) {
    upsertBook(db, { ...book, coverUrl: null, percent: 0, kind: 'EBOOK', origin: 'PURCHASE' }, cursor);
    recordProgress(db, config, { asin: book.asin, percent: 0, position: null, syncTime: null, device: null }, cursor);
    const target = book.done ? 100 : 42;
    let percent = 0;
    for (let day = 0; day < book.days && percent < target; day += 1) {
      const evening = new Date(cursor.getTime() + day * 86_400_000);
      evening.setUTCHours(20, Math.floor(random() * 50), 0, 0);
      // Roughly one day in four has no reading.
      if (random() < 0.25 && day < book.days - 1) continue;
      const ticks = 2 + Math.floor(random() * 5);
      const remainingDays = book.days - day;
      const today = day === book.days - 1 ? target - percent : ((target - percent) / remainingDays) * (0.6 + random() * 0.9);
      for (let tick = 1; tick <= ticks; tick += 1) {
        const at = new Date(evening.getTime() + tick * 9 * 60_000);
        if (at.getTime() > now.getTime()) break;
        percent = Math.min(target, Math.round((percent + today / ticks) * 10) / 10);
        recordProgress(
          db,
          config,
          { asin: book.asin, percent, position: null, syncTime: at, device: 'Kindle Paperwhite' },
          at,
          new Date(at.getTime() - 9 * 60_000),
        );
      }
    }
    cursor = new Date(cursor.getTime() + (book.days + 3) * 86_400_000);
  }
  return SAMPLE.length;
}
