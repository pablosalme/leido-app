# Configuration

All settings are optional. The defaults keep reading data local and disable third-party cover searches.

Use environment variables and restart the tracker. With Compose, copy `.env.example` to `.env` and edit it. Run `docker compose up -d` to apply the change. Node and the portable launchers use the process environment directly.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `LEIDO_REGION` | chosen during setup | Amazon store: `com`, `uk`, `de`, `fr`, `es`, `it`, `jp`, `ca`, `au`, `br`, `in` |
| `LEIDO_TZ` | your browser's, from setup | time zone that decides which day a session belongs to, such as `Europe/Madrid` |
| `LEIDO_DATA_DIR` | `./data` from source | folder for the database. [Portable builds](getting-started.md#portable-download) use a user folder and Docker uses `/data` |
| `LEIDO_PUBLIC` | `0` | only `1` enables intentional sharing, including anonymous access to your reading API |
| `LEIDO_PORT` | `8787` | HTTP port from 1 through 65535. Keep the container and host ports identical |
| `LEIDO_DEVICE_NAME` | `leido` | name shown in your Amazon device list |
| `LEIDO_ADMIN_TOKEN` | unset | enables local admin routes, at least 16 characters |
| `LEIDO_COVER_LOOKUP` | `off` | `on` sends titles and author information to Open Library to look for missing artwork |
| `LEIDO_OPEN` | unset | `1` opens the local dashboard on subsequent starts. Enabled in the portable launchers |
| `LEIDO_NO_OPEN` | unset | set to anything to prevent automatic browser opening, including in portable builds |

A store or time zone supplied here takes precedence over setup. A system `TZ` also supplies a time zone. The service listens on `127.0.0.1` by default. Local applications and other users of that computer can reach the reading server.

### Public sharing

`LEIDO_PUBLIC=1` makes the native server listen on all IPv4 interfaces. Anyone who can reach it can see reading data. Review [security](../SECURITY.md) before enabling this. API and image responses then allow cross-origin reads. Keep access private while hiding sensitive books.

Docker sets the internal `LEIDO_CONTAINER=1` flag to allow connections over its bridge. Do not set that flag on a native installation. Use a private Docker network, publish only on `127.0.0.1` and use an HTTPS proxy or tunnel on the host for intentional sharing. Preserve forwarding headers and exclude setup and admin paths. [Deployment example](getting-started.md#optional-public-sharing).

### Tracking

| Variable | Default | Meaning |
| --- | --- | --- |
| `LEIDO_POLL_IDLE_SEC` | `600` | seconds between checks when nothing is moving |
| `LEIDO_POLL_ACTIVE_SEC` | `90` | seconds between checks right after a book moved |
| `LEIDO_ACTIVE_WINDOW_SEC` | `1200` | how long after a change the faster checks continue |
| `LEIDO_SESSION_GAP_SEC` | `1800` | a pause longer than this starts a new session |
| `LEIDO_STARTED_PERCENT` | `5` | below this a book counts as not started, unless Leído saw it move |
| `LEIDO_FINISHED_PERCENT` | `97` | progress at which a book counts as finished |
| `LEIDO_MAX_SESSION_SEC` | `14400` | longer sessions are counted as this long |

Books rarely reach 100%: the last pages are usually notes and adverts. Lower `LEIDO_FINISHED_PERCENT` if your finished books stay "reading".

A Kindle only reports its position intermittently. Faster checks cannot reconstruct missing sessions. Recognised challenges pause automatic requests until an explicit retry. Rate limits persist across restarts.

### AI agents

| Variable | Default | Meaning |
| --- | --- | --- |
| `LEIDO_MCP` | `on` | `off` removes the MCP endpoint |
| `LEIDO_MCP_TOKEN` | unset | require this bearer token on `/mcp`; 16 characters or more |
| `LEIDO_MCP_ALLOWED_ORIGINS` | unset | comma-separated websites allowed to call `/mcp` from a browser |
| `LEIDO_MCP_RATE_PER_MINUTE` | `120` | requests per minute per address on `/mcp` |

See [AI agents](mcp.md).

## Admin routes

From the machine running Leído, set `LEIDO_ADMIN_TOKEN` and send the header `Authorization: Bearer <token>` with each request.

| Route | What it does |
| --- | --- |
| `GET /api/admin/status` | connection state, last check, last error, counts |
| `POST /api/admin/poll` | explicitly retries a paused poll after verification. Rate limits still apply |
| `PATCH /api/admin/books/:asin` | hides or shows a book with `{"hidden": true}`; calibrates a sent document with `{"percent": 33}` |

Without the variable these routes do not exist. Forwarded or remote requests are rejected even with a token. The admin token does not restrict reading routes.

## Hiding a book

To exclude a title from your dashboard and shared outputs, use a local request before publishing.

```sh
curl -X PATCH http://127.0.0.1:8787/api/admin/books/B000000000 \
  -H "Authorization: Bearer $LEIDO_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"hidden": true}'
```

A hidden book disappears from the API, the cards, the widget, the statistics and the MCP tools, along with its cover and its reading sessions. Send `{"hidden": false}` to bring it back.

The `asin` is the code in the book's Amazon address, after `/dp/`.

## Where the data lives

SQLite stores `leido.db` and its sidecar files in the data folder. It holds your books, sessions and covers, and also the device credentials for your Amazon account. Keep that folder private and include it in your backups. With Docker it lives in the `leido-data` volume.

To move Leído, stop it and copy the entire data folder securely. Use a separate directory for each reader. See [disconnecting, deleting and changing accounts](getting-started.md#disconnect-or-change-account).
