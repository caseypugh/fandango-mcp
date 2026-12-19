import type { FandangoClient } from "./client.js";
import { FandangoError } from "./errors.js";
import { judgeSeats, type SeatJudgment } from "./judge.js";
import type { NormalizedShowtime, NormalizedTheater } from "./types.js";

export type ShowingVerdict =
  | SeatJudgment["verdict"]
  | "open_seating"
  | "sold_out"
  | "not_on_sale"
  | "unknown";

/** Verdicts worth showing a person who wants to go. front_only is counted apart: it is rarely what anyone wants. */
export const WORKABLE_VERDICTS: ReadonlySet<ShowingVerdict> = new Set(["good", "limited", "open_seating"]);

export interface FindShowingsOptions {
  zip: string;
  date: string;
  /** Local "HH:MM". A latest time earlier than earliestStart means after midnight. */
  earliestStart?: string | undefined;
  latestStart?: string | undefined;
  /** Latest time the movie may end, from start + trailerMinutes + runtime. */
  latestEnd?: string | undefined;
  trailerMinutes?: number | undefined;
  partySize?: number | undefined;
  frontRowsToSkip?: number | undefined;
  maxDistanceMiles?: number | undefined;
  /** Searched whatever their distance. */
  alwaysIncludeTheaterIds?: string[] | undefined;
  movieIds?: string[] | undefined;
  excludeMovieIds?: string[] | undefined;
  format?: string | undefined;
  /** false: list what is playing in the window without reading any seat chart. */
  checkSeats?: boolean | undefined;
  maxSeatChecks?: number | undefined;
}

export interface FoundShowing {
  movieId: string;
  theaterId: string;
  startsAtLocal: string;
  startMinutes: number;
  endMinutes?: number;
  formats: string[];
  verdict?: ShowingVerdict;
  summary?: string;
  judgment?: SeatJudgment;
  seatChartUrl?: string;
}

export interface FoundMovie {
  id: string;
  title: string;
  runtimeMinutes?: number;
}

export interface FindShowingsResult {
  theaters: NormalizedTheater[];
  movies: FoundMovie[];
  showings: FoundShowing[];
  /** Showings in the window whose seats were not read because maxSeatChecks was reached. */
  seatChecksSkipped: number;
  /** Theaters that could not be read, by id. */
  failedTheaterIds: string[];
}

export const DEFAULT_MAX_DISTANCE_MILES = 8;
export const DEFAULT_TRAILER_MINUTES = 20;
export const DEFAULT_MAX_SEAT_CHECKS = 200;
const THEATERS_PER_PAGE = 25;
const MAX_THEATER_PAGES = 6;
const CONCURRENCY = 6;

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** "HH:MM" to minutes after midnight. */
export function clockMinutes(clock: string): number {
  const [hours, minutes] = clock.split(":").map(Number);
  return (hours as number) * 60 + (minutes as number);
}

/** Minutes from midnight of `date` to a local "YYYY-MM-DDTHH:MM" time; past midnight runs over 1440. */
export function minutesFromDate(date: string, localDateTime: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localDateTime);
  const base = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match || !base) return undefined;
  const at = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  return Math.round((at - Date.UTC(Number(base[1]), Number(base[2]) - 1, Number(base[3]))) / 60_000);
}

export function formatClock(minutes: number): string {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

export interface TimeWindow {
  earliestStart: number;
  latestStart?: number;
  latestEnd?: number;
  trailerMinutes: number;
}

export function timeWindow(options: FindShowingsOptions): TimeWindow {
  const earliestStart = options.earliestStart === undefined ? 0 : clockMinutes(options.earliestStart);
  const after = (clock: string | undefined): number | undefined => {
    if (clock === undefined) return undefined;
    const minutes = clockMinutes(clock);
    return minutes < earliestStart ? minutes + 1440 : minutes;
  };
  const latestStart = after(options.latestStart);
  const latestEnd = after(options.latestEnd);
  return {
    earliestStart,
    ...(latestStart === undefined ? {} : { latestStart }),
    ...(latestEnd === undefined ? {} : { latestEnd }),
    trailerMinutes: options.trailerMinutes ?? DEFAULT_TRAILER_MINUTES,
  };
}

/** The showing's end in minutes when it fits the window, "unknown" when it fits but has no runtime, else undefined. */
export function fitsWindow(
  window: TimeWindow,
  startMinutes: number,
  runtimeMinutes: number | undefined,
): { endMinutes?: number } | undefined {
  if (startMinutes < window.earliestStart) return undefined;
  if (window.latestStart !== undefined && startMinutes > window.latestStart) return undefined;
  if (runtimeMinutes === undefined) return {};
  const endMinutes = startMinutes + window.trailerMinutes + runtimeMinutes;
  if (window.latestEnd !== undefined && endMinutes > window.latestEnd) return undefined;
  return { endMinutes };
}

/** Every theater within the radius, nearest first, reading as many result pages as that takes. */
export async function theatersWithinRadius(
  client: FandangoClient,
  zip: string,
  date: string,
  maxDistanceMiles: number,
): Promise<NormalizedTheater[]> {
  const found = new Map<string, NormalizedTheater>();
  for (let page = 1; page <= MAX_THEATER_PAGES; page += 1) {
    const { data } = await client.nearbyTheaters({ zip, date, page, limit: THEATERS_PER_PAGE });
    let beyond = data.theaters.length === 0;
    for (const { movies: _movies, ...theater } of data.theaters) {
      if (theater.distance !== undefined && theater.distance > maxDistanceMiles) beyond = true;
      else if (!found.has(theater.id)) found.set(theater.id, theater);
    }
    if (beyond || (data.totalPages !== undefined && page >= data.totalPages)) break;
  }
  return [...found.values()].sort(
    (left, right) => (left.distance ?? Number.POSITIVE_INFINITY) - (right.distance ?? Number.POSITIVE_INFINITY),
  );
}

function httpStatus(error: unknown): number | undefined {
  if (!(error instanceof FandangoError) || error.code !== "UPSTREAM_HTTP_ERROR") return undefined;
  const status = error.details?.status;
  return typeof status === "number" ? status : undefined;
}

async function judgeShowing(
  client: FandangoClient,
  showtime: NormalizedShowtime,
  reservedSeating: boolean | undefined,
  options: FindShowingsOptions,
): Promise<Pick<FoundShowing, "verdict" | "summary" | "judgment">> {
  if (!showtime.isAvailable) {
    return { verdict: "sold_out", summary: `Not available (${showtime.status}).` };
  }
  const openSeating = { verdict: "open_seating" as const, summary: "First come, first served; there is no seat chart to judge." };
  if (reservedSeating === false || showtime.showtimeHashCode === undefined) return openSeating;

  try {
    const { data } = await client.seatAvailability(showtime.showtimeHashCode);
    const judgment = judgeSeats(data, { partySize: options.partySize, frontRowsToSkip: options.frontRowsToSkip });
    return { verdict: judgment.verdict, summary: judgment.summary, judgment };
  } catch (error) {
    const status = httpStatus(error);
    // Fandango answers 400 for a showing with no seat chart and 404 for one it no longer sells.
    if (status === 400) return openSeating;
    if (status === 404) return { verdict: "not_on_sale", summary: "No longer on sale." };
    return { verdict: "unknown", summary: "The seat chart could not be read; open the link to check." };
  }
}

export async function findShowings(client: FandangoClient, options: FindShowingsOptions): Promise<FindShowingsResult> {
  const window = timeWindow(options);
  const wanted = options.movieIds?.length ? new Set(options.movieIds.map(String)) : undefined;
  const excluded = new Set((options.excludeMovieIds ?? []).map(String));

  const nearby = await theatersWithinRadius(
    client,
    options.zip,
    options.date,
    options.maxDistanceMiles ?? DEFAULT_MAX_DISTANCE_MILES,
  );
  const nearbyById = new Map(nearby.map((theater) => [theater.id.toUpperCase(), theater]));
  const extraIds = [...new Set((options.alwaysIncludeTheaterIds ?? []).map((id) => id.trim().toUpperCase()))].filter(
    (id) => id !== "" && !nearbyById.has(id),
  );
  const theaterIds = [...nearby.map((theater) => theater.id), ...extraIds];

  const theaters: NormalizedTheater[] = [];
  const movies = new Map<string, FoundMovie>();
  const failedTheaterIds: string[] = [];
  const pending: Array<{ showing: FoundShowing; showtime: NormalizedShowtime; reserved: boolean | undefined }> = [];

  const listings = await mapLimit(theaterIds, CONCURRENCY, async (theaterId) => {
    try {
      return (await client.theaterShowtimes({ theaterId, date: options.date, format: options.format })).data;
    } catch {
      failedTheaterIds.push(theaterId);
      return undefined;
    }
  });

  listings.forEach((listing, index) => {
    if (listing === undefined) return;
    // The nearby list carries the distance; the theater's own page carries the rest.
    const theater = { ...listing.theater, ...nearbyById.get((theaterIds[index] as string).toUpperCase()) };
    theaters.push(theater);

    for (const movie of listing.movies) {
      if (movie.id === undefined || excluded.has(movie.id) || (wanted !== undefined && !wanted.has(movie.id))) continue;
      for (const showtime of movie.showtimes) {
        if (showtime.expired || showtime.startsAtLocal === undefined) continue;
        const startMinutes = minutesFromDate(options.date, showtime.startsAtLocal);
        if (startMinutes === undefined) continue;
        const fit = fitsWindow(window, startMinutes, movie.runtimeMinutes);
        if (fit === undefined) continue;

        movies.set(movie.id, {
          id: movie.id,
          title: movie.title,
          ...(movie.runtimeMinutes === undefined ? {} : { runtimeMinutes: movie.runtimeMinutes }),
        });
        pending.push({
          showtime,
          reserved: theater.hasReservedSeating,
          showing: {
            movieId: movie.id,
            theaterId: theater.id,
            startsAtLocal: showtime.startsAtLocal,
            startMinutes,
            ...fit,
            formats: showtime.formats,
            ...(showtime.ticketingJumpPageURL === undefined ? {} : { seatChartUrl: showtime.ticketingJumpPageURL }),
          },
        });
      }
    }
  });

  let seatChecksSkipped = 0;
  if (options.checkSeats !== false) {
    const maxSeatChecks = options.maxSeatChecks ?? DEFAULT_MAX_SEAT_CHECKS;
    seatChecksSkipped = Math.max(pending.length - maxSeatChecks, 0);
    await mapLimit(pending.slice(0, maxSeatChecks), CONCURRENCY, async ({ showing, showtime, reserved }) => {
      Object.assign(showing, await judgeShowing(client, showtime, reserved, options));
    });
  }

  return {
    theaters,
    movies: [...movies.values()],
    showings: pending
      .map(({ showing }) => showing)
      .sort((left, right) => left.startMinutes - right.startMinutes || left.theaterId.localeCompare(right.theaterId)),
    seatChecksSkipped,
    failedTheaterIds,
  };
}
