import type { NormalizedTheater } from "./types.js";

export interface TheaterSelection {
  theaterIds?: string[] | undefined;
  maxTheaters?: number | undefined;
  maxDistanceMiles?: number | undefined;
}

export const DEFAULT_MAX_THEATERS = 5;

export interface SelectedTheaters<T> {
  theaters: T[];
  matchedCount: number;
  omittedCount: number;
}

/**
 * Narrows a theater list to what one tool response can carry: optional id and
 * distance filters, nearest first, capped at maxTheaters.
 */
export function selectTheaters<T extends NormalizedTheater>(
  theaters: T[],
  selection: TheaterSelection = {},
): SelectedTheaters<T> {
  const wantedIds =
    selection.theaterIds === undefined || selection.theaterIds.length === 0
      ? undefined
      : new Set(selection.theaterIds.map((id) => id.trim().toUpperCase()));
  const maxTheaters = selection.maxTheaters ?? DEFAULT_MAX_THEATERS;

  const matched = theaters
    .filter((theater) => wantedIds === undefined || wantedIds.has(theater.id.toUpperCase()))
    .filter(
      (theater) =>
        selection.maxDistanceMiles === undefined ||
        theater.distance === undefined ||
        theater.distance <= selection.maxDistanceMiles,
    )
    .map((theater, index) => ({ theater, index }))
    .sort(
      (left, right) =>
        (left.theater.distance ?? Number.POSITIVE_INFINITY) - (right.theater.distance ?? Number.POSITIVE_INFINITY) ||
        left.index - right.index,
    )
    .map(({ theater }) => theater);

  const selected = matched.slice(0, maxTheaters);
  return { theaters: selected, matchedCount: matched.length, omittedCount: matched.length - selected.length };
}
