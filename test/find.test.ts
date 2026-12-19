import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { FandangoClient } from "../src/fandango/client.js";
import { findShowings, fitsWindow, formatClock, minutesFromDate, timeWindow } from "../src/fandango/find.js";
import { judgeSeats } from "../src/fandango/judge.js";
import { normalizeSeatMap } from "../src/fandango/types.js";
import { compactFindResult } from "../src/tools/findShowings.js";

interface RawSeat {
  id: string;
  row: number;
  column: number;
  status: string;
  type: string;
  x: number;
  y: number;
  leftNeighbor: string;
  rightNeighbor: string;
}

/** A room of `rows` x `columns`; `open(row, column)` says which seats are free. Row 1 is nearest the screen. */
function room(rows: number, columns: number, open: (row: number, column: number) => boolean, aisleAfter?: number): { seats: RawSeat[] } {
  const seats: RawSeat[] = [];
  for (let row = 1; row <= rows; row += 1) {
    for (let column = 1; column <= columns; column += 1) {
      const joins = (other: number): boolean =>
        other >= 1 && other <= columns && !(aisleAfter !== undefined && Math.min(column, other) === aisleAfter);
      seats.push({
        id: `${row}-${column}`,
        row,
        column,
        status: open(row, column) ? "A" : "R",
        type: "standard",
        x: column * 50 + (aisleAfter !== undefined && column > aisleAfter ? 80 : 0),
        y: row * 100,
        leftNeighbor: joins(column - 1) ? `${row}-${column - 1}` : "",
        rightNeighbor: joins(column + 1) ? `${row}-${column + 1}` : "",
      });
    }
  }
  return { seats };
}

const judge = (raw: { seats: RawSeat[] }, options = {}) => judgeSeats(normalizeSeatMap(raw), options);

test("judgeSeats skips the front rows of a larger room and wants central seats", () => {
  const frontOnly = judge(room(10, 20, (row) => row <= 4));
  assert.equal(frontOnly.verdict, "front_only");
  assert.equal(frontOnly.roomSize, "medium");
  assert.equal(frontOnly.frontRowsSkipped, 4);

  const centralBack = judge(room(10, 20, (row, column) => row === 8 && column >= 8 && column <= 13));
  assert.equal(centralBack.verdict, "good");
  assert.equal(centralBack.groups.central, 5);

  const sideOnly = judge(room(10, 20, (row, column) => row === 8 && column <= 2));
  assert.equal(sideOnly.verdict, "limited");
  assert.match(sideOnly.summary, /off to the side/);
  assert.doesNotMatch(sideOnly.summary, /row \d|col/i);
});

test("judgeSeats lets a small room sit closer and counts the sides", () => {
  const secondRow = judge(room(5, 10, (row) => row === 2));
  assert.equal(secondRow.roomSize, "small");
  assert.equal(secondRow.frontRowsSkipped, 1);
  assert.equal(secondRow.verdict, "good");

  assert.equal(judge(room(5, 10, (row) => row === 1)).verdict, "front_only");
  assert.equal(judge(room(5, 10, (row) => row === 1), { frontRowsToSkip: 0 }).verdict, "good");
});

test("judgeSeats needs the whole party together and does not seat across an aisle", () => {
  const scattered = room(5, 10, (row, column) => row >= 2 && column % 2 === 0);
  assert.equal(judge(scattered).verdict, "none");
  assert.equal(judge(scattered, { partySize: 1 }).verdict, "good");

  const acrossAisle = judge(room(5, 10, (row, column) => row === 3 && (column === 5 || column === 6), 5));
  assert.equal(acrossAisle.verdict, "none");
  const sameSide = judge(room(5, 10, (row, column) => row === 3 && (column === 6 || column === 7), 5));
  assert.equal(sameSide.verdict, "limited");
  assert.equal(judge(room(5, 10, (row, column) => row === 3 && column >= 6 && column <= 8, 5), { partySize: 3 }).groups.side + judge(room(5, 10, (row, column) => row === 3 && column >= 6 && column <= 8, 5), { partySize: 3 }).groups.central, 1);
});

test("time window keeps showings by start and by end, and wraps past midnight", () => {
  const window = timeWindow({ zip: "00000", date: "2026-01-02", earliestStart: "19:30", latestStart: "22:00", latestEnd: "00:30" });
  assert.equal(window.latestEnd, 24 * 60 + 30);
  assert.equal(fitsWindow(window, 19 * 60, 100), undefined);
  assert.deepEqual(fitsWindow(window, 21 * 60, 120), { endMinutes: 21 * 60 + 20 + 120 });
  assert.equal(fitsWindow(window, 21 * 60 + 45, 150), undefined);
  assert.deepEqual(fitsWindow(window, 21 * 60 + 45, undefined), {});
  assert.equal(minutesFromDate("2026-01-02", "2026-01-03T00:15"), 24 * 60 + 15);
  assert.equal(formatClock(24 * 60 + 15), "00:15");
});

function showtime(time: string, hash: string, type = "available"): Record<string, unknown> {
  return { date: `2026-01-02T${time}`, ticketingDate: `2026-01-02+${time}`, type, showtimeHashCode: hash, ticketingJumpPageURL: `https://tickets.fandango.com/jump?h=${hash}` };
}

function theaterPage(id: string, reserved: boolean, movies: Array<{ id: number; title: string; runtime?: number; times: Array<Record<string, unknown>> }>): unknown {
  return {
    viewModel: {
      date: "2026-01-02",
      theater: { details: { id, name: `Theater ${id}`, hasReservedSeating: reserved } },
      movies: movies.map((movie) => ({ id: movie.id, title: movie.title, runtime: movie.runtime, variants: [{ filmFormatHeader: "Standard", amenityGroups: [{ showtimes: movie.times }] }] })),
    },
  };
}

function fakeClient(): { client: FandangoClient; requests: string[] } {
  const requests: string[] = [];
  const respond = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url: URL): Promise<Response> => {
    requests.push(url.pathname + url.search);
    if (url.pathname === "/napi/theaterswithshowtimes") {
      const page = Number(url.searchParams.get("page"));
      if (page === 1) return respond({ theaters: [{ id: "NEAR", name: "Near", distance: 2, hasReservedSeating: true }, { id: "OPEN", name: "Open", distance: 5, hasReservedSeating: false }], pagination: { totalPages: 3 } });
      if (page === 2) return respond({ theaters: [{ id: "FAR", name: "Far", distance: 20, hasReservedSeating: true }], pagination: { totalPages: 3 } });
      throw new Error("read a page past the radius");
    }
    if (url.pathname === "/napi/theaterMovieShowtimes/NEAR") {
      return respond(theaterPage("NEAR", true, [
        { id: 1, title: "Wanted", runtime: 100, times: [showtime("18:00", "early"), showtime("20:00", "good"), showtime("21:00", "gone"), showtime("21:30", "full", "soldout")] },
        { id: 2, title: "Skipped", runtime: 90, times: [showtime("20:00", "skipped")] },
      ]));
    }
    if (url.pathname === "/napi/theaterMovieShowtimes/OPEN") return respond(theaterPage("OPEN", false, [{ id: 1, title: "Wanted", runtime: 100, times: [showtime("20:30", "ga")] }]));
    if (url.pathname === "/napi/theaterMovieShowtimes/FAVE") return respond(theaterPage("FAVE", true, [{ id: 1, title: "Wanted", runtime: 100, times: [showtime("20:15", "front")] }]));
    if (url.pathname === "/napi/seatMap/good") return respond(room(10, 20, (row) => row === 8));
    if (url.pathname === "/napi/seatMap/front") return respond(room(10, 20, (row) => row === 1));
    if (url.pathname === "/napi/seatMap/gone") return respond({}, 404);
    throw new Error(`unexpected request ${url.pathname}`);
  };
  return { client: new FandangoClient(loadConfig({}), fetchImpl as never), requests };
}

test("findShowings searches the radius plus favorites and returns plain verdicts", async () => {
  const { client, requests } = fakeClient();
  const options = { zip: "00000", date: "2026-01-02", earliestStart: "19:30", latestStart: "22:00", maxDistanceMiles: 8, alwaysIncludeTheaterIds: ["fave"], excludeMovieIds: ["2"] };
  const result = await findShowings(client, options);

  assert.deepEqual(result.theaters.map((theater) => theater.id), ["NEAR", "OPEN", "FAVE"]);
  assert.deepEqual(
    result.showings.map((showing) => [showing.theaterId, showing.verdict]),
    [["NEAR", "good"], ["FAVE", "front_only"], ["OPEN", "open_seating"], ["NEAR", "not_on_sale"], ["NEAR", "sold_out"]],
  );
  assert.ok(!requests.some((request) => request.includes("seatMap/ga") || request.includes("seatMap/early") || request.includes("seatMap/skipped")));

  const compact = compactFindResult(result, { checkedSeats: true, includeUnworkable: false }) as { movies: Array<{ showingsInWindow: number; workableShowings: number; showings: Array<Record<string, unknown>> }> };
  assert.equal(compact.movies.length, 1);
  assert.equal(compact.movies[0]?.showingsInWindow, 5);
  assert.equal(compact.movies[0]?.workableShowings, 2);
  assert.deepEqual(compact.movies[0]?.showings.map((showing) => showing.startsAt), ["20:00", "20:30"]);
  assert.equal(compact.movies[0]?.showings[0]?.endsAbout, "22:00");
  assert.match(String(compact.movies[0]?.showings[0]?.seatChartUrl), /^https:\/\/tickets\.fandango\.com/);

  const before = requests.length;
  const listing = await findShowings(client, { ...options, checkSeats: false });
  assert.equal(requests.length, before, "a repeat search inside the cache window fetches nothing");
  assert.ok(listing.showings.every((showing) => showing.verdict === undefined));
});
