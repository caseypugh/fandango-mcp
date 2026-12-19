# Fandango MCP

Unofficial, read-only MCP server for Fandango showtimes and seat availability, reverse-engineered from observed web traffic.

Built entirely by GPT-5.5 via Codex CLI.

## Overview

Exposes anonymous, read-only Fandango movie discovery, theater calendars, showtimes, and seat maps through MCP. It can find showtimes and inspect available seats, but it cannot buy, hold, reserve, validate, favorite, or check out tickets.

- `fandango_find_showings` - search every theater within a radius for showings in a time window, with a plain seat verdict for the party
- `fandango_nearby_theaters` - list theaters near a ZIP code and the movies each is showing, to look up theater and movie ids
- `fandango_movie_showtimes` - search one movie across nearby theaters for a date
- `fandango_theater_showtimes` - list one theater's movie showtimes for a date
- `fandango_theater_calendar` - read a theater's available showtime dates
- `fandango_seat_availability` - read seat counts, open-seat groups, and per-row open/taken ranges for a showtime
- `fandango_scan_movie_availability` - scan movie availability across multiple days, optionally ranking showtimes by open seats
- `fandango_render_seat_map` - render a terminal seat map with open/taken seats and contiguous open groups

Planning a night out takes one tool. `fandango_find_showings` reads every theater within `maxDistanceMiles` of a ZIP code (plus any `alwaysIncludeTheaterIds`), keeps showings between `earliestStart` and `latestStart` or `latestEnd` (start + trailers + runtime), and judges each seat chart for `partySize` seats together. Verdicts are `good`, `limited`, `front_only`, `none`, `open_seating`, `sold_out`, `not_on_sale` and `unknown`; only `good`, `limited`, `open_seating` and `unknown` showings are listed unless `includeUnworkable` is set, and the rest are counted. Call it with `checkSeats: false` to list what is playing, then again with `excludeMovieIds` or `movieIds` to judge seats.

The seat judgment counts adjacent open seats in one row, using Fandango's own neighbor data so an aisle does not count as adjacent, and leaves out wheelchair spaces. It treats the rows nearest the screen as too close: one row in a small room (six rows or fewer and 65 seats or fewer), up to four in larger rooms, or `frontRowsToSkip`. In medium and large rooms only the middle 60% of the width counts toward `good`.

The server keeps no preferences. The assistant holds what it knows about the user and passes it on each call. Identical requests within 45 seconds share one fetch.

Lower-level workflow: `fandango_nearby_theaters` finds theater and movie ids, `fandango_movie_showtimes` or `fandango_theater_showtimes` returns a `showtimeHashCode`, then `fandango_render_seat_map` or `fandango_seat_availability` inspects seats. For multi-day "good seats" searches, use `fandango_scan_movie_availability` with `includeSeatCounts`; it returns `bestAvailability`, ranked by the largest group of adjacent open seats.

Responses are sized for MCP clients. Multi-theater tools return the nearest 5 theaters by default (`maxTheaters`, `theaterIds`, `maxDistanceMiles`, and `format` narrow or widen that), and a result over 60,000 characters is refused with `RESPONSE_TOO_LARGE` so the caller can narrow the request.

Seat map symbols: `□` open, `☒` taken, `▣` open wheelchair, `▦` taken wheelchair.

## Setup

Requires Node.js 20.18 or later and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm run build
```

`pnpm run verify` runs the type-check, tests, and build together.

### Claude Code

Register the built server for all your projects, using the absolute path to this folder:

```bash
claude mcp add --scope user fandango -- node /absolute/path/to/fandango-mcp/dist/index.js
```

Then run `/mcp` inside Claude Code to confirm `fandango` is connected.

### Claude Desktop

Build the one-file bundle and open it:

```bash
pnpm run pack:mcpb
```

This writes `artifacts/fandango-mcp.mcpb`. Open that file (or drag it into Settings > Extensions) and choose Install. The User-Agent setting is optional; leave it blank to use the default.

To register it by hand instead, add this under `mcpServers` in `claude_desktop_config.json` and restart Claude Desktop:

```json
{
  "fandango": {
    "command": "node",
    "args": ["/absolute/path/to/fandango-mcp/dist/index.js"]
  }
}
```

### Configuration

All optional, set as environment variables or in a `.env` file (see `.env.example`):

- `FANDANGO_USER_AGENT` - browser User-Agent sent to Fandango
- `FANDANGO_REQUEST_TIMEOUT_MS` - per-request timeout, default 15000
- `FANDANGO_BASE_URL` - must stay on `https://www.fandango.com`; other hosts are refused

### Trying it without a client

```bash
pnpm run live-smoke --mode calendar --theaterId AANEM
```
