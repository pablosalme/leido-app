<p align="center">
  <img src="assets/wordmark.svg" width="260" alt="Leído">
</p>
<p align="center">
  <strong>Show what you’re reading on your GitHub profile, on X or on your own website.</strong><br>
  Leído turns your synced Kindle progress into a reading card. Keep a snapshot or let the same URL follow you from book to book.
</p>
<p align="center">
  <a href="https://leido.pabsalme.com/demo/?lang=en#share">Try the cards</a> ·
  <a href="https://leido.pabsalme.com/?lang=en#install">Download</a> ·
  <a href="docs/getting-started.md">Setup guide</a> ·
  <a href="docs/inicio.md">Guía en español</a>
</p>

[![A bookmark and an e-reader show a sample Don Quijote card in a GitHub README](site/share.png)](https://leido.pabsalme.com/demo/?lang=en#share)

*Leído* means *read* in Spanish. Connect your own Amazon account once, leave Leído running and read as usual. It checks the positions your Kindle syncs to Amazon and builds a history in a local SQLite database. You do not need to enter books, progress or reading sessions by hand.

**Public beta.** The [online demo](https://leido.pabsalme.com/demo/?lang=en) runs on five sample books. Your own library runs on a computer you control. The Amazon integration has been tried with one real Amazon.es account. Other stores are experimental. Leído uses private interfaces that can change or stop working. Review Amazon’s terms before connecting.

## Share a card

Open **Share your reading** and choose a destination. The online demo has five sample books. Open the same controls on your own computer to use your current read.

- **[GitHub](https://leido.pabsalme.com/demo/?lang=en#share)** · Copy Markdown. With a private installation, download the PNG and commit it alongside your profile README. If you have enabled public sharing and opened your installation at a public HTTPS address, the link points to a live SVG instead. GitHub may cache it.
- **[X](https://leido.pabsalme.com/demo/?lang=en&to=x#share)** · Choose a card, download a PNG and attach it to your post. You control what you share and when.
- **[Your website](https://leido.pabsalme.com/demo/?lang=en#widget)** · Customize the widget and copy the HTML. You can try it with fictional data, or embed a public installation of your own.

Paste this into a profile README to try the sample card right away.

```md
![Reading now · Leído demo](https://leido.pabsalme.com/demo/cards/en/current.svg)
```

[![Reading now · Leído demo](https://leido.pabsalme.com/demo/cards/en/current.svg)](https://leido.pabsalme.com/demo/?lang=en#cards)

## What you can see

- Your current book, progress, reading pace and estimated time left
- When you started and finished a book, and how much time you spent on it
- Daily reading, streaks, yearly totals and your busiest hours and weekdays
- Kindle purchases and synced Send to Kindle documents
- Optional imports from your own Kindle data export to fill in earlier sessions

Leído observes changes in synced position. A long offline session can show up as a single jump. Minutes, start times and forecasts are estimates. The first observation establishes a baseline. Files copied only over USB are invisible. See [how tracking works](docs/how-it-works.md).

## Start reading

[Download the beta](https://leido.pabsalme.com/?lang=en#install) for macOS, Windows or Linux. Extract the entire folder and open `Leido.command`, `Leido.cmd` or `./Leido.sh`. Node.js is included. Keep the launcher open while you want tracking to run.

Or use [Node.js](https://nodejs.org/) 24 or newer and Git.

```sh
git clone --branch v0.1.0-beta.2 --depth 1 https://github.com/pablosalme/leido-app.git
cd leido-app
npm start
```

Open the local setup link printed in the terminal. Choose your Amazon store, sign in on Amazon and paste the return address into **your own local setup page**. Keep both addresses private.

- **Try it offline** with `npm run demo` in place of `npm start`. This opens a local sample dashboard in memory without touching your data directory.
- **Run it with Docker** using `docker compose up` in place of `npm start`. Prebuilt images for AMD64 and ARM64 are also in the [beta release](https://github.com/pablosalme/leido-app/releases/tag/v0.1.0-beta.2). See [Docker setup](docs/getting-started.md#docker).
- **Get help** with [setup and troubleshooting](docs/getting-started.md), [configuration](docs/configuration.md) or [a public issue](https://github.com/pablosalme/leido-app/issues). Leave out codes, screenshots of your account and personal library details.

## Your data

The default server listens on the local computer. Anyone who can access that local address can see your history. Keep the data folder private. It contains Amazon device credentials. The app does not receive your Amazon password. Searching Open Library by title is off by default.

Use `logout` to remove local credentials and stop serving the retained history. You can separately revoke the device in Amazon and [erase the local history](docs/getting-started.md#disconnect-or-change-account).

## Live embeds and integrations

For a live embed, [enable public sharing](docs/getting-started.md#optional-public-sharing) and use your own HTTPS address. That makes your visible library, progress and reading activity available to anyone who can reach the address. [Hide books](docs/configuration.md#hiding-a-book) before enabling it.

| Use | Example |
| --- | --- |
| [Website widget](docs/embedding.md) | `<script src="https://your-leido.example/widget.js" crossorigin="anonymous" defer></script>` and `<leido-widget></leido-widget>` |
| [GitHub README](docs/embedding.md#cards) | `![Reading now](https://your-leido.example/card/current.svg)` |
| [AI assistant](docs/mcp.md) | Local stdio or `https://your-leido.example/mcp` |
| [Your own code](docs/api.md) | `GET http://localhost:8787/api/current` |

## Development

The application runs directly on Node.js with built-in SQLite. It has no production npm dependencies.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build:site
npm run check:site
```

See [release instructions](docs/releasing.md) for site builds, portable packages and Docker images. Report security issues through [private vulnerability reporting](SECURITY.md).

## Credits

Thanks to the projects that documented the Amazon interfaces, including [Flyleaf](https://github.com/tldev/flyleaf), [reading-api](https://github.com/joaopcm/reading-api), [kindle-api](https://github.com/Xetera/kindle-api), [kindlesyncer](https://github.com/broemp/kindlesyncer) and [Audible](https://github.com/mkb79/Audible).

Leído is independent of Amazon. Kindle is a trademark of Amazon.com, Inc.

[MIT license](LICENSE) · [Newsreader license](site/fonts/Newsreader-OFL.txt) · [Inter license](site/fonts/Inter-OFL.txt)
