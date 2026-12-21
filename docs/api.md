# API

The reading routes below accept `GET` without an API key on your own machine. Local mode rejects remote and cross-site browser requests, and uses `no-store`. A disconnected tracker withholds reading data. [Public mode](configuration.md#public-sharing) allows anonymous cross-origin access to reading routes. Most public JSON replies can be cached for one minute. [The dashboard](#apidashboard) is always uncached. The health check returns plain text.

| Route | Returns |
| --- | --- |
| [`/api/current`](#apicurrent) | the book being read now |
| [`/api/books`](#apibooks) | every book |
| [`/api/books/:asin`](#apibooksasin) | one book with its sessions |
| [`/api/stats`](#apistats) | a year in numbers |
| [`/api/time`](#apitime) | reading time: how long books take, averages, when you read |
| [`/api/calendar`](#apicalendar) | every day of a year |
| `/api/summary` | current book, stats and recent books in one call |
| [`/api/dashboard`](#apidashboard) | everything the home page shows, from one moment |
| `/health` | `ok` |

## A book

Every route describes a book the same way:

```json
{
  "asin": "B000000000",
  "title": "Don Quijote de la Mancha",
  "authors": ["Miguel de Cervantes"],
  "status": "reading",
  "kind": "book",
  "percent": 41.9,
  "percentEstimated": false,
  "startedAt": "2026-11-22T20:25:00.000Z",
  "finishedAt": null,
  "lastReadAt": "2026-12-11T20:57:00.000Z",
  "lastDevice": "Kindle Paperwhite",
  "daysToFinish": null,
  "daysReading": 21,
  "daysRead": 15,
  "readingMinutes": 513,
  "sessions": 15,
  "percentPerHour": 4.9,
  "minutesLeft": 711,
  "cover": "/cover/B000000000"
}
```

| Field | Meaning |
| --- | --- |
| `status` | `unread`, `reading` or `finished` |
| `kind` | `book` for a bought book, `document` for a file you sent to the Kindle |
| `percent` | how far the book is, 0 to 100 |
| `percentEstimated` | `true` for a document whose length is still a guess; see [how it works](how-it-works.md#limits) |
| `startedAt`, `finishedAt` | `null` when unknown, for example a book already in progress before Leído was installed |
| `daysToFinish` | calendar days from start to finish, counting both |
| `daysReading` | calendar days since the start, for a book in progress |
| `daysRead` | days on which the book was actually read |
| `readingMinutes` | measured reading time |
| `percentPerHour`, `minutesLeft` | pace and estimate; `null` until there are ten measured minutes |
| `cover` | path of the cover image on this server, or `null` |

Times are ISO 8601 in UTC.

## `/api/current`

```json
{ "book": { "…": "a book" } }
```

`book` is `null` when no unfinished book was read in the last 60 days.

## `/api/books`

| Parameter | Effect |
| --- | --- |
| `status` | only `reading`, `finished` or `unread` |
| `year` | only books started, read or finished that year |

```json
{ "books": [{ "…": "a book" }] }
```

Most recently read first.

## `/api/books/:asin`

```json
{
  "book": { "…": "a book" },
  "time": { "…": "the time it took, below" },
  "sessions": [
    {
      "startedAt": "2026-12-11T20:39:00.000Z",
      "endedAt": "2026-12-11T20:57:00.000Z",
      "minutes": 18,
      "startPercent": 40.2,
      "endPercent": 41.9,
      "pageFlips": null,
      "device": "Kindle Paperwhite",
      "source": "poll"
    }
  ],
  "progress": [{ "at": "2026-12-11T20:57:00.000Z", "percent": 41.9 }]
}
```

`source` is `poll` for sessions Leído noticed itself and `export` for sessions imported from Amazon's data export. Only imported sessions have `pageFlips`.

`time` is the time the book took:

```json
{
  "readFromStart": true,
  "firstSessionAt": "2026-11-22T20:25:00.000Z",
  "lastSessionAt": "2026-12-11T20:57:00.000Z",
  "calendarDays": 21,
  "daysRead": 15,
  "daysTimed": 15,
  "minutes": 513,
  "minutesExact": 0,
  "minutesApproximate": 513,
  "minutesPerReadingDay": 34,
  "sessions": 15,
  "timedSessions": 15,
  "averageSessionMinutes": 34,
  "longestSessionMinutes": 54,
  "percentPerHour": 4.9,
  "estimatedTotalMinutes": 1224,
  "estimatedMinutesLeft": 711,
  "byWeekday": [{ "weekday": "Monday", "minutes": 63, "sessions": 3, "days": 3 }],
  "byHour": [{ "hour": 21, "minutes": 405, "sessions": 15 }]
}
```

| Field | Meaning |
| --- | --- |
| `readFromStart` | `true` when the records reach back to the start of the book: its first session was imported from Amazon's export, or began at or below `LEIDO_STARTED_PERCENT` (5% by default). When `false`, `calendarDays` and `minutes` may only cover the part Leído saw |
| `calendarDays` | days from start to finish, or to today for a book in progress, counting both |
| `daysRead`, `daysTimed` | days with a session, and how many of them have measured minutes |
| `minutes` | measured reading time: `minutesExact` from Amazon's export, `minutesApproximate` from Leído's own polling |
| `minutesPerReadingDay` | `minutes` over `daysTimed` |
| `sessions`, `timedSessions` | sessions, and how many of them lasted at least a minute |
| `averageSessionMinutes`, `longestSessionMinutes` | over the timed sessions |
| `percentPerHour` | pace, from sessions that measured both time and progress |
| `estimatedTotalMinutes`, `estimatedMinutesLeft` | the whole book, and what is left of it, at that pace. Estimates, `null` until there are ten measured minutes |
| `byWeekday`, `byHour` | when it was read; see [`/api/time`](#apitime) |

## `/api/stats`

`?year=` chooses the year; the default is the current one.

```json
{
  "year": 2026,
  "booksFinished": 4,
  "booksStarted": 5,
  "booksReading": 1,
  "daysRead": 59,
  "daysInPeriod": 346,
  "minutesRead": 2097,
  "minutesPerDayRead": 36,
  "averageDaysToFinish": 15.3,
  "currentStreak": 2,
  "longestStreak": 11,
  "finished": [
    { "asin": "B000000000", "title": "Solaris", "authors": ["Stanisław Lem"], "finishedAt": "2026-10-06T20:43:00.000Z", "daysToFinish": 9 }
  ]
}
```

`daysInPeriod` is the number of days of that year that have already passed. A streak stays alive through today if yesterday had reading.

## `/api/time`

How long reading takes. `?year=` chooses the year, the default is the current one, and `?year=all` covers everything.

```json
{
  "timeZone": "Europe/Madrid",
  "period": { "year": 2026, "from": "2026-01-01", "to": "2026-12-12", "days": 346, "measuredDays": 95 },
  "minutes": 2097,
  "minutesExact": 0,
  "minutesApproximate": 2097,
  "readingDays": 59,
  "timedDays": 59,
  "sessions": 59,
  "timedSessions": 59,
  "averages": {
    "minutesPerDay": 22.1,
    "minutesPerWeek": 155,
    "minutesPerMonth": 672,
    "minutesPerReadingDay": 36,
    "sessionMinutes": 36,
    "sessionsPerReadingDay": 1
  },
  "longestSession": {
    "asin": "B000000000", "title": "The Left Hand of Darkness", "authors": ["Ursula K. Le Guin"],
    "startedAt": "2026-09-11T20:03:00.000Z", "minutes": 54
  },
  "books": {
    "finished": 4,
    "counted": 4,
    "averageDaysToFinish": 15.3,
    "medianDaysToFinish": 12.5,
    "averageDaysRead": 11,
    "averageMinutesPerBook": 396,
    "medianMinutesPerBook": 423,
    "fastest": {
      "asin": "B000000000", "title": "A Wizard of Earthsea", "authors": ["Ursula K. Le Guin"],
      "finishedAt": "2026-11-18T21:01:00.000Z", "daysToFinish": 6, "daysRead": 3, "minutes": 81
    },
    "slowest": { "…": "the same shape" }
  },
  "byBook": [
    {
      "asin": "B000000000", "title": "The Name of the Rose", "authors": ["Umberto Eco"],
      "status": "finished", "minutes": 657, "sessions": 19, "days": 19, "totalMinutes": 657
    }
  ],
  "rhythm": {
    "busiestWeekday": "Monday",
    "peakHour": 22,
    "busiestMonth": "2026-10",
    "byWeekday": [{ "weekday": "Monday", "minutes": 396, "sessions": 11, "days": 11 }],
    "byHour": [{ "hour": 22, "minutes": 1171, "sessions": 30 }],
    "byMonth": [{ "month": "2026-10", "minutes": 648, "sessions": 17, "readingDays": 17, "booksFinished": 1 }]
  },
  "notes": [
    "Minutes are measured reading time: exact for sessions imported from Amazon's export, approximate and usually low for sessions Leído noticed by polling."
  ]
}
```

| Field | Meaning |
| --- | --- |
| `period` | the days covered, from `from` to `to` (today at most), and on how many of them reading time could be measured: the days covered by an imported history, and every day since Leído started watching |
| `minutes` | measured reading time in the period: `minutesExact` from Amazon's export, `minutesApproximate` from Leído's own polling. For a year, the same total as `minutesRead` in [`/api/stats`](#apistats) |
| `readingDays`, `timedDays` | days with reading, and how many of them have measured minutes |
| `sessions`, `timedSessions` | sessions, and how many of them lasted at least a minute |
| `averages.minutesPerDay` | `minutes` over `period.measuredDays`; `minutesPerWeek` and `minutesPerMonth` are the same rate over 7 and 30.4 days |
| `averages.minutesPerReadingDay` | `minutes` over `timedDays`; for a year, the same as `minutesPerDayRead` in [`/api/stats`](#apistats) |
| `averages.sessionMinutes` | the average timed session |
| `averages.sessionsPerReadingDay` | sessions per day that had any |
| `longestSession` | the longest session and its book |
| `books.finished`, `books.counted` | books finished in the period, and how many of them the book averages are over |
| `books.averageDaysToFinish`, `books.medianDaysToFinish` | calendar days from start to finish, counting both |
| `books.averageDaysRead` | days on which each book was actually read |
| `books.averageMinutesPerBook`, `books.medianMinutesPerBook` | measured minutes spent on each book, from start to finish |
| `books.fastest`, `books.slowest` | the counted books that took the fewest and the most calendar days |
| `byBook` | time spent on each book in the period, most first. `totalMinutes` is the book's total across all time |
| `rhythm.byWeekday`, `rhythm.byHour`, `rhythm.byMonth` | when the reading happened, in your time zone. `days` and `readingDays` count reading days |
| `rhythm.busiestWeekday`, `rhythm.peakHour`, `rhythm.busiestMonth` | the weekday, hour and month with the most minutes |
| `notes` | what these figures leave out, in plain words |

How far to trust these figures:

- **Minutes are only as good as the sessions.** Imported sessions are exact. Sessions Leído noticed itself are approximate and tend to run low: a Kindle that syncs late shows up as a short session, or as one with no time at all. See [how it works](how-it-works.md#limits).
- **Nothing is made up.** A figure with nothing to compute it from is `null`, not `0`. Only `estimatedTotalMinutes` and `estimatedMinutesLeft` are projections, and they say so in their name.
- **Averages are not diluted.** Days known to have had reading but with no measured minutes (from Amazon's streaks, or a late sync) count in `readingDays` but are left out of `minutesPerReadingDay`. Sessions under a minute are left out of `sessionMinutes`. Daily, weekly and monthly rates only count the days on which time could be measured, so a year that began before Leído was installed is not spread over months it never saw.
- **Book averages only count books seen from the start**: a finished book whose first session was imported from Amazon, or began at or below `LEIDO_STARTED_PERCENT` (5% by default), with both dates and some measured time. That is why `averageDaysToFinish` here can differ from the one in [`/api/stats`](#apistats), which counts every book with both dates. `notes` says how many books were left out.
- **Sessions are capped** at `LEIDO_MAX_SESSION_SEC`, four hours by default, so a book left open overnight does not count as a night of reading.
- **Days and hours are in your time zone.** A session belongs to the day it started on, as in the calendar. Its minutes are spread over the hours it covered; in `byHour` it counts as one session in the hour it started.

## `/api/calendar`

`?year=` chooses the year.

```json
{
  "year": 2026,
  "days": [{ "date": "2026-01-01", "minutes": 0, "sessions": 0, "books": 0 }]
}
```

One entry for every day of the year, in your time zone. A day with `sessions` above zero was a reading day.

## `/api/dashboard`

Everything the home page shows, worked out in one go from one moment, so its parts always agree with each other: a sync that lands between two separate calls, or midnight passing between them, cannot mix two moments here. `?year=` chooses the year, as in [`/api/stats`](#apistats); the default is the current one.

```json
{
  "timeZone": "Europe/Madrid",
  "today": "2026-12-12",
  "year": 2026,
  "updatedAt": "2026-12-12T11:55:00.000Z",
  "current": { "asin": "B000000000", "title": "Don Quijote de la Mancha" },
  "stats": { "year": 2026, "daysRead": 59, "currentStreak": 2, "longestStreak": 11 },
  "calendar": { "year": 2026, "days": [{ "date": "2026-01-01", "read": false, "minutes": 0, "sessions": 0, "books": 0 }] },
  "lastWeek": [{ "date": "2026-12-06", "read": true, "minutes": 32, "sessions": 1, "books": 1 }],
  "books": [{ "asin": "B000000000", "title": "Don Quijote de la Mancha" }],
  "recent": [{ "asin": "B000000000", "title": "Don Quijote de la Mancha" }],
  "dates": {
    "B000000000": { "startedDay": "2026-11-22", "finishedDay": null, "lastReadDay": "2026-12-11", "lastReadTime": "21:57" }
  }
}
```

(Books and stats shortened here.) Each part is exactly what its own route returns at the same moment:

| Field | Same as |
| --- | --- |
| `timeZone`, `today` | `timeZone` and, for the current year, `period.to` in [`/api/time`](#apitime) |
| `current` | `book` in [`/api/current`](#apicurrent) |
| `stats` | [`/api/stats`](#apistats) |
| `calendar` | [`/api/calendar`](#apicalendar) |
| `lastWeek` | the seven days up to `today` from the calendars of their years, so in early January it reaches into December |
| `books` | `books` in [`/api/books?year=`](#apibooks): books started, finished or last read that year |
| `updatedAt`, `recent` | the same fields in `/api/summary` |

`dates` has no route of its own. For every book in `current`, `books` and `recent`, by ASIN, it gives the days of its `startedAt`, `finishedAt` and `lastReadAt` in your time zone, worked out as the calendar works out its days, and the time of day of `lastReadAt` (`HH:MM`, 24-hour), with `null` where the book has no such date. It saves a browser from working out those days itself: its own time-zone rules can differ from the tracker's, and a day off by one would contradict the calendar.

Each call reads the tracker at one moment. During a pause, private dashboards also return `sync` with `verificationRequired` (boolean) and `retryAt` (a UTC timestamp or `null`). The field is absent from public and unpaused responses. A challenge does not advance `updatedAt`. The in-memory CLI demo sets `sample: true`.

## Images

| Route | Returns |
| --- | --- |
| `/cover/:asin` | the book's cover |
| `/card/current.svg`, `/card/stats.svg`, `/card/heatmap.svg`, `/card/time.svg` | [cards](embedding.md#cards) |

## Admin

Admin routes are local and exist only when `LEIDO_ADMIN_TOKEN` is set. See [configuration](configuration.md#admin-routes).
