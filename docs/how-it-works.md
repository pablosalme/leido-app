# How it works

## Where the data comes from

Amazon has no public API for reading progress. But the Kindle apps keep your place in sync between your e-reader, your phone and your computer, so Amazon's servers know where you are in every book. Leído asks them.

To be allowed to ask, Leído registers as a device on your account, the same way a Kindle app does:

1. You sign in on Amazon's own page. Leído never sees your password or 2FA code.
2. Amazon hands back credentials for a new device, which appears in your device list.
3. With those credentials Leído reads your library the way the Kindle web reader does, and the documents you sent to your Kindle the way a Kindle app does.

Amazon can expire a session or request verification. To revoke the device yourself, remove it from your Amazon account.

## From one number to a reading history

What Amazon exposes for each book is, in essence, one number: its position. Together with the book's length that gives how far you are. Leído checks that number every ten minutes, and every ninety seconds while a book is moving. Everything else is worked out from how it changes:

| What you see | How it is derived |
| --- | --- |
| Reading now | the unfinished book that moved most recently |
| Not started | a book under 5% that Leído has never seen move: opened, not read |
| A session | a run of movements with no pause longer than 30 minutes |
| Started | the first time a book was seen moving |
| Finished | the moment a book crossed 97% |
| Days read | days with at least one session, in your time zone |
| Pace and time left | percent gained per measured hour, on that book |
| Time per book | the minutes of its sessions, each capped at four hours |
| Time to read a book | averaged over the finished books Leído saw from the start |

The first time Leído sees a book it only notes where it stands. A book already at 40% is not counted as 40% read today.

## Limits

**Session times are approximate.** A Kindle reports its synced position intermittently. A two-hour evening can show up as one jump. Short sessions can be missed and long gaps can distort the estimates. An optional import uses the sessions Amazon recorded in your export.

**Reading time only includes measured sessions.** A day known to have had reading but with no measured session, from Amazon's streaks or a late sync, counts as a day read but adds no minutes, and averages per reading day leave it out. Averages over books only count books Leído saw from the start, or that are in an imported history. Anything that cannot be worked out is left empty rather than shown as zero, and projections from a pace are called estimates. Details in the [API](api.md#apitime).

**History starts when you install it.** For books already in progress, the start date is unknown until you [import your history](getting-started.md#4-import-your-history).

**Documents you sent yourself have an estimated percentage.** Files sent with Send to Kindle or by email are tracked like bought books, but Amazon never says how long they are. Leído guesses the length from the file size and marks the percentage with `~`. Tell it once what your Kindle shows — `node src/cli.ts calibrate "part of the title" 33` — to replace the file-size estimate with a calibrated length. Leído only knows a document is finished when the Kindle marks it as read.

**Looking up missing covers is optional.** By default, Leído renders a typographic cover. When enabled, Open Library can match a different edition.

**Only what Amazon's cloud knows.** A file copied to the Kindle over USB never reaches Amazon and is invisible, and so are books read in other apps or on a Kindle that never goes online.

**Percent, not pages.** Amazon reports progress as a percentage. Leído does not know page counts.

**Re-reading is not tracked.** Going back to the start of a finished book is not counted as reading it again.

## Privacy

- Your data and Amazon device credentials live in local SQLite storage. Leído contacts Amazon for reading data and artwork. Only `LEIDO_COVER_LOOKUP=on` enables external title and author searches at [Open Library](https://openlibrary.org). Hidden books are skipped for cover searches.
- The default address is local. `LEIDO_PUBLIC=1` publishes your visible books and activity to anyone who can reach it. [Hide a book](configuration.md#hiding-a-book) before sharing. After [logout](getting-started.md#disconnect-or-change-account), the retained history is no longer served.
- Book covers are downloaded once and served from your own copy, so visitors to your site are not sent to Amazon's servers.

## About Amazon

Leído uses interfaces that Amazon built for its own apps. That has consequences worth being plain about:

- **It can break.** Amazon can change these interfaces at any time, and Leído will stop updating until someone adapts it.
- **Review Amazon’s terms.** Leído reads progress and library metadata without downloading book text. A rejected session can prompt another sign-in. Recognised verification challenges pause automatic polling until you explicitly retry. Rate limits use the requested delay, with an hour as fallback.
- **It is your account.** Run it for yourself, with your own account, at your own risk.

Leído is not affiliated with Amazon.

## Inside

Leído is a single Node.js program with no runtime dependencies.

| Part | File |
| --- | --- |
| Device registration | `src/amazon/register.ts` |
| Reading the library and positions | `src/amazon/client.ts` |
| Turning progress into sessions and dates | `src/tracker.ts` |
| Statistics | `src/stats.ts` |
| Reading time | `src/time.ts` |
| HTTP server, setup and API | `src/server.ts` |
| SVG cards | `src/cards.ts` |
| MCP server | `src/mcp.ts` |
| History import | `src/import-export.ts` |
| Widget and pages | `public/` |

The interfaces were worked out by the projects listed in the [credits](../README.md#credits).
