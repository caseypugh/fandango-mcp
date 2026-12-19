import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { FandangoClient } from "../fandango/client.js";
import { scanMovieAvailability, type ScanMovieAvailabilityResult } from "../fandango/scan.js";
import { compactShowtimes, compactTheater } from "./compact.js";
import { dateSchema, READ_ONLY_TOOL_ANNOTATIONS, theaterSelectionSchema } from "./common.js";
import { runTool } from "./response.js";

export function compactScanResult(
  result: ScanMovieAvailabilityResult,
  options: { includeShowtimes: boolean; includeSeatDetails: boolean },
): Record<string, unknown> {
  return {
    fetchedAt: result.fetchedAt,
    query: { ...result.query, includeShowtimes: options.includeShowtimes },
    seatMapFetchCount: result.seatMapFetchCount,
    seatCountsTruncated: result.seatCountsTruncated,
    bestAvailability: result.bestAvailability.map((entry) => ({
      date: entry.date,
      theaterId: entry.theater.id,
      theaterName: entry.theater.name,
      startsAt: entry.startsAtLocal ?? entry.displayTime,
      formats: entry.formats.join(", "),
      showtimeHashCode: entry.showtimeHashCode,
      openSeats: entry.seats.availableSeatCount,
      totalSeats: entry.seats.totalSeatCount,
      ...(entry.bestOpenGroup === undefined ? {} : { bestOpenGroup: entry.bestOpenGroup.label }),
      ...(options.includeSeatDetails ? { openGroups: entry.openGroups.map((group) => group.label) } : {}),
    })),
    dates: result.dates.map((date) => ({
      date: date.date,
      hasShowtimes: date.hasShowtimes,
      omittedTheaters: date.omittedTheaterCount,
      theaters: date.theaters.map((theater) => ({
        id: theater.id,
        name: theater.name,
        ...(theater.distance === undefined ? {} : { distanceMiles: compactTheater(theater).distanceMiles }),
        showtimeCount: theater.showtimes.length,
        availableShowtimeCount: theater.showtimes.filter((showtime) => showtime.isAvailable).length,
        ...(options.includeShowtimes
          ? { formatGroups: compactShowtimes(theater.showtimes) }
          : { formats: [...new Set(theater.showtimes.map((showtime) => showtime.formats.join(", ")))] }),
      })),
    })),
  };
}

export function registerScanMovieAvailabilityTool(server: McpServer, client: FandangoClient): void {
  server.registerTool(
    "fandango_scan_movie_availability",
    {
      title: "Scan Movie Availability",
      description:
        "Scan one movie across a date range and nearby theaters. Read-only and capped at 31 days. By default each date lists showtime counts and formats per theater for the nearest 5 theaters; set includeShowtimes for every showtime and its showtimeHashCode. With includeSeatCounts, fetches seat maps and returns bestAvailability: up to 25 showtimes ranked by largest group of adjacent open seats. Narrow large scans with theaterIds, format, or fewer days.",
      inputSchema: {
        movieId: z.number().int().positive().describe("Fandango movie id, for example 241283."),
        startDate: dateSchema.describe("First show date in YYYY-MM-DD."),
        days: z.number().int().positive().max(31).describe("Number of dates to scan, capped at 31."),
        zip: z.string().trim().min(1).optional().describe("Search ZIP code."),
        lat: z.number().optional().describe("Search latitude."),
        long: z.number().optional().describe("Search longitude."),
        format: z.string().trim().min(1).optional().describe("Optional format filter, e.g. IMAX 70MM."),
        ...theaterSelectionSchema,
        includeShowtimes: z
          .boolean()
          .optional()
          .describe("List every showtime with its showtimeHashCode. Default: false (counts and formats only)."),
        includeSeatCounts: z
          .boolean()
          .optional()
          .describe("When true, fetch seat-map counts for available showtimes and rank them in bestAvailability."),
        includeSeatDetails: z
          .boolean()
          .optional()
          .describe("Like includeSeatCounts, and also lists up to 8 open-seat groups for each bestAvailability entry."),
        maxSeatMapFetches: z
          .number()
          .int()
          .positive()
          .max(250)
          .optional()
          .describe("Maximum seat-map requests when includeSeatCounts/includeSeatDetails is true. Default: 100."),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
    },
    async (args) =>
      runTool(async () => {
        const { includeShowtimes, ...options } = args;
        const result = await scanMovieAvailability(client, options);
        return compactScanResult(result, {
          includeShowtimes: includeShowtimes === true,
          includeSeatDetails: args.includeSeatDetails === true,
        });
      }),
  );
}
