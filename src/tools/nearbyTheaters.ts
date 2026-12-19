import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { FandangoClient } from "../fandango/client.js";
import { compactTheater } from "./compact.js";
import { dateSchema, READ_ONLY_TOOL_ANNOTATIONS, todayLocalDate } from "./common.js";
import { runTool } from "./response.js";

export function registerNearbyTheatersTool(server: McpServer, client: FandangoClient): void {
  server.registerTool(
    "fandango_nearby_theaters",
    {
      title: "Find Nearby Theaters",
      description:
        "List theaters near a ZIP code with the movies each is showing on one date. Start here to look up the theater ids and movie ids the other tools need.",
      inputSchema: {
        zip: z.string().trim().min(1).describe("Search ZIP code."),
        date: dateSchema.optional().describe("Show date in YYYY-MM-DD. Default: today."),
        limit: z.number().int().positive().max(25).optional().describe("Theaters per page, nearest first. Default: 10."),
        page: z.number().int().positive().optional().describe("Result page. Default: 1."),
        includeMovies: z
          .boolean()
          .optional()
          .describe("Include each theater's movie ids and titles. Default: true."),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
    },
    async (args) =>
      runTool(async () => {
        const query = {
          zip: args.zip,
          date: args.date ?? todayLocalDate(),
          limit: args.limit ?? 10,
          page: args.page ?? 1,
        };
        const result = await client.nearbyTheaters(query);
        return {
          fetchedAt: result.fetchedAt,
          query,
          ...(result.data.totalPages === undefined ? {} : { totalPages: result.data.totalPages }),
          count: result.data.theaters.length,
          theaters: result.data.theaters.map((theater) => ({
            ...compactTheater(theater),
            movieCount: theater.movies.length,
            ...(args.includeMovies === false ? {} : { movies: theater.movies }),
          })),
        };
      }),
  );
}
