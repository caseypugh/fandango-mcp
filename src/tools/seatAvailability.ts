import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { FandangoClient } from "../fandango/client.js";
import { summarizeOpenSeatGroups } from "../fandango/types.js";
import { compactSeatRows, compactSeatSummary } from "./compact.js";
import { READ_ONLY_TOOL_ANNOTATIONS } from "./common.js";
import { runTool } from "./response.js";

export function registerSeatAvailabilityTool(server: McpServer, client: FandangoClient): void {
  server.registerTool(
    "fandango_seat_availability",
    {
      title: "Read Seat Availability",
      description:
        "Read the Fandango seat map for one showtimeHashCode and return open/taken seat counts, the largest groups of adjacent open seats, and open/taken column ranges for each row. This never enters ticketing or checkout.",
      inputSchema: {
        showtimeHashCode: z.string().trim().min(1).describe("Fandango showtimeHashCode from a showtime result."),
        referer: z.string().url().optional().describe("Optional browser page referer from captured traffic."),
        includeSeats: z
          .boolean()
          .optional()
          .describe("Also include one entry per seat with its id and x/y position. Default: false."),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
    },
    async (args) =>
      runTool(async () => {
        const result = await client.seatAvailability(args.showtimeHashCode, args.referer);
        return {
          fetchedAt: result.fetchedAt,
          query: result.query,
          ...compactSeatSummary(result.data),
          openGroups: summarizeOpenSeatGroups(result.data, 8).map((group) => group.label),
          rows: compactSeatRows(result.data),
          ...(args.includeSeats === true ? { seats: result.data.seats } : {}),
        };
      }),
  );
}
