import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { FandangoClient } from "../fandango/client.js";
import { selectTheaters } from "../fandango/select.js";
import { compactShowtimes, compactTheater } from "./compact.js";
import { dateSchema, READ_ONLY_TOOL_ANNOTATIONS, theaterSelectionSchema } from "./common.js";
import { runTool } from "./response.js";

export function registerMovieShowtimesTool(server: McpServer, client: FandangoClient): void {
  server.registerTool(
    "fandango_movie_showtimes",
    {
      title: "Find Movie Showtimes",
      description:
        "Find read-only Fandango showtimes for one movie across nearby theaters on one date. Requires either zip or lat/long; lat/long is preferred when both are present. Returns the nearest 5 theaters unless maxTheaters or theaterIds says otherwise; omittedTheaters counts the rest. Showtimes are grouped by format, each with a showtimeHashCode for the seat tools.",
      inputSchema: {
        movieId: z.number().int().positive().describe("Fandango movie id, for example 241283."),
        date: dateSchema.describe("Show date in YYYY-MM-DD."),
        zip: z.string().trim().min(1).optional().describe("Search ZIP code."),
        lat: z.number().optional().describe("Search latitude."),
        long: z.number().optional().describe("Search longitude."),
        format: z.string().trim().min(1).optional().describe("Optional format filter, e.g. IMAX 70MM."),
        chainCode: z.string().trim().min(1).optional().describe("Optional theater chain code."),
        page: z.number().int().positive().optional().describe("Optional Fandango result page."),
        ...theaterSelectionSchema,
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
    },
    async (args) =>
      runTool(async () => {
        const result = await client.movieShowtimes(args);
        const selection = selectTheaters(result.data.theaters, args);
        return {
          fetchedAt: result.fetchedAt,
          query: result.query,
          hasShowtimes: result.data.hasShowtimes,
          count: selection.theaters.length,
          omittedTheaters: selection.omittedCount,
          theaters: selection.theaters.map((theater) => ({
            ...compactTheater(theater),
            showtimeCount: theater.showtimes.length,
            formatGroups: compactShowtimes(theater.showtimes),
          })),
        };
      }),
  );
}
