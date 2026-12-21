import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { currentCard, statsCard, timeCard } from '../src/cards.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { seedDemo } from '../src/demo.ts';
import { calendar, currentBook, dayKey, snapshot, stats } from '../src/stats.ts';
import { readingTime } from '../src/time.ts';

// The little reader on the landing page uses the same SVGs as the tracker.
// No user's database, credentials, or environment participate in this build.
export function buildScreens(outDir: string, now: Date) {
  const db = openDb(':memory:');
  try {
    const config = loadConfig({ LEIDO_TZ: 'Europe/Madrid', LEIDO_COVER_LOOKUP: 'off' });
    seedDemo(db, config, now);
    const snap = snapshot(db, config, now);
    const today = dayKey(now, config.timeZone);
    const year = Number(today.slice(0, 4));
    const days = calendar(snap, config, year);
    const week = [...calendar(snap, config, year - 1), ...days].filter(d => d.date <= today).slice(-7);
    const cover = readFileSync(new URL('../assets/demo/covers/DEMO000005.svg', import.meta.url));
    const book = currentBook(snap, now);
    const coverDataUri = book?.asin === 'DEMO000005' ? 'data:image/svg+xml;base64,' + cover.toString('base64') : null;
    mkdirSync(outDir, { recursive: true });
    for (const lang of ['es', 'en'] as const) {
      const look = { lang, theme: 'auto', now, timeZone: config.timeZone, frameless: true } as const;
      const screens = {
        current: currentCard(book, { ...look, week, coverDataUri }),
        stats: statsCard(stats(snap, config, year, now, days), { ...look, days }),
        time: timeCard(readingTime(snap, config, year, now), look),
      };
      for (const [view, svg] of Object.entries(screens)) writeFileSync(join(outDir, view + '-' + lang + '.svg'), svg);
    }
  } finally { db.close(); }
}
