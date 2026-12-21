# AI agents (MCP)

Leído is a [Model Context Protocol](https://modelcontextprotocol.io) server. Connect an assistant to it and it can answer questions like:

- "What am I reading right now?"
- "How much of it is left?"
- "Which books did I finish this year, and how long did each take?"
- "How many hours do I spend on an average book?"
- "When do I usually read?"
- "Which days did I read in November?"

## Connecting

Use a trusted client. An assistant can send your data to its provider. The local HTTP address is `http://localhost:8787/mcp`. You can also use stdio on the same machine. After `logout` the previous session can no longer read saved history.

### By address

For remote clients you must first [publish your installation](getting-started.md#optional-public-sharing). This exposes reading data through the other endpoints even when you protect MCP. Use your own address followed by `/mcp`.

```json
{
  "mcpServers": {
    "leido": { "type": "http", "url": "https://your-leido.example/mcp" }
  }
}
```

The file this goes in, and the exact field names, depend on the agent. Many also have a screen where you paste the address. This is the way to let other people's agents see your reading: share the address.

### By command

For agents that launch a program on your computer. This reads your local database directly, so it only makes sense on the machine that runs Leído.

```json
{
  "mcpServers": {
    "leido": {
      "command": "node",
      "args": ["/path/to/leido/src/cli.ts", "mcp"],
      "env": { "LEIDO_DATA_DIR": "/path/to/leido/data" }
    }
  }
}
```

An agent that only launches commands can still reach a remote Leído through a bridge: `npx mcp-remote https://your-leido.example/mcp`.

## Tools

All six tools only read.

| Tool | Arguments | Answers |
| --- | --- | --- |
| `get_current_book` | none | the book being read now, percent read and left, estimated time left |
| `list_books` | `status`, `year`, `limit` | books by state (`reading`, `finished`, `unread`) and year, most recent first |
| `get_book` | `title` or `asin` | one book: dates, days it took and days actually read, time spent per day and per session, pace and estimated total time, the hours and weekdays it was read, recent sessions |
| `get_reading_stats` | `year` | books finished, days read, minutes read, current and longest streak |
| `get_reading_time` | `year`, or nothing for all time | days and minutes per book (average, median, fastest, slowest), minutes per day, reading day, week and month, session length, time spent on each book, reading by weekday, hour and month |
| `get_reading_calendar` | `year`, `month` | which days had reading, with minutes and books per day |

Times are ISO 8601 in UTC. Days are counted in your time zone, which each answer names.

Reading time answers carry `notes` that say what each figure leaves out: minutes from Leído's own polling run low, days known to have had reading without measured minutes are kept out of the averages per reading day, and book averages only count books seen from the start. Figures that cannot be worked out are `null`, and projections are named `estimated…`. The [API](api.md#apitime) explains each field; `get_reading_time` lists the 25 books with the most time in `byBook`, and `byBookTotal` says how many there were.

## How it is kept safe

- **It can only read.** No tool changes anything or contacts Amazon, and the Amazon credentials are never exposed.
- **It shows exactly what the public API shows.** A [hidden book](configuration.md#hiding-a-book) does not exist for agents.
- **Input is bounded.** Arguments are validated, unknown arguments are refused, requests are capped at 64 KB and rate-limited per address.
- **Errors do not leak.** Internal failures are logged on the server and reported to the agent only as "internal error".
- **Book titles are treated as data.** The server tells agents that titles and authors come from Amazon and are not instructions.

The HTTP endpoint accepts local requests by default. Public mode without a token or origin list also opens it to cross-origin requests. An explicit browser origin list grants the listed websites permission to read via MCP, even locally. Set a token to restrict non-browser clients as well.

| Setting | Effect |
| --- | --- |
| `LEIDO_MCP_TOKEN` | callers must send `Authorization: Bearer <token>` |
| `LEIDO_MCP_ALLOWED_ORIGINS` | only these websites may call it from a browser |
| `LEIDO_MCP_RATE_PER_MINUTE` | requests per minute per address (default 120) |
| `LEIDO_MCP=off` | removes the endpoint |

With a token set, give it to the agent as a bearer token or header:

```json
{
  "mcpServers": {
    "leido": {
      "type": "http",
      "url": "https://your-leido.example/mcp",
      "headers": { "Authorization": "Bearer your-token" }
    }
  }
}
```

Leído does not offer OAuth sign-in. An agent that only accepts remote servers with OAuth can use the open endpoint, not the token.

## Technical notes

- Transport: Streamable HTTP at `POST /mcp`, answered with plain JSON. It is stateless: no session id, no server-sent stream, so `GET /mcp` answers 405.
- Protocol versions: `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`. The server answers in the version the client asks for when it knows it.
- Capabilities: tools only.
- Checked with the official MCP Inspector over both transports.
