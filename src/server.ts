import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { APP_NAME, APP_VERSION } from "./meta.js";
import type { FandangoClient } from "./fandango/client.js";
import { registerTools } from "./tools/index.js";

const INSTRUCTIONS = `Read-only Fandango showtimes and seat availability. For "what can we see and are there good seats", call fandango_find_showings: it searches every theater within a radius for a time window and returns a plain seat verdict per showing. It cannot buy, hold or reserve tickets; give the user the seatChartUrl and let them buy. The server stores nothing about the user, so pass party size, time window, radius, theaters and movie choices on every call.

Before the first fandango_find_showings call, make sure you know (ask the user, or use what you already know about them): how many seats they need together, the earliest they can start, the latest start or the time they want the movie to end, how far they will travel, any theaters to always include, and movies they have ruled in or out. Call it once with checkSeats false to list what is playing, let the user rule movies out, then call it again to judge seats. Report verdicts in plain words without seat or row labels.

Lower-level tools:
1. fandango_nearby_theaters lists theater ids near a ZIP code and the movie ids each is showing.
2. fandango_movie_showtimes searches one movie across nearby theaters for a date, using zip or lat/long.
3. fandango_theater_showtimes lists one theater's showtimes for a date.
4. fandango_render_seat_map and fandango_seat_availability show open and taken seats for a showtimeHashCode.
5. fandango_scan_movie_availability scans one movie across several days.

Multi-theater results default to the nearest 5 theaters. Narrow with theaterIds, maxTheaters, maxDistanceMiles, or format. If a tool answers RESPONSE_TOO_LARGE, narrow the request and call it again.

This server cannot buy, hold, reserve, favorite, or validate tickets. It only performs GET requests to observed read-only /napi endpoints on www.fandango.com and refuses tickets.fandango.com, cart, checkout, account, payment, and ticketing paths. ticketingJumpPageURL and seatChartUrl values may be returned as metadata but must not be fetched by this MCP.`;

export function createServer(client: FandangoClient): McpServer {
  const server = new McpServer({ name: APP_NAME, version: APP_VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, client);
  return server;
}
