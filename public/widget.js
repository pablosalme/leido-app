// leido widget. Usage:
//   <script src="https://your-tracker.example/widget.js" crossorigin="anonymous" defer></script>
//   <leido-widget view="current"></leido-widget>
// Attributes: view = current | stats | heatmap | books | all (default: current)
//             layout = grid | list, for the books view
//             theme = auto | light | dark, lang = en | es, src = tracker origin
//             frame = 0 shows the screen without the reader around it
(() => {
  const origin = new URL(document.currentScript?.src || location.href).origin;
  // The static demo supplies local asset paths here at build time.
  /* tracker:paths */
  const dashboardUrl = (base) => `${base}/api/dashboard`;
  const coverUrl = (base, asin) => `${base}/cover/${encodeURIComponent(asin)}`;
  /* /tracker */
  const VIEWS = ['current', 'stats', 'heatmap', 'books'];
  const LIMIT = 12;

  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const TEXT = {
    en: {
      loading: 'Loading…',
      unavailable: 'Reading data is unavailable right now',
      labels: { current: 'Reading now', stats: 'My year', heatmap: 'Activity', books: 'Books' },
      lastRead: 'Last read',
      nothing: 'Not reading anything right now',
      leftLead: () => 'About',
      leftValue: (time) => `${time} left`,
      progress: 'Progress',
      about: (percent) => `about ${percent}`,
      started: 'Started',
      pace: 'Pace',
      perHour: (value) => `${value}%/h`,
      week: 'Last 7 days',
      weekTime: (time) => `${time} of reading`,
      weekNone: 'No reading',
      weekUntimed: (count) => `${plural(count, 'day', 'days')} untimed`,
      noReading: 'no reading',
      untimedDay: 'read, time not measured',
      booksDone: (count) => (count === 1 ? 'book finished' : 'books finished'),
      daysRead: (count) => (count === 1 ? 'day read' : 'days read'),
      timeRead: 'of reading',
      streak: (count) => (count ? `${count}-day streak` : 'No streak right now'),
      record: (count) => `Best this year: ${plural(count, 'day', 'days')}`,
      readingDays: (count) => plural(count, 'reading day', 'reading days'),
      activity: (count, year) => `${plural(count, 'day', 'days')} · ${year}`,
      legend: { future: 'future', untimed: 'untimed' },
      inProgress: 'In progress',
      finishedGroup: 'Finished',
      finished: 'finished',
      finishedOn: 'finished',
      empty: 'No books yet',
      by: 'by',
      percent: (value) => `${value}%`,
      months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      monthsInDates: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      initials: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
      weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    },
    es: {
      loading: 'Cargando…',
      unavailable: 'Los datos de lectura no están disponibles ahora',
      labels: { current: 'Leyendo', stats: 'Mi año', heatmap: 'Actividad', books: 'Lecturas' },
      lastRead: 'Última lectura',
      nothing: 'Ahora mismo no estoy leyendo nada',
      leftLead: (minutes) => (minutes >= 60 ? 'Quedan unas' : 'Quedan unos'),
      leftValue: (time) => time,
      progress: 'Progreso',
      about: (percent) => `alrededor del ${percent}`,
      started: 'Inicio',
      pace: 'Ritmo',
      perHour: (value) => `${value} %/h`,
      week: 'Últimos 7 días',
      weekTime: (time) => `${time} de lectura`,
      weekNone: 'Sin lectura',
      weekUntimed: (count) => `${plural(count, 'día', 'días')} sin medir`,
      noReading: 'sin lectura',
      untimedDay: 'leído, sin tiempo medido',
      booksDone: (count) => (count === 1 ? 'libro leído' : 'libros leídos'),
      daysRead: (count) => (count === 1 ? 'día leído' : 'días leídos'),
      timeRead: 'de lectura',
      streak: (count) => (count ? `Racha de ${plural(count, 'día', 'días')}` : 'Sin racha ahora'),
      record: (count) => `Mejor del año: ${plural(count, 'día', 'días')}`,
      readingDays: (count) => plural(count, 'día de lectura', 'días de lectura'),
      activity: (count, year) => `${plural(count, 'día', 'días')} · ${year}`,
      legend: { future: 'futuro', untimed: 'sin medir' },
      inProgress: 'En curso',
      finishedGroup: 'Terminados',
      finished: 'terminado',
      finishedOn: 'terminado el',
      empty: 'Todavía no hay libros',
      by: 'de',
      percent: (value) => `${value} %`,
      months: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
      monthsInDates: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
      monthNames: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
      initials: ['L', 'M', 'X', 'J', 'V', 'S', 'D'],
      weekdays: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
    },
  };

  // The screen of an e-ink reader: a dark bezel with its light and page-turn
  // keys, paper-grey glass and black type. The bezel is painted only around
  // the screen, so a transparent screen shows the page: as inset bands of
  // flat colour everywhere, and as a masked gradient ring where masks can
  // be composited. Sizes are in `--u`, one unit of a
  // 374-wide screen, so the whole page scales with the space it is given.
  // Ink is drawn in currentColor, so `--fg: inherit` takes the page's text color.
  const u = (n) => `calc(${n} * var(--u))`;
  const at = (min, n) => `max(${min}px, ${u(n)})`;
  const MONO = 'Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace';
  const LIGHT = '--bg:#e3e5dc;--fg:#141615;--muted:#393d38;--border:#8e948c;--track:#bfc3bb;--idle:#71756f;--accent:#0e7770;--shade:rgba(40,50,35,.07);--cover-filter:grayscale(1) contrast(1.04)';
  const DARK = '--bg:#232726;--fg:#f1f0df;--muted:#cbccbf;--border:#81847c;--track:#434744;--idle:#797d77;--accent:#ebae60;--shade:rgba(0,0,0,.22);--cover-filter:grayscale(1) brightness(.85)';
  const GRAIN = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='128' height='128'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Cpath d='M0 0h128v128H0z' filter='url(%23g)'/%3E%3C/svg%3E\")";
  const CLAMP2 = 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere';
  const ELLIPSIS = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  const HATCH = 'repeating-linear-gradient(135deg,currentColor 0 1.5px,transparent 1.5px 3.5px)';
  const CSS = `
:host{all:initial;display:block;min-width:0;max-width:100%;font:15px/1.35 Arial,Helvetica,"Liberation Sans","Nimbus Sans",sans-serif;color:var(--fg);${LIGHT}}
:host([hidden]){display:none}
:host([theme=dark]){${DARK}}
@media (prefers-color-scheme:dark){:host(:not([theme=light])){${DARK}}}
*,::before,::after{box-sizing:border-box}
p,ul{margin:0;padding:0}
ul{list-style:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.strut{height:0;overflow:hidden;visibility:hidden;font-size:0;line-height:0}
.strut i{display:inline-block;width:23px}
.frame{container:frame/inline-size;width:100%;max-width:460px;padding-bottom:16px}
.device{--top:19px;--right:43px;--bottom:24px;--left:19px;--radius:32px;position:relative;direction:ltr;unicode-bidi:isolate;border:2px solid #44484c;border-radius:var(--radius);padding:var(--top) var(--right) var(--bottom) var(--left);box-shadow:0 3px 1px #080809,0 15px 26px -10px rgba(0,0,0,.4),inset 0 1px rgba(255,255,255,.26),inset 0 calc(var(--top) + 4px) #232528,inset 0 calc(-4px - var(--bottom)) #232528,inset calc(var(--left) + 4px) 0 #232528,inset calc(-4px - var(--right)) 0 #232528}
@supports (mask-composite:exclude) or (-webkit-mask-composite:xor){
.device::before{content:"";position:absolute;inset:0;border-radius:calc(var(--radius) - 2px);padding:calc(var(--top) + 4px) calc(var(--right) + 4px) calc(var(--bottom) + 4px) calc(var(--left) + 4px);background:linear-gradient(115deg,#35383b,#16181a 65%,#282a2d);box-shadow:inset 0 1px rgba(255,255,255,.26);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
}
.led{position:absolute;top:48px;right:19px;width:4px;height:4px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 1px #111,inset 0 1px rgba(255,255,255,.55)}
.keys{position:absolute;right:12px;top:min(50%,260px);transform:translateY(-50%);display:flex;flex-direction:column;gap:10px;width:14px;height:min(136px,46%)}
.keys i{flex:1;border:1px solid #0b0b0b;border-radius:10px;background:linear-gradient(90deg,#545858,#171a1a);box-shadow:0 1px rgba(255,255,255,.2)}
.keys i+i{background:#2c2f31;box-shadow:none}
@container frame (max-width:400px){
.device{--top:11px;--right:22px;--bottom:14px;--left:10px;--radius:20px}
.led{top:30px;right:9px}
.keys{right:5px;width:9px;gap:8px;height:min(98px,46%)}
}
:host([frame="0"]) .frame{padding-bottom:0}
:host([frame="0"]) .device{border:0;border-radius:0;padding:0;box-shadow:none}
:host([frame="0"]) .device::before,:host([frame="0"]) .led,:host([frame="0"]) .keys{display:none}
:host([frame="0"]) .screen{box-shadow:none}
.screen{container:screen/inline-size;position:relative;overflow:hidden;border-radius:11px;padding:22px calc(4.5% + 4px);background:linear-gradient(125deg,var(--shade),transparent 46%,var(--shade)) var(--bg);color:var(--fg);box-shadow:0 0 0 2px #0e0e0e,inset 0 2px 6px rgba(0,0,0,.19);forced-color-adjust:none;--u:clamp(.55px,calc(100cqi / 374),1px)}
@supports not (container-type:inline-size){.screen{--u:.9px}}
.screen::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.035;background-image:${GRAIN}}
.mono{font-family:${MONO}}
.head{display:flex;flex-wrap:wrap;align-items:center;gap:4px ${u(8)};padding-bottom:${u(9)};margin-bottom:${u(19)};border-bottom:max(1px,${u(1.35)}) solid}
.head svg{flex:none;width:max(14px,${u(22)});height:max(14px,${u(22)});fill:none;stroke:currentColor;stroke-width:1.65;stroke-linejoin:round}
.label{font-weight:700;font-size:${at(11, 14)};line-height:1.2;letter-spacing:.08em;text-transform:uppercase}
.aside{margin-left:auto;font-size:${at(11, 14)};line-height:1.2;color:var(--muted);text-align:right}
.note{font-size:${at(13, 16)};color:var(--muted)}
.wait{animation:wait 1.4s steps(2,jump-none) infinite alternate}
@keyframes wait{to{opacity:.45}}
.sec.ready{animation:ink .3s steps(3,end)}
@keyframes ink{from{opacity:.2}}
.sec+.sec{margin:${u(26)} -4px 0;padding:${u(22)} 4px 0;border-top:2px solid}
.now{display:grid;grid-template-columns:${u(96)} minmax(0,1fr);column-gap:${u(20)}}
.now>.cover{align-self:start}
.cover{position:relative;display:block;aspect-ratio:2/3;background:var(--track);box-shadow:${u(1.6)} ${u(2.5)} ${u(4)} rgba(0,0,0,.3)}
.cover img{display:block;width:100%;height:100%;object-fit:cover;filter:var(--cover-filter)}
.cover::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 .8px rgba(0,0,0,.27);background:linear-gradient(90deg,rgba(0,0,0,.4),rgba(255,255,255,.25) 2%,rgba(0,0,0,.12) 4.2%,rgba(0,0,0,.27) 6.3%,rgba(255,255,255,.18) 8.2%,rgba(255,255,255,0) 14%,rgba(0,0,0,0) 94%,rgba(0,0,0,.1))}
.cover.none{background:none;box-shadow:none;border:1px dashed var(--muted)}
.cover.none::after{inset:50% 30% auto;height:1px;background:var(--muted);box-shadow:none}
.info{display:flex;flex-direction:column;min-width:0}
.title{font-weight:700;font-size:${at(17, 26)};line-height:1.12;letter-spacing:-.03em;${CLAMP2}}
.author{margin-top:${u(4)};font-size:${at(13, 17)};color:var(--muted);${ELLIPSIS}}
.reading{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:${u(4)} ${u(12)};margin-top:auto;padding-top:${u(14)}}
.pct{font-weight:700;font-size:${at(30, 49)};line-height:.9;letter-spacing:-.04em;white-space:nowrap}
.left{margin-left:auto;text-align:right;line-height:1.15}
.left span{display:block;font-size:${at(12, 14)};color:var(--muted)}
.left b{display:block;font-size:${at(15, 22)};letter-spacing:-.02em;white-space:nowrap}
.scale{position:relative;height:max(6px,${u(8)});margin-top:${u(16)};border:1px solid;background:var(--track)}
.scale .fill{position:absolute;left:-1px;top:-1px;bottom:-1px;background:currentColor}
.scale.est .fill{background:${HATCH};box-shadow:inset -1.5px 0 currentColor}
.tick{position:absolute;top:0;width:1px;height:50%;margin-left:-.5px;background:currentColor}
.tick.on{background:var(--bg)}
.scale.est .tick.on{background:currentColor}
.cursor{position:absolute;bottom:calc(100% + ${u(2)});width:max(8px,${u(10)});height:max(5px,${u(6)});transform:translateX(-50%);background:currentColor;clip-path:polygon(0 0,100% 0,50% 100%)}
.more{margin-top:${u(20)};padding-top:${u(14)};border-top:1px solid}
.facts{display:flex;flex-wrap:wrap;justify-content:space-between;gap:${u(2)} ${u(16)};font-size:${at(12, 15)};color:var(--muted)}
.facts .pace{margin-left:auto}
.facts+.week{margin-top:${u(18)}}
.week{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:${u(10)} ${u(14)}}
.week .k{font-weight:700;font-size:${at(12, 15)}}
.week .v{font-size:${at(12, 14)};color:var(--muted)}
.bars{display:flex;gap:${u(8.8)};margin-left:auto}
.day{display:flex;flex-direction:column;align-items:center;width:max(14px,${u(20)})}
.slot{display:flex;align-items:flex-end;justify-content:center;width:100%;height:max(16px,${u(22)})}
.slot i{display:block;width:100%;border-radius:1px;background:currentColor}
.slot i.zero{height:max(1.5px,${u(2)});background:var(--idle)}
.slot i.untimed{width:max(6px,${u(8)});height:max(6px,${u(8)});border-radius:50%}
.day b{margin-top:${u(7)};font-family:${MONO};font-size:${at(10, 13)};font-weight:600;line-height:1;color:var(--muted)}
@container screen (max-width:260px){.week>div{flex:1 1 100%}.bars{flex:1;justify-content:space-between;margin-left:0}}
.figs{display:flex;flex-wrap:wrap;align-items:flex-end;gap:${u(12)} ${u(16)}}
.fig{min-width:${u(92)}}
.fig b{display:block;font-size:${at(28, 39)};line-height:1;letter-spacing:-.03em;white-space:nowrap}
.fig.long b{font-size:${at(26, 34)}}
.fig span{display:block;margin-top:${u(6)};font-size:${at(12, 15)};color:var(--muted)}
@container screen (max-width:266px){.fig{flex:1 1 0;min-width:auto}.fig b{font-size:24px}.fig.long b{font-size:21px}}
.streak{margin-top:${u(18)};font-size:${at(13, 16)};font-weight:700}
.streak span{font-weight:400;color:var(--muted)}
.months{display:grid;grid-template-columns:repeat(auto-fill,minmax(max(78px,${u(96)}),1fr));gap:${u(18)} ${u(22)}}
.mh{display:flex;justify-content:space-between;align-items:baseline;gap:4px}
.mh b{font-size:${at(13, 16)}}
.mh span{font-size:${at(11, 15)};color:var(--muted)}
.wd,.cells{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));column-gap:${u(5.3)}}
.wd{margin:${u(5)} 0 ${u(6)};font-size:${at(8, 11)};line-height:1;text-align:center;color:var(--muted)}
.cells{row-gap:${u(2)}}
.c{position:relative;display:block;aspect-ratio:1;border-radius:1px;background:var(--idle)}
.c.lo{box-shadow:inset 0 0 0 max(1.2px,${u(1.65)}) currentColor}
.c.mid{border-radius:0;background:linear-gradient(to bottom right,var(--idle) 50%,currentColor 50%)}
.c.hi{background:currentColor}
.c.un{background:radial-gradient(circle closest-side,currentColor 50%,transparent 58%) var(--idle)}
.c.fut{background:none}
.c.fut::before{content:"";position:absolute;left:20%;right:20%;top:50%;height:max(1px,${u(1.3)});background:var(--idle)}
.legend{display:flex;flex-wrap:wrap;gap:${u(6)} ${u(14)};margin-top:${u(20)};font-size:${at(11, 13)}}
.legend em{font-style:normal;color:var(--muted)}
.legend span{display:inline-flex;align-items:center;gap:${u(5)}}
.legend .c{width:max(9px,${u(11)})}
.group{display:flex;align-items:center;gap:${u(12)};margin-bottom:${u(12)};font-size:${at(13, 15)};font-weight:700}
.group::after{content:"";flex:1;height:1px;background:var(--border)}
ul+.group{margin-top:${u(18)}}
.row{display:grid;grid-template-columns:max(24px,${u(29)}) minmax(0,1fr) auto;column-gap:${u(13)};align-items:start;padding:${u(5)} 0 ${u(9)}}
.t{font-weight:700;font-size:${at(14, 16)};line-height:1.2;letter-spacing:-.015em;${CLAMP2}}
.a{margin-top:${u(3)};font-size:${at(12, 14)};color:var(--muted);${ELLIPSIS}}
.state{padding-top:${u(2)};font-family:${MONO};font-size:${at(12, 16)};text-align:right;white-space:nowrap}
.state.num{font-weight:700}
.mini{position:relative;height:max(3px,${u(4)});margin-top:${u(5)};background:var(--track)}
.row .mini{width:max(48px,${u(65)});margin-left:auto}
.mini i{position:absolute;left:0;top:0;bottom:0;background:currentColor}
.mini.est i{background:${HATCH};box-shadow:inset -1.5px 0 currentColor}
.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(max(64px,${u(76)}),1fr));gap:${u(18)} ${u(14)}}
.tile{min-width:0}
.tile .mini{margin-top:${u(9)}}
.tile .t{margin-top:${u(7)};font-size:${at(12, 13.5)}}
.tile .state{padding-top:${u(3)};font-size:${at(11, 13)};text-align:left;color:var(--muted)}
.tile .state:not(.num){white-space:normal}
.tile .state.num{color:var(--fg)}
@media (prefers-reduced-motion:reduce){*,::before,::after{animation:none!important;transition:none!important}}
`;

  // One stylesheet for every widget on the page. A constructed sheet is not
  // inline CSS, so a strict Content-Security-Policy on the host page lets it
  // through; a <style> element is the fallback.
  let shared = null;
  const adoptStyles = (root) => {
    try {
      shared ??= new CSSStyleSheet();
      if (!shared.cssRules.length) shared.replaceSync(CSS);
      root.adoptedStyleSheets = [shared];
      return true;
    } catch {
      return false;
    }
  };

  // A wrong `src` can answer 200 with something else entirely. The answer is
  // checked before it is drawn, so it shows as unavailable rather than as
  // made-up emptiness or NaN.
  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const isCount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const isNumberOrNull = (value) => value === null || value === undefined || (typeof value === 'number' && Number.isFinite(value));
  const isInstantOrNull = (value) => value === null || value === undefined || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
  const isBook = (book) =>
    isObject(book) &&
    typeof book.asin === 'string' &&
    typeof book.title === 'string' &&
    Array.isArray(book.authors) &&
    book.authors.every((author) => typeof author === 'string') &&
    ['unread', 'reading', 'finished'].includes(book.status) &&
    isNumberOrNull(book.percent) &&
    isNumberOrNull(book.percentPerHour) &&
    isNumberOrNull(book.minutesLeft) &&
    ['startedAt', 'finishedAt', 'lastReadAt'].every((key) => isInstantOrNull(book[key]));
  const isDate = (value) =>
    typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
  const isDateOrNull = (value) => value === null || isDate(value);
  // A day as the calendar gives it: `read` true or false (or, failing that, a
  // count of sessions), and no minutes on a day without reading.
  const isDay = (day) => {
    if (!isObject(day) || !isDate(day.date)) return false;
    const sessions = day.sessions;
    if (sessions !== undefined && !(Number.isInteger(sessions) && sessions >= 0)) return false;
    if (day.read !== undefined && typeof day.read !== 'boolean') return false;
    if (day.read === undefined && sessions === undefined) return false;
    const read = day.read ?? sessions > 0;
    return isCount(day.minutes) && (read || (day.minutes === 0 && !(sessions > 0)));
  };
  // Every day of the year, in order: a day missing would shift every later one.
  const daysInYear = (year) => (new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29 ? 366 : 365);
  const isYearOfDays = (days, year) =>
    Array.isArray(days) && days.length === daysInYear(year) && days.every((day, index) => isDay(day) && day.date === addDays(`${year}-01-01`, index));
  const isTime = (value) => value === null || (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  const isDates = (dates) =>
    isObject(dates) &&
    Object.values(dates).every(
      (entry) => isObject(entry) && ['startedDay', 'finishedDay', 'lastReadDay'].every((key) => isDateOrNull(entry[key])) && isTime(entry.lastReadTime),
    );
  // One moment of the tracker, today and every day in its
  // time zone, the year, the book read now, the year's figures and calendar,
  // the last seven days, the latest books and the days of each of them.
  const isDashboard = (answer) =>
    isObject(answer) &&
    isDate(answer.today) &&
    answer.year === Number(answer.today.slice(0, 4)) &&
    (answer.current === null || isBook(answer.current)) &&
    isObject(answer.stats) &&
    answer.stats.year === answer.year &&
    ['booksFinished', 'daysRead', 'minutesRead', 'currentStreak', 'longestStreak'].every((key) => isCount(answer.stats[key])) &&
    isObject(answer.calendar) &&
    answer.calendar.year === answer.year &&
    isYearOfDays(answer.calendar.days, answer.year) &&
    Array.isArray(answer.lastWeek) &&
    answer.lastWeek.length === 7 &&
    answer.lastWeek.every((day, index) => isDay(day) && day.date === addDays(answer.today, index - 6)) &&
    Array.isArray(answer.recent) &&
    answer.recent.every(isBook) &&
    isDates(answer.dates);

  // Every view is drawn from one answer of the tracker: one
  // moment of it, with every day already worked out in its time zone, so no
  // two parts of a widget can disagree and the browser never works out a day.
  // Widgets on one address that load together, before the page's scripts go
  // on, share that request; a load that starts later asks again. The
  // browser's cache is skipped, and no cookies go to another address.
  let batch = null;
  const dashboardOf = (base) => {
    if (!batch) {
      const fresh = new Map();
      batch = fresh;
      queueMicrotask(() => {
        if (batch === fresh) batch = null;
      });
    }
    const url = dashboardUrl(base);
    let promise = batch.get(url);
    if (!promise) {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined;
      promise = fetch(url, { signal, cache: 'no-store' })
        .then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          return response.json();
        })
        .then((answer) => {
          if (!isDashboard(answer)) throw new Error('not an answer of Leído');
          return answer;
        });
      batch.set(url, promise);
    }
    return promise;
  };

  // Nodes are built one by one and text is always set as text, so a book
  // title can never become markup.
  const h = (tag, props, ...children) => {
    const node = document.createElement(tag);
    if (typeof props === 'string') node.className = props;
    else if (props) {
      for (const [name, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) continue;
        if (name === 'class') node.className = value;
        else if (name === 'style') for (const [key, part] of Object.entries(value)) node.style.setProperty(key, part);
        else node.setAttribute(name, String(value));
      }
    }
    for (const child of children.flat(Infinity)) {
      if (child !== null && child !== undefined && child !== false) node.append(child);
    }
    return node;
  };

  const ICONS = {
    current: 'M1 3Q6 1 11 5Q16 1 21 3V17Q16 15 11 19Q6 15 1 17ZM11 5V19',
    stats: 'M2 19V12H5V19ZM10 19V3H13V19ZM18 19V8H21V19Z',
    heatmap: 'M1 5H21V20H1ZM1 10H21M6 2V7M16 2V7',
    books: 'M1 3H5V19H1ZM8 3H12V19H8ZM15 4L18 3L22 18L19 19Z',
  };
  const SVG = 'http://www.w3.org/2000/svg';
  const icon = (view) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 23 22');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICONS[view]);
    path.setAttribute('transform', 'translate(0.5 1)');
    svg.append(path);
    return svg;
  };

  // Days come from the tracker already worked out in its time zone; here
  // they are only counted and named, from their dates, never from an instant.
  const addDays = (day, amount) => {
    const date = new Date(`${day}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  };
  // 0 is Monday.
  const weekdayOf = (day) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  const shortDate = (day, text, withYear) => {
    const [year, month, date] = day.split('-').map(Number);
    // Day and month stay together; a line may only break before the year.
    return `${date}\u00a0${text.monthsInDates[month - 1]}${withYear ? ` ${year}` : ''}`;
  };
  const longDate = (day, text) => {
    const [, month, date] = day.split('-').map(Number);
    return `${date} ${text.monthNames[month - 1]}`;
  };

  const duration = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const rest = Math.round(minutes % 60);
    if (!hours) return `${rest} min`;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  };
  const durationShort = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const rest = Math.round(minutes % 60);
    if (!hours) return `${rest}m`;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  };
  const clampPercent = (value) => Math.max(0, Math.min(100, Math.round(value ?? 0)));
  const wasRead = (day) => Boolean(day && (day.read ?? day.sessions > 0));

  // What the dashboard says, ready to draw. A day of a book is named only
  // when it has come and the calendar does not show it without reading;
  // otherwise that detail is left out rather than contradict the calendar.
  const drawable = (answer) => {
    const marks = new Map([...answer.calendar.days, ...answer.lastWeek].map((day) => [day.date, day]));
    const named = (day) => (day && day <= answer.today && (!marks.has(day) || wasRead(marks.get(day))) ? day : null);
    const datesOf = (book) => {
      const entry = answer.dates[book.asin] ?? {};
      return {
        started: named(entry.startedDay ?? null),
        finished: named(entry.finishedDay ?? null),
        lastRead: named(entry.lastReadDay ?? null),
        lastReadTime: entry.lastReadTime ?? null,
      };
    };
    return { ...answer, datesOf };
  };

  class LeidoWidget extends HTMLElement {
    static observedAttributes = ['view', 'theme', 'lang', 'src', 'layout'];

    // One answer per load, and one rule: a widget draws and keeps only the
    // answer of its latest load, for the `src` it still has, arriving while
    // it is on the page. Every view is drawn from that answer, so a change of
    // view, language, layout or theme draws it again without asking; a new
    // `src` clears the screen at once and asks.
    #run = 0;
    #queued = false;
    #changed = new Set();
    #screen = null;
    // The accepted answer and its address.
    #answer = null;
    // The address a load is on its way for, and the one whose load failed.
    #loading = null;
    #failed = null;
    // What the screen shows now, so the same drawing is not done twice.
    #look = null;

    connectedCallback() {
      if (!this.root) {
        this.root = this.attachShadow({ mode: 'open' });
        const styled = adoptStyles(this.root);
        this.#screen = h('div', 'screen');
        const device = h(
          'div',
          'device',
          h('i', { class: 'led', 'aria-hidden': 'true' }),
          h('i', { class: 'keys', 'aria-hidden': 'true' }, h('i'), h('i')),
          this.#screen,
        );
        // The strut gives the widget its natural width, 460 px, without making
        // that a minimum: the frame itself is sized by its container.
        const strut = h('div', { class: 'strut', 'aria-hidden': 'true' }, Array.from({ length: 20 }, () => [h('i'), ' ']));
        this.root.append(...(styled ? [] : [h('style', null, CSS)]), strut, h('div', 'frame', device));
      }
      this.#changed.add('connected');
      this.#schedule();
    }

    attributeChangedCallback(name, previous, value) {
      if (!this.root || previous === value) return;
      this.#changed.add(name);
      this.#schedule();
    }

    get base() {
      return (this.getAttribute('src') || origin).replace(/\/+$/, '');
    }

    // Several changes together cause one update.
    #schedule() {
      if (this.#queued) return;
      this.#queued = true;
      queueMicrotask(() => {
        this.#queued = false;
        const changed = [...this.#changed];
        this.#changed.clear();
        if (this.isConnected) this.#update(changed);
      });
    }

    // What the attributes ask for now.
    #want() {
      const view = (this.getAttribute('view') || 'current').trim();
      const views = view === 'all' ? VIEWS : [VIEWS.includes(view) ? view : 'current'];
      const lang = this.getAttribute('lang') === 'es' ? 'es' : 'en';
      const layout = this.getAttribute('layout') === 'list' ? 'list' : 'grid';
      return { base: this.base, views, lang, layout, look: `${views.join()} ${lang} ${layout}` };
    }

    #update(changed) {
      const want = this.#want();
      // Drawn again from the answer already here.
      if (this.#answer?.base === want.base) {
        this.#draw(want);
        return;
      }
      // A load on its way draws with the attributes of the moment it arrives.
      if (this.#loading === want.base) {
        this.#notice(want, 'loading');
        return;
      }
      // The notice again, as the attributes ask now, without asking again;
      // put back on the page, the widget tries again.
      if (this.#failed === want.base && !changed.includes('connected')) {
        this.#notice(want, 'unavailable');
        return;
      }
      void this.#load(want);
    }

    async #load(want) {
      const run = ++this.#run;
      const { base } = want;
      // What was shown for another address goes at once.
      this.#answer = null;
      this.#failed = null;
      this.#loading = base;
      this.#notice(want, 'loading');
      let data = null;
      try {
        data = drawable(await dashboardOf(base));
      } catch {
        data = null;
      }
      // Only the latest load, for the address still asked for, of a widget on the page.
      if (run !== this.#run) return;
      this.#loading = null;
      if (!this.isConnected || this.base !== base) return;
      if (data) {
        // A new answer is always drawn, whatever was on screen.
        this.#answer = { base, data };
        this.#look = null;
        this.#draw(this.#want());
      } else {
        this.#failed = base;
        this.#notice(this.#want(), 'unavailable');
      }
    }

    #draw(want) {
      if (this.#look === want.look) return;
      const { data, base } = this.#answer;
      const text = TEXT[want.lang];
      const context = { lang: want.lang, text, today: data.today, layout: want.layout };
      const draw = { current: this.#current, stats: this.#stats, heatmap: this.#heatmap, books: this.#books };
      let sections;
      try {
        sections = want.views.map((name) => draw[name].call(this, data, context));
      } catch {
        this.#answer = null;
        this.#failed = base;
        this.#notice(want, 'unavailable');
        return;
      }
      for (const section of sections) section.classList.add('ready');
      this.#screen.removeAttribute('aria-busy');
      this.#screen.replaceChildren(...sections);
      this.#look = want.look;
    }

    // "Loading" or "unavailable", under the heading of the first view asked for.
    #notice(want, kind) {
      const look = `${kind} ${want.views[0]} ${want.lang}`;
      if (this.#look === look) return;
      const text = TEXT[want.lang];
      const note = kind === 'loading' ? h('p', 'note wait', text.loading) : h('p', 'note', text.unavailable);
      if (kind === 'loading') this.#screen.setAttribute('aria-busy', 'true');
      else this.#screen.removeAttribute('aria-busy');
      this.#screen.replaceChildren(this.#section(want.views[0], text, null, note));
      this.#look = look;
    }

    #section(view, text, aside, ...body) {
      const id = `label-${view}`;
      const head = h(
        'div',
        'head',
        icon(view),
        h('p', { class: 'label', id }, text.labels[view]),
        aside ? h('p', aside.mono ? 'aside mono' : 'aside', aside.text) : null,
      );
      // An article, not a section: a widget repeated on a page adds no duplicate landmarks.
      return h('article', { class: `sec ${view}`, 'aria-labelledby': id }, head, ...body);
    }

    // The cover as the reader shows it: in greys, with a spine. A book without
    // an image is an empty dashed outline.
    #cover(book) {
      const empty = () => h('span', { class: 'cover none', 'aria-hidden': 'true' });
      if (!book.cover) return empty();
      // Anonymous CORS: no cookies to another origin, the page's own ones to its own.
      const image = h('img', { alt: '', loading: 'lazy', decoding: 'async', crossorigin: 'anonymous' });
      const frame = h('span', { class: 'cover', 'aria-hidden': 'true' }, image);
      image.addEventListener('error', () => frame.replaceWith(empty()), { once: true });
      image.src = coverUrl(this.base, book.asin);
      return frame;
    }

    // A graduated scale, inked up to how far the book has been read, with a
    // cursor at that point. An estimated position is hatched instead of solid.
    #scale(percent, estimated, text) {
      const scale = h('div', {
        class: estimated ? 'scale est' : 'scale',
        role: 'progressbar',
        'aria-label': text.progress,
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(percent),
        'aria-valuetext': estimated ? text.about(text.percent(percent)) : text.percent(percent),
      });
      scale.append(h('i', { class: 'fill', style: { width: `calc(${percent}% + 1px)` } }));
      for (let mark = 10; mark < 100; mark += 10) {
        scale.append(h('i', { class: mark <= percent ? 'tick on' : 'tick', style: { left: `${mark}%` } }));
      }
      scale.append(h('i', { class: 'cursor', style: { left: `${percent}%` } }));
      return scale;
    }

    #mini(percent, estimated) {
      return h('div', { class: estimated ? 'mini est' : 'mini', 'aria-hidden': 'true' }, h('i', { style: { width: `${percent}%` } }));
    }

    // The last seven days, today last: a bar for the minutes, a dot for a day
    // read without measured time, a flat line for a day without reading.
    #week(lastWeek, context) {
      const { text } = context;
      const week = lastWeek.map((day) => ({ date: day.date, minutes: day.minutes, read: wasRead(day) }));
      const minutes = week.reduce((sum, day) => sum + day.minutes, 0);
      const untimed = week.filter((day) => day.read && day.minutes === 0).length;
      const most = Math.max(1, ...week.map((day) => day.minutes));
      const spoken = [];
      const bars = h('div', 'bars');
      for (const day of week) {
        const weekday = weekdayOf(day.date);
        let mark;
        let detail;
        if (day.minutes > 0) {
          mark = h('i', { style: { height: `max(3px, calc(${(21.5 * day.minutes) / most} * var(--u)))` } });
          detail = duration(day.minutes);
        } else if (day.read) {
          mark = h('i', 'untimed');
          detail = text.untimedDay;
        } else {
          mark = h('i', 'zero');
          detail = text.noReading;
        }
        spoken.push(`${text.weekdays[weekday]}: ${detail}`);
        const tip = `${shortDate(day.date, text)}: ${detail}`;
        bars.append(h('div', { class: 'day', title: tip }, h('span', 'slot', mark), h('b', null, text.initials[weekday])));
      }
      bars.setAttribute('role', 'img');
      bars.setAttribute('aria-label', `${text.week}. ${spoken.join('. ')}.`);
      const summary = minutes ? text.weekTime(duration(minutes)) : untimed ? '' : text.weekNone;
      return h(
        'div',
        'week',
        h(
          'div',
          null,
          h('p', 'k', text.week),
          summary ? h('p', 'v', summary) : null,
          untimed ? h('p', 'v', text.weekUntimed(untimed)) : null,
        ),
        bars,
      );
    }

    #current(data, context) {
      const { text } = context;
      const book = data.current;
      const dates = book ? data.datesOf(book) : null;
      const body = [];
      let aside = null;
      if (!book) body.push(h('p', 'note', text.nothing));
      else {
        if (dates.lastRead) {
          aside = { text: `${text.lastRead} · ${shortDate(dates.lastRead, text)}${dates.lastReadTime ? `, ${dates.lastReadTime}` : ''}` };
        }
        const percent = clampPercent(book.percent);
        const authors = (book.authors ?? []).join(', ');
        const shown = `${book.percentEstimated ? '~' : ''}${percent}%`;
        const left = book.minutesLeft ?? null;
        body.push(
          h(
            'div',
            'now',
            this.#cover(book),
            h(
              'div',
              'info',
              h('p', { class: 'title', title: book.title, dir: 'auto' }, book.title),
              authors ? h('p', { class: 'author', title: authors }, h('span', 'sr', `${text.by} `), h('bdi', null, authors)) : null,
              h(
                'div',
                'reading',
                h(
                  'p',
                  'pct',
                  h('span', { 'aria-hidden': 'true' }, shown),
                  h('span', 'sr', book.percentEstimated ? text.about(text.percent(percent)) : text.percent(percent)),
                ),
                left !== null ? h('p', 'left', h('span', null, text.leftLead(left)), h('b', null, text.leftValue(duration(left)))) : null,
              ),
              this.#scale(percent, Boolean(book.percentEstimated), text),
            ),
          ),
        );
      }
      const facts = [];
      if (dates?.started) facts.push(h('p', null, `${text.started} · ${shortDate(dates.started, text, true)}`));
      if (book?.percentPerHour != null) {
        const pace = new Intl.NumberFormat(context.lang, { maximumFractionDigits: book.percentPerHour < 10 ? 1 : 0 }).format(book.percentPerHour);
        facts.push(h('p', 'pace', `${text.pace} · ${text.perHour(pace)}`));
      }
      const more = [];
      if (facts.length) more.push(h('div', 'facts', facts));
      more.push(this.#week(data.lastWeek, context));
      if (more.length) body.push(h('div', 'more', more));
      return this.#section('current', text, aside, ...body);
    }

    #stats(data, context) {
      const { text, lang } = context;
      const stats = data.stats;
      const number = new Intl.NumberFormat(lang);
      const fig = (value, label, extra) => h('p', extra ? `fig ${extra}` : 'fig', h('b', null, value), h('span', null, label));
      return this.#section(
        'stats',
        text,
        { text: String(stats.year), mono: true },
        h(
          'div',
          'figs',
          fig(number.format(stats.booksFinished), text.booksDone(stats.booksFinished)),
          fig(number.format(stats.daysRead), text.daysRead(stats.daysRead)),
          fig(durationShort(stats.minutesRead), text.timeRead, 'long'),
        ),
        h(
          'p',
          'streak',
          text.streak(stats.currentStreak),
          stats.longestStreak ? h('span', null, ` · ${text.record(stats.longestStreak)}`) : null,
        ),
      );
    }

    // The year, month by month. Every past day is a grey square and reading
    // adds ink to it: an outline under 20 minutes, half under 40, all of it
    // from 40, a dot for a day read without measured time. Days still to come
    // are a dash.
    #heatmap(data, context) {
      const { text, today } = context;
      const { year, days } = data.calendar;
      let read = 0;
      let untimed = false;
      let future = false;
      const months = h('div', 'months');
      for (let month = 0; month < 12; month += 1) {
        const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
        const inMonth = days.filter((day) => day.date.startsWith(prefix));
        if (!inMonth.length) continue;
        const cells = h('div', { class: 'cells', 'aria-hidden': 'true' });
        const spoken = [];
        let count = 0;
        const first = weekdayOf(`${prefix}01`);
        for (const day of inMonth) {
          let kind = 'c';
          let tip = shortDate(day.date, text);
          if (day.date > today) {
            kind += ' fut';
            future = true;
            tip = '';
          } else if (!wasRead(day)) tip += `: ${text.noReading}`;
          else {
            count += 1;
            if (day.minutes === 0) {
              kind += ' un';
              untimed = true;
              tip += `: ${text.untimedDay}`;
              spoken.push(`${longDate(day.date, text)}, ${text.untimedDay}`);
            } else {
              kind += day.minutes < 20 ? ' lo' : day.minutes < 40 ? ' mid' : ' hi';
              tip += `: ${duration(day.minutes)}`;
              spoken.push(`${longDate(day.date, text)}, ${duration(day.minutes)}`);
            }
          }
          // Each day in its own place, from its date: no day can move another.
          const slot = first + Number(day.date.slice(8)) - 1;
          cells.append(h('i', { class: kind, title: tip || null, style: { 'grid-column': String((slot % 7) + 1), 'grid-row': String(Math.floor(slot / 7) + 1) } }));
        }
        read += count;
        const name = text.monthNames[month];
        months.append(
          h(
            'div',
            { class: 'month', role: 'img', 'aria-label': `${name} ${year}: ${text.readingDays(count)}${spoken.length ? `. ${spoken.join('. ')}` : ''}.` },
            h('div', { class: 'mh', 'aria-hidden': 'true' }, h('b', null, text.months[month]), h('span', 'mono', String(count))),
            h('div', { class: 'wd mono', 'aria-hidden': 'true' }, text.initials.map((letter) => h('span', null, letter))),
            cells,
          ),
        );
      }
      const swatch = (kind, label) => h('span', null, h('i', { class: `c ${kind}` }), h('em', null, label));
      const legend = h(
        'div',
        { class: 'legend', 'aria-hidden': 'true' },
        swatch('', '0'),
        swatch('lo', '1–19'),
        swatch('mid', '20–39'),
        swatch('hi', '40+ min'),
        untimed ? swatch('un', text.legend.untimed) : null,
        future ? swatch('fut', text.legend.future) : null,
      );
      return this.#section('heatmap', text, { text: text.activity(read, year), mono: true }, months, legend);
    }

    // Recent books, those in progress first, then the finished ones by date.
    // The book shown as being read now is always among them.
    #books(data, context) {
      const { text, today, layout } = context;
      let recent = data.recent.filter((book) => book.status !== 'unread').slice(0, LIMIT);
      const now = data.current;
      if (now && !recent.some((book) => book.asin === now.asin)) recent = [...recent.slice(0, LIMIT - 1), now];
      if (!recent.length) return this.#section('books', text, null, h('p', 'note', text.empty));
      const reading = recent.filter((book) => book.status !== 'finished');
      const finished = recent
        .filter((book) => book.status === 'finished')
        .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));
      const state = (book) => {
        if (book.status === 'finished') {
          const day = data.datesOf(book).finished;
          const label = day ? shortDate(day, text, day.slice(0, 4) !== today.slice(0, 4)) : text.finished;
          return [h('p', 'state', day ? h('span', 'sr', `${text.finishedOn} `) : null, label)];
        }
        const percent = clampPercent(book.percent);
        const shown = `${book.percentEstimated ? '~' : ''}${text.percent(percent)}`;
        const spoken = book.percentEstimated ? text.about(text.percent(percent)) : text.percent(percent);
        return [h('p', 'state num', h('span', { 'aria-hidden': 'true' }, shown), h('span', 'sr', spoken)), this.#mini(percent, Boolean(book.percentEstimated))];
      };
      const item = (book) => {
        const authors = (book.authors ?? []).join(', ');
        const full = authors ? `${book.title} — ${authors}` : book.title;
        const [label, bar] = state(book);
        if (layout === 'list') {
          return h(
            'li',
            'row',
            this.#cover(book),
            h('div', null, h('p', { class: 't', title: book.title, dir: 'auto' }, book.title), authors ? h('p', { class: 'a', title: authors }, h('span', 'sr', `${text.by} `), h('bdi', null, authors)) : null),
            h('div', null, label, bar),
          );
        }
        return h(
          'li',
          { class: 'tile', title: full },
          this.#cover(book),
          bar,
          h('p', { class: 't', dir: 'auto' }, book.title),
          authors ? h('span', 'sr', `${text.by} ${authors}`) : null,
          label,
        );
      };
      const groups = [];
      for (const [name, list] of [
        [text.inProgress, reading],
        [text.finishedGroup, finished],
      ]) {
        if (!list.length) continue;
        groups.push(h('p', 'group', `${name} · ${list.length}`), h('ul', layout === 'list' ? 'rows' : 'shelf', list.map(item)));
      }
      return this.#section('books', text, null, ...groups);
    }
  }

  if (!customElements.get('leido-widget')) customElements.define('leido-widget', LeidoWidget);
})();
