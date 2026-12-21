# Embedding

Choose **Share your reading** to download a PNG, or save the local SVG. Cards generated on a private installation use local filenames for Markdown and HTML. Put the PNG alongside the page that uses it. Live cross-site embedding requires [intentional public sharing](getting-started.md#optional-public-sharing). This exposes all visible reading data to anyone who can reach the server. Replace `https://your-leido.example` with your own HTTPS address. Do not copy a localhost address into a public page. [Try the five views and cards](https://leido.pabsalme.com/demo/?lang=en#widget) using sample data.

## Sample embeds

The [card picker](https://leido.pabsalme.com/demo/?lang=en#share) and [widget editor](https://leido.pabsalme.com/demo/?lang=en#widget) generate working examples for GitHub and external websites. The samples below always show the fictional demo library. The sample widget requests only static assets from the demo, even if a different `src` is set.

```md
![Reading now · Leído demo](https://leido.pabsalme.com/demo/cards/en/current.svg)
```

```html
<script src="https://leido.pabsalme.com/demo/widget.js" crossorigin="anonymous" defer></script>
<leido-widget view="current" lang="en"></leido-widget>
```

Use the script served by your own installation when you want to show your personal reading live. A public address exposes all visible reading data. Review your privacy settings first.

## Widget

```html
<script src="https://your-leido.example/widget.js" crossorigin="anonymous" defer></script>
<leido-widget view="current"></leido-widget>
```

| Attribute | Values | Default |
| --- | --- | --- |
| `view` | `current`, `stats`, `heatmap`, `books` (a grid of covers), `all` | `current` |
| `theme` | `auto`, `light`, `dark` | `auto` |
| `lang` | `en`, `es` | `en` |
| `layout` | `grid` or `list`, for the `books` view | `grid` |
| `frame` | `0` shows the screen without the reader around it | the reader |
| `src` | address of your Leído, if the script is loaded from somewhere else | where the script came from |

| View | Shows |
| --- | --- |
| `current` | the book being read: cover, how far it is on a graduated scale, the time left at your pace, when you started it and your pace, and how much you read on each of the last seven days |
| `stats` | the year: books finished, days read, time read, your current streak and your best one this year |
| `heatmap` | every day of the year, month by month, marked by the minutes read |
| `books` | the last twelve books you read, those in progress first, then the finished ones by date; `layout="list"` adds the authors. The book being read now is always among them |
| `all` | the four of them on one screen |

`auto` follows the visitor's light or dark mode. The widget keeps its styles to itself, so it will not clash with your site's CSS. It is 460 pixels wide at most and narrows to fit its place, down to 320 pixels and below, so it never widens a sidebar or a column. It always reads left to right, also on right-to-left pages. You can place it several times on a page with different views: widgets that load together share one request.

It looks like the screen of an e-ink reader: a dark bezel with its light and page-turn keys, paper-grey glass and black type, and covers in greys. Some marks to know:

- A number with `~` before it, and a hatched scale, is an estimate: a document sent to the Kindle whose length is still a guess.
- In the year, every past day is a grey square and reading adds ink to it: an outline under 20 minutes, half of it under 40, all of it from 40, and a dot for a day you read but whose time could not be measured. A dash is a day still to come.
- In the last seven days, a bar stands for the minutes read, a dot for a day read without measured time and a flat grey line for a day without reading.
- A dashed outline is a book without a cover image.

To match your site, override its colors and, if you like, its typeface. With `--bg: transparent` your page shows through the screen and the reader stays around it; `frame="0"` takes the reader away. These colors are for a light page with dark text. They set every color the widget has, so the visitor's light or dark mode cannot change them:

```css
leido-widget {
  --accent: #2563eb;     /* the reader's light */
  --bg: transparent;     /* the screen */
  --shade: transparent;  /* the glass's shading at the corners */
  --border: #e5e7eb;     /* fine rules */
  --fg: inherit;         /* the ink: inherit takes your text color */
  --muted: #6b7280;      /* secondary text */
  --track: #e5e7eb;      /* the unread part of a scale */
  --idle: #6b7280;       /* days without reading, days still to come */
  --cover-filter: none;  /* covers in color instead of greys */
  font-family: inherit;
}
```

On a dark page with light text, change these four as well. If your site follows the visitor's light or dark mode, put them inside `@media (prefers-color-scheme: dark) { … }`.

```css
leido-widget {
  --border: #3f3f46;
  --muted: #a1a1aa;
  --track: #3f3f46;
  --idle: #8b8b94;
}
```

With your own colors, keep `--muted` at a contrast of 4.5:1 or more with your page, `--idle` at 3:1 or more with both your page and your text, since it carries the days without reading, and `--track` at 3:1 or more with your text, which fills the scales.

While it loads, the widget says so. If the tracker cannot be reached, or `src` points to something that does not answer like Leído, it shows a short notice instead of breaking the page. A widget asks Leído for one answer, [`/api/dashboard`](api.md#apidashboard), and draws every view from it, so all it shows is taken at one moment, with every day already worked out by Leído in its own time zone. A date the calendar would contradict, such as one still to come, is left out. Changing `view`, `theme`, `lang` or `layout` draws the same answer again without asking; changing `src` clears the screen and asks the new address. When your page and Leído share an address, the requests carry your cookies, so a Leído behind a login works there. Across addresses the widget sends no cookies: its data and covers are requested anonymously, and `crossorigin="anonymous"` in the snippet does the same for the script.

## Cards

Cards are plain SVG images, so they work anywhere an image does: a GitHub profile, a README, a forum signature, an email.

Each card is the screen of an e-ink reader: grey paper and black type by day, a dark screen and pale type by night, set in the reader's dark case with its page-turn keys and power light. The figure, the time left and the habit come first.

```md
![Reading now](https://your-leido.example/card/current.svg)
![Reading stats](https://your-leido.example/card/stats.svg)
![Days read](https://your-leido.example/card/heatmap.svg)
![Reading time](https://your-leido.example/card/time.svg)
![Books](https://your-leido.example/card/books.svg)
```

| Card | Shows |
| --- | --- |
| `/card/current.svg` | the book being read: cover, percentage on a graduated scale, time left, start date, pace, when it was last read and the last seven days |
| `/card/current.svg?style=poster` | the reader upright, the cover filling the screen, the facts underneath |
| `/card/badge.svg` | the current book in one line, with a small progress bar; at most 375 wide |
| `/card/books.svg` | the covers in sections (in progress, finished, not started), each with its progress or the day it was finished |
| `/card/books.svg?layout=list` | the same books one per row, with title, author and progress or finish date |
| `/card/books.svg?status=finished&year=2026` | the books finished in a year |
| `/card/stats.svg` | the year: books, days and hours read, the current streak and the year's best, days per book and days read in each month |
| `/card/heatmap.svg` | the year as twelve small months, each day marked by minutes read |
| `/card/time.svg` | how long a book takes: days and hours per book, minutes per reading day, sessions, and the hours of the day you read |
| `/card/time.svg?year=all` | the same over all time |

Your Leído home page shows every one of these with your own data and a copy button.

Titles and author names in any script are measured as the faces draw them and cut with an ellipsis only when they do not fit; each is also kept inside its own space, so nothing can run over a figure or off the screen. A title written right to left, in Arabic, Persian, Urdu or Hebrew, is set from the right of its space and, when cut, ends with the ellipsis on the left.

In the calendar and the current card, a day with reading whose length was never measured (known only from Amazon's streaks) has its own mark: a dot in the calendar, an open box among the last seven days. Days still to come are a short dash. A percentage that is only an estimate, as for documents you sent to the Kindle, keeps its `~` and gets an open cursor on the scale. Facts Leído does not know, such as the pace before there is one, are left out rather than guessed.

Options for any card:

| Parameter | Values | Default |
| --- | --- | --- |
| `theme` | `light`, `dark` | follows the viewer |
| `lang` | `en`, `es` | `en` |
| `accent` | a hex color such as `2563eb`, without `#`, for the power light and the cursors on the progress scales; on a screen it would not stand out from, the cursors stay black or white | teal by day, amber by night |
| `frame` | `0` removes the reader around the screen and leaves the screen alone | framed |
| `year` | a year, for `stats`, `heatmap`, `books` and `time`; `all` for `time` | the current year |

Options for `books`:

| Parameter | Values | Default |
| --- | --- | --- |
| `status` | `reading`, `finished`, `unread` or `all` | started and finished books |
| `limit` | how many books, up to 48 | `12` |
| `layout` | `grid` or `list` | `grid` |
| `columns` | covers per row in the grid, 3 to 10. Each column makes the card wider (306 px with 3, 540 with 6, 852 with 10), so shown at a fixed width everything gets smaller: at 400 px wide, the dates under the covers are set at about 8 px with 6 columns and 5 px with 10. Values above 6 are meant for wide placements | `6` |

Covers are part of the image itself, so a card needs nothing else to load. Kindle purchases can use the artwork Amazon supplies. A document without artwork gets a title-based placeholder. External cover searches require `LEIDO_COVER_LOOKUP=on`.

Example: `/card/heatmap.svg?year=2025&lang=es&theme=dark`

On GitHub, a card without `theme` follows each visitor's GitHub theme. Cards are cached for five minutes, and GitHub keeps its own copy for a while longer, so a change can take some minutes to show.

## Building your own

Everything the widget and the cards show comes from the [API](api.md). `GET /api/summary` returns the current book, the year's stats and recent books in one call, and allows requests from any website.
