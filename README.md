# Fandango MCP

Ask your AI assistant what's playing near you tonight and whether you can still get good seats.

This is an unofficial, read-only [MCP](https://modelcontextprotocol.io) server for Fandango. It gives an assistant such as Claude or ChatGPT the ability to look up theaters, showtimes and seat charts. It never buys, holds or reserves anything; you get a link to the seat chart and buy the tickets yourself.

## What you can ask

Once it's connected, talk to your assistant normally:

- "What's playing within 8 miles of me tonight after 7:30?"
- "We need two seats together, not in the front rows. Which showings of Dune still work?"
- "We want to be out of the theater by 11. What are our options?"
- "Is the 9:15 showing filling up?"
- "Find me a Saturday matinee of the new Pixar movie with four seats in a row."

The assistant answers in plain words, such as "plenty of pairs away from the front" or "front row only", and links each showing's seat chart.

## How it judges seats

For each showing it reads the seat chart and looks for enough open seats side by side for your group.

- **Together means together.** Seats across an aisle don't count, and wheelchair spaces are left out.
- **Not too close.** The rows nearest the screen are skipped: only the first row in a small room, up to four rows in a big one.
- **Not off in a corner.** In medium and large rooms, only seats near the middle count as good.
- **Open seating is flagged.** Theaters that are first come, first served have no chart to judge, so they are listed as open seating.

Showings that are sold out, off sale or front row only are counted but left out of the list unless you ask for them.

## Install

You need [Node.js](https://nodejs.org) 20.18 or later and [pnpm](https://pnpm.io). Download this repository, then from its folder:

```bash
pnpm install
```

```bash
pnpm run build
```

Then connect it to your assistant. In each command below, replace `/absolute/path/to/fandango-mcp` with the folder's real path.

### Claude Code

```bash
claude mcp add --scope user fandango -- node /absolute/path/to/fandango-mcp/dist/index.js
```

Run `/mcp` inside Claude Code to confirm `fandango` is connected.

### Claude Desktop

Build an installable bundle:

```bash
pnpm run pack:mcpb
```

Open `artifacts/fandango-mcp.mcpb`, or drag it into Settings > Extensions, and choose Install.

To set it up by hand instead, add this under `mcpServers` in `claude_desktop_config.json` and restart Claude Desktop:

```json
{
  "fandango": {
    "command": "node",
    "args": ["/absolute/path/to/fandango-mcp/dist/index.js"]
  }
}
```

### ChatGPT desktop app, Codex CLI and the Codex IDE extension

These three share one configuration, so setting it up once covers all of them:

```bash
codex mcp add fandango -- node /absolute/path/to/fandango-mcp/dist/index.js
```

Or, in the ChatGPT desktop app, open Settings > MCP servers > Add server, choose STDIO, and enter the command `node` with the argument `/absolute/path/to/fandango-mcp/dist/index.js`.

ChatGPT on the web is not supported. It only connects to MCP servers hosted on the internet, and this one runs on your own computer.

### Other MCP clients

Any client that can start a local (stdio) MCP server works. Point it at `node /absolute/path/to/fandango-mcp/dist/index.js`.

## What it can do

| Tool | What it's for |
| --- | --- |
| `fandango_find_showings` | The main one. Searches every theater within a radius for a time window and gives a seat verdict for your group. |
| `fandango_nearby_theaters` | Lists theaters near a ZIP code and what each is showing. |
| `fandango_movie_showtimes` | Finds one movie's showtimes across nearby theaters. |
| `fandango_theater_showtimes` | Lists one theater's showtimes for a date. |
| `fandango_theater_calendar` | Shows which dates a theater has showtimes for. |
| `fandango_seat_availability` | Reads open and taken seats for one showing. |
| `fandango_render_seat_map` | Draws a text seat map for one showing. |
| `fandango_scan_movie_availability` | Checks one movie across several days. |

You don't need to know these. The assistant picks the right one.

## Good to know

- **It's unofficial.** It reads the same data Fandango's website loads in your browser. Fandango can change that at any time, which would break this until it's updated, and automated access may be against Fandango's terms of use. Use it for yourself, lightly.
- **Seats change fast.** A verdict is a snapshot. Open the seat chart link before you count on it.
- **It doesn't remember you.** The server stores nothing. Your assistant keeps track of your ZIP code, group size and favorite theaters, and passes them along each time.
- **Some movies have no runtime listed**, so "out by 11" can't be checked for those showings. They are kept rather than dropped.
- **US only**, searched by ZIP code.

## Settings

All optional. Set them as environment variables or in a `.env` file (see `.env.example`).

| Setting | What it does |
| --- | --- |
| `FANDANGO_USER_AGENT` | The browser identity sent to Fandango. |
| `FANDANGO_REQUEST_TIMEOUT_MS` | How long to wait for Fandango, in milliseconds. Default 15000. |
| `FANDANGO_BASE_URL` | Must stay `https://www.fandango.com`. Any other host is refused. |

## Working on it

```bash
pnpm run verify
```

That runs the type-check, the tests and the build. To try a live request without an assistant:

```bash
pnpm run live-smoke --mode calendar --theaterId AANEM
```

[AGENTS.md](AGENTS.md) explains the code layout and the rules to keep, for people and coding agents alike. [docs/api-spec.md](docs/api-spec.md) documents the Fandango endpoints it reads.

## Credits

Based on [atfinke/fandango-mcp](https://github.com/atfinke/fandango-mcp). MIT licensed; see [LICENSE](LICENSE).
