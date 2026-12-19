import type { NormalizedSeat, NormalizedSeatMap } from "./types.js";

export type SeatVerdict = "good" | "limited" | "front_only" | "none";
export type RoomSize = "small" | "medium" | "large";

export interface SeatJudgeOptions {
  /** Seats needed side by side in one row. Default: 2. */
  partySize?: number | undefined;
  /** Rows nearest the screen to treat as too close. Default: scaled to the room. */
  frontRowsToSkip?: number | undefined;
}

export interface SeatJudgment {
  verdict: SeatVerdict;
  /** One plain sentence with no seat or row labels. */
  summary: string;
  partySize: number;
  roomSize: RoomSize;
  rowCount: number;
  frontRowsSkipped: number;
  openSeats: number;
  totalSeats: number;
  percentSold: number;
  /** Ways to seat the party, by where they are. Overlapping positions in one open run each count. */
  groups: { central: number; side: number; front: number };
}

const DEFAULT_PARTY_SIZE = 2;
/** The middle share of a row's width that counts as central. */
const CENTRAL_SHARE = 0.6;

export function roomSizeFor(rowCount: number, totalSeats: number): RoomSize {
  if (rowCount <= 6 && totalSeats <= 65) return "small";
  if (rowCount >= 13 || totalSeats >= 220) return "large";
  return "medium";
}

/**
 * How many front rows are too close. In a small room only the very first row
 * counts as the front; bigger rooms give up as many as four.
 */
export function defaultFrontRowsToSkip(rowCount: number, roomSize: RoomSize): number {
  if (rowCount <= 1) return 0;
  if (roomSize === "small") return 1;
  return Math.min(4, Math.ceil(rowCount / 2));
}

function naturalCompare(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

/** Rows ordered front (nearest the screen) to back. Fandango draws the screen at the top, so smaller y is closer. */
function rowsFrontToBack(seats: NormalizedSeat[]): NormalizedSeat[][] {
  const byRow = new Map<string, NormalizedSeat[]>();
  for (const seat of seats) {
    const row = byRow.get(seat.row) ?? [];
    row.push(seat);
    byRow.set(seat.row, row);
  }

  const rows = [...byRow.entries()].map(([name, rowSeats]) => {
    const ys = rowSeats.flatMap((seat) => (seat.y === undefined ? [] : [seat.y]));
    return { name, seats: rowSeats, y: ys.length === rowSeats.length ? Math.min(...ys) : undefined };
  });
  const usePosition = rows.every((row) => row.y !== undefined);

  return rows
    .sort((left, right) =>
      usePosition && left.y !== right.y
        ? (left.y as number) - (right.y as number)
        : naturalCompare(left.name, right.name),
    )
    .map((row) => row.seats);
}

function position(seat: NormalizedSeat, usePosition: boolean): number {
  return usePosition ? (seat.x as number) : seat.column;
}

export function judgeSeats(seatMap: NormalizedSeatMap, options: SeatJudgeOptions = {}): SeatJudgment {
  const partySize = Math.max(1, Math.floor(options.partySize ?? DEFAULT_PARTY_SIZE));
  const rows = rowsFrontToBack(seatMap.seats);
  const rowCount = rows.length;
  const totalSeats = seatMap.totalSeatCount;
  const openSeats = seatMap.availableSeatCount;
  const roomSize = roomSizeFor(rowCount, totalSeats);
  const frontRowsSkipped = Math.min(
    Math.max(0, Math.floor(options.frontRowsToSkip ?? defaultFrontRowsToSkip(rowCount, roomSize))),
    Math.max(rowCount - 1, 0),
  );

  const usePosition = seatMap.seats.length > 0 && seatMap.seats.every((seat) => seat.x !== undefined);
  const hasNeighborInfo = seatMap.seats.some((seat) => seat.neighborIds !== undefined);
  const positions = seatMap.seats.map((seat) => position(seat, usePosition));
  const low = Math.min(...positions);
  const high = Math.max(...positions);
  const margin = ((high - low) * (1 - CENTRAL_SHARE)) / 2;

  const beside = (left: NormalizedSeat, right: NormalizedSeat): boolean =>
    hasNeighborInfo
      ? (left.neighborIds?.includes(right.id) ?? false) || (right.neighborIds?.includes(left.id) ?? false)
      : right.column === left.column + 1;

  const groups = { central: 0, side: 0, front: 0 };
  rows.forEach((rowSeats, rowIndex) => {
    const ordered = [...rowSeats].sort((left, right) => position(left, usePosition) - position(right, usePosition));
    let run: NormalizedSeat[] = [];
    const closeRun = (): void => {
      for (let start = 0; start + partySize <= run.length; start += 1) {
        const first = run[start] as NormalizedSeat;
        const last = run[start + partySize - 1] as NormalizedSeat;
        const center = (position(first, usePosition) + position(last, usePosition)) / 2;
        if (rowIndex < frontRowsSkipped) groups.front += 1;
        else if (center >= low + margin && center <= high - margin) groups.central += 1;
        else groups.side += 1;
      }
      run = [];
    };

    for (const seat of ordered) {
      const usable = seat.isAvailable && !seat.isWheelchair;
      const previous = run[run.length - 1];
      if (!usable || (previous !== undefined && !beside(previous, seat))) closeRun();
      if (usable) run.push(seat);
    }
    closeRun();
  });

  // In a small room the sides are still close to the middle, so they count in full.
  const usable = roomSize === "small" ? groups.central + groups.side : groups.central;
  const verdict: SeatVerdict =
    usable >= 3 ? "good" : usable >= 1 || groups.side > 0 ? "limited" : groups.front > 0 ? "front_only" : "none";

  const party = partySize === 1 ? "single seats" : partySize === 2 ? "pairs" : `groups of ${partySize}`;
  const where =
    verdict === "good"
      ? `${usable >= 6 ? "Plenty of" : "A few"} ${party} away from the front`
      : verdict === "limited"
        ? usable >= 1
          ? `Only one or two ${party} away from the front`
          : `The only ${party} away from the front are off to the side`
        : verdict === "front_only"
          ? `The only ${party} left are in the front ${frontRowsSkipped === 1 ? "row" : "rows"}`
          : partySize === 1
            ? "No seats left"
            : `No ${partySize} seats together`;

  return {
    verdict,
    summary: `${where}; ${openSeats} of ${totalSeats} seats open in a ${roomSize} room.`,
    partySize,
    roomSize,
    rowCount,
    frontRowsSkipped,
    openSeats,
    totalSeats,
    percentSold: totalSeats === 0 ? 0 : Math.round(((totalSeats - openSeats) / totalSeats) * 100),
    groups,
  };
}
