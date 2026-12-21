import type { Day, PublicBook, Stats } from './stats.ts';
import type { TimeReport } from './time.ts';
import { AFTER_VIRAMA, BLOCKS, EXACT, JOINED, LAM_ALEF, MARK_APART, MARKS, SCRIPT_WIDTHS, type Weight } from './widths.ts';

export type { Weight };

export type Theme = 'auto' | 'light' | 'dark';
export type Lang = 'en' | 'es';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const TEXT = {
  en: {
    reading: 'Reading',
    readingNow: 'Reading now',
    nothing: 'Not reading anything right now',
    lastRead: 'Last read',
    started: 'Started',
    pace: 'Pace',
    paceUnit: '%/h',
    // Ways to say how long is left, from the shortest second line.
    left: (time: string): [string, string][] => [
      ['About', `${time} left`],
      ['Time left, about', time],
      ['Left', `~${time}`],
    ],
    soFar: 'Read so far',
    estimated: 'estimated',
    week: 'Last 7 days',
    weekRead: (time: string) => `${time} read`,
    weekDays: (days: number) => `${plural(days, 'day', 'days')} with reading`,
    weekNone: 'No reading',
    untimed: 'untimed',
    letters: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    by: 'by',
    badgeIdle: 'Not reading now',
    shelf: 'Books',
    finishedIn: (year: number) => `Finished in ${year}`,
    emptyShelf: 'No books yet',
    books: (count: number) => plural(count, 'book', 'books'),
    sections: { reading: 'In progress', finished: 'Finished', unread: 'Not started' },
    finishedOn: (date: string) => `finished ${date}`,
    noCover: 'no cover',
    year: 'My year',
    booksRead: (count: number) => (count === 1 ? 'book read' : 'books read'),
    daysRead: (count: number) => (count === 1 ? 'day read' : 'days read'),
    ofReading: 'of reading',
    streak: 'Current streak',
    // The current streak may have begun the year before; the best is the year's.
    record: "Year's best",
    days: (count: number) => plural(count, 'day', 'days'),
    perBook: 'Average per book',
    perMonth: 'Days per month',
    most: (month: string, count: number) => `Most in ${month} · ${count}`,
    noReading: 'No reading yet',
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    activity: 'Activity',
    activityMeta: (count: number, year: number) => `${plural(count, 'day', 'days')} · ${year}`,
    legend: ['0', '1–19', '20–39', '40+ min', 'untimed', 'future'],
    heat: (count: number, year: number) => `Activity in ${year}: ${plural(count, 'day', 'days')} with reading.`,
    heatMinutes: 'Minutes by date',
    heatUntimed: 'Read, time not measured',
    heatFuture: (date: string) => `From ${date} on, the days are still to come.`,
  },
  es: {
    reading: 'Leyendo',
    readingNow: 'Leyendo ahora',
    nothing: 'Ahora mismo no estoy leyendo nada',
    lastRead: 'Última lectura',
    started: 'Inicio',
    pace: 'Ritmo',
    paceUnit: ' %/h',
    left: (time: string, minutes: number): [string, string][] => [
      [minutes < 60 ? 'Quedan unos' : minutes < 120 ? 'Queda alrededor de' : 'Quedan unas', time],
      [minutes >= 60 && minutes < 120 ? 'Queda' : 'Quedan', `~${time}`],
    ],
    soFar: 'Leído hasta ahora',
    estimated: 'estimado',
    week: 'Últimos 7 días',
    weekRead: (time: string) => `${time} de lectura`,
    weekDays: (days: number) => `${plural(days, 'día', 'días')} con lectura`,
    weekNone: 'Sin lectura',
    untimed: 'sin medir',
    letters: ['L', 'M', 'X', 'J', 'V', 'S', 'D'],
    weekdays: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
    by: 'de',
    badgeIdle: 'Sin lectura ahora',
    shelf: 'Lecturas',
    finishedIn: (year: number) => `Terminados en ${year}`,
    emptyShelf: 'Todavía no hay libros',
    books: (count: number) => plural(count, 'libro', 'libros'),
    sections: { reading: 'En curso', finished: 'Terminados', unread: 'Sin empezar' },
    finishedOn: (date: string) => `terminado el ${date}`,
    noCover: 'sin portada',
    year: 'Mi año',
    booksRead: (count: number) => (count === 1 ? 'libro leído' : 'libros leídos'),
    daysRead: (count: number) => (count === 1 ? 'día leído' : 'días leídos'),
    ofReading: 'de lectura',
    streak: 'Racha actual',
    record: 'Mejor del año',
    days: (count: number) => plural(count, 'día', 'días'),
    perBook: 'Media por libro',
    perMonth: 'Días por mes',
    most: (month: string, count: number) => `Máximo en ${month} · ${count}`,
    noReading: 'Sin lectura todavía',
    months: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
    monthNames: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    activity: 'Actividad',
    activityMeta: (count: number, year: number) => `${plural(count, 'día', 'días')} · ${year}`,
    legend: ['0', '1–19', '20–39', '40+ min', 'sin medir', 'futuro'],
    heat: (count: number, year: number) => `Actividad de ${year}: ${plural(count, 'día', 'días')} con lectura.`,
    heatMinutes: 'Minutos por fecha',
    heatUntimed: 'Con lectura sin medir',
    heatFuture: (date: string) => `Desde el ${date}, los días están por llegar.`,
  },
} as const;

// The screen of an e-ink reader: grey paper and black type by day, a dark
// screen and pale type by night. The device around it is the same in both.
// The accent only lights the small physical marks: the power light and, when
// chosen, the cursors on the progress scales.
// `quiet` marks days without reading and days to come: at least 3:1 against
// the screen, so they read as marks, and well under the ink of a read day.
const LIGHT = { bg: '#e3e5dc', ink: '#141615', muted: '#393d38', rule: '#8e948c', track: '#bfc3bb', quiet: '#71756f', accent: '#0e7770', dim: '0' };
const DARK = { bg: '#232726', ink: '#f1f0df', muted: '#cbccbf', rule: '#81847c', track: '#434744', quiet: '#797d77', accent: '#ebae60', dim: '.13' };

// Cards are images and cannot load fonts, so they use faces systems have.
// src/widths.ts holds the widths of the sans stack, measured.
const SANS = `Arial,"Helvetica Neue",Helvetica,"Liberation Sans",Arimo,sans-serif`;
// Figures, dates and day letters: every face in this stack draws Latin at 0.6 em or less.
const MONO = `Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace`;
const MONO_WIDTH = 0.61;

// Characters XML cannot hold at all: C0 controls other than tab and line
// breaks, U+FFFE, U+FFFF and halves of surrogate pairs on their own.
const UNSAFE = /[\x00-\x08\x0B\x0C\x0E-\x1F\u{FFFE}\u{FFFF}\u{D800}-\u{DFFF}]/gu;

export function escapeXml(value: string): string {
  return value
    .replace(UNSAFE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Characters a full em wide in every face: CJK ideographs, kana, hangul and
// fullwidth forms.
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}\u2e80-\u303f\u3040-\u33ff\ufe30-\ufe4f\uff01-\uff60\uffe0-\uffe6]/u;
// Marks, joiners and other format characters take no width of their own,
// unless measured otherwise.
const ZERO = /[\p{Mn}\p{Me}\p{Cf}]/u;
// Combining marks, spacing vowel signs included, and those that enclose.
const COMBINING = /[\p{Mn}\p{Mc}\p{Me}]/u;
const ENCLOSING = /\p{Me}/u;
const VARIATION = /[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/u;
// Code points an emoji font may draw as a picture of their own: pictographs,
// skin tones, the letters of flags and the keycap; and in a sequence asking
// for emoji (with U+FE0F, a joiner, a keycap or a skin tone) every character
// that has an emoji form, digits and # included. Whatever a font can join
// into one picture, each is priced as a picture, since a font that cannot
// join them draws them side by side (two books, a thumb and a swatch, a family
// it has no picture for, a flag it lacks). Variation selectors, joiners and
// the tags of subdivision flags draw nothing and cost nothing.
const PICTURE = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\p{Regional_Indicator}\u{20E3}]/u;
const EMOJI_FORM = /\p{Emoji}/u;
const ASKS_EMOJI = /[\u{FE0F}\u{200D}\u{20E3}\p{Emoji_Modifier}]/u;
// A picture is 1 em wide in Apple Color Emoji from 26 px up and 1.25 em in
// Noto Color Emoji; Apple's bitmaps make it up to 1.25 em and a pixel more at
// small sizes (6 px at 4.4 px). Measured in Chromium on macOS.
const pictureWidth = (size: number) => Math.max(1.3 * size, 1.25 * size + 1);
// Scripts and symbols that were not measured: wider than nearly all that were.
const UNKNOWN_WIDTH = 1.5;
// Room kept between the estimate and the box, in ems, for ink that reaches
// past a glyph's advance (emoji, overhangs) and for faces not measured.
const SLACK = 0.25;

const byChar = (groups: Record<number, string>) =>
  new Map(Object.entries(groups).flatMap(([width, chars]) => [...chars].map((char) => [char, Number(width) / 100] as const)));
const exact = { regular: byChar(EXACT.regular), bold: byChar(EXACT.bold) };
const blocks = BLOCKS.map(([first, last, cap, wider]) => ({ first, last, cap: cap / 100, wider: byChar(wider) }));
const marks = new Map(MARKS.flatMap(([first, last, width]) => Array.from({ length: last - first + 1 }, (_, k) => [String.fromCodePoint(first + k), width / 100] as const)));
const inScript = (chunks: [number, number[]][]) =>
  new Map(chunks.flatMap(([first, widths]) => widths.flatMap((width, k) => (width < 0 ? [] : [[String.fromCodePoint(first + k), width / 100] as const]))));
const scriptWidths = { regular: inScript(SCRIPT_WIDTHS.regular), bold: inScript(SCRIPT_WIDTHS.bold) };
const byPoint = <T extends number[]>(table: Record<number, T>) => new Map(Object.entries(table).map(([point, widths]) => [String.fromCodePoint(Number(point)), widths.map((width) => width / 100)]));
const joinedForms = { regular: byPoint(JOINED.regular), bold: byPoint(JOINED.bold) };
const lamAlef = { regular: byPoint(LAM_ALEF.regular), bold: byPoint(LAM_ALEF.bold) };
const byChar100 = (table: Record<number, number>) => new Map(Object.entries(table).map(([point, width]) => [String.fromCodePoint(Number(point)), width / 100]));
const afterVirama = { regular: byChar100(AFTER_VIRAMA.regular), bold: byChar100(AFTER_VIRAMA.bold) };
// The viramas of the Brahmic scripts, which join the consonants around them.
const VIRAMAS = new Set([0x94d, 0x9cd, 0xa4d, 0xacd, 0xb4d, 0xbcd, 0xc4d, 0xccd, 0xd4d, 0xdca].map((point) => String.fromCodePoint(point)));

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
// What a reader sees as one character, so a cut never splits an accent or an emoji.
const graphemes = (value: string) => Array.from(segmenter.segment(value), (part) => part.segment);

// The script of a letter, among those whose marks can be told apart; and
// whether a mark belongs with a letter: written in its script, or a diacritic
// that any Latin, Greek or Cyrillic letter takes.
const SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Georgian', 'Hangul', 'Ethiopic', 'Khmer', 'Mongolian', 'Hiragana', 'Katakana', 'Han'].map(
  (name) => ({ name, own: new RegExp(`\\p{sc=${name}}`, 'u'), takes: new RegExp(`\\p{scx=${name}}`, 'u') }),
);
const DIACRITIC = /\p{scx=Inherited}/u;
const scripts = new Map<string, (typeof SCRIPTS)[number] | null>();
function scriptOf(char: string) {
  if (!scripts.has(char)) scripts.set(char, SCRIPTS.find(({ own }) => own.test(char)) ?? null);
  return scripts.get(char)!;
}
function belongs(mark: string, base: string): boolean {
  const script = scriptOf(base);
  return script !== null && (script.takes.test(mark) || (['Latin', 'Greek', 'Cyrillic'].includes(script.name) && DIACRITIC.test(mark)));
}

// What a mark adds. On a letter of its own script, what it was measured to
// add there, which for most marks is nothing. Otherwise it may be drawn beside
// the letter, on a dotted circle or as a missing glyph, and costs the most it
// was measured to add anywhere; an enclosing mark always does. With nothing to
// sit on, at the start of a text or in an emoji, it costs at least the most
// any mark took.
function markWidth(mark: string, base: string | null, weight: Weight): number {
  const loose = Math.max(exact[weight].get(mark) ?? 0, marks.get(mark) ?? 0, ZERO.test(mark) ? 0 : advance(mark, weight));
  if (base === null) return Math.max(loose, MARK_APART / 100);
  const known = scriptWidths[weight].get(mark);
  return known !== undefined && !ENCLOSING.test(mark) && belongs(mark, base) ? known : loose;
}

// Arabic letters take a form, and a width, by the letters they join: those
// below join only the letter before them, hamza and digits join none, a mark
// is passed over, and tatweel and the zero-width joiner join both sides. Lam
// and an alef after it make one ligature.
const ARABIC = /[\u{0600}-\u{06FF}\u{0750}-\u{077F}\u{0870}-\u{08FF}]/u;
const JOINS_BEFORE_ONLY = new Set(
  [[0x622, 0x625], [0x627, 0x627], [0x629, 0x629], [0x62f, 0x632], [0x648, 0x648], [0x671, 0x673], [0x675, 0x677], [0x688, 0x699], [0x6c0, 0x6c0], [0x6c3, 0x6cb], [0x6cd, 0x6cd], [0x6cf, 0x6cf], [0x6d2, 0x6d3], [0x6d5, 0x6d5], [0x6ee, 0x6ef], [0x759, 0x75b], [0x76b, 0x76c], [0x771, 0x771], [0x773, 0x774], [0x778, 0x779], [0x8aa, 0x8ac], [0x8ae, 0x8ae], [0x8b1, 0x8b2], [0x8b9, 0x8b9]].flatMap(
    ([first, last]) => Array.from({ length: last! - first! + 1 }, (_, k) => String.fromCodePoint(first! + k)),
  ),
);
const LAM = '\u{644}';
type Joining = 'both' | 'before' | 'none' | 'causing' | 'passed';
function joiningOf(char: string): Joining {
  if (char === '\u{640}' || char === '\u{200D}') return 'causing';
  if (char !== '\u{200C}' && ZERO.test(char)) return 'passed';
  if (!ARABIC.test(char) || !/\p{L}/u.test(char) || char === '\u{621}' || char === '\u{674}') return 'none';
  return JOINS_BEFORE_ONLY.has(char) ? 'before' : 'both';
}

// The width of each Arabic letter of a text by its form, by index.
function arabicWidths(chars: string[], weight: Weight): Map<number, number> {
  const kinds = chars.map(joiningOf);
  const widths = new Map<number, number>();
  const joinsForward = (kind: Joining | undefined) => kind === 'both' || kind === 'causing';
  const joinsBack = (kind: Joining | undefined) => kind === 'both' || kind === 'before' || kind === 'causing';
  for (let i = 0; i < chars.length; i += 1) {
    const kind = kinds[i];
    if (kind !== 'both' && kind !== 'before') continue;
    let previous = i - 1;
    while (previous >= 0 && kinds[previous] === 'passed') previous -= 1;
    let next = i + 1;
    while (next < chars.length && kinds[next] === 'passed') next += 1;
    const before = joinsForward(kinds[previous]);
    const ligature = chars[i] === LAM ? lamAlef[weight].get(chars[next] ?? '') : undefined;
    if (ligature) {
      widths.set(i, before ? ligature[1]! : ligature[0]!);
      widths.set(next, 0);
      i = next;
      continue;
    }
    const forms = joinedForms[weight].get(chars[i]!);
    if (!forms) continue;
    const after = kind === 'both' && joinsBack(kinds[next]);
    const [final, initial, medial] = forms;
    if (before || after) widths.set(i, before && after ? medial! : before ? final! : initial!);
  }
  return widths;
}

// A grapheme in its composed form, when that is a letter with marks of its own
// script, as a font composes it too; otherwise as written, since a mark that
// is drawn apart is drawn once for each code point.
function composed(part: string): string {
  const whole = part.normalize('NFC');
  if (whole === part) return part;
  const [base, ...rest] = [...whole];
  return !COMBINING.test(base!) && rest.every((char) => !COMBINING.test(char) || VARIATION.test(char) || (!ENCLOSING.test(char) && belongs(char, base!))) ? whole : part;
}

// The advance of one code point, in ems. A character measured one by one
// comes first, so the general rules after it only price characters the
// measurement found they cover (see src/widths.ts).
function advance(char: string, weight: Weight): number {
  const set = COMBINING.test(char) ? undefined : scriptWidths[weight].get(char);
  if (set !== undefined) return set;
  const known = exact[weight].get(char);
  if (known !== undefined) return known;
  if (ZERO.test(char)) return 0;
  if (WIDE.test(char)) return 1;
  // An accented letter not listed is as wide as its base and its marks.
  const decomposed = char.normalize('NFD');
  if (decomposed !== char) return [...decomposed].reduce((sum, part) => sum + advance(part, weight), 0);
  const point = char.codePointAt(0)!;
  const block = blocks.find(({ first, last }) => point >= first && point <= last);
  return block ? (block.wider.get(char) ?? block.cap) : UNKNOWN_WIDTH;
}

// Text is not measured in SVG, so its width is estimated, grapheme by
// grapheme, from widths measured in the faces of the stack (src/widths.ts),
// each grapheme in its composed form, so that text written either way is set
// alike. Letters cost what they were measured to take, Arabic ones in the form
// their neighbours give them; a mark on a letter of its own script costs what
// it adds there, and one that may be drawn apart (with no letter, in an emoji,
// enclosing, or on a letter of another script) the most it was measured to
// take. Every code point that can be drawn as a picture of its own counts as
// one. Titles and names are clipped to their room besides, so an estimate
// that falls short on a platform that was not measured is cut at the edge.
export function textWidth(value: string, size: number, weight: Weight = 'regular'): number {
  const parts = graphemes(value).map(composed);
  const arabic = ARABIC.test(value) ? arabicWidths(parts.flatMap((part) => [...part]), weight) : null;
  let ems = 0;
  let pictures = 0;
  let at = 0;
  let previous = '';
  for (const part of parts) {
    const chars = [...part];
    const asks = ASKS_EMOJI.test(part);
    const picture = (char: string) => PICTURE.test(char) || (asks && EMOJI_FORM.test(char));
    const base = COMBINING.test(chars[0]!) || chars.some(picture) ? null : chars[0]!;
    chars.forEach((char, k) => {
      if (picture(char)) pictures += 1;
      // A mark repeated is set apart, on a dotted circle.
      else if (COMBINING.test(char) && !VARIATION.test(char) && (k > 0 || base === null)) ems += markWidth(char, k === 0 || chars[k - 1] === char ? null : base, weight);
      // A consonant after a virama is set as part of a conjunct.
      else ems += arabic?.get(at + k) ?? (VIRAMAS.has(previous) ? afterVirama[weight].get(char) : undefined) ?? advance(char, weight);
      previous = char;
    });
    at += chars.length;
  }
  return ems * size + pictures * pictureWidth(size);
}

// How text is set: its size, weight, face and tracking.
type Font = { size: number; bold?: boolean; mono?: boolean; spacing?: number };

// Monospaced figures are 0.6 em in every face of the stack; anything else
// falls back to a proportional face and is priced as one.
const MONO_SAFE = /^[\u0020-\u007e\u00a0-\u024f\u00b7\u2013\u2014\u2026]$/u;

function measure(value: string, font: Font): number {
  const parts = graphemes(value);
  const weight: Weight = font.bold ? 'bold' : 'regular';
  const base = font.mono
    ? parts.reduce((sum, part) => sum + (MONO_SAFE.test(part) ? MONO_WIDTH * font.size : textWidth(part, font.size, weight)), 0)
    : textWidth(value, font.size, weight);
  return base + Math.max(0, font.spacing ?? 0) * parts.length;
}

// Whether text fits a width with the safety margin to spare.
const fitsIn = (value: string, font: Font, max: number) => measure(value, font) <= max - SLACK * font.size;
const fits = (value: string, size: number, max: number, weight: Weight) => fitsIn(value, { size, bold: weight === 'bold' }, max);

// Shortens text to fit a width, ending it with an ellipsis when cut.
function cut(value: string, font: Font, max: number): string {
  if (fitsIn(value, font, max)) return value;
  const chars = graphemes(value);
  while (chars.length && !fitsIn(`${chars.join('').trimEnd()}…`, font, max)) chars.pop();
  return chars.length || fitsIn('…', font, max) ? `${chars.join('').trimEnd()}…` : '';
}

// Text with a figure in it is never cut: past the sizes a card tries for it,
// it is set smaller until it fits.
function shrink<T extends Font>(value: string, font: T, max: number): T {
  if (fitsIn(value, font, max)) return font;
  let size = Math.floor(((font.size * max) / (measure(value, font) + SLACK * font.size)) * 4) / 4;
  while (size > 0.25 && !fitsIn(value, { ...font, size }, max)) size -= 0.25;
  return { ...font, size: Math.max(0.25, size) };
}

export function fit(value: string, size: number, max: number, weight: Weight = 'regular'): string {
  return cut(value, { size, bold: weight === 'bold' }, max);
}

// Cuts text to at most `max` UTF-16 code units, never inside a character.
function clip(value: string, max: number): string {
  let kept = '';
  for (const part of graphemes(value)) {
    if (kept.length + part.length > max) break;
    kept += part;
  }
  return kept;
}

// Splits a word too wide for a line into pieces that fit. Latin words take a
// hyphen where they break, so room for one is kept after each Latin letter;
// scripts written without spaces need none.
function split(word: string, size: number, max: number, weight: Weight): string[] {
  const latin = /^\p{Script=Latin}/u;
  const pieces: string[] = [];
  let piece = '';
  for (const char of graphemes(word)) {
    if (!piece || fits(`${piece}${char}${latin.test(char) ? '-' : ''}`, size, max, weight)) piece += char;
    else {
      pieces.push(latin.test(char) && latin.test(graphemes(piece).at(-1)!) ? `${piece}-` : piece);
      piece = char;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

// Breaks text into lines that fit a width, between words, or inside a word
// that is wider than a whole line. The last line kept ends in an ellipsis
// when there was more.
export function wrap(value: string, size: number, max: number, maxLines: number, weight: Weight = 'regular'): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next, size, max, weight)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    const pieces = split(word, size, max, weight);
    lines.push(...pieces.slice(0, -1));
    line = pieces[pieces.length - 1] ?? '';
  }
  if (line) lines.push(line);
  const kept = lines.slice(0, maxLines).map((entry) => fit(entry, size, max, weight));
  if (lines.length > maxLines && kept.length) {
    const last = kept[kept.length - 1] as string;
    kept[kept.length - 1] = fit(`${last.replace(/[-…]$/, '')}…`, size, max, weight);
  }
  return kept;
}

// A book title as the accessible text of a card shows it: whole, unless it
// is absurdly long.
const whole = (title: string) => clip(title, 500);

const r = (value: number) => Number(value.toFixed(2));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// How a card looks, beyond its content. `accent` lights the power light and
// the cursors; `frameless` drops the device and leaves its screen. `timeZone`
// and `now` place dates and times on the reader's clock.
export type Look = { theme: Theme; accent?: string | null; frameless?: boolean; timeZone?: string; now?: Date };

const variables = (palette: Record<string, string>) =>
  Object.entries(palette)
    .map(([name, value]) => `--${name}:${value}`)
    .join(';');

// Relative luminance of a #rgb or #rrggbb colour, and the contrast of two.
function luminance(hex: string): number {
  const digits = hex.replace('#', '');
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits;
  const [red, green, blue] = [0, 2, 4].map((at) => {
    const value = parseInt(full.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

// The accent lights the power light always, and the cursors only on a screen
// it stands out from: an accent too close to the screen leaves them in ink.
function colors(look: Look): string {
  const accent = look.accent && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(look.accent) ? look.accent : null;
  const block = (palette: typeof LIGHT) => {
    const mark = accent && contrast(accent, palette.bg) >= 3 ? accent : 'var(--ink)';
    return `svg{${variables({ ...palette, ...(accent ? { accent } : {}) })};--mark:${mark}}`;
  };
  const light = block(LIGHT);
  const dark = block(DARK);
  return look.theme === 'light' ? light : look.theme === 'dark' ? dark : `${light}@media (prefers-color-scheme: dark){${dark}}`;
}

const STYLE = `text{font-family:${SANS};fill:var(--ink)}
.m{fill:var(--muted)}.b{font-weight:700}.mono{font-family:${MONO}}
.screen{fill:var(--bg)}.ink{fill:var(--ink)}.track{fill:var(--track)}.faint{fill:var(--rule)}.led{fill:var(--accent)}
.line{fill:none;stroke:var(--ink)}.hair{fill:none;stroke:var(--rule)}.gauge{fill:var(--track);stroke:var(--ink)}
.tick{stroke:var(--ink)}.tick.on{stroke:var(--bg)}.mark{fill:var(--mark)}.hollow{fill:var(--bg);stroke:var(--mark);stroke-width:1.4}
.box{fill:none;stroke:var(--ink);stroke-width:1.3}.gap{fill:none;stroke:var(--muted);stroke-dasharray:3 3}.dash{stroke:var(--muted)}
.dim{fill:#131812;opacity:var(--dim)}.rev{fill:var(--bg)}.quiet{fill:var(--quiet)}
.d0,.d1 rect,.d2 rect,.du rect{fill:var(--quiet)}.d1 .o{fill:none;stroke:var(--ink);stroke-width:1.5}.d2 path,.d3,.du circle{fill:var(--ink)}
.df{fill:none;stroke:var(--quiet);stroke-width:1.3}`;

// The device: a dark shell, a black bezel around the screen, two page-turn
// keys and the power light on the right, the home slot under the screen.
const BEZEL = `<linearGradient id="metal" x2="1" y2="1"><stop offset="0" stop-color="#919598"/><stop offset=".25" stop-color="#212426"/><stop offset=".5" stop-color="#101215"/><stop offset=".75" stop-color="#43484c"/><stop offset="1" stop-color="#111315"/></linearGradient>
<linearGradient id="shell" x2="1" y2="1"><stop offset="0" stop-color="#393b3e"/><stop offset=".333" stop-color="#25272a"/><stop offset=".667" stop-color="#17191c"/><stop offset="1" stop-color="#282a2d"/></linearGradient>
<linearGradient id="key"><stop offset="0" stop-color="#575b5e"/><stop offset=".333" stop-color="#35383b"/><stop offset=".667" stop-color="#1f2225"/><stop offset="1" stop-color="#161819"/></linearGradient>
<linearGradient id="glow" x2="1" y2="1"><stop offset="0" stop-opacity=".07"/><stop offset=".333" stop-opacity="0"/><stop offset=".667" stop-opacity="0"/><stop offset="1" stop-opacity=".07"/></linearGradient>`;

// The sheen and shadow of a book's spine, across the whole cover; the weave
// of a pale board; and the board itself, which a drawn cover's title and author
// are clipped to wherever the cover is drawn, since a clip is laid out in the
// space of what it clips.
const SPINE = `<linearGradient id="spine"><stop offset="0" stop-opacity=".4"/><stop offset=".02" stop-color="#fff" stop-opacity=".25"/><stop offset=".042" stop-opacity=".12"/><stop offset=".063" stop-opacity=".27"/><stop offset=".082" stop-color="#fff" stop-opacity=".18"/><stop offset=".14" stop-color="#fff" stop-opacity="0"/><stop offset=".94" stop-opacity=".02"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<pattern id="weave" width="1.6" height="1.4" patternUnits="userSpaceOnUse"><path d="M0 0H2M0 0V2" stroke="#483e31" stroke-width=".35" opacity=".22"/></pattern>
<clipPath id="board"><rect width="64" height="96"/></clipPath>`;

function open(width: number, height: number, box: string, look: Look, label: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r(width)}" height="${r(height)}" viewBox="${box}" role="img" aria-label="${escapeXml(label)}">
<title>${escapeXml(label)}</title>
<style>${colors(look)}
${STYLE}
</style>`;
}

// The left edge of the screen's content and its top, in card coordinates.
const LEFT = 33;
const TOP = 37;
// The device takes this much more width than the screen's content: 33 on the
// left, 53 on the right where the keys are.
const SIDES = 86;

// Every card but the badge is the reader itself, with the content set on its
// screen from (33, 37). `bottom` is where the content ends. Without a frame
// only the screen is left, at its own size.
function device(width: number, bottom: number, look: Look, label: string, body: string, defs = ''): string {
  const screenW = width - 54;
  const screenH = Math.ceil(bottom) + 39;
  const content = `<g transform="translate(${LEFT} ${TOP})">
${body}
</g>
</svg>`;
  if (look.frameless) {
    return `${open(screenW, screenH, `17 16 ${screenW} ${screenH}`, look, label)}
${defs ? `<defs>${defs}</defs>\n` : ''}<rect class="screen" x="17" y="16" width="${screenW}" height="${screenH}" rx="7"/>
${content}`;
  }
  const height = screenH + 40;
  const shell = screenH + 30;
  const keyH = Math.min(51, Math.floor((screenH - 30) / 2));
  const middle = 16 + screenH / 2 + 3;
  const keys = [middle - keyH - 2, middle + 2]
    .map((y, index) => {
      const arrow = r(y + keyH / 2 - 0.5);
      return `<rect x="${width - 29}" y="${r(y)}" width="15" height="${keyH}" rx="7" fill="#0a0a0b" stroke="#44484b" stroke-width=".7"/>
<rect x="${width - 28}" y="${r(y + 1)}" width="12" height="${keyH - 3}" rx="6" fill="url(#key)"/>
<path d="M${width - 25} ${arrow}l3 ${index ? 3 : -3}l3 ${index ? -3 : 3}" fill="none" stroke="#aaa"/>`;
    })
    .join('\n');
  return `${open(width, height, `0 0 ${width} ${height}`, look, label)}
<defs>${BEZEL}${defs}</defs>
<rect x="6" y="7" width="${width - 12}" height="${shell + 1}" rx="22" fill="#000" opacity=".22"/>
<rect x="4" y="3" width="${width - 8}" height="${shell + 2}" rx="22" fill="#080a0b"/>
<rect x="4" y="2" width="${width - 8}" height="${shell}" rx="22" fill="url(#metal)"/>
<rect x="5.6" y="3.8" width="${r(width - 11.2)}" height="${shell - 3}" rx="21" fill="url(#shell)"/>
<rect x="15" y="14" width="${screenW + 4}" height="${screenH + 4}" rx="9" fill="#050506" stroke="#505455"/>
<rect class="screen" x="17" y="16" width="${screenW}" height="${screenH}" rx="7"/>
<rect x="17" y="16" width="${screenW}" height="${screenH}" rx="7" fill="url(#glow)"/>
${keys}
<rect x="17" y="16" width="${screenW}" height="${screenH}" rx="7" fill="none" stroke="#000" stroke-opacity=".31" stroke-width="2.2"/>
<path d="M23 17H${width - 43}" stroke="#000" stroke-width="2" opacity=".19"/>
<circle cx="${width - 22}" cy="31" r="2.9" fill="#0e1114"/>
<circle class="led" cx="${width - 22}" cy="31" r="1.8"/>
<circle cx="${width - 22.6}" cy="30.5" r=".65" fill="#fff"/>
<rect x="${(width - 32) / 2}" y="${16 + screenH + 7}" width="32" height="2.6" rx="1.3" fill="#101113"/>
${content}`;
}

type TextStyle = Font & { muted?: boolean; anchor?: 'middle' | 'end'; cls?: string; clip?: string; rtl?: boolean };

function text(x: number, y: number, value: string, style: TextStyle): string {
  const classes = [style.bold && 'b', style.mono && 'mono', style.muted && 'm', style.cls].filter(Boolean).join(' ');
  return `<text x="${r(x)}" y="${r(y)}" font-size="${style.size}"${classes ? ` class="${classes}"` : ''}${style.rtl ? ' direction="rtl"' : ''}${
    style.anchor ? ` text-anchor="${style.anchor}"` : ''
  }${style.spacing ? ` letter-spacing="${style.spacing}"` : ''}${style.clip ? ` clip-path="url(#${style.clip})"` : ''}>${escapeXml(value)}</text>`;
}

// Text whose first letter is written right to left: Hebrew, Arabic and the
// scripts like them.
const RIGHT_TO_LEFT = /[\p{sc=Hebrew}\p{sc=Arabic}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}\p{sc=Samaritan}\p{sc=Mandaic}\p{sc=Adlam}\p{sc=Hanifi_Rohingya}\p{sc=Yezidi}]/u;
const rightToLeft = (value: string) => RIGHT_TO_LEFT.test(value.match(/\p{L}/u)?.[0] ?? '');

// Titles and names are cut to their room by estimate. In case an estimate
// ever falls short on a platform that was not measured, each is also clipped
// to that room, so it ends at the edge of its room instead of running over a
// figure or off the screen: from a tenth of an em before it to the end of the
// room, and from 1.4 em above the baseline to 0.6 under it, which keeps every
// pixel of the stacked marks of Thai, Tibetan and Burmese, Vietnamese capitals
// and every descender drawn in Chromium. Ids count up in the order a card
// draws them.
type Clips = { next: number };
const CLIP_ABOVE = 1.4;
const CLIP_BELOW = 0.6;
// How far above its baseline a line's box reaches: the ascent of the widest
// face of the stack (Helvetica Neue, 0.952 em), rounded up.
const ASCENT = 0.96;

// A title or name written right to left is set from the right of its room,
// so it reads from there, ends (with its ellipsis, when cut) on the left, and
// is clipped on the left should it ever run long. The direction is the whole
// title's or name's, the same for every line it is wrapped on, whatever words
// a line happens to start with.
function clipped(clips: Clips, x: number, y: number, value: string, style: TextStyle, room: number, rtl: boolean): string {
  const id = `t${(clips.next += 1)}`;
  const left = rtl ? x : x - 0.1 * style.size;
  const right = rtl ? x + room + 0.1 * style.size : x + room;
  return `<clipPath id="${id}"><rect x="${r(left)}" y="${r(y - CLIP_ABOVE * style.size)}" width="${r(right - left)}" height="${r((CLIP_ABOVE + CLIP_BELOW) * style.size)}"/></clipPath>${text(rtl ? x + room : x, y, value, { ...style, clip: id, rtl })}`;
}

// Icons of the running heads, drawn in a 22 by 20 box.
const ICONS = {
  book: 'M1 3Q6 1 11 5Q16 1 21 3V17Q16 15 11 19Q6 15 1 17ZM11 5V19',
  bars: 'M2 19V12H5V19ZM10 19V3H13V19ZM18 19V8H21V19Z',
  shelf: 'M1 3H5V19H1ZM8 3H12V19H8ZM15 4L18 3L22 18L19 19Z',
  calendar: 'M1 5H21V20H1ZM1 10H21M6 2V7M16 2V7',
  clock: 'M20 11A9 9 0 1 1 2 11A9 9 0 1 1 20 11ZM11 5.5V11L14.5 13.5',
};

// The top of the screen: an icon and a name in capitals, what it covers on
// the right, and a rule under both. What it covers holds figures, so it is
// never cut: each of its wordings, longest first, is tried at two sizes, and
// the shortest is then set as small as it needs.
function header(icon: keyof typeof ICONS, label: string, meta: string | readonly string[] | null, width: number, lang: Lang, mono = false): string {
  const choices = meta === null ? [] : typeof meta === 'string' ? [meta] : meta;
  const max = width * 0.64;
  const picked = choices.flatMap((value) => [14, 13].map((size) => ({ value, size }))).find(({ value, size }) => fitsIn(value, { size, mono }, max));
  const shown = picked?.value ?? choices.at(-1) ?? '';
  const metaFont: TextStyle = shrink(shown, { size: picked?.size ?? 13, mono, muted: true, anchor: 'end' }, max);
  const labelFont: TextStyle = { size: 14, bold: true, spacing: 1.1 };
  const room = width - 30 - (shown ? measure(shown, metaFont) + 14 : 0);
  return `<path class="line" stroke-width="1.65" stroke-linejoin="round" transform="translate(0 1)" d="${ICONS[icon]}"/>
${text(30, 18, cut(label.toLocaleUpperCase(lang), labelFont, room), labelFont)}${shown ? `\n${text(width, 18, shown, metaFont)}` : ''}
<path class="line" stroke-width="1.35" d="M0 31H${width}"/>`;
}

// The progress scale: a bar graduated every tenth, filled as far as the book
// has been read, with a cursor over that point. An estimate gets an open cursor.
function scale(x: number, y: number, width: number, percent: number, estimated: boolean): string {
  const done = (width * percent) / 100;
  const ticks = Array.from({ length: 9 }, (_, index) => {
    const at = x + (width * (index + 1)) / 10;
    return `<path class="tick${at <= x + done ? ' on' : ''}" d="M${r(at)} ${y}v4"/>`;
  }).join('');
  const cursor = r(x + done);
  return `<path class="${estimated ? 'hollow' : 'mark'}" d="M${r(cursor - 5)} ${y - 8}h10l-5 6z"/>
<rect class="gauge" x="${x}" y="${y}" width="${width}" height="8"/>
<rect class="ink" x="${x}" y="${y}" width="${r(done)}" height="8"/>
${ticks}`;
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours === 0) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

// One decimal only for small numbers, unless asked.
const number = (value: number, lang: Lang, digits?: number) =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: digits ?? (value < 10 ? 1 : 0) }).format(value);

// A duration of a hundred hours or more in whole hours, for when the minutes
// leave no room.
const roughly = (minutes: number, lang: Lang) => (minutes < 6000 ? duration(minutes) : `${number(Math.round(minutes / 60), lang)} h`);

function stateOf(book: PublicBook): { percent: number; label: string } {
  const percent = Math.max(0, Math.min(100, book.status === 'finished' ? 100 : (book.percent ?? 0)));
  return { percent, label: book.status === 'finished' ? '✓' : `${book.percentEstimated ? '~' : ''}${Math.round(percent)}%` };
}

const formats = new Map<string, Intl.DateTimeFormat>();
function formatter(lang: Lang, timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${lang} ${timeZone} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(lang, { ...options, timeZone });
    formats.set(key, format);
  }
  return format;
}

const zoneOf = (look: Look) => look.timeZone ?? 'UTC';
// The calendar day of an instant on the reader's clock.
function dayKeyOf(instant: Date, timeZone: string): string {
  const parts = formatter('en', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// A date as a reader writes it: "2 dic 2026", "Dec 2, 2026". The year only
// when it is not the year in view, unless asked for: the year a card was
// asked for, or else the current one.
function dateOf(instant: string, look: Look & { lang: Lang; year?: number }, year: 'always' | 'other' = 'other'): string {
  const date = new Date(instant);
  const zone = zoneOf(look);
  const withYear = year === 'always' || dayKeyOf(date, zone).slice(0, 4) !== yearInView(look);
  return formatter(look.lang, zone, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(date);
}

const yearInView = (look: Look & { year?: number }) => (look.year === undefined ? dayKeyOf(look.now ?? new Date(), zoneOf(look)).slice(0, 4) : String(look.year));

function dateTimeOf(instant: string, look: Look & { lang: Lang }): string {
  return `${dateOf(instant, look)}, ${formatter(look.lang, zoneOf(look), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant))}`;
}

// A calendar day, written short: "6 oct", "Oct 6".
const dayLabel = (date: string, lang: Lang) =>
  formatter(lang, 'UTC', { day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00Z`));
const weekdayOf = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;

// Monochrome boards for books without a cover image, picked by title so a
// book always gets the same one, each with its own printed motif.
const BOARDS = [
  { board: '#edeee7', ink: '#191b1a', motif: 'ring' },
  { board: '#191b1a', ink: '#edeee7', motif: 'waves' },
  { board: '#858888', ink: '#191b1a', motif: 'peaks' },
  { board: '#373d36', ink: '#edeee7', motif: 'bars' },
  { board: '#bfc3bb', ink: '#191b1a', motif: 'sun' },
  { board: '#edeee7', ink: '#191b1a', motif: 'lines' },
  { board: '#2b2f2c', ink: '#edeee7', motif: 'ring' },
] as const;

function boardOf(seed: string): (typeof BOARDS)[number] {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return BOARDS[hash % BOARDS.length]!;
}

const MOTIFS = {
  ring: (ink: string) => `<circle cx="32" cy="61" r="14" fill="none" stroke="${ink}" stroke-width=".9"/><path d="M13 61H51" stroke="${ink}" stroke-width=".9"/>`,
  waves: (_ink: string, board: string) =>
    `<circle cx="32" cy="58" r="17" fill="#bfc3bb"/>${Array.from({ length: 7 }, (_, index) => `<path d="M14 ${58 + index * 2.6}q9 -5 18 0t18 0" fill="none" stroke="${board}" stroke-width="${r(0.45 + index * 0.3)}"/>`).join('')}`,
  peaks: () => '<path d="M0 76L21 47L34 60L44 52L64 72V84H0Z" fill="#edeee7"/>',
  bars: () => [7, 19, 31, 43, 55].map((x) => `<path d="M${x} 44V84" stroke="#edeee7" stroke-width="4"/>`).join(''),
  sun: (ink: string) => `<circle cx="32" cy="68" r="18" fill="${ink}"/><rect y="68" width="64" height="18" fill="#bfc3bb"/><path d="M6 72H58M12 76H52M18 80H46" stroke="${ink}" stroke-width=".8"/>`,
  lines: (ink: string) => Array.from({ length: 9 }, (_, index) => `<path d="M5 ${46 + index * 4.4}H${59 - (index % 3) * 9}" stroke="${ink}" stroke-width="${index % 3 === 0 ? 1.6 : 0.6}"/>`).join(''),
};

// A drawn cover, as an e-ink screen shows a book without one: a printed
// board with the title in capitals, a motif and the author along the foot.
// Drawn on a 64 by 96 board scaled to the size asked.
function drawnCover(title: string, author: string, x: number, y: number, width: number, lang: Lang | 'und' = 'und'): string {
  const scaleBy = width / 64;
  const { board, ink, motif } = boardOf(title);
  const locale = lang === 'und' ? undefined : lang;
  const lines = wrap(title.toLocaleUpperCase(locale), 6.6, 54, 4, 'bold');
  // A title or name written right to left starts at the right of the board.
  const titleRtl = rightToLeft(title);
  const titleText = lines.map((line, index) => `<tspan x="${titleRtl ? 59 : 5}" y="${r(12 + index * 7.6)}">${escapeXml(line)}</tspan>`).join('');
  // The author's name, smaller rather than cut where it can be.
  const name = author.toLocaleUpperCase(locale);
  const nameSize = [4.6, 4.1, 3.6].find((size) => fitsIn(name, { size, bold: true, spacing: 0.3 }, 54)) ?? 3.6;
  const by = author
    ? `<text x="${rightToLeft(author) ? 59 : 5}" y="91" font-size="${nameSize}"${rightToLeft(author) ? ' direction="rtl"' : ''} letter-spacing=".3" clip-path="url(#board)" style="font-weight:700;fill:${ink}">${escapeXml(cut(name, { size: nameSize, bold: true, spacing: 0.3 }, 54))}</text>`
    : '';
  return `<g transform="translate(${r(x)} ${r(y)}) scale(${r(scaleBy)})">
<rect width="64" height="96" fill="${board}"/>${board === '#edeee7' ? '<rect width="64" height="96" fill="url(#weave)"/>' : ''}
${MOTIFS[motif](ink, board)}
<text font-size="6.6"${titleRtl ? ' direction="rtl"' : ''} clip-path="url(#board)" style="font-weight:700;fill:${ink}">${titleText}</text>${by}
<rect width="64" height="96" fill="url(#spine)" stroke="#000" stroke-opacity=".27" stroke-width=".5"/>
</g>`;
}

// Served in place of a cover image when a book has none.
export function placeholderCover(title: string, author: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 64 96" role="img" aria-label="${escapeXml(whole(title))}">
<style>text{font-family:${SANS}}</style>
<defs>${SPINE}</defs>
${drawnCover(title, author, 0, 0, 64)}
</svg>`;
}

// A book on the screen: its cover image, or a drawn board without one, with a
// soft shadow under it and dimmed a little on a dark screen. A small cover
// without an image is left as a dashed gap, as a reader's list shows it.
function coverAt(book: PublicBook, uri: string | null, id: string, x: number, y: number, width: number, lang: Lang, gap = false): string {
  const height = r(width * 1.5);
  const shadow = `<rect x="${r(x + 1.2)}" y="${r(y + 1.8)}" width="${width}" height="${height}" fill="#000" opacity=".22"/>`;
  if (!uri && gap) {
    return `<rect class="gap" x="${r(x + 0.5)}" y="${r(y + 0.5)}" width="${width - 1}" height="${r(height - 1)}" rx="1"/>
<path class="dash" d="M${r(x + width * 0.3)} ${r(y + height / 2)}h${r(width * 0.4)}"/>`;
  }
  const dim = `<rect class="dim" x="${r(x)}" y="${r(y)}" width="${width}" height="${height}"/>`;
  if (!uri) return `${shadow}\n${drawnCover(book.title, book.authors[0] ?? '', x, y, width, lang)}\n${dim}`;
  return `${shadow}
<clipPath id="${id}"><rect x="${r(x)}" y="${r(y)}" width="${width}" height="${height}"/></clipPath>
<image x="${r(x)}" y="${r(y)}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})" href="${uri}"/>
<rect x="${r(x)}" y="${r(y)}" width="${width}" height="${height}" fill="url(#spine)" stroke="#000" stroke-opacity=".27" stroke-width=".8"/>
${dim}`;
}

// The last seven days, oldest first: a bar for each, as tall as its minutes,
// a flat line for a day without reading and an open box for a day read for
// an unknown time. Set with its label at `y`, ending 24 below.
// The week in one line: its minutes, or else the days it had reading.
function weekLine(week: Day[], lang: Lang): string {
  const words = TEXT[lang];
  const minutes = sum(week.map((day) => day.minutes));
  const read = week.filter((day) => day.read).length;
  return minutes > 0 ? words.weekRead(duration(minutes)) : read > 0 ? words.weekDays(read) : words.weekNone;
}

function weekBlock(week: Day[], y: number, width: number, lang: Lang): string {
  const words = TEXT[lang];
  const line = weekLine(week, lang);
  const pitch = 28.8;
  const first = width - 23.2 - (week.length - 1) * pitch;
  const most = Math.max(30, ...week.map((day) => day.minutes));
  const bars = week
    .map((day, index) => {
      const x = r(first + index * pitch);
      const letter = text(x + 10, y + 20, words.letters[weekdayOf(day.date)]!, { size: 13, mono: true, bold: true, muted: true, anchor: 'middle' });
      if (day.minutes > 0) {
        const height = r(Math.max(3, (22 * day.minutes) / most));
        return `<rect class="ink" x="${x}" y="${r(y + 2 - height)}" width="20" height="${height}" rx=".6"/>${letter}`;
      }
      if (day.read) return `<rect class="box" x="${r(x + 0.65)}" y="${r(y - 7.35)}" width="18.7" height="8.7" rx=".6"/>${letter}`;
      return `<rect class="quiet" x="${x}" y="${y}" width="20" height="2" rx=".6"/>${letter}`;
    })
    .join('\n');
  const room = first - 12;
  // The line holds a figure: smaller before it is ever cut.
  const lineFont = shrink(line, { size: [14, 13, 12].find((size) => fitsIn(line, { size }, room)) ?? 12, muted: true }, room);
  return `${text(0, y, cut(words.week, { size: 15, bold: true }, room), { size: 15, bold: true })}
${text(0, y + 19, line, lineFont)}
${bars}`;
}

// How the last seven days read aloud: the line the card shows, then each
// day with reading.
function weekWords(week: Day[], lang: Lang): string {
  const words = TEXT[lang];
  const days = week
    .filter((day) => day.read)
    .map((day) => `${words.weekdays[weekdayOf(day.date)]} ${day.minutes > 0 ? duration(day.minutes) : words.untimed}`);
  const line = weekLine(week, lang);
  return `${words.week}: ${line === words.weekNone ? line.toLowerCase() : line}${days.length ? `; ${days.join(', ')}` : ''}.`;
}

export function currentCard(
  book: PublicBook | null,
  options: Look & { lang: Lang; now: Date; coverDataUri: string | null; week?: Day[] },
): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const width = 460;
  const inner = width - SIDES;
  const week = options.week?.length ? options.week.slice(-7) : null;
  if (!book) {
    const lines = wrap(words.nothing, 17, inner, 2);
    let body = `${header('book', words.reading, null, inner, lang)}
${lines.map((line, index) => text(0, 64 + index * 22, line, { size: 17, muted: true })).join('\n')}`;
    let bottom = 68 + (lines.length - 1) * 22;
    if (week) {
      body += `\n<path class="line" d="M0 ${bottom + 18}H${inner}"/>\n${weekBlock(week, bottom + 54, inner, lang)}`;
      bottom += 78;
    }
    return device(width, bottom, options, `${words.nothing}.${week ? ` ${weekWords(week, lang)}` : ''}`, body);
  }

  const { percent, label } = stateOf(book);
  const textX = 116;
  const room = inner - textX;
  // The title on one line at full size, or on two smaller ones.
  const single = [26, 22].find((size) => fitsIn(book.title, { size, bold: true }, room));
  const oneLine = single !== undefined;
  const titleSize = single ?? 21;
  const titleFont: Font = { size: titleSize, bold: true };
  const titleLines = oneLine ? [book.title] : wrap(book.title, 21, room, 2, 'bold');
  const titleY = oneLine ? [73] : titleLines.length === 1 ? [70] : [66, 89];
  const authorSize = oneLine || titleLines.length === 1 ? 17 : 15;
  const authorY = (titleY.at(-1) ?? 73) + (oneLine || titleLines.length === 1 ? 24 : 22);
  const authors = book.authors.join(', ');

  // The figure, and on its right how long is left: the longest wording that
  // fits at the largest size, the figure itself a little smaller if need be.
  // Past a hundred hours the minutes go, and as a last resort the time is set
  // smaller: it is never cut.
  const said = (format: (minutes: number) => string): [string, string][] =>
    book.minutesLeft !== null
      ? words.left(format(book.minutesLeft), book.minutesLeft)
      : book.readingMinutes > 0
        ? [[words.soFar, format(book.readingMinutes)]]
        : [];
  const choices = said(duration);
  const roomBeside = (figure: number) => inner - (textX - 2 + textWidth(label, figure, 'bold')) - 16;
  const layouts = [choices, said((minutes) => roughly(minutes, lang))].flatMap((wordings) =>
    [49, 42, 36].flatMap((figure) => [22, 19, 16].flatMap((size) => wordings.map((choice) => ({ figure, size, choice, room: roomBeside(figure) })))),
  );
  const picked =
    layouts.find(({ size, choice, room }) => fitsIn(choice[1], { size, bold: true }, room) && fitsIn(choice[0], { size: 14 }, room)) ??
    layouts.at(-1);
  const figureSize = picked?.figure ?? 49;
  // The figure and all under it move down as far as it takes to keep the
  // figure clear of the box the last line above it is clipped to.
  const above = authors ? authorY + CLIP_BELOW * authorSize : titleY.at(-1)! + CLIP_BELOW * titleSize;
  const drop = Math.max(0, Math.ceil(above + ASCENT * figureSize - 159));
  const remaining = picked
    ? `${text(inner, 133 + drop, cut(picked.choice[0], { size: 14 }, picked.room), { size: 14, muted: true, anchor: 'end' })}
${text(inner, 159 + drop, picked.choice[1], shrink(picked.choice[1], { size: picked.size, bold: true, anchor: 'end', spacing: -0.4 }, picked.room))}`
    : '';

  // Dates and pace, where they are known.
  const started = book.startedAt ? `${words.started} · ${dateOf(book.startedAt, options, 'always')}` : null;
  const pace = book.percentPerHour !== null ? `${words.pace} · ${number(book.percentPerHour, lang)}${words.paceUnit}` : null;
  // Both on one line, the pace on the right, or one under the other when
  // they do not fit side by side; neither is ever cut.
  const infoFont: TextStyle = { size: 15, muted: true };
  const together = !(started && pace) || fitsIn(`${started}${pace}`, infoFont, inner - 16);
  const infoLines = together
    ? [started ? text(0, 240 + drop, started, shrink(started, infoFont, inner)) : '', pace ? text(inner, 240 + drop, pace, shrink(pace, { ...infoFont, anchor: 'end' }, inner)) : '']
    : [started!, pace!].map((line, index) => text(0, 240 + drop + index * 20, line, shrink(line, infoFont, inner)));
  const info = Boolean(started || pace);
  const infoRow = info ? `\n${infoLines.join('')}` : '';
  let bottom = (info ? (together ? 244 : 264) : 218) + drop;
  let habit = '';
  if (week) {
    const y = info ? bottom + 32 : 240 + drop;
    habit = `\n${weekBlock(week, y, inner, lang)}`;
    bottom = y + 24;
  }

  const lastRead = book.lastReadAt ? `${words.lastRead} · ${dateTimeOf(book.lastReadAt, options)}` : null;
  const clips: Clips = { next: 0 };
  const description = [
    `${words.readingNow}: ${whole(book.title)}${authors ? `, ${words.by} ${whole(authors)}` : ''}, ${label}${book.percentEstimated ? ` (${words.estimated})` : ''}.`,
    choices.length ? `${choices[0]![0]} ${choices[0]![1]}.` : null,
    started ? `${started}.` : null,
    lastRead ? `${lastRead}.` : null,
    pace ? `${pace}.` : null,
    week ? weekWords(week, lang) : null,
  ]
    .filter(Boolean)
    .join(' ');

  return device(
    width,
    bottom,
    options,
    description,
    `${header('book', words.reading, lastRead ? [lastRead, dateTimeOf(book.lastReadAt!, options)] : null, inner, lang)}
${coverAt(book, options.coverDataUri, 'c', 0, 50, 96, lang)}
${titleLines.map((line, index) => clipped(clips, textX, titleY[index]!, index === 0 && oneLine ? cut(line, titleFont, room) : line, { size: titleSize, bold: true, spacing: -0.5 }, room, rightToLeft(book.title))).join('\n')}
${authors ? clipped(clips, textX + 1, authorY, cut(authors, { size: authorSize }, room - 1), { size: authorSize, muted: true }, room - 1, rightToLeft(authors)) : ''}
${text(textX - 2, 159 + drop, label, { size: figureSize, bold: true, spacing: -2 })}
${remaining}
${scale(textX, 182 + drop, room, percent, book.percentEstimated)}
<path class="line" d="M0 ${214 + drop}H${inner}"/>${infoRow}${habit}`,
    SPINE,
  );
}

// The current book as a poster: the reader upright, the cover filling the
// screen as it does while the device sleeps, the facts underneath.
export function posterCard(book: PublicBook | null, options: Look & { lang: Lang; coverDataUri: string | null }): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const width = 260;
  const inner = width - SIDES;
  if (!book) {
    const lines = wrap(words.nothing, 15, inner, 3);
    return device(
      width,
      62 + (lines.length - 1) * 20,
      options,
      `${words.nothing}.`,
      `${header('book', words.reading, null, inner, lang)}
${lines.map((line, index) => text(0, 58 + index * 20, line, { size: 15, muted: true })).join('\n')}`,
    );
  }
  const { percent, label } = stateOf(book);
  const coverY = 48;
  const coverH = inner * 1.5;
  const titleLines = wrap(book.title, 17, inner, 2, 'bold');
  const clips: Clips = { next: 0 };
  const titleY = coverY + coverH + 30;
  const authors = book.authors.join(', ');
  const authorY = titleY + (titleLines.length - 1) * 21 + 19;
  const figureY = authorY + 46;
  const figureWidth = textWidth(label, 34, 'bold');
  const rightRoom = inner - figureWidth - 8;
  const time = book.minutesLeft !== null ? duration(book.minutesLeft) : null;
  // The first wording whose two lines fit beside the figure, at the largest size that does.
  const fitting = time
    ? [15, 13, 12].flatMap((size) => words.left(time, book.minutesLeft!).map((choice) => ({ size, choice })))
    : [];
  const beside = fitting.find(({ size, choice }) => fitsIn(choice[1], { size, bold: true }, rightRoom) && fitsIn(choice[0], { size: 12 }, rightRoom));
  const choices = time ? words.left(time, book.minutesLeft!) : [];
  const choice = beside?.choice ?? choices[0] ?? null;
  const remaining = beside
    ? `${text(inner, figureY - 18, beside.choice[0], { size: 12, muted: true, anchor: 'end' })}
${text(inner, figureY, beside.choice[1], { size: beside.size, bold: true, anchor: 'end' })}`
    : '';
  // Under the scale, the time left when it found no room beside the figure,
  // then the last time the book was read.
  const lastRead = book.lastReadAt ? `${words.lastRead} · ${dateTimeOf(book.lastReadAt, options)}` : null;
  const scaleY = figureY + 22;
  // Without room beside the figure, the time left takes a line under the
  // scale, or two, rather than lose any of its figure.
  const below: [string, TextStyle][] = [];
  if (choices.length && !beside) {
    const line = [13, 12].flatMap((size) => choices.map((entry) => ({ size, line: `${entry[0]} ${entry[1]}` }))).find(({ size, line }) => fitsIn(line, { size, bold: true }, inner));
    if (line) below.push([line.line, { size: line.size, bold: true }]);
    else below.push([choices[0]![0], { size: 12, bold: true }], [choices[0]![1], { size: 12, bold: true }]);
  }
  // The last read on one line, or its date and time on a line of their own.
  if (lastRead) {
    const note: TextStyle = { size: 12, muted: true };
    if (fitsIn(lastRead, note, inner)) below.push([lastRead, note]);
    else below.push([words.lastRead, note], [dateTimeOf(book.lastReadAt!, options), note]);
  }
  const notes = below.map(([note, style], index) => text(0, scaleY + 34 + index * 19, note, shrink(note, style, inner)));
  const bottom = notes.length ? scaleY + 34 + (notes.length - 1) * 19 : scaleY + 10;
  return device(
    width,
    bottom,
    options,
    [
      `${words.readingNow}: ${whole(book.title)}${authors ? `, ${words.by} ${whole(authors)}` : ''}, ${label}${book.percentEstimated ? ` (${words.estimated})` : ''}.`,
      choice ? `${choice[0]} ${choice[1]}.` : null,
      lastRead ? `${lastRead}.` : null,
    ]
      .filter(Boolean)
      .join(' '),
    `${header('book', words.reading, null, inner, lang)}
${coverAt(book, options.coverDataUri, 'p', 0, coverY, inner, lang)}
${titleLines.map((line, index) => clipped(clips, 0, titleY + index * 21, line, { size: 17, bold: true, spacing: -0.3 }, inner, rightToLeft(book.title))).join('\n')}
${authors ? clipped(clips, 0, authorY, cut(authors, { size: 13 }, inner), { size: 13, muted: true }, inner, rightToLeft(authors)) : ''}
${text(-1, figureY, label, { size: 34, bold: true, spacing: -1.2 })}
${remaining}
${scale(0, scaleY, inner, percent, book.percentEstimated)}${notes.length ? `\n${notes.join('\n')}` : ''}`,
    SPINE,
  );
}

// One line for the top of a README: the word in a dark block, the title, a
// small progress bar and the figure. At most 375 wide; the title gives way.
export function badgeCard(book: PublicBook | null, options: Look & { lang: Lang }): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const labelFont: Font = { size: 15, bold: true };
  const block = Math.ceil(15 + measure(words.reading, labelFont) + 13);
  const titleX = block + 11;
  const titleFont: TextStyle = { size: 16, bold: true };
  let body: string;
  let width: number;
  let label: string;
  if (book) {
    const { percent, label: figure } = stateOf(book);
    const figureWidth = measure(figure, { size: 16, mono: true, bold: true });
    // The small bar gives way before the title does.
    const withBar = 14 + 59 + 12 + figureWidth + 16;
    const bar = fitsIn(book.title, titleFont, 375 - titleX - withBar);
    const tail = bar ? withBar : 16 + figureWidth + 16;
    // Then the title takes a smaller size before it is cut.
    titleFont.size = [16, 15, 14].find((size) => fitsIn(book.title, { size, bold: true }, 375 - titleX - tail)) ?? 14;
    const title = cut(book.title, titleFont, 375 - titleX - tail);
    width = Math.min(375, Math.ceil(titleX + measure(title, titleFont) + SLACK * titleFont.size + tail));
    const barX = width - 16 - figureWidth - 12 - 59;
    body = `${clipped({ next: 0 }, titleX, 24, title, titleFont, width - tail - titleX, rightToLeft(book.title))}${
      bar
        ? `
<rect class="track" x="${r(barX)}" y="15" width="59" height="7"/>
<rect class="ink" x="${r(barX)}" y="15" width="${r((59 * percent) / 100)}" height="7"/>`
        : ''
    }
${text(width - 16, 24, figure, { size: 16, mono: true, bold: true, anchor: 'end' })}`;
    label = `${words.readingNow}: ${whole(book.title)}, ${figure}${book.percentEstimated ? ` (${words.estimated})` : ''}`;
  } else {
    const idle = cut(words.badgeIdle, { size: 16 }, 375 - titleX - 14);
    width = Math.ceil(titleX + measure(idle, { size: 16 }) + SLACK * 16 + 14);
    body = text(titleX, 24, idle, { size: 16, muted: true });
    label = words.badgeIdle;
  }
  const edge = options.frameless ? '' : ' stroke="var(--rule)"';
  return `${open(width, 36, `0 0 ${width} 36`, options, label)}
<rect class="screen" x="1" y="1" width="${width - 2}" height="34" rx="4"${edge}/>
<rect class="ink" x="1" y="1" width="${block}" height="34" rx="4"/>
${text(15, 24, words.reading, { ...labelFont, cls: 'rev' })}
${body}
</svg>`;
}

// Big figures in columns, each over its label: books, days, time.
function figures(items: { value: string; label: string; size: number }[], xs: number[], width: number, y: number): string {
  return items
    .map(({ value, label, size }, index) => {
      const x = xs[index]!;
      const room = (xs[index + 1] ?? width) - x - 12;
      const fitted = Math.min(size, Math.floor(room / (measure(value, { size: 1, bold: true }) + SLACK)));
      return `${text(x, y, value, { size: fitted, bold: true, spacing: -1.1 })}
${text(x, y + 23, cut(label, { size: 15 }, room + 6), { size: 15, muted: true })}`;
    })
    .join('\n');
}

// The ledger under the big figures: a name and its figure on each line. A
// line can hold two, the first figure beside its name and the second entry at
// the right edge as "name · figure"; when they do not fit together, each takes
// a line of its own, its figure at the right edge. Figures are never cut.
type Entry = { name: string; value: string };

function ledger(lines: Entry[][], y: number, width: number): { svg: string; last: number } {
  const nameFont: TextStyle = { size: 16, muted: true };
  const valueFont: TextStyle = { size: 16, bold: true };
  const rows: ((y: number) => string)[] = [];
  const single = ({ name, value }: Entry) => {
    const room = width - measure(value, valueFont) - 16;
    rows.push((at) => `${text(0, at, cut(name, nameFont, room), nameFont)}${text(width, at, value, { ...valueFont, anchor: 'end' })}`);
  };
  for (const [first, second] of lines) {
    if (!first) continue;
    if (!second) {
      single(first);
      continue;
    }
    const at = Math.max(108, measure(first.name, nameFont) + 14);
    const right = `${second.name} · ${second.value}`;
    if (at + measure(first.value, valueFont) + 16 + measure(right, valueFont) + SLACK * 16 <= width) {
      rows.push((row) => `${text(0, row, first.name, nameFont)}${text(at, row, first.value, valueFont)}${text(width, row, right, { ...valueFont, anchor: 'end' })}`);
    } else {
      single(first);
      single(second);
    }
  }
  return { svg: rows.map((row, index) => row(y + index * 28)).join('\n'), last: y + (rows.length - 1) * 28 };
}

function hoursAndMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  return hours >= 100 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}

export function statsCard(data: Stats, options: Look & { lang: Lang; days?: Day[] }): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const width = 460;
  const inner = width - SIDES;
  const average = data.averageDaysToFinish === null ? '–' : words.days(data.averageDaysToFinish).replace(/^[\d.]+/, number(data.averageDaysToFinish, lang, 1));
  let body = `${header('bars', words.year, String(data.year), inner, lang, true)}
${figures(
  [
    { value: String(data.booksFinished), label: words.booksRead(data.booksFinished), size: 39 },
    { value: String(data.daysRead), label: words.daysRead(data.daysRead), size: 39 },
    { value: hoursAndMinutes(data.minutesRead), label: words.ofReading, size: 34 },
  ],
  [0, 112, 219],
  inner,
  78,
)}
<path class="hair" d="M0 119H${inner}"/>`;
  const rows = ledger(
    [
      [
        { name: words.streak, value: words.days(data.currentStreak) },
        { name: words.record, value: words.days(data.longestStreak) },
      ],
      [{ name: words.perBook, value: average }],
    ],
    147,
    inner,
  );
  body += `\n${rows.svg}`;
  // Everything under the ledger moves down with it.
  const y = rows.last;
  let bottom = y + 5;
  const description = [
    `${words.year} ${data.year}: ${data.booksFinished} ${words.booksRead(data.booksFinished)}, ${data.daysRead} ${words.daysRead(data.daysRead)}, ${duration(data.minutesRead)} ${words.ofReading}.`,
    `${words.streak}: ${words.days(data.currentStreak)}; ${words.record.toLowerCase()}: ${words.days(data.longestStreak)}.`,
    `${words.perBook}: ${average}.`,
  ];

  const days = options.days?.filter((day) => day.date.startsWith(`${data.year}-`)) ?? [];
  if (days.length) {
    // Days read in each month; months still to come get a dash.
    const counts = Array.from({ length: 12 }, () => 0);
    const future = Array.from({ length: 12 }, () => true);
    days.forEach((day, index) => {
      const month = Number(day.date.slice(5, 7)) - 1;
      if (index < data.daysInPeriod) future[month] = false;
      if (day.read && index < data.daysInPeriod) counts[month]! += 1;
    });
    const most = Math.max(...counts);
    const best = counts.indexOf(most);
    const pitch = inner / 12;
    const scaleTo = Math.max(10, most);
    const bars = counts
      .map((count, month) => {
        const x = 5 + month * pitch;
        const centre = x + (pitch - 10) / 2;
        const label = text(centre, y + 116, words.months[month]!, { size: 12, bold: true, muted: true, anchor: 'middle' });
        if (future[month]) return `<path class="df" d="M${r(centre - 3)} ${y + 96}h6"/>${label}`;
        if (!count) return label;
        const height = r(Math.max(2.5, (45 * count) / scaleTo));
        return `<rect class="ink" x="${r(x)}" y="${r(y + 100 - height)}" width="${r(pitch - 10)}" height="${height}" rx="1"/>${label}`;
      })
      .join('\n');
    const metaFont: TextStyle = { size: 14, muted: true, anchor: 'end' };
    // The best month spelled out, or in short when that does not fit.
    const metaText =
      most > 0
        ? [words.most(words.monthNames[best]!, most), `${words.monthNames[best]} · ${most}`, `${words.months[best]} · ${most}`].find((meta) =>
            fitsIn(meta, metaFont, inner * 0.6),
          )!
        : words.noReading;
    body += `
<path class="hair" d="M0 ${y + 17}H${inner}"/>
${text(0, y + 42, cut(words.perMonth, { size: 15, bold: true }, inner - measure(metaText, metaFont) - 16), { size: 15, bold: true })}
${text(inner, y + 42, metaText, metaFont)}
${bars}
<path class="hair" d="M0 ${y + 100}H${inner}"/>`;
    bottom = y + 120;
    const months = counts.map((count, month) => (future[month] ? null : `${words.monthNames[month]} ${count}`)).filter(Boolean);
    if (months.length) description.push(`${words.perMonth}: ${months.join(', ')}.`);
  }
  return device(width, bottom, options, description.join(' '), body);
}

// How a day is marked in the calendar: by its minutes, apart from days still
// to come and days read for a time nobody measured.
type Mark = 'none' | 'low' | 'mid' | 'high' | 'untimed' | 'future';

function markOf(day: Day, today: string | null): Mark {
  if (today !== null && day.date > today) return 'future';
  if (!day.read) return 'none';
  if (day.minutes === 0) return 'untimed';
  if (day.minutes < 20) return 'low';
  if (day.minutes < 40) return 'mid';
  return 'high';
}

// One mark, 10 wide, at (x, y). Every past day is a grey square, and reading
// adds ink to it: an outline under 20 minutes, half under 40, all of it from
// 40, a dot when nobody measured how long. Days to come are a short dash. A
// day's cell carries the class of its mark; the legend's add `key`, so they
// are not counted as days.
function cell(mark: Mark, x: number, y: number, size = 10, key = false): string {
  const at = `x="${r(x)}" y="${r(y)}" width="${size}" height="${size}" rx="1"`;
  const tag = (name: string) => ` class="${name}${key ? ' key' : ''}"`;
  switch (mark) {
    case 'future':
      return `<path${tag('df')} d="M${r(x + size * 0.2)} ${r(y + size / 2)}h${r(size * 0.6)}"/>`;
    case 'none':
      return `<rect${tag('d0')} ${at}/>`;
    case 'low':
      return `<g${tag('d1')}><rect ${at}/><rect class="o" x="${r(x + 0.75)}" y="${r(y + 0.75)}" width="${size - 1.5}" height="${size - 1.5}" rx=".6"/></g>`;
    case 'mid':
      return `<g${tag('d2')}><rect ${at}/><path d="M${r(x)} ${r(y + size)}L${r(x + size)} ${r(y)}V${r(y + size)}Z"/></g>`;
    case 'high':
      return `<rect${tag('d3')} ${at}/>`;
    case 'untimed':
      return `<g${tag('du')}><rect ${at}/><circle cx="${r(x + size / 2)}" cy="${r(y + size / 2)}" r="${r(size * 0.24)}"/></g>`;
  }
}

// The year as twelve small months, three abreast, a week to a row from
// Monday, each day marked by how long it was read. The legend explains the
// marks; days still to come and days read for an unmeasured time have their
// own.
export function heatmapCard(days: Day[], year: number, options: Look & { lang: Lang }): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const width = 460;
  const inner = width - SIDES;
  const today = options.now ? dayKeyOf(options.now, zoneOf(options)) : null;
  const marks = days.map((day) => markOf(day, today));
  const read = days.filter((day, index) => day.read && marks[index] !== 'future').length;
  const months: string[] = [];
  for (let month = 0; month < 12; month += 1) {
    const x = (month % 3) * 132;
    const top = 37 + Math.floor(month / 3) * 116;
    const inMonth = days.map((day, index) => ({ day, index })).filter(({ day }) => Number(day.date.slice(5, 7)) === month + 1);
    if (!inMonth.length) continue;
    const allFuture = inMonth.every(({ index }) => marks[index] === 'future');
    const count = inMonth.filter(({ day, index }) => day.read && marks[index] !== 'future').length;
    const first = weekdayOf(inMonth[0]!.day.date);
    const cells = inMonth
      .map(({ day, index }) => {
        const slot = first + Number(day.date.slice(8, 10)) - 1;
        return cell(marks[index]!, x + 1 + (slot % 7) * 15.3, top + 44 + Math.floor(slot / 7) * 12);
      })
      .join('');
    months.push(`${text(x, top + 20, words.months[month]!, { size: 16, bold: true })}${
      allFuture ? '' : text(x + 106, top + 20, String(count), { size: 15, mono: true, muted: true, anchor: 'end' })
    }
${words.letters.map((letter, index) => text(x + 6 + index * 15.3, top + 37, letter, { size: 11, mono: true, muted: true, anchor: 'middle' })).join('')}
${cells}`);
  }

  // The legend: only the marks this year uses beyond the four levels.
  const used = new Set(marks);
  const items = (['none', 'low', 'mid', 'high', 'untimed', 'future'] as Mark[])
    .map((mark, index) => ({ mark, label: words.legend[index]! }))
    .filter(({ mark }, index) => index < 4 || used.has(mark));
  const legendFont: Font = { size: 13 };
  const spacing = (font: Font, gap: number) => sum(items.map(({ label }) => 16 + measure(label, font))) + gap * (items.length - 1);
  const font = spacing(legendFont, 18) <= inner ? legendFont : { size: 12 };
  const gap = spacing(font, 18) <= inner ? 18 : 10;
  const rows: (typeof items)[] = spacing(font, gap) <= inner ? [items] : [items.slice(0, 4), items.slice(4)];
  const legendTop = 37 + 4 * 116 + 5;
  const legend = rows
    .map((row, line) => {
      let x = 0;
      const y = legendTop + line * 20;
      return row
        .map(({ mark, label }) => {
          const piece = `${cell(mark, x, y, 11, true)}${text(x + 16, y + 10, label, { ...font, muted: true })}`;
          x += 16 + measure(label, font) + gap;
          return piece;
        })
        .join('');
    })
    .join('\n');

  const active = days.filter((day, index) => day.read && marks[index] !== 'future');
  const timed = active.filter((day) => day.minutes > 0).map((day) => `${dayLabel(day.date, lang)} ${day.minutes}`);
  const untimed = active.filter((day) => day.minutes === 0).map((day) => dayLabel(day.date, lang));
  const firstFuture = days.find((_, index) => marks[index] === 'future');
  const description = [
    words.heat(read, year),
    timed.length ? `${words.heatMinutes}: ${timed.join(', ')}.` : null,
    untimed.length ? `${words.heatUntimed}: ${untimed.join(', ')}.` : null,
    firstFuture ? words.heatFuture(dayLabel(firstFuture.date, lang)) : null,
  ]
    .filter(Boolean)
    .join(' ');
  return device(
    width,
    legendTop + (rows.length - 1) * 20 + 14,
    options,
    description,
    `${header('calendar', words.activity, words.activityMeta(read, year), inner, lang, true)}
${months.join('\n')}
${legend}`,
  );
}

type Item = { book: PublicBook; coverDataUri: string | null };
const ORDER = ['reading', 'finished', 'unread'] as const;

// Books by state, in the order the address listed them.
function sections(items: Item[]): { status: (typeof ORDER)[number]; items: { item: Item; index: number }[] }[] {
  return ORDER.map((status) => ({
    status,
    items: items.map((item, index) => ({ item, index })).filter(({ item }) => item.book.status === status),
  })).filter((section) => section.items.length > 0);
}

// The heading of a section: its name and count, and a hairline after them.
function sectionHead(y: number, width: number, name: string): string {
  const font: Font = { size: 15, bold: true };
  const shown = cut(name, font, width - 40);
  const end = measure(shown, font) + 12;
  return `${text(0, y, shown, font)}${end < width - 20 ? `<path class="hair" d="M${r(end)} ${y - 5}H${width}"/>` : ''}`;
}

function bookWords(book: PublicBook, look: Look & { lang: Lang }, cover = true): string {
  const words = TEXT[look.lang];
  const authors = book.authors.join(', ');
  const state =
    book.status === 'finished' && book.finishedAt
      ? words.finishedOn(dateOf(book.finishedAt, look, 'always'))
      : book.status === 'reading'
        ? `${stateOf(book).label}${book.percentEstimated ? ` (${words.estimated})` : ''}`
        : null;
  return `${whole(book.title)}${authors ? `, ${words.by} ${whole(authors)}` : ''}${state ? `, ${state}` : ''}${cover ? '' : `, ${words.noCover}`}`;
}

function emptyBooks(width: number, look: BookOptions, heading: string): string {
  const words = TEXT[look.lang];
  const inner = width - SIDES;
  return device(
    width,
    68,
    look,
    `${heading}: ${words.emptyShelf}`,
    `${booksHead(0, look, inner)}
${text(0, 64, cut(words.emptyShelf, { size: 17 }, inner), { size: 17, muted: true })}`,
  );
}

function shelfWords(heading: string, items: Item[], look: Look & { lang: Lang }): string {
  const words = TEXT[look.lang];
  return `${heading}. ${sections(items)
    .map(
      ({ status, items: shown }) =>
        `${words.sections[status]}: ${shown.map(({ item }) => bookWords(item.book, look, item.coverDataUri !== null)).join('; ')}.`,
    )
    .join(' ')}`;
}

// The running head of the books: their name, and on the right the year they
// were chosen by and how many there are, or the year alone when both do not
// fit. A heading of the caller's own takes the name's place when no year is given.
type BookOptions = Look & { lang: Lang; heading?: string; year?: number };

function booksHead(count: number, options: BookOptions, width: number): string {
  const words = TEXT[options.lang];
  const label = options.year === undefined ? (options.heading ?? words.shelf) : words.shelf;
  const labelWidth = measure(label.toLocaleUpperCase(options.lang), { size: 14, bold: true, spacing: 1.1 });
  const metas = options.year === undefined ? [words.books(count)] : [`${words.books(count)} · ${options.year}`, String(options.year)];
  const meta = metas.find((choice) => 30 + labelWidth + 14 + measure(choice, { size: 14, mono: true }) + SLACK * 14 <= width) ?? metas.at(-1)!;
  return header('shelf', label, meta, width, options.lang, true);
}

// What the books are called when read aloud.
const booksName = (options: BookOptions) =>
  options.heading ?? (options.year === undefined ? TEXT[options.lang].shelf : `${TEXT[options.lang].shelf} · ${options.year}`);

// The day a book was finished, short, and its year apart when it is not the year in view.
function finishedOn(instant: string, look: BookOptions): [string, string | null] {
  const date = new Date(instant);
  const zone = zoneOf(look);
  const year = dayKeyOf(date, zone).slice(0, 4);
  const short = formatter(look.lang, zone, { day: 'numeric', month: 'short' }).format(date);
  return [short, year === yearInView(look) ? null : year];
}

// What a book shows on the right of a row or under its cover: how far it is,
// or the day it was finished.
function stateText(book: PublicBook, look: BookOptions): string | null {
  if (book.status === 'reading') return stateOf(book).label;
  if (book.status === 'finished' && book.finishedAt) return dateOf(book.finishedAt, look);
  return null;
}

// A shelf of covers, as a reader's library shows them: in sections by state,
// each cover with its progress or the day it was finished under it.
export function shelfCard(items: Item[], options: BookOptions & { columns?: number }): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const columns = Math.max(3, Math.min(10, Math.round(options.columns ?? 6)));
  const coverW = 64;
  const gapX = 14;
  const inner = columns * coverW + (columns - 1) * gapX;
  const width = inner + SIDES;
  const heading = booksName(options);
  if (items.length === 0) return emptyBooks(Math.max(width, 380), options, heading);
  const parts: string[] = [booksHead(items.length, options, inner)];
  let y = 57;
  let bottom = y;
  for (const { status, items: shown } of sections(items)) {
    parts.push(sectionHead(y, inner, `${words.sections[status]} · ${shown.length}`));
    // A book finished in another year shows that year on a line of its own.
    const captions = shown.map(({ item }) => (item.book.status === 'finished' && item.book.finishedAt ? finishedOn(item.book.finishedAt, options) : null));
    const pitch = 96 + 30 + (captions.some((caption) => caption?.[1]) ? 12 : 0);
    let top = y + 14;
    shown.forEach(({ item, index }, position) => {
      const column = position % columns;
      if (position > 0 && column === 0) top += pitch;
      const x = column * (coverW + gapX);
      const { book } = item;
      const finished = captions[position];
      const muted: TextStyle = { size: 11, mono: true, muted: true };
      const caption =
        book.status === 'reading'
          ? `<rect class="track" x="${x}" y="${top + 103}" width="34" height="4"/><rect class="ink" x="${x}" y="${top + 103}" width="${r((34 * stateOf(book).percent) / 100)}" height="4"/>${text(x + coverW, top + 109, stateOf(book).label, { size: 11, mono: true, bold: true, anchor: 'end' })}`
          : finished
            ? `${text(x, top + 109, cut(finished[0], muted, coverW), muted)}${finished[1] ? text(x, top + 121, finished[1], muted) : ''}`
            : '';
      parts.push(`<g><title>${escapeXml(bookWords(book, options, item.coverDataUri !== null))}</title>
${coverAt(book, item.coverDataUri, `k${index}`, x, top, coverW, lang)}
${caption}</g>`);
    });
    bottom = top + pitch - 14;
    y = top + pitch + 24;
  }
  return device(width, bottom, options, shelfWords(heading, items, options), parts.join('\n'), SPINE);
}

export const shelfHeading = (lang: Lang, year: number) => TEXT[lang].finishedIn(year);

// The same books as a reader's list: in sections by state, a row for each
// with its cover, the title on up to two lines, the author, and on the right
// how far it is or the day it was finished. A book without a cover image
// leaves a dashed gap.
export function listCard(items: Item[], options: BookOptions): string {
  const lang = options.lang;
  const words = TEXT[lang];
  const width = 460;
  const inner = width - SIDES;
  const heading = booksName(options);
  if (items.length === 0) return emptyBooks(width, options, heading);
  const parts: string[] = [booksHead(items.length, options, inner)];
  const clips: Clips = { next: 0 };
  let y = 57;
  let bottom = y;
  for (const { status, items: shown } of sections(items)) {
    parts.push(sectionHead(y, inner, `${words.sections[status]} · ${shown.length}`));
    let top = y + 13;
    for (const { item, index } of shown) {
      const { book } = item;
      const state = stateText(book, options);
      const stateFont: TextStyle = { size: 16, mono: true, bold: book.status === 'reading', anchor: 'end' };
      const right = Math.max(book.status === 'reading' ? 65 : 0, state ? measure(state, stateFont) : 0);
      const room = inner - 43 - (right ? right + 14 : 0);
      const lines = wrap(book.title, 16, room, 2, 'bold');
      const authors = book.authors.join(', ');
      const authorY = top + 17 + (lines.length - 1) * 19 + 20;
      const progress =
        book.status === 'reading'
          ? `\n<rect class="track" x="${inner - 65}" y="${top + 30}" width="65" height="4"/><rect class="ink" x="${inner - 65}" y="${top + 30}" width="${r((65 * stateOf(book).percent) / 100)}" height="4"/>`
          : '';
      parts.push(`<g><title>${escapeXml(bookWords(book, options, item.coverDataUri !== null))}</title>
${coverAt(book, item.coverDataUri, `l${index}`, 1, top, 29, lang, true)}
${lines.map((line, n) => clipped(clips, 43, top + 17 + n * 19, line, { size: 16, bold: true, spacing: -0.25 }, room, rightToLeft(book.title))).join('\n')}
${authors ? clipped(clips, 43, authorY, cut(authors, { size: 14 }, room), { size: 14, muted: true }, room, rightToLeft(authors)) : ''}${state ? `\n${text(inner, top + 21, state, stateFont)}` : ''}${progress}</g>`);
      bottom = Math.max(top + 45, authors ? authorY + 4 : 0);
      top += 55 + (lines.length - 1) * 19;
    }
    y = top + 10;
  }
  return device(width, bottom, options, shelfWords(heading, items, options), parts.join('\n'), SPINE);
}

// Reading time: how long a book takes and when the reading happens. Its words
// live here rather than in TEXT so the card stays a self-contained addition.
const TIME_TEXT = {
  en: {
    heading: 'Reading time',
    all: 'all time',
    full: (year: number | null) => (year === null ? 'Reading time, all time' : `Reading time in ${year}`),
    daysPerBook: 'days per book',
    hoursPerBook: 'hours per book',
    perDay: 'min per day read',
    session: 'Average session',
    longest: 'Longest',
    total: 'Total',
    sessions: 'Sessions',
    hourOfDay: 'Time of day',
    hours: (from: string, to: string) => `mostly ${from}–${to}`,
    weekdays: ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'],
    weekday: (name: string) => `busiest on ${name}`,
    nothing: 'No reading time measured yet',
  },
  es: {
    heading: 'Tiempo de lectura',
    all: 'siempre',
    full: (year: number | null) => (year === null ? 'Tiempo de lectura, desde siempre' : `Tiempo de lectura en ${year}`),
    daysPerBook: 'días por libro',
    hoursPerBook: 'horas por libro',
    perDay: 'min por día leído',
    session: 'Sesión media',
    longest: 'La más larga',
    total: 'Total',
    sessions: 'Sesiones',
    hourOfDay: 'Hora del día',
    hours: (from: string, to: string) => `sobre todo de ${from} a ${to}`,
    weekdays: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'],
    weekday: (name: string) => `más los ${name}`,
    nothing: 'Todavía no hay tiempo de lectura medido',
  },
} as const;

// A dash when there is nothing to show; one decimal only for small numbers,
// unless asked.
function amount(value: number | null, lang: Lang, digits?: number): string {
  return value === null ? '–' : number(value, lang, digits);
}

export function timeCard(report: TimeReport, options: Look & { lang: Lang }): string {
  const lang = options.lang;
  const words = TIME_TEXT[lang];
  const width = 460;
  const inner = width - SIDES;
  const perBook = report.books.averageMinutesPerBook;
  const metrics = [
    // To a tenth, as the year card and the API give it.
    { value: amount(report.books.averageDaysToFinish, lang, 1), label: words.daysPerBook, size: 39 },
    { value: amount(perBook === null ? null : perBook / 60, lang), label: words.hoursPerBook, size: 39 },
    { value: amount(report.averages.minutesPerReadingDay, lang), label: words.perDay, size: 39 },
  ];
  const { peakHour, busiestWeekday, byWeekday, byHour } = report.rhythm;
  const clock = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00`;
  const weekday = words.weekdays[byWeekday.findIndex((slot) => slot.weekday === busiestWeekday)];
  const when = [peakHour === null ? null : words.hours(clock(peakHour), clock(peakHour + 1)), weekday ? words.weekday(weekday) : null].filter(
    Boolean,
  ) as string[];
  const heading = words.full(report.period.year);
  let body = `${header('clock', words.heading, report.period.year === null ? words.all : String(report.period.year), inner, lang, true)}
${figures(metrics, [0, 118, 236], inner, 78)}
<path class="hair" d="M0 119H${inner}"/>`;
  let bottom: number;
  // The ledger, as the card shows it and as it reads aloud.
  const session = report.averages.sessionMinutes;
  const longest = report.longestSession?.minutes ?? null;
  const entries: Entry[][] = [
    [
      { name: words.session, value: session === null ? '–' : `${session} min` },
      ...(longest === null ? [] : [{ name: words.longest, value: duration(longest) }]),
    ],
    [
      { name: words.total, value: duration(report.minutes) },
      { name: words.sessions, value: String(report.sessions) },
    ],
  ];
  if (report.minutes > 0) {
    const most = Math.max(...byHour.map((slot) => slot.minutes));
    const rows = ledger(entries, 147, inner);
    const y = rows.last;
    const pitch = inner / 24;
    const bars = byHour
      .map((slot, hour) => {
        const x = hour * pitch + (pitch - 10) / 2;
        const height = slot.minutes > 0 ? r(Math.max(2.5, (40 * slot.minutes) / most)) : 0;
        const bar = height ? `<rect class="ink" x="${r(x)}" y="${r(y + 95 - height)}" width="10" height="${height}" rx="1"/>` : '';
        const label = hour % 6 === 0 ? text(x + 5, y + 111, String(hour), { size: 11, mono: true, bold: true, muted: true, anchor: 'middle' }) : '';
        return bar + label;
      })
      .join('');
    // The busiest hour and weekday, or the hour alone where both do not fit.
    const titleFont: TextStyle = { size: 15, bold: true };
    const metaFont: TextStyle = { size: 14, muted: true, anchor: 'end' };
    const room = inner - measure(words.hourOfDay, titleFont) - 16;
    const hours = peakHour === null ? null : `${clock(peakHour)}–${clock(peakHour + 1)}`;
    const meta = hours ? ([weekday ? `${hours} · ${weekday}` : null, hours].find((choice) => choice && fitsIn(choice, metaFont, room)) ?? hours) : '';
    body += `
${rows.svg}
<path class="hair" d="M0 ${y + 17}H${inner}"/>
${text(0, y + 42, words.hourOfDay, titleFont)}${meta ? text(inner, y + 42, meta, metaFont) : ''}
${bars}
<path class="hair" d="M0 ${y + 95}H${inner}"/>`;
    bottom = y + 115;
  } else {
    body += `\n${text(0, 148, cut(words.nothing, { size: 15 }, inner), { size: 15, muted: true })}`;
    bottom = 152;
  }
  const line = report.minutes > 0 ? when.join(', ') : words.nothing;
  const ledgerWords = report.minutes > 0 ? ` ${entries.flat().map(({ name, value }) => `${name}: ${value}.`).join(' ')}` : '';
  return device(
    width,
    bottom,
    options,
    `${heading}: ${metrics.map(({ value, label }) => `${value} ${label}`).join(', ')}.${ledgerWords} ${line.charAt(0).toUpperCase() + line.slice(1)}.`,
    body,
  );
}
