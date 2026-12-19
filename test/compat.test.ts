import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.js";
import { assertAllowedFandangoRequest } from "../src/fandango/client.js";
import { selectTheaters } from "../src/fandango/select.js";
import { normalizeNearbyTheaters, normalizeSeatMap } from "../src/fandango/types.js";
import { columnRanges, compactSeatRows, compactShowtimes } from "../src/tools/compact.js";
import { MAX_RESPONSE_CHARS, textResponse } from "../src/tools/response.js";
import { DEFAULT_USER_AGENT, FANDANGO_ORIGIN } from "../src/meta.js";

test("loadConfig treats blank and unsubstituted bundle settings as unset", () => {
  const config = loadConfig({
    FANDANGO_USER_AGENT: "",
    FANDANGO_BASE_URL: "   ",
    FANDANGO_REQUEST_TIMEOUT_MS: "${user_config.timeout}",
  });

  assert.equal(config.userAgent, DEFAULT_USER_AGENT);
  assert.equal(config.baseUrl, FANDANGO_ORIGIN);
  assert.equal(config.request.timeoutMs, 15_000);
  assert.equal(loadConfig({ FANDANGO_USER_AGENT: "${user_config.user_agent}" }).userAgent, DEFAULT_USER_AGENT);
  assert.equal(loadConfig({ FANDANGO_USER_AGENT: "Custom/1.0" }).userAgent, "Custom/1.0");
});

test("selectTheaters keeps the nearest theaters and reports how many were left out", () => {
  const theaters = [
    { id: "FAR", name: "Far", distance: 30 },
    { id: "NEAR", name: "Near", distance: 1 },
    { id: "MID", name: "Mid", distance: 10 },
  ];

  const nearest = selectTheaters(theaters, { maxTheaters: 2 });
  assert.deepEqual(nearest.theaters.map((theater) => theater.id), ["NEAR", "MID"]);
  assert.equal(nearest.omittedCount, 1);

  assert.deepEqual(selectTheaters(theaters, { theaterIds: ["far"] }).theaters.map((theater) => theater.id), ["FAR"]);
  assert.deepEqual(
    selectTheaters(theaters, { maxDistanceMiles: 15 }).theaters.map((theater) => theater.id),
    ["NEAR", "MID"],
  );
  assert.equal(selectTheaters(theaters).theaters.length, 3);
});

test("compactShowtimes groups by format and drops ticketing URLs", () => {
  const base = { showDate: "2026-07-18", status: "available", isAvailable: true, expired: false };
  const groups = compactShowtimes([
    {
      ...base,
      date: "7:00p",
      startsAtLocal: "2026-07-18T19:00",
      formats: ["IMAX", "Reserved seating"],
      showtimeHashCode: "hash-1",
      ticketingJumpPageURL: "https://tickets.fandango.com/transaction/ticketing/jump.aspx?x=1",
    },
    { ...base, date: "9:30p", startsAtLocal: "2026-07-18T21:30", formats: ["IMAX", "Reserved seating"], showtimeHashCode: "hash-2" },
    { ...base, date: "8:00p", formats: ["Standard"], status: "soldout", isAvailable: false },
  ]);

  assert.deepEqual(groups, [
    {
      formats: "IMAX, Reserved seating",
      showtimes: [
        { startsAt: "2026-07-18T19:00", showtimeHashCode: "hash-1" },
        { startsAt: "2026-07-18T21:30", showtimeHashCode: "hash-2" },
      ],
    },
    { formats: "Standard", showtimes: [{ startsAt: "8:00p", status: "soldout" }] },
  ]);
  assert.equal(JSON.stringify(groups).includes("tickets.fandango.com"), false);
});

test("compactSeatRows summarizes each row as column ranges", () => {
  assert.equal(columnRanges([3, 1, 2, 7, 9, 10]), "1-3,7,9-10");

  const seatMap = normalizeSeatMap({
    seats: [
      { row: "A", column: 1, status: "A", type: "wheelchair" },
      { row: "A", column: 2, status: "A" },
      { row: "A", column: 3, status: "R" },
      { row: "B", column: 1, status: "R" },
    ],
  });

  assert.deepEqual(compactSeatRows(seatMap), [
    { row: "A", open: "1-2", taken: "3", wheelchair: "1" },
    { row: "B", taken: "1" },
  ]);
});

test("textResponse returns compact JSON and refuses oversized results", () => {
  const ok = textResponse({ a: 1 }, "MAP");
  assert.deepEqual(ok.content, [
    { type: "text", text: "MAP" },
    { type: "text", text: '{"a":1}' },
  ]);
  assert.equal(ok.structuredContent, undefined);

  const tooLarge = textResponse({ blob: "x".repeat(MAX_RESPONSE_CHARS) });
  assert.equal(tooLarge.isError, true);
  const first = tooLarge.content[0];
  assert.ok(first?.type === "text" && first.text.includes("RESPONSE_TOO_LARGE"));
  assert.ok(first.text.length < 1_000);
});

test("normalizeNearbyTheaters keeps theater ids and movie ids", () => {
  const result = normalizeNearbyTheaters({
    theaters: [
      {
        id: "AANEM",
        name: "AMC Metreon 16",
        distance: 0.875,
        city: "San Francisco",
        movies: [{ id: 237176, title: "Example Movie", variants: [] }, { title: "No id" }],
      },
    ],
    pagination: { totalPages: 13 },
  });

  assert.equal(result.totalPages, 13);
  assert.deepEqual(result.theaters[0]?.movies, [{ id: "237176", title: "Example Movie" }]);
  assert.throws(() => normalizeNearbyTheaters({ error: "bad location" }), /UPSTREAM_HTTP_ERROR/);
});

test("assertAllowedFandangoRequest allows only the exact nearby-theaters path", () => {
  assert.doesNotThrow(() =>
    assertAllowedFandangoRequest("GET", new URL("https://www.fandango.com/napi/theaterswithshowtimes?zipCode=94103")),
  );
  assert.throws(
    () => assertAllowedFandangoRequest("GET", new URL("https://www.fandango.com/napi/theaterswithshowtimes/checkout")),
    /FORBIDDEN_ENDPOINT/,
  );
  assert.throws(
    () => assertAllowedFandangoRequest("GET", new URL("https://www.fandango.com/napi/theaterswithshowtimesX")),
    /FORBIDDEN_ENDPOINT/,
  );
});
