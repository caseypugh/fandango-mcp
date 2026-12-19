import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { FandangoClient } from "../fandango/client.js";
import {
  DEFAULT_MAX_DISTANCE_MILES,
  DEFAULT_TRAILER_MINUTES,
  findShowings,
  formatClock,
  WORKABLE_VERDICTS,
  type FindShowingsResult,
  type FoundShowing,
} from "../fandango/find.js";
import { dateSchema, READ_ONLY_TOOL_ANNOTATIONS, todayLocalDate } from "./common.js";
import { runTool } from "./response.js";

const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected 24-hour HH:MM");
const idSchema = z.union([z.string().trim().min(1), z.number().int().positive()]).transform(String);

/** Amenities nearly every showing lists; dropping them keeps the format text to what sets a showing apart. */
const COMMON_AMENITIES = /^(reserved seating|closed caption(s|ing)?|accessibility devices available|no passes|listening devices|stadium seating|standard)$/i;

function formats(showing: FoundShowing): string {
  // An amenity string arrives as one comma-joined entry, so split before filtering.
  const parts = showing.formats.flatMap((format) => format.split(",")).map((part) => part.trim());
  return [...new Set(parts)].filter((part) => part !== "" && !COMMON_AMENITIES.test(part)).join(", ");
}

function compactShowing(showing: FoundShowing, withLink: boolean): Record<string, unknown> {
  return {
    startsAt: formatClock(showing.startMinutes),
    ...(showing.endMinutes === undefined ? {} : { endsAbout: formatClock(showing.endMinutes) }),
    theaterId: showing.theaterId,
    ...(formats(showing) === "" ? {} : { formats: formats(showing) }),
    ...(showing.verdict === undefined ? {} : { verdict: showing.verdict, summary: showing.summary }),
    ...(showing.judgment === undefined ? {} : { percentSold: showing.judgment.percentSold }),
    ...(withLink && showing.seatChartUrl !== undefined ? { seatChartUrl: showing.seatChartUrl } : {}),
  };
}

/** Groups showings under their movie, keeping the ones worth showing and counting the rest. */
export function compactFindResult(
  result: FindShowingsResult,
  options: { checkedSeats: boolean; includeUnworkable: boolean },
): Record<string, unknown> {
  const movies = result.movies
    .map((movie) => {
      const all = result.showings.filter((showing) => showing.movieId === movie.id);
      const workable = all.filter((showing) => showing.verdict !== undefined && WORKABLE_VERDICTS.has(showing.verdict));
      const listed = !options.checkedSeats || options.includeUnworkable ? all : all.filter((showing) => showing.verdict === undefined || showing.verdict === "unknown" || WORKABLE_VERDICTS.has(showing.verdict));
      return {
        id: movie.id,
        title: movie.title,
        ...(movie.runtimeMinutes === undefined ? {} : { runtimeMinutes: movie.runtimeMinutes }),
        showingsInWindow: all.length,
        ...(options.checkedSeats
          ? {
              workableShowings: workable.length,
              frontOnlyShowings: all.filter((showing) => showing.verdict === "front_only").length,
            }
          : {}),
        theaterCount: new Set(all.map((showing) => showing.theaterId)).size,
        ...(options.checkedSeats
          ? {
              showings: listed.map((showing) =>
                compactShowing(showing, showing.verdict === undefined || showing.verdict === "unknown" || WORKABLE_VERDICTS.has(showing.verdict)),
              ),
            }
          : { startTimes: [...new Set(all.map((showing) => formatClock(showing.startMinutes)))] }),
      };
    })
    .sort((left, right) => (right.workableShowings ?? right.showingsInWindow) - (left.workableShowings ?? left.showingsInWindow));

  return {
    theatersSearched: result.theaters.length,
    theaters: result.theaters.map((theater) => ({
      id: theater.id,
      name: theater.name,
      ...(theater.city === undefined ? {} : { city: theater.city }),
      ...(theater.distance === undefined ? {} : { distanceMiles: Math.round(theater.distance * 10) / 10 }),
      ...(theater.hasReservedSeating === false ? { openSeating: true } : {}),
    })),
    movies,
    ...(result.seatChecksSkipped === 0 ? {} : { seatChecksSkipped: result.seatChecksSkipped }),
    ...(result.failedTheaterIds.length === 0 ? {} : { failedTheaterIds: result.failedTheaterIds }),
  };
}

export function registerFindShowingsTool(server: McpServer, client: FandangoClient): void {
  server.registerTool(
    "fandango_find_showings",
    {
      title: "Find Showings With Seats",
      description:
        "One-call search for a night out: every theater within a radius of a ZIP code, every movie, filtered to a time window, with a plain verdict on whether the party can still sit together away from the front. " +
        "Verdicts: good, limited, front_only, none, open_seating (first come, first served), sold_out, not_on_sale, unknown. Only good, limited, open_seating and unknown showings are listed; the rest are counted unless includeUnworkable is true. " +
        "Call it first with checkSeats false to list what is playing so the user can rule movies in or out, then again with excludeMovieIds or movieIds to judge seats. " +
        "This server keeps no preferences: pass the user's party size, time window, radius, theaters and movie choices on every call.",
      inputSchema: {
        zip: z.string().trim().min(1).describe("Search ZIP code."),
        date: dateSchema.optional().describe("Show date in YYYY-MM-DD. Default: today."),
        earliestStart: clockSchema.optional().describe("Earliest start time, local 24-hour HH:MM, for example \"19:30\"."),
        latestStart: clockSchema
          .optional()
          .describe("Latest start time, HH:MM. A time earlier than earliestStart means after midnight."),
        latestEnd: clockSchema
          .optional()
          .describe(
            "Latest time the movie may end, HH:MM, worked out as start + trailerMinutes + runtime. For a home-by time, subtract the drive home first. Showings with no known runtime are kept.",
          ),
        trailerMinutes: z
          .number()
          .int()
          .min(0)
          .max(60)
          .optional()
          .describe(`Minutes of trailers before the movie, used for endsAbout. Default: ${DEFAULT_TRAILER_MINUTES}.`),
        partySize: z.number().int().positive().max(12).optional().describe("Seats needed together in one row. Default: 2."),
        maxDistanceMiles: z
          .number()
          .positive()
          .max(50)
          .optional()
          .describe(`Search every theater within this many miles. Default: ${DEFAULT_MAX_DISTANCE_MILES}.`),
        alwaysIncludeTheaterIds: z
          .array(z.string().trim().min(1))
          .max(15)
          .optional()
          .describe("Theater ids to search whatever their distance, such as the user's favorites."),
        movieIds: z.array(idSchema).max(30).optional().describe("Only these Fandango movie ids."),
        excludeMovieIds: z.array(idSchema).max(60).optional().describe("Skip these Fandango movie ids."),
        format: z.string().trim().min(1).optional().describe("Only showings whose format text contains this, for example \"IMAX\" or \"70mm\"."),
        frontRowsToSkip: z
          .number()
          .int()
          .min(0)
          .max(10)
          .optional()
          .describe("Rows nearest the screen to treat as too close. Default: 1 in a small room, up to 4 in larger ones."),
        checkSeats: z
          .boolean()
          .optional()
          .describe("false lists movies and start times in the window without reading seat charts. Default: true."),
        includeUnworkable: z
          .boolean()
          .optional()
          .describe("Also list showings that are front rows only, have no usable seats, are sold out or are off sale. Default: false (they are only counted)."),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
    },
    async (args) =>
      runTool(async () => {
        const query = { ...args, date: args.date ?? todayLocalDate() };
        const result = await findShowings(client, query);
        return {
          fetchedAt: new Date().toISOString(),
          query,
          ...compactFindResult(result, {
            checkedSeats: args.checkSeats !== false,
            includeUnworkable: args.includeUnworkable === true,
          }),
        };
      }),
  );
}
