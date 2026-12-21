import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  badgeCard,
  contrast,
  currentCard,
  fit,
  heatmapCard,
  listCard,
  placeholderCover,
  posterCard,
  shelfCard,
  shelfHeading,
  statsCard,
  textWidth,
  timeCard,
  type Weight,
  wrap,
} from '../src/cards.ts';
import type { Day, PublicBook, Stats } from '../src/stats.ts';
import type { TimeReport } from '../src/time.ts';

const LONG_JAPANESE = '一冊だけ超長い日本語のタイトルで溢れるかどうか確認する本の名前です';

const book = (title: string, authors: string[], extra: Partial<PublicBook> = {}): PublicBook => ({
  asin: 'B000000000',
  title,
  authors,
  status: 'reading',
  kind: 'book',
  percent: 30,
  percentEstimated: false,
  startedAt: null,
  finishedAt: null,
  lastReadAt: null,
  lastDevice: null,
  daysToFinish: null,
  daysReading: null,
  daysRead: 0,
  readingMinutes: 0,
  sessions: 0,
  percentPerHour: null,
  minutesLeft: null,
  cover: null,
  ...extra,
});

const now = new Date('2026-12-12T21:30:00Z');
const look = { theme: 'light' as const, lang: 'en' as const, now, timeZone: 'Europe/Madrid' };

// What such text really takes once drawn: every CJK character, and the
// ellipsis at most, is one em wide in any face.
const drawnWidth = (text: string, size: number) => [...text].length * size;

const unescape = (text: string) =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Every line of text a card sets with the shared text helper: where it
// starts, how it is set and what it says.
type Run = { x: number; y: number; size: number; weight: Weight; mono: boolean; anchor: string; rtl: boolean; spacing: number; clip: string | null; value: string };
function runs(svg: string): Run[] {
  return [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)]
    .filter(([, attrs]) => !attrs!.includes('style='))
    .map(([, attrs, value]) => {
      const attr = (name: string) => attrs!.match(new RegExp(`(?:^| )${name}="([^"]*)"`))?.[1];
      const classes = (attr('class') ?? '').split(' ');
      return {
        x: Number(attr('x')),
        y: Number(attr('y')),
        size: Number(attr('font-size')),
        weight: classes.includes('b') ? 'bold' : 'regular',
        mono: classes.includes('mono'),
        anchor: attr('text-anchor') ?? 'start',
        rtl: attr('direction') === 'rtl',
        spacing: Number(attr('letter-spacing') ?? 0),
        clip: attr('clip-path')?.slice(5, -1) ?? null,
        value: unescape(value!),
      };
    });
}
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const graphemesOf = (text: string) => Array.from(segmenter.segment(text), (part) => part.segment);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// The room a run of text takes, as the cards price it.
const extent = (run: Run) =>
  (run.mono ? graphemesOf(run.value).length * 0.61 * run.size : textWidth(run.value, run.size, run.weight)) +
  Math.max(0, run.spacing) * graphemesOf(run.value).length;

// Where a run of text lies, from its anchor and its direction: text set right
// to left starts at its anchor and runs leftwards.
function spanOf(run: Run, w = extent(run)): [number, number] {
  if (run.anchor === 'middle') return [run.x - w / 2, run.x + w / 2];
  return (run.anchor === 'end') !== run.rtl ? [run.x - w, run.x] : [run.x, run.x + w];
}

// The screen's content is `width - 86` wide, from 0: no line may leave it.
function assertInside(svg: string, what: string) {
  const width = Number(svg.match(/<svg [^>]*width="([\d.]+)"/)![1]);
  const framed = svg.includes('url(#metal)');
  const inner = framed ? width - 86 : width - 32;
  // The screen starts 21 above the content and ends 18 under its last line.
  const height = Number(svg.match(/<rect class="screen" x="17" y="16" width="[\d.]+" height="([\d.]+)"/)![1]) - 21;
  for (const run of runs(svg)) {
    const w = extent(run);
    const [left, right] = spanOf(run, w);
    assert.ok(left >= -3 && right <= inner + 0.01, `${what}: "${run.value}" spans ${left.toFixed(1)}–${right.toFixed(1)} in ${inner}`);
    assert.ok(run.y - run.size >= -21 && run.y + run.size / 4 <= height, `${what}: "${run.value}" at ${run.y} below ${height}`);
  }
}

const day = (date: string, minutes: number, read = minutes > 0): Day => ({ date, read, minutes, sessions: minutes > 0 ? 1 : 0, books: read ? 1 : 0 });
function year(minutesOn: (date: string) => [number, boolean?]): Day[] {
  const days: Day[] = [];
  for (let date = new Date('2026-01-01T12:00:00Z'); date.getUTCFullYear() === 2026; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    const [minutes, read] = minutesOn(key);
    days.push(day(key, minutes, read));
  }
  return days;
}

test('wide characters are estimated a full em wide', () => {
  assert.equal(textWidth(LONG_JAPANESE, 10, 'bold'), LONG_JAPANESE.length * 10);
  assert.ok(textWidth('ＡＢＣ', 10) >= 30 && textWidth('한강', 10) >= 20 && textWidth('📚', 10) >= 10);
  assert.ok(textWidth('Solaris', 10) < 70, 'Latin letters stay narrower than an em');
});

test('a word wider than a line is broken across lines', () => {
  const lines = wrap(LONG_JAPANESE, 7, 38, 4);
  assert.equal(lines.length, 4);
  assert.ok(lines.every((line) => drawnWidth(line, 7) <= 38), lines.join(' / '));
  assert.ok(lines.at(-1)!.endsWith('…'));

  const latin = wrap('Supercalifragilisticexpialidociousandevenlongerthanthat', 16, 172, 2, 'bold');
  assert.equal(latin.length, 2);
  assert.ok(latin.every((line) => textWidth(line, 16, 'bold') <= 172), latin.join(' / '));
  assert.ok(latin[0]!.endsWith('-') && latin[1]!.endsWith('…'));

  assert.deepEqual(wrap('A Wizard of Earthsea', 16, 172, 2), ['A Wizard of Earthsea'], 'ordinary titles are left alone');
  assert.equal(fit('Solaris', 12, 100), 'Solaris');
});

test('a long CJK title stays inside every card that shows it', () => {
  const item = book(LONG_JAPANESE, ['夏目漱石']);

  // The list's title column: the screen less the cover and the progress on the right.
  const listTitles = runs(listCard([{ book: item, coverDataUri: null }], look)).filter((run) => run.x === 43 && run.size === 16);
  assert.equal(listTitles.length, 2, 'two lines before the cut');
  assert.ok(listTitles[1]!.value.endsWith('…'), listTitles[1]!.value);
  assert.ok(listTitles.every((run) => drawnWidth(run.value, 16) <= 374 - 43 - 65 - 14), listTitles.map((run) => run.value).join(' / '));

  // The drawn cover's board keeps 54 of its 64 units for the title.
  const coverLines = [...placeholderCover(LONG_JAPANESE, '夏目漱石').matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1]!);
  assert.ok(coverLines.length > 1 && coverLines.every((line) => drawnWidth(line, 6.6) <= 54), coverLines.join(' / '));

  const currentTitles = runs(currentCard(item, { ...look, coverDataUri: null })).filter((run) => run.x === 116 && run.weight === 'bold');
  assert.ok(currentTitles.length === 2 && currentTitles[1]!.value.endsWith('…'), currentTitles.map((run) => run.value).join(' / '));
  assert.ok(currentTitles.every((run) => drawnWidth(run.value, run.size) <= 374 - 116), currentTitles.map((run) => run.value).join(' / '));

  const posterLines = runs(posterCard(item, { ...look, coverDataUri: null })).filter((run) => run.size === 17);
  assert.ok(posterLines.length === 2 && posterLines.every((run) => drawnWidth(run.value, 17) <= 260 - 86), posterLines.map((run) => run.value).join(' / '));

  // The badge grows with its text up to 375 wide, then cuts the title.
  const badge = badgeCard(item, look);
  const width = Number(badge.match(/width="(\d+)"/)![1]);
  assert.ok(width <= 375);
  const title = runs(badge).find((run) => run.weight === 'bold' && !run.mono && run.x > 20)!;
  const figure = runs(badge).find((run) => run.mono)!;
  assert.ok(title.x + drawnWidth(title.value, title.size) <= figure.x - extent(figure), `${title.value} runs into ${figure.value}`);
});

// Titles that have broken cards before, or could: symbols, CJK, hangul,
// emoji in every form, combining marks, other scripts, and all of it mixed.
const HOSTILE = [
  '<&'.repeat(40),
  '>'.repeat(60),
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'.repeat(3),
  'WMW%@&'.repeat(20),
  LONG_JAPANESE,
  '채식주의자소년이온다희랍어시간'.repeat(3),
  '📚'.repeat(24),
  '1️⃣'.repeat(16),
  '👩‍👩‍👧👨‍👩‍👧‍👦'.repeat(8),
  '🇪🇸🇯🇵🏴󠁧󠁢󠁥󠁮󠁧󠁿'.repeat(8),
  'e\u0301a\u0300o\u0308'.repeat(20),
  'Z\u0351\u0352\u0353a\u0354\u0355\u0356l\u0357\u0358g\u0359\u035ao'.repeat(10),
  'क्षत्रिय धर्म '.repeat(6),
  'ألف ليلة وليلة '.repeat(6),
  'สี่แผ่นดิน '.repeat(6),
  'Ⅷ⸻‱₧Ǆ'.repeat(10),
  '\u{1D400}\u{13A0}\u{1800}'.repeat(10),
  'ľďťĽ'.repeat(30),
  'Tom & Jerry <script> 東京2020 📚 1️⃣ Ⅷ ⸻ Supercalifragilisticexpialidocious'.repeat(3),
  'Supercalifragilisticexpialidociousandevenlongerthanthatforsure',
];
// Sizes and boxes the cards use: cover title, current title (one line, two
// lines), author, list title and author, poster title, badge title.
const BOXES: [number, number, Weight][] = [
  [6.6, 54, 'bold'],
  [26, 258, 'bold'],
  [21, 258, 'bold'],
  [17, 258, 'regular'],
  [16, 252, 'bold'],
  [14, 252, 'regular'],
  [17, 174, 'bold'],
  [14, 200, 'bold'],
];

// Every grapheme of a cut text is one of the source's, or an added hyphen or ellipsis.
const whole = (piece: string, source: string) => {
  const allowed = new Set([...graphemesOf(source), '…', '-']);
  return !LONE_SURROGATE.test(piece) && graphemesOf(piece).every((part) => allowed.has(part));
};

test('symbols, keycaps and emoji sequences are priced at what they draw', () => {
  // Helvetica Neue, the widest face of the stack here, draws these this wide.
  assert.ok(textWidth('<', 100, 'bold') >= 60 && textWidth('>', 100, 'bold') >= 60 && textWidth('&', 100, 'bold') >= 72.2);
  const emoji = textWidth('📚', 10);
  assert.ok(emoji >= 12.5, 'an emoji is wider than an em in Noto Color Emoji');
  for (const sequence of ['1️⃣', '#️⃣', '👍🏽']) assert.ok(textWidth(sequence, 10) >= emoji, `${sequence} is at least one wide character`);
  assert.ok(textWidth('\u{1D400}', 10) >= 15 && textWidth('\u{13A0}', 10) >= 15, 'characters nobody measured are priced wide');
  assert.equal(textWidth('é', 10, 'bold'), textWidth('e\u0301', 10, 'bold'), 'an accented letter is as wide as its base');
});

test('whatever the text, fit and wrap stay inside the box and keep characters whole', () => {
  for (const source of HOSTILE) {
    for (const [size, max, weight] of BOXES) {
      const cut = fit(source, size, max, weight);
      assert.ok(textWidth(cut, size, weight) <= max, `fit ${JSON.stringify(cut)} at ${size}px in ${max}`);
      assert.ok(whole(cut, source), `fit keeps characters whole: ${JSON.stringify(cut)}`);
      assert.ok(cut === source || source.startsWith(cut.replace(/…$/, '')), `fit cuts the end: ${JSON.stringify(cut)}`);

      const lines = wrap(source, size, max, 4, weight);
      assert.ok(lines.length <= 4);
      for (const line of lines) {
        assert.ok(textWidth(line, size, weight) <= max, `wrap ${JSON.stringify(line)} at ${size}px in ${max}`);
        assert.ok(whole(line, source), `wrap keeps characters whole: ${JSON.stringify(line)}`);
      }
    }
  }
});

test('whatever the title, every line of every card stays on the screen', () => {
  for (const title of HOSTILE) {
    const authors = [title.slice(0, 40), 'Ľudovít Štúr'];
    const reading = book(title, authors, {
      percent: 37.4,
      percentEstimated: true,
      startedAt: '2026-12-02T20:00:00Z',
      lastReadAt: '2026-12-12T21:14:00Z',
      percentPerHour: 15,
      minutesLeft: 6012,
      readingMinutes: 148,
    });
    const finished = book(title, authors, { status: 'finished', percent: 100, finishedAt: '2025-10-06T20:00:00Z' });
    const items = [reading, finished, book(title, [], { status: 'unread', percent: null })].map((entry) => ({ book: entry, coverDataUri: null }));
    const week = [6, 7, 8, 9, 10, 11, 12].map((date) => day(`2026-12-${String(date).padStart(2, '0')}`, date * 7));
    for (const lang of ['en', 'es'] as const) {
      const options = { ...look, lang, coverDataUri: null };
      assertInside(currentCard(reading, { ...options, week }), `current ${lang}`);
      assertInside(posterCard(reading, options), `poster ${lang}`);
      assertInside(listCard(items, { ...options, heading: title }), `list ${lang}`);
      assertInside(shelfCard(items, { ...options, columns: 3, heading: title }), `shelf ${lang}`);
      const badge = badgeCard(reading, options);
      const badgeWidth = Number(badge.match(/width="([\d.]+)"/)![1]);
      assert.ok(badgeWidth <= 375);
      for (const run of runs(badge)) assert.ok(spanOf(run)[1] <= badgeWidth, `badge: ${run.value}`);
    }
  }
});

test('a run of symbols or emoji is cut inside the list column', () => {
  const column = 374 - 43 - 65 - 14;
  const titleOf = (title: string) =>
    runs(listCard([{ book: book(title, ['Ampersand']), coverDataUri: null }], { ...look, theme: 'dark' })).filter((run) => run.x === 43 && run.size === 16);

  const symbols = titleOf('<&'.repeat(40));
  assert.ok(symbols.at(-1)!.value.endsWith('…'));
  for (const { value } of symbols) {
    // Drawn in Helvetica Neue Bold, < is 0.6 em and & is 0.722 em, the ellipsis one.
    const drawn = [...value].reduce((sum, char) => sum + (char === '<' ? 0.6 : char === '&' ? 0.722 : 1), 0) * 16;
    assert.ok(drawn <= column, `${drawn} drawn in ${column}`);
  }

  for (const { value } of titleOf('📚'.repeat(24))) {
    assert.ok(graphemesOf(value).length * 1.25 * 16 <= column, 'fits even where emoji are 1.25 em wide');
  }

  const keycaps = [...placeholderCover('1️⃣'.repeat(16), '').matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1]!);
  assert.ok(keycaps.every((line) => graphemesOf(line).length * 1.25 * 6.6 <= 54), keycaps.join(' / '));
});

test('accessible text keeps whole titles and whole characters', () => {
  const long = 'The Extraordinary and Unabridged History of Everything That Ever Happened, Volume One';
  const reading = book(long, ['Someone With A Very Long Name Indeed'], { lastReadAt: '2026-12-12T21:14:00Z', startedAt: '2026-12-02T20:00:00Z' });
  for (const svg of [
    currentCard(reading, { ...look, coverDataUri: null }),
    posterCard(reading, { ...look, coverDataUri: null }),
    listCard([{ book: reading, coverDataUri: null }], look),
    shelfCard([{ book: reading, coverDataUri: null }], look),
    badgeCard(reading, look),
  ]) {
    const label = svg.match(/aria-label="([^"]*)"/)![1]!;
    const title = svg.match(/<title>([^<]*)<\/title>/)![1]!;
    assert.ok(label.includes(long) && title.includes(long), label);
  }
  // The current card also says when it started and was last read, on the reader's clock.
  const label = currentCard(reading, { ...look, coverDataUri: null }).match(/aria-label="([^"]*)"/)![1]!;
  assert.ok(label.includes('Started · Dec 2, 2026') && label.includes('Last read · Dec 12, 22:14'), label);

  // An absurd title is cut at 500 code units, never inside an emoji.
  const items = [{ book: book('📚'.repeat(400), []), coverDataUri: null }];
  for (const svg of [shelfCard(items, look), listCard(items, look)]) {
    const text = svg.match(/aria-label="([^"]*)"/)![1]!;
    assert.ok(text.includes('📚'.repeat(250)) && !text.includes('📚'.repeat(251)));
    assert.ok(!LONE_SURROGATE.test(text) && !svg.includes('�'));
  }
});

// Advances in ems, as Chromium draws them (SVG text and canvas agree): the
// widest of Arial, Helvetica, Helvetica Neue and Arimo, regular and bold.
// Measured on macOS; independent of the table, so a price below any of them fails.
const MEASURED: [string, number, number][] = [
  ['ľ', 0.302, 0.417],
  ['ď', 0.66, 0.75],
  ['ť', 0.375, 0.479],
  ['Ľ', 0.556, 0.611],
  ['<', 0.6, 0.6],
  ['>', 0.6, 0.6],
  ['&', 0.667, 0.722],
  ['W', 0.944, 0.944],
  ['M', 0.871, 0.907],
  ['m', 0.853, 0.906],
  ['@', 1.015, 0.975],
  ['%', 1, 1],
  ['…', 1, 1],
  ['—', 1, 1],
  ['Ж', 1.011, 1.061],
  ['Щ', 1.032, 1.061],
  ['Ω', 0.778, 0.802],
  ['Ơ', 0.889, 0.946],
  ['ư', 0.698, 0.805],
  ['Έ', 0.832, 0.94],
  ['Ή', 0.865, 0.974],
  ['Ί', 0.41, 0.54],
  ['Ǆ', 1.333, 1.333],
  ['Ⅷ', 1.721, 1.803],
  ['⸻', 2.837, 2.837],
  ['‱', 1.378, 1.423],
  ['一', 1, 1],
  ['한', 0.865, 0.865],
  ['ア', 1, 1],
  ['㇐', 1.004, 1.004],
  ['ⶼ', 1.797, 1.862],
  ['ᭆ', 1.809, 1.809],
  ['ᙰ', 1.197, 1.749],
  ['﷽', 6.489, 6.489],
  ['📚', 1, 1],
  ['1️⃣', 1, 1],
  ['👩‍👩‍👧', 1, 1],
];
// What a mark or format character adds after a letter, and what it takes with
// no letter before it. Chromium draws a lone combining mark at nothing; other
// renderers set it on a dotted circle, about half an em wide.
const AFTER_LETTER: [string, number, number][] = [
  ['̌', 0.08, 0.14],
  ['҇', 0.75, 0.75],
  ['⃣', 0.75, 0.75],
  ['؄', 2.655, 2.792],
  ['۝', 1.123, 1.123],
  ['￹', 0.602, 0.602],
];
const ON_ITS_OWN: [string, number, number][] = [
  ['́', 0.5, 0.5],
  ['̌', 0.5, 0.5],
  ['؄', 2.655, 2.792],
];
const WEIGHTS: Weight[] = ['regular', 'bold'];

test('nothing is priced below what the faces were measured to draw', () => {
  const atLeast = (priced: number, measured: number, what: string) =>
    assert.ok(priced >= measured * 100 - 1e-9, `${what}: priced ${(priced / 100).toFixed(3)} em, drawn ${measured} em`);
  for (const [text, ...ems] of MEASURED) WEIGHTS.forEach((weight, i) => atLeast(textWidth(text, 100, weight), ems[i]!, `${text} ${weight}`));
  for (const [mark, ...ems] of AFTER_LETTER) {
    for (const letter of ['a', 'l', 'W']) {
      WEIGHTS.forEach((weight, i) => atLeast(textWidth(letter + mark, 100, weight) - textWidth(letter, 100, weight), ems[i]!, `${letter}+U+${mark.codePointAt(0)!.toString(16)} ${weight}`));
    }
  }
  for (const [mark, ...ems] of ON_ITS_OWN) WEIGHTS.forEach((weight, i) => atLeast(textWidth(mark, 100, weight), ems[i]!, `U+${mark.codePointAt(0)!.toString(16)} alone ${weight}`));
});

test('letters whose caron stands beside them are cut inside the list column', () => {
  const column = 374 - 43 - 65 - 14;
  for (const [letter, regular, bold] of MEASURED.filter(([text]) => 'ľďť'.includes(text))) {
    const svg = listCard([{ book: book(letter.repeat(160), [letter.repeat(160)]), coverDataUri: null }], look);
    const titles = runs(svg).filter((run) => run.x === 43 && run.size === 16);
    const [author] = runs(svg).filter((run) => run.x === 43 && run.size === 14);
    // Drawn: every letter at its measured width, the ellipsis at one em.
    const drawn = (text: string, em: number, size: number) => ((text.length - (text.endsWith('…') ? 1 : 0)) * em + (text.endsWith('…') ? 1 : 0)) * size;
    assert.ok(titles.at(-1)!.value.endsWith('…'));
    for (const { value } of titles) assert.ok(drawn(value, bold!, 16) <= column, `${letter} title ${drawn(value, bold!, 16)}`);
    assert.ok(author!.value.endsWith('…') && drawn(author!.value, regular!, 14) <= column, `${letter} author ${drawn(author!.value, regular!, 14)}`);
  }
});

test('the calendar marks each day by its minutes, with its own marks for untimed and future days', () => {
  const days = year((date) => {
    if (date === '2026-03-02') return [10];
    if (date === '2026-03-03') return [25];
    if (date === '2026-03-04') return [70];
    if (date === '2026-03-05') return [0, true];
    if (date === '2026-12-20') return [30];
    return [0];
  });
  const svg = heatmapCard(days, 2026, look);
  const count = (name: string) => svg.match(new RegExp(`class="${name}"`, 'g'))?.length ?? 0;
  // Today is 12 December: the 19 days after it are still to come, even one with minutes.
  assert.deepEqual(
    { none: count('d0'), low: count('d1'), mid: count('d2'), high: count('d3'), untimed: count('du'), future: count('df') },
    { none: 365 - 19 - 4, low: 1, mid: 1, high: 1, untimed: 1, future: 19 },
  );
  assert.ok(svg.includes('>untimed</text>') && svg.includes('>future</text>'), 'the legend explains both');
  const label = svg.match(/aria-label="([^"]*)"/)![1]!;
  assert.ok(label.includes('4 days with reading') && label.includes('Mar 2 10') && label.includes('Read, time not measured: Mar 5'), label);
  assert.ok(label.includes('From Dec 13 on'), label);

  // A past year has no future days, and no untimed ones need no legend.
  const past = heatmapCard(year(() => [0]), 2026, { ...look, now: new Date('2027-02-01T12:00:00Z') });
  assert.ok(!past.includes('class="df"') && !past.includes('>future</text>') && !past.includes('>untimed</text>'));
  assertInside(svg, 'heatmap');
  assertInside(heatmapCard(days, 2026, { ...look, lang: 'es' }), 'heatmap es');
});

test('the current card shows the last seven days, an untimed day apart from one without reading', () => {
  const week = [day('2026-12-06', 0), day('2026-12-07', 32), day('2026-12-08', 0), day('2026-12-09', 0, true), day('2026-12-10', 0), day('2026-12-11', 28), day('2026-12-12', 50)];
  const reading = book('El acto de crear', ['Rick Rubin'], { percent: 37, minutesLeft: 252, percentPerHour: 15, startedAt: '2026-12-02T10:00:00Z', lastReadAt: '2026-12-12T21:14:00Z' });
  const svg = currentCard(reading, { ...look, lang: 'es', coverDataUri: null, week });
  assert.equal(svg.match(/<rect class="ink" [^>]*rx="\.6"\/>/g)?.length, 3, 'a bar for each day with minutes');
  assert.equal(svg.match(/<rect class="box" /g)?.length, 1, 'an open box for the day read for an unknown time');
  assert.equal(svg.match(/<rect class="quiet" /g)?.length, 3, 'a flat line for each day without reading');
  assert.deepEqual(
    runs(svg).filter((run) => run.mono).map((run) => run.value),
    ['D', 'L', 'M', 'X', 'J', 'V', 'S'],
  );
  const texts = runs(svg).map((run) => run.value);
  for (const expected of ['37%', 'Quedan unas', '4 h 12 min', 'Inicio · 2 dic 2026', 'Ritmo · 15 %/h', 'Últimos 7 días', '1 h 50 min de lectura', 'Última lectura · 12 dic, 22:14']) {
    assert.ok(texts.includes(expected), `${expected} in ${texts.join(' | ')}`);
  }
  assert.ok(svg.includes('miércoles sin medir'), 'read aloud too');
});

test('what the service does not know is not drawn', () => {
  const bare = book('Solaris', ['Stanisław Lem'], { lastReadAt: '2026-12-12T21:14:00Z' });
  const svg = currentCard(bare, { ...look, coverDataUri: null });
  const texts = runs(svg).map((run) => run.value).join(' | ');
  for (const absent of ['Started', 'Pace', 'left', 'Read so far', 'Last 7 days']) assert.ok(!texts.includes(absent), `${absent} in ${texts}`);
  assert.ok(Number(svg.match(/height="(\d+)"/)![1]) < 300, 'and the card is shorter for it');
  // Time read so far stands in for the time left when there is no pace yet.
  assert.ok(runs(currentCard({ ...bare, readingMinutes: 75 }, { ...look, coverDataUri: null })).some((run) => run.value === '1 h 15 min'));
});

test('an estimated percentage keeps its tilde and gets an open cursor', () => {
  const estimated = book('Notes', [], { percent: 42, percentEstimated: true, lastReadAt: '2026-12-12T21:14:00Z' });
  const svg = currentCard(estimated, { ...look, coverDataUri: null });
  assert.ok(runs(svg).some((run) => run.value === '~42%') && svg.includes('class="hollow"') && !svg.includes('class="mark"'));
  assert.ok(svg.match(/aria-label="([^"]*)"/)![1]!.includes('~42% (estimated)'));
  assert.ok(runs(badgeCard(estimated, look)).some((run) => run.value === '~42%'));
  assert.ok(runs(listCard([{ book: estimated, coverDataUri: null }], look)).some((run) => run.value === '~42%'));
  assert.ok(posterCard(estimated, { ...look, coverDataUri: null }).includes('class="hollow"'));
  // A measured one gets a solid cursor.
  assert.ok(currentCard({ ...estimated, percentEstimated: false }, { ...look, coverDataUri: null }).includes('class="mark"'));
});

test('frame=0 leaves the screen without the device; the accent lights the marks', () => {
  const reading = book('Solaris', ['Stanisław Lem'], { lastReadAt: '2026-12-12T21:14:00Z' });
  const framed = currentCard(reading, { ...look, coverDataUri: null });
  const bare = currentCard(reading, { ...look, coverDataUri: null, frameless: true, accent: '#2563eb' });
  for (const part of ['url(#metal)', 'url(#key)', 'class="led"']) {
    assert.ok(framed.includes(part), `the device is drawn by default: ${part}`);
    assert.ok(!bare.includes(part), `frame=0 drops it: ${part}`);
  }
  assert.match(bare, /viewBox="17 16 406 \d+"/);
  assert.ok(bare.includes('class="screen"') && bare.includes('--accent:#2563eb') && bare.includes('--mark:#2563eb'));
  assert.ok(!framed.includes('--mark:#'), 'without an accent the cursor is ink');
  assert.ok(!badgeCard(reading, { ...look, frameless: true }).includes('stroke="var(--rule)"'));
  for (const theme of ['light', 'dark', 'auto'] as const) {
    const svg = statsCard(emptyStats, { ...look, theme });
    assert.equal(svg.includes('prefers-color-scheme'), theme === 'auto');
    assert.equal(svg.includes('--bg:#232726'), theme !== 'light');
  }
});

const emptyStats: Stats = {
  year: 2026,
  booksFinished: 0,
  booksStarted: 0,
  booksReading: 0,
  daysRead: 0,
  daysInPeriod: 346,
  minutesRead: 0,
  minutesPerDayRead: null,
  averageDaysToFinish: null,
  currentStreak: 0,
  longestStreak: 0,
  finished: [],
};

test('the year card draws days per month, a dash for months to come', () => {
  const days = year((date) => [date.endsWith('-01') || date.endsWith('-02') ? 30 : 0]);
  const stats: Stats = { ...emptyStats, booksFinished: 4, daysRead: 22, minutesRead: 2097, averageDaysToFinish: 15.25, currentStreak: 2, longestStreak: 11 };
  const svg = statsCard(stats, { ...look, lang: 'es', days });
  const texts = runs(svg).map((run) => run.value);
  for (const expected of ['MI AÑO', '2026', '4', 'libros leídos', '34h 57m', 'Racha actual', '2 días', 'Mejor del año · 11 días', '15,3 días', 'Días por mes']) {
    assert.ok(texts.includes(expected), `${expected} in ${texts.join(' | ')}`);
  }
  // Up to 12 December: eleven months with two days, December with two, no month to come.
  assert.equal(svg.match(/<rect class="ink" [^>]*rx="1"\/>/g)?.length, 12);
  const june = statsCard({ ...stats, daysInPeriod: 160 }, { ...look, days });
  assert.equal(june.match(/class="df"/g)?.length, 6, 'July to December are still to come');
  assert.ok(!runs(statsCard(stats, look)).some((run) => run.value === 'Days per month'), 'no chart without the days');
  assertInside(svg, 'stats');
});

const timeReport = (over: Record<string, unknown> = {}) =>
  ({
    period: { year: 2026, from: '2026-01-01', to: '2026-12-12', days: 346, measuredDays: 346 },
    minutes: 2097,
    sessions: 59,
    averages: { minutesPerDay: null, minutesPerWeek: null, minutesPerMonth: null, minutesPerReadingDay: 36, sessionMinutes: 36, sessionsPerReadingDay: null },
    longestSession: { asin: 'x', title: 'x', authors: [], startedAt: '2026-12-01T20:00:00Z', minutes: 75 },
    books: { finished: 4, counted: 4, averageDaysToFinish: 15.3, medianDaysToFinish: null, averageDaysRead: null, averageMinutesPerBook: 396, medianMinutesPerBook: null, fastest: null, slowest: null },
    rhythm: {
      busiestWeekday: 'Wednesday',
      peakHour: 21,
      busiestMonth: null,
      byWeekday: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((weekday) => ({ weekday, minutes: 0, sessions: 0, days: 0 })),
      byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: hour === 21 ? 60 : 0, sessions: 0 })),
      byMonth: [],
    },
    notes: [],
    ...over,
  }) as unknown as TimeReport;

test('the reading time card spreads the minutes over the hours of the day', () => {
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: hour >= 20 && hour <= 22 ? 60 : 0, sessions: 0 }));
  const report = {
    period: { year: 2026, from: '2026-01-01', to: '2026-12-12', days: 346, measuredDays: 346 },
    minutes: 180,
    sessions: 6,
    averages: { minutesPerDay: null, minutesPerWeek: null, minutesPerMonth: null, minutesPerReadingDay: 36, sessionMinutes: 30, sessionsPerReadingDay: null },
    longestSession: { asin: 'x', title: 'x', authors: [], startedAt: '2026-12-01T20:00:00Z', minutes: 54 },
    books: { finished: 1, counted: 1, averageDaysToFinish: 15.3, medianDaysToFinish: null, averageDaysRead: null, averageMinutesPerBook: 396, medianMinutesPerBook: null, fastest: null, slowest: null },
    rhythm: { busiestWeekday: 'Saturday', peakHour: 21, busiestMonth: null, byWeekday: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((weekday) => ({ weekday, minutes: 0, sessions: 0, days: 0 })), byHour, byMonth: [] },
  } as unknown as TimeReport;
  const svg = timeCard(report, { ...look, lang: 'es' });
  assert.equal(svg.match(/<rect class="ink" /g)?.length, 3);
  assert.ok(runs(svg).some((run) => run.value === '21:00–22:00 · sábados'));
  assert.ok(svg.includes('aria-label="Tiempo de lectura en 2026: 15,3 días por libro, 6,6 horas por libro, 36 min por día leído'));
  // Days per book to a tenth, as the year card shows them.
  assert.ok(runs(svg).some((run) => run.value === '15,3') && runs(statsCard({ ...emptyStats, averageDaysToFinish: 15.3 }, { ...look, lang: 'es' })).some((run) => run.value === '15,3 días'));
  assertInside(svg, 'time');
  const none = timeCard({ ...report, minutes: 0 }, look);
  assert.ok(none.includes('No reading time measured yet') && !none.includes('class="ink"'));
});

test('empty states are drawn on the same screen', () => {
  for (const lang of ['en', 'es'] as const) {
    const options = { ...look, lang, coverDataUri: null };
    for (const svg of [currentCard(null, options), posterCard(null, options), listCard([], options), shelfCard([], options), statsCard(emptyStats, options)]) {
      assert.ok(svg.startsWith('<svg') && svg.includes('url(#metal)'));
      assertInside(svg, 'empty');
    }
    assert.ok(currentCard(null, { ...options, week: [day('2026-12-12', 0)] }).includes('class="quiet"'), 'the week shows without a book');
    assert.ok(badgeCard(null, options).includes(lang === 'es' ? 'Sin lectura ahora' : 'Not reading now'));
  }
});

test('the drawn cover is a printed board with the title in capitals and the author at its foot', () => {
  const svg = placeholderCover('A Wizard of Earthsea', 'Ursula K. Le Guin');
  assert.ok(svg.includes('<tspan x="5" y="12">A WIZARD OF</tspan>') && svg.includes('URSULA K. LE GUIN'));
  assert.ok(svg.includes('aria-label="A Wizard of Earthsea"') && svg.includes('url(#spine)'));
  // The same title always gets the same board.
  assert.equal(placeholderCover('Solaris', 'Stanisław Lem'), placeholderCover('Solaris', 'Stanisław Lem'));
});

// Lines that hold a figure and were cut: titles here have no digits, so any
// such line is a figure or its unit lost.
const cutFigures = (svg: string) => runs(svg).filter((run) => /\d/.test(run.value) && run.value.endsWith('…')).map((run) => run.value);
const shows = (svg: string, figure: string) => runs(svg).some((run) => run.value.includes(figure));

test('figures and their units are never cut, however large', () => {
  const longest = (minutes: number) => ({ asin: 'x', title: 'x', authors: [], startedAt: '2026-12-01T20:00:00Z', minutes });
  for (const lang of ['en', 'es'] as const) {
    const options = { ...look, lang };
    // An ordinary year, a long all-time history, and absurd figures.
    const cases: [Record<string, unknown>, string[]][] = [
      [{}, ['36 min', '1 h 15 min', '34 h 57 min', '59']],
      [
        { period: { year: null, from: '2019-01-01', to: '2026-12-12', days: 2900, measuredDays: 2900 }, minutes: 104598, sessions: 4321, longestSession: longest(239) },
        ['36 min', '3 h 59 min', '1743 h 18 min', '4321'],
      ],
      [
        { minutes: 9_999_999, sessions: 999_999, longestSession: longest(240), averages: { ...timeReport().averages, sessionMinutes: 240, minutesPerReadingDay: 1440 } },
        ['240 min', '4 h', '166666 h 39 min', '999999', lang === 'en' ? '1,440' : '1440'],
      ],
    ];
    for (const [over, figures] of cases) {
      const svg = timeCard(timeReport(over), options);
      assert.deepEqual(cutFigures(svg), [], `time ${lang}`);
      for (const figure of figures) assert.ok(shows(svg, figure), `time ${lang} shows ${figure}: ${runs(svg).map((run) => run.value).join(' | ')}`);
      assertInside(svg, `time ${lang}`);
    }
    for (const minutesLeft of [35, 75, 252, 6012, 99_999]) {
      for (const percentEstimated of [false, true]) {
        const reading = book('Solaris', ['Stanisław Lem'], { percent: 99, percentEstimated, minutesLeft, percentPerHour: 0.1, startedAt: '2025-12-02T20:00:00Z', lastReadAt: '2026-12-12T21:14:00Z' });
        const time = minutesLeft === 75 ? '1 h 15 min' : minutesLeft === 35 ? '35 min' : `${Math.floor(minutesLeft / 60)} h`;
        for (const svg of [currentCard(reading, { ...options, coverDataUri: null }), posterCard(reading, { ...options, coverDataUri: null })]) {
          assert.deepEqual(cutFigures(svg), [], `${minutesLeft} min left, ${lang}`);
          assert.ok(shows(svg, time), `${time} shown in ${lang}: ${runs(svg).map((run) => run.value).join(' | ')}`);
          assertInside(svg, `${minutesLeft} min left, ${lang}`);
        }
      }
    }
    const big: Stats = { ...emptyStats, booksFinished: 9999, daysRead: 366, minutesRead: 999_999, averageDaysToFinish: 123.4, currentStreak: 9999, longestStreak: 9999 };
    const stats = statsCard(big, { ...options, days: year(() => [600]) });
    assert.deepEqual(cutFigures(stats), [], `stats ${lang}`);
    for (const figure of ['9999', '366', '16666h', '123']) assert.ok(shows(stats, figure), `stats shows ${figure}`);
    assertInside(stats, `stats ${lang}`);
    const week = [6, 7, 8, 9, 10, 11, 12].map((date) => day(`2026-12-${String(date).padStart(2, '0')}`, 1439));
    const current = currentCard(book('Solaris', []), { ...options, coverDataUri: null, week });
    assert.ok(shows(current, '167 h 53 min') && cutFigures(current).length === 0);
  }
});

test('the books show the year they were chosen by and whole finish dates, at every width', () => {
  const items = ['2026-11-18T20:00:00Z', '2026-01-08T20:00:00Z', '2025-12-23T20:00:00Z', '2024-06-01T20:00:00Z'].map((finishedAt, index) => ({
    book: book(['Solaris', 'Stoner', 'Ubik', 'Dune'][index]!, ['Someone'], { status: 'finished', percent: 100, finishedAt }),
    coverDataUri: null,
  }));
  for (const lang of ['en', 'es'] as const) {
    const options = { ...look, lang, heading: shelfHeading(lang, 2026), year: 2026 };
    for (let columns = 3; columns <= 10; columns += 1) {
      const svg = shelfCard(items, { ...options, columns });
      const meta = runs(svg).find((run) => run.y === 18 && run.mono)!;
      assert.ok(meta.value.endsWith('2026'), `the year is in the header with ${columns} columns: ${meta.value}`);
      assert.ok(!runs(svg).some((run) => run.value.endsWith('…')), `nothing is cut with ${columns} columns`);
      for (const part of ['2025', '2024', lang === 'es' ? '23 dic' : 'Dec 23']) assert.ok(shows(svg, part), `${part} with ${columns} columns`);
      assertInside(svg, `shelf, ${columns} columns`);
    }
    const list = listCard(items, options);
    assert.ok(runs(list).find((run) => run.y === 18 && run.mono)!.value.endsWith('2026'));
    assert.ok(shows(list, lang === 'es' ? '23 dic 2025' : 'Dec 23, 2025') && cutFigures(list).length === 0);
    assert.ok(list.includes(shelfHeading(lang, 2026)), 'the heading is still read aloud');
  }
  // A fraction of a column is no column: three covers to a row, none through the bezel.
  const odd = shelfCard(items, { ...look, columns: 3.1 });
  const xs = [...odd.matchAll(/<g transform="translate\(([\d.]+) [\d.]+\) scale\(1\)">/g)].map((match) => Number(match[1]));
  assert.equal(xs.length, 4);
  assert.ok(xs.every((x) => x + 64 <= 3 * 64 + 2 * 14), xs.join(', '));
});

test('a finish date has its year unless that is the year in view: the one asked for, or else this one', () => {
  const later = { ...look, now: new Date('2027-01-03T10:00:00Z') };
  const items = ['2027-01-01T10:00:00Z', '2026-06-01T10:00:00Z'].map((finishedAt, index) => ({
    book: book(['Solaris', 'Stoner'][index]!, ['Someone'], { status: 'finished', percent: 100, finishedAt }),
    coverDataUri: null,
  }));
  for (const lang of ['en', 'es'] as const) {
    const [january, june] = lang === 'es' ? [['1 ene', '1 ene 2027'], ['1 jun', '1 jun 2026']] : [['Jan 1', 'Jan 1, 2027'], ['Jun 1', 'Jun 1, 2026']];
    const asked = { ...later, lang, heading: shelfHeading(lang, 2026), year: 2026 };
    const list = runs(listCard(items, asked)).map((run) => run.value);
    assert.ok(list.includes(january![1]!) && list.includes(june![0]!), `under 2026: ${list.join(' | ')}`);
    const grid = runs(shelfCard(items, { ...asked, columns: 4 })).map((run) => run.value);
    assert.ok(grid.includes(january![0]!) && grid.includes('2027') && grid.includes(june![0]!) && !grid.includes('2026 ') && grid.filter((value) => value === '2026').length <= 1, `under 2026: ${grid.join(' | ')}`);
    const now = runs(listCard(items, { ...later, lang })).map((run) => run.value);
    assert.ok(now.includes(january![0]!) && now.includes(june![1]!), `this year: ${now.join(' | ')}`);
  }
});

test('what is read aloud says what the card shows', () => {
  const untimed = [6, 7, 8, 9].map((date) => day(`2026-12-0${date}`, 0)).concat([day('2026-12-10', 0, true), day('2026-12-11', 0, true), day('2026-12-12', 0)]);
  const reading = book('Solaris', ['Stanisław Lem'], { lastReadAt: '2026-12-12T21:14:00Z' });
  const label = (svg: string) => svg.match(/aria-label="([^"]*)"/)![1]!;
  assert.ok(label(currentCard(reading, { ...look, coverDataUri: null, week: untimed })).includes('Last 7 days: 2 days with reading; Thursday untimed, Friday untimed.'));
  assert.ok(label(currentCard(reading, { ...look, lang: 'es', coverDataUri: null, week: untimed })).includes('Últimos 7 días: 2 días con lectura; jueves sin medir, viernes sin medir.'));
  const none = untimed.map((entry) => ({ ...entry, read: false }));
  assert.ok(label(currentCard(null, { ...look, coverDataUri: null, week: none })).includes('Last 7 days: no reading.'));
  const time = label(timeCard(timeReport(), look));
  for (const part of ['Average session: 36 min.', 'Longest: 1 h 15 min.', 'Total: 34 h 57 min.', 'Sessions: 59.']) assert.ok(time.includes(part), `${part} in ${time}`);
  const tiempo = label(timeCard(timeReport(), { ...look, lang: 'es' }));
  for (const part of ['Sesión media: 36 min.', 'La más larga: 1 h 15 min.', 'Total: 34 h 57 min.', 'Sesiones: 59.']) assert.ok(tiempo.includes(part), `${part} in ${tiempo}`);
  // The period the card shows is read too, all time included.
  const always = { period: { year: null, from: '2019-01-01', to: '2026-12-12', days: 2900, measuredDays: 2900 } };
  assert.ok(label(timeCard(timeReport(always), look)).startsWith('Reading time, all time: '));
  assert.ok(label(timeCard(timeReport(always), { ...look, lang: 'es' })).startsWith('Tiempo de lectura, desde siempre: '));
  assert.ok(time.startsWith('Reading time in 2026: '));
  // The best streak is the year's, the current one may not be; a year still to
  // come has no month to read out.
  const stats = { ...emptyStats, currentStreak: 7, longestStreak: 2 };
  assert.ok(unescape(label(statsCard(stats, look))).includes("Current streak: 7 days; year's best: 2 days."));
  assert.ok(runs(statsCard(stats, look)).some((run) => run.value === "Year's best · 2 days"));
  const ahead = label(statsCard({ ...stats, year: 2026, daysInPeriod: 0 }, { ...look, days: year(() => [0]) }));
  assert.ok(!ahead.includes('Days per month'), ahead);
  assert.ok(label(statsCard(stats, { ...look, days: year(() => [0]) })).includes('Days per month: January 0,'));
});

test('marks that carry meaning stand out 3:1 from the screen, and so does a cursor', () => {
  for (const [theme, bg, quiet, ink] of [
    ['light', '#e3e5dc', '#71756f', '#141615'],
    ['dark', '#232726', '#797d77', '#f1f0df'],
  ] as const) {
    assert.ok(contrast(quiet, bg) >= 3, `days without reading and days to come, ${theme}`);
    assert.ok(contrast(ink, quiet) >= 3, `ink on a day's square, ${theme}`);
    const svg = heatmapCard(year(() => [0]), 2026, { ...look, theme });
    assert.ok(svg.includes(`--quiet:${quiet}`) && svg.includes(`--bg:${bg}`) && svg.includes(`--ink:${ink}`));
  }
  // An accent the colour of the screen would hide the cursor there: it stays ink.
  const reading = book('Solaris', [], { lastReadAt: '2026-12-12T21:14:00Z' });
  const light = currentCard(reading, { ...look, coverDataUri: null, accent: '#e3e5dc' });
  assert.ok(light.includes('--accent:#e3e5dc') && light.includes('--mark:var(--ink)'));
  const dark = currentCard(reading, { ...look, theme: 'dark', coverDataUri: null, accent: '#e3e5dc' });
  assert.ok(dark.includes('--mark:#e3e5dc'), 'on the dark screen the same accent stands out');
  const auto = currentCard(reading, { ...look, theme: 'auto', coverDataUri: null, accent: '#232726' });
  assert.ok(auto.includes('--mark:#232726') && auto.includes('--mark:var(--ink)'), 'each screen decides for itself');
});

// The colour a class paints with, on a card drawn in one theme.
function paint(svg: string, cls: string): string {
  const rule = svg.match(new RegExp(`\\.${cls}\\{fill:var\\(--([a-z]+)\\)`))!;
  const value = svg.match(new RegExp(`--${rule[1]}:([^;}]+)`))![1]!;
  return value.startsWith('var(--') ? svg.match(new RegExp(`--${value.slice(6, -1)}:(#[0-9a-f]{6})`))![1]! : value;
}

test('the badge bar fills in ink, whatever the accent, and stands out from its track', () => {
  const reading = book('Solaris', [], { lastReadAt: '2026-12-12T21:14:00Z' });
  for (const [theme, accent] of [['light', '#818181'], ['dark', '#747474'], ['light', '#0e7770'], ['dark', '#ebae60']] as const) {
    for (const accented of [accent, undefined]) {
      const svg = badgeCard(reading, { ...look, theme, accent: accented });
      const [, track, fill] = svg.match(/<rect class="(track)"[^>]*\/>\n<rect class="([a-z]+)"/)!;
      assert.equal(fill, 'ink', `${theme}, accent ${accented}`);
      const ratio = contrast(paint(svg, fill!), paint(svg, track!));
      assert.ok(ratio >= 3, `${theme}, accent ${accented}: ${ratio.toFixed(2)}:1`);
    }
  }
  // The current card's bar does the same, and its cursor stands on bare screen.
  for (const theme of ['light', 'dark'] as const) {
    const svg = currentCard(reading, { ...look, theme, coverDataUri: null, accent: '#818181' });
    assert.ok(/<rect class="gauge"[^>]*\/>\n<rect class="ink"/.test(svg));
    assert.ok(contrast(paint(svg, 'ink'), paint(svg, 'gauge')) >= 3 && contrast(paint(svg, 'mark'), paint(svg, 'screen')) >= 3, theme);
  }
});

test('characters XML cannot hold are left out', () => {
  const svg = listCard([{ book: book('Bad\x01ti\x1ftle\u{FFFE}', ['A\x0bB']), coverDataUri: null }], look);
  assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(svg) && !svg.includes(String.fromCodePoint(0xfffe)));
  assert.ok(svg.includes('Badtitle') && svg.includes('AB'));
});

// Drawn widths in Chromium on macOS (SVG text, the same in Arial and Helvetica
// Neue, regular and bold): a joined sequence the emoji font has no picture
// for falls apart into its pictographs.
const SEQUENCES: [string, number][] = [
  ['📚‍📚', 2],
  ['👨‍👦‍👧‍👧', 3],
  ['😀‍😀‍😀', 3],
  ['👍🏽‍👍🏽', 2],
  ['🇦🇦', 2],
  ['👩‍👩‍👧', 1],
  ['🇪🇸', 1],
  ['❤️‍🔥', 1],
];

// What Chrome drew, in pixels, for sequences Apple Color Emoji cannot join or
// show as one picture, at 4.4, 11, 16 and 26 px, the widest of Arial and
// Helvetica Neue, regular and bold. Measured with getComputedTextLength.
const DRAWN: [string, number[]][] = [
  ['\u{1F4DA}', [6, 14, 20, 26]],
  ['\u{1F44D}\u{FE0F}\u{1F3FD}', [12, 28, 40, 52]],
  ['\u{1F4DA}\u{1F3FD}', [12, 28, 40, 52]],
  ['\u{1F4DA}\u{200D}\u{1F4DA}', [12, 28, 40, 52]],
  ['\u{1F1E6}\u{1F1E6}', [12, 28, 40, 52]],
  ['\u{1F1EA}\u{1F1F8}', [6, 14, 20, 26]],
  ['1\u{FE0F}\u{20E3}', [6, 14, 20, 26]],
  ['1\u{FE0F}', [6, 14, 20, 26]],
  ['#\u{200D}\u{1F4DA}', [12, 28, 40, 52]],
  ['\u{1F3FD}\u{1F3FD}\u{1F3FD}\u{1F3FD}', [24, 56, 80, 104]],
  ['a\u{1F3FD}', [5.75, 14.375, 20.90625, 33.96875]],
  ['\u{1F3F4}\u{E0075}\u{E0073}\u{E0074}\u{E0078}\u{E007F}', [6, 14, 20, 26]],
  ['\u{1F468}\u{200D}\u{1F466}\u{200D}\u{1F467}', [12, 28, 40, 52]],
  ['\u{A9}\u{FE0F}', [6, 14, 20, 26]],
  ['\u{2764}\u{FE0F}\u{200D}\u{1F525}', [6, 14, 20, 26]],
];

test('no emoji sequence is priced below what a browser drew for it', () => {
  for (const [sequence, widths] of DRAWN) {
    [4.4, 11, 16, 26].forEach((size, index) => {
      for (const weight of ['regular', 'bold'] as const) assert.ok(textWidth(sequence, size, weight) >= widths[index]!, `${sequence} at ${size}: ${textWidth(sequence, size, weight)} < ${widths[index]}`);
    });
  }
});

// What Chrome drew for combining marks the emoji font has none of, after a
// pictograph, a skin tone or a keycap, at 4.4, 11, 16 and 26 px, and after
// letters whose face lacks them; then the title of the report, at 15 px bold.
const DRAWN_MARKS: [string, number[]][] = [
  ['\u{1F4DA}\u{20DE}', [10.406, 25, 36, 52]],
  ['\u{1F4DA}\u{20E0}\u{20E0}\u{20E0}', [14.531, 36.313, 52.797, 85.797]],
  ['\u{1F4DA}\u{FE2E}', [6, 14, 20, 26]],
  ['\u{1F4DA}\u{FE2F}\u{FE2F}\u{FE2F}', [6, 14, 20, 26]],
  ['\u{1F44D}\u{1F3FD}\u{20E0}\u{20E0}\u{20E0}', [17.891, 43.703, 63.203, 96.203]],
  ['\u{1F3FD}\u{20DE}\u{20DE}\u{20DE}', [13.203, 33, 48, 78]],
  ['\u{1F3FD}\u{FE2E}\u{FE2E}\u{FE2E}', [13.203, 33, 48, 78]],
  ['\u{1F3FD}\u{FE2F}', [6.609, 16.5, 24, 39]],
  ['1\u{FE0F}\u{20E3}\u{20DE}', [10.406, 25, 36, 52]],
  ['\u{1F1EA}\u{1F1F8}\u{20E0}', [9.969, 23.906, 34.406, 49.406]],
  ['a\u{20DE}\u{20DE}\u{20DE}', [12.359, 30.875, 44.906, 72.969]],
  ['\u{416}\u{FE2E}\u{FE2E}\u{FE2E}', [13.969, 34.922, 50.781, 82.516]],
  ['\u{20DE}\u{20DE}\u{20DE}', [13.203, 33, 48, 78]],
  ['a\u{16F8F}\u{16F8F}\u{16F8F}', [16.156, 40.375, 58.734, 95.422]],
];

test('marks an emoji or a face lacks are priced at what they draw beside it', () => {
  for (const [sequence, widths] of DRAWN_MARKS) {
    [4.4, 11, 16, 26].forEach((size, index) => {
      for (const weight of ['regular', 'bold'] as const) assert.ok(textWidth(sequence, size, weight) >= widths[index]!, `${sequence} at ${size}: ${textWidth(sequence, size, weight)} < ${widths[index]}`);
    });
  }
  assert.ok(textWidth('\u{1F4DA}' + '\u{20DE}'.repeat(16), 15, 'bold') >= 259);
  assert.ok(textWidth('e\u0301', 16) <= textWidth('e', 16) + 0.05 * 16 + 1e-9, 'a mark its letter carries stays as cheap as it was');
});

// Titles of marks the emoji font has none of, and what Chrome drew for each
// unit at the sizes the cards set titles in; the ellipsis is an em.
const BESIDE: [string, Record<number, number>][] = [
  ['\u{1F4DA}\u{20DE}', { 14: 32, 15: 34, 16: 36, 17: 38, 21: 44, 22: 45, 26: 52 }],
  ['\u{1F4DA}\u{20E0}', { 14: 21, 15: 22.5, 16: 24, 17: 25.5, 21: 31.5, 22: 33, 26: 39 }],
  ['\u{1F44D}\u{1F3FD}\u{FE2E}', { 14: 18, 15: 19, 16: 20, 17: 21, 21: 23, 22: 23, 26: 26 }],
  ['\u{1F3FD}\u{FE2F}', { 14: 21, 15: 22.5, 16: 24, 17: 25.5, 21: 31.5, 22: 33, 26: 39 }],
];

test('a title of such marks keeps clear of the figures beside it', () => {
  const drawn = (value: string, unit: string, px: Record<number, number>, size: number) => (value.split(unit).length - 1) * px[size]! + (value.endsWith('…') ? size : 0);
  for (const [unit, px] of BESIDE) {
    for (const repeat of [1, 3, 30]) {
      const title = unit.repeat(repeat);
      for (const percent of [3, 30, 100]) {
        const reading = book(title, [title], { percent, lastReadAt: '2026-12-12T21:14:00Z', minutesLeft: 75 });
        const badge = runs(badgeCard(reading, look));
        const name = badge.find((run) => run.clip)!;
        const figure = badge.find((run) => run.mono)!;
        const bar = badgeCard(reading, look).match(/<rect class="track" x="([\d.]+)"/);
        const edge = bar ? Number(bar[1]) : figure.x - extent(figure);
        assert.ok(name.x + drawn(name.value, unit, px, name.size) <= edge - 8, `badge ${unit} ×${repeat}: ${name.x + drawn(name.value, unit, px, name.size)} against ${edge}`);
        const current = runs(currentCard(reading, { ...look, coverDataUri: null }));
        for (const run of current.filter((run) => run.clip && run.size > 16)) assert.ok(run.x + drawn(run.value, unit, px, run.size) <= 374, `current ${unit} ×${repeat}`);
        const list = runs(listCard([{ book: reading, coverDataUri: null }], look)).filter((run) => run.clip && run.size === 16);
        for (const run of list) assert.ok(run.x + drawn(run.value, unit, px, 16) <= 374 - 65 - 14, `list ${unit} ×${repeat}`);
        const poster = runs(posterCard(reading, { ...look, coverDataUri: null })).filter((run) => run.clip && run.size === 17);
        for (const run of poster) assert.ok(drawn(run.value, unit, px, 17) <= 260 - 86, `poster ${unit} ×${repeat}`);
      }
    }
  }
});

test('emoji sequences the font cannot join are priced as their pictographs', () => {
  // Noto Color Emoji draws each picture 1.25 em wide.
  for (const [sequence, ems] of SEQUENCES) assert.ok(textWidth(sequence, 100) >= ems * 125 - 1e-9, `${sequence}: ${textWidth(sequence, 100)}`);
  // A skin tone on a picture that takes none, after a variation selector, or on
  // its own, is drawn as a picture of its own. Widths drawn at 16 px, as above.
  const units = [['📚‍📚', 40], ['👨‍👦‍👧‍👧', 60], ['\u{1F44D}\u{FE0F}\u{1F3FD}', 40], ['\u{1F4DA}\u{1F3FD}', 40], ['\u{1F3FD}\u{1F3FE}', 40], ['a\u{1F3FD}', 20.91]] as const;
  for (const [unit, px] of units) {
    const title = unit.repeat(22);
    const drawn = (value: string) => ((value.split(unit).length - 1) * px) / 16 + (value.endsWith('…') ? 1 : 0);
    const list = runs(listCard([{ book: book(title, ['Someone']), coverDataUri: null }], look)).filter((run) => run.x === 43 && run.size === 16);
    for (const run of list) assert.ok(drawn(run.value) * 16 <= 374 - 43 - 65 - 14, `list: ${drawn(run.value) * 16}`);
    const current = runs(currentCard(book(title, []), { ...look, coverDataUri: null })).filter((run) => run.x === 116 && run.weight === 'bold');
    for (const run of current) assert.ok(drawn(run.value) * run.size <= 374 - 116, `current: ${drawn(run.value) * run.size}`);
    const badge = runs(badgeCard(book(title, []), look));
    const name = badge.find((run) => run.weight === 'bold' && !run.mono && run.x > 20)!;
    const figure = badge.find((run) => run.mono)!;
    assert.ok(name.x + drawn(name.value) * name.size <= figure.x - extent(figure), `badge: ${name.value}`);
    assertInside(listCard([{ book: book(title, [title]), coverDataUri: null }], look), `list ${unit}`);
    assertInside(posterCard(book(title, [title]), { ...look, coverDataUri: null }), `poster ${unit}`);
    assertInside(currentCard(book(title, [title]), { ...look, coverDataUri: null }), `current ${unit}`);
  }
});

// Every card, in both languages, for every day of a year at four times of the
// day, seen from that same day and from early the next year, in every theme,
// with and without the reader around it, in four time zones: no text leaves
// the screen, and text with a figure in it is never cut. Only titles and
// authors may be, and these have none. Language, frame, theme, zone and data
// each turn on a count of their own, so every language meets every frame,
// theme and value; the year's cards are drawn at a different hour each day.
test('no figure, date or time is ever cut, whatever the day and the hour', () => {
  const assertWhole = (svg: string, what: string) => {
    for (const run of runs(svg)) assert.ok(!(/\d/.test(run.value) && run.value.endsWith('…')), `${what}: "${run.value}" is cut`);
  };
  const assertBadge = (svg: string, what: string) => {
    const width = Number(svg.match(/<svg [^>]*width="([\d.]+)"/)![1]);
    for (const run of runs(svg)) {
      const w = extent(run);
      const [left, right] = spanOf(run, w);
      assert.ok(left >= 1 && right <= width - 1, `${what}: "${run.value}" spans ${left.toFixed(1)}–${right.toFixed(1)} in ${width}`);
    }
  };
  const themes = ['light', 'dark', 'auto'] as const;
  const zones = ['UTC', 'Europe/Madrid', 'America/Los_Angeles', 'Pacific/Kiritimati'];
  const times = ['00:00', '08:08', '19:55', '23:59'];
  const later = new Date('2027-01-03T09:00:00Z');
  let combo = 0;
  let stacked = 0;
  const met = new Set<string>();
  for (let date = new Date('2026-01-01T00:00:00Z'), d = 0; date.getUTCFullYear() === 2026; date.setUTCDate(date.getUTCDate() + 1), d += 1) {
    const key = date.toISOString().slice(0, 10);
    times.forEach((time, t) => {
      const at = `${key}T${time}:00Z`;
      for (const seen of [new Date(at), later]) {
        combo += 1;
        (['en', 'es'] as const).forEach((lang, l) => {
          const turn = (period: number, step = 1, offset = l) => (Math.floor(combo / step) + offset) % period;
          const options = { theme: themes[turn(3, 1, 2 * l)]!, lang, now: seen, timeZone: zones[turn(4, 7)]!, frameless: turn(2, 3) === 0, coverDataUri: null };
          const what = `${lang}, ${at} seen ${seen.toISOString().slice(0, 10)}, ${options.timeZone}, ${options.theme}${options.frameless ? ', frame=0' : ''}`;
          met.add(`${lang} ${options.theme} ${options.frameless} ${options.timeZone} ${t}`);
          const reading = book('Solaris', ['Stanisław Lem'], {
            percent: [0, 37, 99.5, 100][turn(4)]!,
            percentEstimated: turn(2, 11) === 0,
            startedAt: `${key}T00:00:00Z`,
            lastReadAt: at,
            minutesLeft: [null, 1, 75, 1439, 99_999_999][turn(5, 1, 3 * l)]!,
            readingMinutes: [0, 148, 99_999_999][turn(3, 5)]!,
            percentPerHour: [null, 15, 0.3, 123_456_789.5, 1e15][turn(5, 4)]!,
          });
          const finished = book('The Left Hand of Darkness', ['Ursula K. Le Guin'], { status: 'finished', percent: 100, startedAt: `${key}T00:00:00Z`, finishedAt: at });
          const week = Array.from({ length: 7 }, (_, back) => day(new Date(date.getTime() - (6 - back) * 86_400_000).toISOString().slice(0, 10), [0, 1440, 25][(combo + back) % 3]!, (combo + back) % 4 !== 0));
          const items = [reading, finished].map((entry) => ({ book: entry, coverDataUri: null }));
          const books = { ...options, heading: shelfHeading(lang, 2026), year: turn(2, 7) === 0 ? 2026 : undefined };
          const current = currentCard(reading, { ...options, week });
          if (/<text x="0" y="26\d"/.test(current)) stacked += 1;
          for (const [name, svg] of [
            ['current', current],
            ['poster', posterCard(reading, options)],
            ['list', listCard(items, books)],
            ['grid', shelfCard(items, { ...books, columns: [3, 5, 8, 10][turn(4, 6)]! })],
          ] as const) {
            assertInside(svg, `${name} ${what}`);
            assertWhole(svg, `${name} ${what}`);
          }
          const badge = badgeCard(reading, options);
          assertBadge(badge, `badge ${what}`);
          assertWhole(badge, `badge ${what}`);
          if (t !== d % times.length) return;
          // The year's cards, as they stand at that hour.
          const days = year((date) => (date <= key ? [[0, 1440, 25, 9][(combo + Number(date.slice(8))) % 4]!] : [0]));
          const stats = statsCard(
            { ...emptyStats, booksFinished: [0, 1, 9999][turn(3)]!, booksStarted: 9999, booksReading: 99, daysRead: 365, daysInPeriod: 365, minutesRead: 9_999_999, minutesPerDayRead: 1440, averageDaysToFinish: 1234.5, currentStreak: 365, longestStreak: 365 },
            { ...options, days },
          );
          const clock = timeCard(timeReport({ period: { year: turn(4, 1, 1) === 0 ? null : 2026, from: '2026-01-01', to: key, days: 365, measuredDays: 365 }, minutes: 9_999_999, sessions: 999_999 }), options);
          for (const [name, svg] of [['stats', stats], ['time', clock], ['heatmap', heatmapCard(days, 2026, options)]] as const) {
            assertInside(svg, `${name} ${what}`);
            assertWhole(svg, `${name} ${what}`);
          }
        });
      }
    });
  }
  assert.ok(stacked > 100, `start and pace were stacked ${stacked} times`);
  assert.equal(met.size, 2 * 3 * 2 * 4 * 4, 'every language meets every theme, frame, zone and hour');
});

// Start and pace one under the other add a line of 20; the last read on two
// lines of the poster adds one of 19. The card grows by as much, with the
// reader around it or without.
test('the card grows by the line that start and pace or the last read take', () => {
  const height = (svg: string) => {
    const [, h, box] = svg.match(/<svg [^>]*height="([\d.]+)" viewBox="[-\d.]+ [-\d.]+ [\d.]+ ([\d.]+)"/)!;
    assert.equal(h, box, 'the view grows with the card');
    return Number(h);
  };
  for (const lang of ['en', 'es'] as const) {
    for (const frameless of [false, true]) {
      const options = { ...look, lang, frameless, coverDataUri: null };
      const base = book('Solaris', ['Stanisław Lem'], { startedAt: '2026-12-02T10:00:00Z', lastReadAt: '2026-12-12T21:14:00Z', minutesLeft: 75, percentPerHour: 15 });
      const fast = { ...base, percentPerHour: 1e15 };
      const week = [6, 7, 8, 9, 10, 11, 12].map((date) => day(`2026-12-${String(date).padStart(2, '0')}`, 20));
      for (const withWeek of [undefined, week]) {
        const one = currentCard(base, { ...options, week: withWeek });
        const two = currentCard(fast, { ...options, week: withWeek });
        assert.ok(!/<text x="0" y="260"/.test(one) && /<text x="0" y="260"/.test(two), `${lang}: start and pace stack only when they must`);
        assert.equal(height(two) - height(one), 20, `${lang}${frameless ? ', frame=0' : ''}${withWeek ? ', week' : ''}`);
      }
      const notes = (svg: string) => runs(svg).filter((run) => run.x === 0 && run.size === 12 && run.weight === 'regular').length;
      const sameYear = posterCard(base, options);
      const lastYear = posterCard(base, { ...options, now: new Date('2027-01-03T10:00:00Z') });
      assert.deepEqual([notes(sameYear), notes(lastYear)], [1, 2], `${lang}: the last read takes a second line when it must`);
      assert.equal(height(lastYear) - height(sameYear), 19, `${lang}${frameless ? ', frame=0' : ''}`);
    }
  }
});

// A clip's box, and what a text was priced to take, in the card's own space.
type Box = { left: number; right: number; top: number; bottom: number };
const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
function clipBoxes(svg: string): Map<string, Box> {
  const boxes = new Map<string, Box>();
  for (const [, id, x, y, width, height] of svg.matchAll(/<clipPath id="([^"]+)"><rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"\/><\/clipPath>/g)) {
    boxes.set(id!, { left: Number(x), right: Number(x) + Number(width), top: Number(y), bottom: Number(y) + Number(height) });
  }
  return boxes;
}
const inkOf = (run: Run): Box => {
  const w = extent(run);
  const [left] = spanOf(run, w);
  // The line's whole box: up to the ascent of the tallest face of the stack.
  return { left, right: left + w, top: run.y - 0.96 * run.size, bottom: run.y + 0.25 * run.size };
};

// Titles and names are cut by estimate, and clipped to their room in case an
// estimate ever falls short: every one of them, in every card, carries a clip
// of its own that holds all it was priced to take and touches no figure,
// date or percentage. Drawn covers clip theirs to the board.
test('every title and name is clipped to its room, clear of every figure, date and percentage', () => {
  const ours = /[жЖѫѪ]|^…$/u;
  const titles = ['Жж', 'Жжж жжж '.repeat(30), ('Ж' + '\u{1F4DA}\u{20DE}').repeat(30), 'Жж\u{1F3FD}\u{FE2F}'.repeat(25)];
  for (const lang of ['en', 'es'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const frameless of [false, true]) {
        const options = { ...look, lang, theme, frameless, coverDataUri: null };
        for (const title of titles) {
          const authors = ['Ѫѫ ѫѫѫ'.repeat(title.length > 10 ? 12 : 1), 'Ѫѫ'];
          const week = [6, 7, 8, 9, 10, 11, 12].map((date) => day(`2026-12-${String(date).padStart(2, '0')}`, date * 7));
          const reading = book(title, authors, { percent: 37, percentEstimated: theme === 'dark', startedAt: '2026-12-02T10:00:00Z', lastReadAt: '2026-12-12T21:14:00Z', minutesLeft: 252, percentPerHour: 15 });
          const finished = book(title, authors, { status: 'finished', percent: 100, finishedAt: '2025-12-23T20:00:00Z' });
          const items = [reading, finished].map((entry) => ({ book: entry, coverDataUri: null }));
          const cards: [string, string][] = [
            ['current', currentCard(reading, { ...options, week })],
            ['current, no week', currentCard({ ...reading, minutesLeft: null, startedAt: null }, options)],
            ['poster', posterCard(reading, options)],
            ['badge', badgeCard(reading, options)],
            ['list', listCard(items, { ...options, heading: shelfHeading(lang, 2026), year: 2026 })],
            ...[3, 6, 10].map((columns) => [`grid ${columns}`, shelfCard(items, { ...options, columns })] as [string, string]),
          ];
          for (const [name, svg] of cards) {
            const what = `${name}, ${lang}, ${theme}${frameless ? ', frame=0' : ''}, ${title.slice(0, 12)}`;
            const ids = [...svg.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]);
            assert.equal(new Set(ids).size, ids.length, `${what}: clip ids are unique`);
            const boxes = clipBoxes(svg);
            const all = runs(svg);
            const figures = all.filter((run) => /[\d%✓]/u.test(run.value) && !run.clip).map(inkOf);
            for (const run of all.filter((run) => ours.test(run.value))) {
              assert.ok(run.clip && boxes.has(run.clip), `${what}: "${run.value}" is clipped`);
              const box = boxes.get(run.clip)!;
              const ink = inkOf(run);
              assert.ok(box.left <= ink.left && ink.right <= box.right + 0.01, `${what}: "${run.value}" fits its clip, ${ink.left}–${ink.right} in ${box.left}–${box.right}`);
              assert.ok(box.top <= run.y - run.size && run.y + 0.3 * run.size <= box.bottom, `${what}: accents and descenders of "${run.value}" are kept`);
              for (const figure of figures) assert.ok(!overlaps(box, figure), `${what}: the clip of "${run.value}" touches a figure at ${JSON.stringify(figure)}`);
            }
            // Drawn covers: their texts are clipped to the board, which is there to clip to.
            const onBoard = [...svg.matchAll(/<text [^>]*style="[^"]*"[^>]*>/g)].map((match) => match[0]);
            for (const tag of onBoard) assert.ok(tag.includes('clip-path="url(#board)"'), `${what}: ${tag}`);
            if (onBoard.length) assert.ok(svg.includes('<clipPath id="board"><rect width="64" height="96"/></clipPath>'), `${what}: the board`);
          }
        }
      }
    }
  }
  const cover = placeholderCover('Жж'.repeat(40), 'Ѫѫ'.repeat(40));
  assert.ok(cover.includes('<clipPath id="board">') && cover.match(/clip-path="url\(#board\)"/g)!.length === 2);
});

// Ordinary book titles, a few per language, as Chrome on macOS drew them at
// 16 px: in ems, with the cards' stack regular and bold, then the widest of the
// stack, Arial and Helvetica Neue regular and bold. Marked titles were also
// measured decomposed (NFD), and the widest of both forms is kept.
const TITLES: [string, string, number[], boolean?][] = [
  ['Arabic', 'الأجنحة المتكسرة', [5.4561, 5.5967, 5.7569, 6.7198]],
  ['Arabic', 'ألف ليلة وليلة', [4.2569, 4.5264, 4.3536, 5.459]],
  ['Arabic', 'موسم الهجرة إلى الشمال', [7.7149, 8.0352, 8.627, 10.1016]],
  ['Arabic', 'الحب في زمن الكوليرا', [7.1426, 7.1465, 7.4278, 8.6407]],
  ['Arabic', 'مئة عام من العزلة', [5.7393, 5.9209, 5.8887, 6.8838]],
  ['Arabic', 'لا تقولي إنك خائفة', [5.8057, 5.9766, 6.2745, 7.4854]],
  ['Arabic, vowelled', 'الْأَجْنِحَةُ الْمُتَكَسِّرَةُ', [5.4561, 5.5967, 5.7569, 6.7198], true],
  ['Arabic, vowelled', 'أَلْفُ لَيْلَةٍ وَلَيْلَةٌ', [4.2569, 4.5264, 4.3536, 5.459], true],
  ['Arabic, vowelled', 'كَلِيلَةُ وَدِمْنَةُ', [3.4883, 3.6895, 3.5918, 4.4825]],
  ['Arabic, vowelled', 'مَوْسِمُ الْهِجْرَةِ إِلَى الشَّمَالِ', [7.7149, 8.0352, 8.627, 10.1016], true],
  ['Hebrew', 'מאה שנים של בדידות', [8.3438, 8.75, 9.1768, 9.5977]],
  ['Hebrew', 'סיפור על אהבה וחושך', [8.5538, 8.9258, 9.5801, 10.0665]],
  ['Hebrew', 'הנסיך הקטן', [4.5508, 4.7725, 5.2471, 5.5108]],
  ['Hebrew', 'אבא של אבא', [5.0489, 5.2481, 5.5118, 5.6602]],
  ['Hebrew, pointed', 'הַנָּסִיךְ הַקָּטָן', [4.5508, 4.7725, 5.2471, 5.5108]],
  ['Hebrew, pointed', 'סִפּוּר עַל אַהֲבָה וָחֹשֶׁךְ', [8.1006, 8.4297, 8.9424, 9.3321]],
  ['Hebrew, pointed', 'מֵאָה שָׁנִים שֶׁל בְּדִידוּת', [8.3838, 8.7999, 9.1768, 9.5977]],
  ['Persian', 'بوف کور', [3.0577, 3.003, 3.0577, 3.543]],
  ['Persian', 'شازده کوچولو', [4.5743, 4.711, 4.8096, 5.8692]],
  ['Persian', 'سووشون', [2.8838, 3.1114, 3.1016, 3.7745]],
  ['Persian', 'کلیدر', [1.6719, 1.6417, 1.7891, 2.0782]],
  ['Persian', 'همسایه\u{200C}ها', [2.9034, 3.1163, 3.4209, 4.0635]],
  ['Urdu', 'اداس نسلیں', [3.6026, 3.8809, 4.2803, 4.8965]],
  ['Urdu', 'آگ کا دریا', [3.4981, 3.4268, 3.6934, 3.9434]],
  ['Urdu', 'راجہ گدھ', [3.0733, 3.0108, 3.3184, 3.7364]],
  ['Urdu', 'علی پور کا ایلی', [5.1905, 5.1905, 5.5108, 6.5206]],
  ['Hindi', 'गोदान', [2.1397, 2.2911, 2.1397, 2.2911]],
  ['Hindi', 'मधुशाला', [3.1885, 3.3545, 3.1885, 3.3545]],
  ['Hindi', 'राग दरबारी', [3.9502, 4.2208, 3.9502, 4.2208]],
  ['Hindi', 'गुनाहों का देवता', [5.6221, 5.9258, 5.6221, 5.9268]],
  ['Hindi', 'मैला आँचल', [4.1973, 4.3877, 4.1973, 4.3877]],
  ['Bengali', 'গীতাঞ্জলি', [3.6338, 3.9385, 3.6338, 3.9385]],
  ['Bengali', 'পথের পাঁচালী', [5.1641, 5.4874, 5.1641, 5.4874]],
  ['Bengali', 'দেবদাস', [2.8467, 3.044, 2.8467, 3.044]],
  ['Bengali', 'শ্রীকান্ত', [2.5147, 2.6426, 2.5147, 2.6426]],
  ['Tamil', 'பொன்னியின் செல்வன்', [9.751, 9.9307, 9.751, 9.9317]],
  ['Tamil', 'திருக்குறள்', [4.7706, 4.8819, 4.7706, 4.8819]],
  ['Tamil', 'சிலப்பதிகாரம்', [6.0987, 6.3057, 6.0987, 6.3057]],
  ['Tamil', 'கள்ளிக்காட்டு இதிகாசம்', [10.3467, 10.5293, 10.3467, 10.5303]],
  ['Thai', 'สี่แผ่นดิน', [3.6417, 3.6417, 3.6417, 3.6417]],
  ['Thai', 'ข้างหลังภาพ', [5.0889, 5.0889, 5.0889, 5.0889]],
  ['Thai', 'เจ้าชายน้อย', [4.8624, 4.8624, 4.8624, 4.8624]],
  ['Thai', 'แฮร์รี่ พอตเตอร์กับศิลาอาถรรพ์', [12.5479, 12.5479, 12.5479, 12.5479]],
  ['Vietnamese', 'Truyện Kiều', [5.3545, 5.7237, 5.3545, 5.7237], true],
  ['Vietnamese', 'Dế Mèn phiêu lưu ký', [9.2295, 9.7813, 9.2959, 9.8663], true],
  ['Vietnamese', 'Nỗi buồn chiến tranh', [9.2286, 10, 9.3194, 10], true],
  ['Vietnamese', 'Số đỏ', [2.6133, 2.7774, 2.6368, 2.7774], true],
  ['Vietnamese', 'Tắt đèn', [3.3917, 3.5557, 3.4141, 3.586], true],
  ['Korean', '죽고 싶지만 떡볶이는 먹고 싶어', [12.3565, 12.3565, 12.3575, 12.3575], true],
  ['Korean', '채식주의자', [4.3252, 4.3252, 4.3252, 4.3252], true],
  ['Korean', '소년이 온다', [4.6036, 4.6036, 4.6036, 4.6036], true],
  ['Korean', '82년생 김지영', [5.7159, 5.7159, 5.7159, 5.7159], true],
  ['Korean', '아몬드', [2.5958, 2.5958, 2.5958, 2.5958], true],
  ['Japanese', 'ノルウェイの森', [7, 7, 7, 7]],
  ['Japanese', '吾輩は猫である', [7, 7, 7, 7], true],
  ['Japanese', 'ぐりとぐら', [5, 5, 5, 5], true],
  ['Japanese', 'がっこうぐらし！', [8, 8, 8, 8], true],
  ['Japanese', 'ばばばあちゃんのおはなし', [12, 12, 12, 12], true],
  ['Japanese', 'デミアン', [4, 4, 4, 4], true],
  ['Chinese', '三体', [2, 2, 2, 2]],
  ['Chinese', '活着', [2, 2, 2, 2]],
  ['Chinese', '红楼梦', [3, 3, 3, 3]],
  ['Chinese', '百年孤独', [4, 4, 4, 4]],
  ['Chinese', '紅樓夢', [3, 3, 3, 3]],
  ['Greek', 'Ὀδύσσεια', [4.4112, 4.751, 4.4766, 4.7696], true],
  ['Greek', 'Ἰλιάς', [2.1583, 2.3448, 2.3116, 2.5079], true],
  ['Greek', 'Πολιτεία', [3.6231, 3.9805, 3.8057, 4.0938], true],
  ['Greek', 'Ἀντιγόνη', [3.8965, 4.337, 3.9727, 4.337], true],
  ['Greek', 'Ὁ Καπετὰν Μιχάλης', [8.8936, 9.5059, 9.1524, 9.7442], true],
  ['Greek', 'Βίος καὶ πολιτεία τοῦ Ἀλέξη Ζορμπᾶ', [15.8614, 17.1631, 16.375, 17.336], true],
  ['Russian', 'Преступление и наказание', [12.5577, 13.2715, 12.6436, 13.3897]],
  ['Russian', 'Мастер и Маргарита', [9.5469, 10.0411, 9.7813, 10.3047]],
  ['Russian', 'Война и мир', [5.8067, 6.2442, 5.8917, 6.2442]],
  ['Russian', 'Ёжик в тумане', [6.7295, 7.1641, 6.8672, 7.2715]],
  ['Latin', 'Nesnesitelná lehkost bytí', [11.1172, 12.004, 11.1504, 12.004], true],
  ['Latin', 'Pan Tadeusz', [5.7637, 6.0391, 5.7637, 6.0391]],
  ['Latin', 'Benim Adım Kırmızı', [8.836, 9.4092, 8.836, 9.4092]],
  ['Latin', 'Sjálfstætt fólk', [6.002, 6.6124, 6.1299, 6.6465], true],
  ['Latin', 'Sorstalanság', [5.837, 6.2803, 5.837, 6.2803], true],
  ['Latin', 'Žalgirio mūšis', [6.168, 6.7793, 6.2042, 6.7793], true],
  ['Latin', 'Ìtàn Ògbójú Ọdẹ', [7.3389, 7.7774, 7.4297, 7.7979], true],
  ['Latin', 'Ţiganiada', [4.3926, 4.668, 4.3926, 4.668], true],
  ['Latin', 'Dziady część III', [7.002, 7.337, 7.002, 7.4415], true],
];
// How far above what the stack drew an estimate may be. Arabic, Persian and
// Urdu are priced for the Arabic face macOS uses without Arial, up to 30 %
// wider than Arial's; Hebrew likewise; Korean at a full em, as CJK faces on
// other platforms set it; Bengali conjuncts are priced as the widest way each
// consonant is set after a virama.
const MARGIN: Record<string, number> = {
  Arabic: 1.32, 'Arabic, vowelled': 1.32, Persian: 1.33, Urdu: 1.31, Hebrew: 1.18, 'Hebrew, pointed': 1.18, Hindi: 1.09, Bengali: 1.44, Tamil: 1.08, Thai: 1.03,
  Vietnamese: 1.12, Korean: 1.17, Japanese: 1.01, Chinese: 1.01, Greek: 1.27, Russian: 1.11, Latin: 1.13,
};

test('ordinary titles in every script are priced within a modest margin of what Chrome draws, and never below', () => {
  for (const [language, title, [regular, bold, widestRegular, widestBold], decomposed] of TITLES) {
    for (const form of decomposed ? [title, title.normalize('NFD')] : [title]) {
      for (const [weight, drawn, widest] of [['regular', regular, widestRegular], ['bold', bold, widestBold]] as const) {
        const priced = textWidth(form, 16, weight) / 16;
        assert.ok(priced >= widest!, `${language} ${title} ${weight}: ${priced.toFixed(3)} em under the widest face's ${widest}`);
        assert.ok(priced <= drawn! * MARGIN[language]!, `${language} ${title} ${weight}: ${priced.toFixed(3)} em, ×${(priced / drawn!).toFixed(2)} of ${drawn}`);
      }
    }
  }
});

test('a title is set the same whichever way its letters are composed', () => {
  // Where everything is drawn, and how big: all but the words themselves.
  const geometry = (svg: string) => JSON.stringify([svg.match(/<svg [^>]*>/)![0].replace(/ aria-label="[^"]*"/, ''), runs(svg).map(({ x, y, size, anchor, rtl }) => [x, y, size, anchor, rtl])]);
  for (const [language, title] of TITLES.filter(([, , , decomposed]) => decomposed)) {
    const nfd = title.normalize('NFD');
    for (const weight of ['regular', 'bold'] as const) assert.equal(textWidth(nfd, 16, weight), textWidth(title, 16, weight), `${language} ${title}`);
    const reading = (value: string) => book(value, [value], { percent: 37, lastReadAt: '2026-12-12T21:14:00Z', minutesLeft: 75 });
    const options = { ...look, coverDataUri: null };
    for (const draw of [(t: string) => currentCard(reading(t), options), (t: string) => posterCard(reading(t), options), (t: string) => badgeCard(reading(t), look), (t: string) => listCard([{ book: reading(t), coverDataUri: null }], look)]) {
      assert.equal(geometry(draw(nfd)), geometry(draw(title)), `${language} ${title}`);
    }
  }
  // The two of the report: a Korean title written in jamo keeps every word,
  // and a vowelled Arabic one both of its words on one line of the poster.
  const korean = '죽고 싶지만 떡볶이는 먹고 싶어'.normalize('NFD');
  for (const svg of [badgeCard(book(korean, [], { percent: 37 }), look), currentCard(book(korean, [], { percent: 37 }), { ...look, coverDataUri: null }), posterCard(book(korean, [], { percent: 37 }), { ...look, coverDataUri: null })]) {
    const title = runs(svg).filter((run) => run.clip && run.weight === 'bold').map((run) => run.value).join(' ');
    assert.equal(title.normalize('NFC'), '죽고 싶지만 떡볶이는 먹고 싶어');
  }
  const arabic = runs(posterCard(book('الْأَجْنِحَةُ الْمُتَكَسِّرَةُ', []), { ...look, coverDataUri: null })).filter((run) => run.clip && run.size === 17);
  assert.deepEqual(arabic.map((run) => run.value), ['الْأَجْنِحَةُ الْمُتَكَسِّرَةُ']);
});

test('no ordinary title is cut where Chrome draws it inside its room', () => {
  const cut = (svg: string, size?: number) => runs(svg).some((run) => run.clip && (size === undefined || run.size === size || run.weight === 'bold') && run.value.endsWith('…'));
  for (const [language, title, [, bold], decomposed] of TITLES) {
    for (const form of decomposed ? [title, title.normalize('NFD')] : [title]) {
      const reading = book(form, ['Someone'], { percent: 37 });
      const drawn = (size: number) => bold! * size;
      const what = `${language} ${title}`;
      if (drawn(22) <= 374 - 116) assert.ok(!cut(currentCard(reading, { ...look, coverDataUri: null })), `current: ${what}`);
      if (drawn(17) <= 260 - 86) assert.ok(!cut(posterCard(reading, { ...look, coverDataUri: null })), `poster: ${what}`);
      if (drawn(16) <= 374 - 43 - 65 - 14) assert.ok(!cut(listCard([{ book: reading, coverDataUri: null }], look)), `list: ${what}`);
      const badge = badgeCard(reading, look);
      const block = Number(badge.match(/<rect class="ink" x="1" y="1" width="([\d.]+)"/)![1]);
      if (drawn(14) <= 375 - (block + 11) - 16 - 3 * 0.61 * 16 - 16) assert.ok(!cut(badge), `badge: ${what}`);
    }
  }
});

// A title takes one direction, from its first letter, for every line it is
// wrapped on: an Arabic title whose second line starts with a Latin word, or
// holds only figures, still reads from the right; a Latin title whose second
// line starts with an Arabic or Hebrew word still reads from the left. The
// author's name takes its own.
test('every line of a wrapped title keeps the direction of the whole title', () => {
  const lines = (svg: string, size: number) => runs(svg).filter((run) => run.clip && run.size === size && run.weight === 'bold');
  const options = { ...look, coverDataUri: null };
  // A title of words and then a tail, with as many words as start the second
  // line with the tail, or (when it must be alone) put the tail alone on it.
  const breaking = (words: string[], tail: string, size: number, room: number, alone = false) => {
    for (let count = 1; count <= words.length; count += 1) {
      const title = `${words.slice(0, count).join(' ')} ${tail}`;
      const wrapped = wrap(title, size, room, 2, 'bold');
      if (wrapped.length === 2 && (alone ? wrapped[1] === tail : wrapped[1]!.startsWith(tail.split(' ')[0]!))) return title;
    }
    throw new Error(`no title starts its second line with ${tail}`);
  };
  const ROOM = { current: [21, 374 - 116], poster: [17, 260 - 86], list: [16, 374 - 43 - 65 - 14] } as const;
  const arabicWords = 'المدخل إلى البرمجة الحديثة للمبتدئين والمحترفين وطلاب الجامعات في كل مكان من العالم العربي'.split(' ');
  const latinWords = 'An Introduction to Modern Programming for Beginners and Professionals Everywhere in the World'.split(' ');
  const cases: [string, boolean, string, string][] = [
    ['المدخل إلى البرمجة Python 3 للمبتدئين والمحترفين وطلاب الجامعات', true, 'current', 'Python'],
    ['المدخل إلى البرمجة Python 3 للمبتدئين والمحترفين وطلاب الجامعات', true, 'poster', 'Python'],
    ['دليل تعلّم اللغة الإنجليزية English Grammar للمبتدئين في عشرة أيام', true, 'list', 'Grammar'],
    [breaking(latinWords, 'والاستشراقية الحديثة and Other Classical Texts', ...ROOM.current), false, 'current', 'والاستشراقية'],
    [breaking(latinWords, 'עברית בשבילכם and Its Grammar', ...ROOM.poster), false, 'poster', 'עברית'],
    [breaking(latinWords, 'العربية الفصحى for Adult Learners', ...ROOM.list), false, 'list', 'العربية'],
    [breaking(arabicWords, '2024', ...ROOM.poster, true), true, 'poster', '2024'],
    [breaking(latinWords, '1984', ...ROOM.poster, true), false, 'poster', '1984'],
    [breaking(arabicWords, '1234567890', ...ROOM.list, true), true, 'list', '1234567890'],
    [breaking(arabicWords, '2026', ...ROOM.current, true), true, 'current', '2026'],
  ];
  for (const [title, rtl, card, second] of cases) {
    for (const [authorName, authorRtl] of [['George Orwell', false], ['نجيب محفوظ', true]] as const) {
      const reading = book(title, [authorName], { percent: 37 });
      const svg = card === 'current' ? currentCard(reading, options) : card === 'poster' ? posterCard(reading, options) : listCard([{ book: reading, coverDataUri: null }], look);
      const size = card === 'current' ? 21 : card === 'poster' ? 17 : 16;
      const titleLines = lines(svg, size);
      assert.equal(titleLines.length, 2, `${card}: ${title} is wrapped`);
      assert.ok(titleLines[1]!.value.startsWith(second), `${card}: the second line starts with ${second}: ${titleLines[1]!.value}`);
      for (const line of titleLines) {
        assert.equal(line.rtl, rtl, `${card}: "${line.value}" reads ${rtl ? 'from the right' : 'from the left'}`);
        assert.equal(line.x, titleLines[0]!.x, `${card}: "${line.value}" starts where the first line does`);
      }
      const author = runs(svg).find((run) => run.clip && run.value === authorName)!;
      assert.equal(author.rtl, authorRtl, `${card}: the author ${authorName} has a direction of its own`);
    }
  }
  // Drawn covers wrap the title on up to four lines, all one way.
  const cover = shelfCard([{ book: book('المدخل إلى البرمجة Python 3 للمبتدئين والمحترفين وطلاب الجامعات', ['George Orwell']), coverDataUri: null }], { ...look, columns: 3 });
  assert.match(cover, /<text font-size="6.6" direction="rtl" clip-path="url\(#board\)"[^>]*>(<tspan x="59" [^>]*>[^<]*<\/tspan>){2,}<\/text>/);
  assert.ok(!/<text x="59" y="91"/.test(cover), 'the Latin author stays on the left');
  const latin = shelfCard([{ book: book('A Practical Introduction to Arabic العربية الفصحى for Adult Learners', ['نجيب محفوظ']), coverDataUri: null }], { ...look, columns: 3 });
  assert.match(latin, /<text font-size="6.6" clip-path="url\(#board\)"[^>]*>(<tspan x="5" [^>]*>[^<]*<\/tspan>){2,}<\/text>/);
  assert.match(latin, /<text x="59" y="91" [^>]*direction="rtl"/);
});
