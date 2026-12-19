import type {
  NormalizedSeatMap,
  NormalizedShowtime,
  NormalizedTheater,
  OpenSeatGroup,
} from "../fandango/types.js";

export interface CompactShowtime {
  startsAt: string;
  showtimeHashCode?: string;
  status?: string;
  openSeats?: number;
  totalSeats?: number;
  bestOpenGroup?: string;
}

export interface CompactFormatGroup {
  formats: string;
  showtimes: CompactShowtime[];
}

type ShowtimeWithSeats = NormalizedShowtime & {
  seats?: { availableSeatCount: number; totalSeatCount: number };
  openGroups?: OpenSeatGroup[];
};

export function compactShowtime(showtime: ShowtimeWithSeats): CompactShowtime {
  const bestOpenGroup = showtime.openGroups?.[0]?.label;
  return {
    startsAt: showtime.startsAtLocal ?? showtime.date,
    ...(showtime.showtimeHashCode === undefined ? {} : { showtimeHashCode: showtime.showtimeHashCode }),
    ...(showtime.isAvailable ? {} : { status: showtime.expired ? "expired" : showtime.status }),
    ...(showtime.seats === undefined
      ? {}
      : { openSeats: showtime.seats.availableSeatCount, totalSeats: showtime.seats.totalSeatCount }),
    ...(bestOpenGroup === undefined ? {} : { bestOpenGroup }),
  };
}

/** Groups showtimes that share a format so the format text is sent once, not per showtime. */
export function compactShowtimes(showtimes: ShowtimeWithSeats[]): CompactFormatGroup[] {
  const groups = new Map<string, CompactShowtime[]>();
  for (const showtime of showtimes) {
    const formats = showtime.formats.join(", ");
    const group = groups.get(formats) ?? [];
    group.push(compactShowtime(showtime));
    groups.set(formats, group);
  }
  return [...groups.entries()].map(([formats, grouped]) => ({ formats, showtimes: grouped }));
}

export function compactTheater(theater: NormalizedTheater): Record<string, unknown> {
  return {
    id: theater.id,
    name: theater.name,
    ...(theater.distance === undefined ? {} : { distanceMiles: Math.round(theater.distance * 10) / 10 }),
    ...(theater.address === undefined ? {} : { address: theater.address }),
    ...(theater.city === undefined ? {} : { city: theater.city }),
    ...(theater.state === undefined ? {} : { state: theater.state }),
    ...(theater.zip === undefined ? {} : { zip: theater.zip }),
    ...(theater.chainCode === undefined ? {} : { chainCode: theater.chainCode }),
  };
}

/** Collapses sorted or unsorted column numbers into a range string such as "1-4,7,9-12". */
export function columnRanges(columns: number[]): string {
  const sorted = [...new Set(columns)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start: number | undefined;
  let previous: number | undefined;

  const flush = (): void => {
    if (start === undefined || previous === undefined) return;
    parts.push(start === previous ? String(start) : `${start}-${previous}`);
  };

  for (const column of sorted) {
    if (start === undefined || previous === undefined || column !== previous + 1) {
      flush();
      start = column;
    }
    previous = column;
  }
  flush();

  return parts.join(",");
}

export interface CompactSeatRow {
  row: string;
  open?: string;
  taken?: string;
  wheelchair?: string;
}

/** One entry per row with open/taken column ranges, in place of one object per seat. */
export function compactSeatRows(seatMap: NormalizedSeatMap): CompactSeatRow[] {
  const rows = new Map<string, { open: number[]; taken: number[]; wheelchair: number[] }>();
  for (const seat of seatMap.seats) {
    const row = rows.get(seat.row) ?? { open: [], taken: [], wheelchair: [] };
    (seat.isAvailable ? row.open : row.taken).push(seat.column);
    if (seat.isWheelchair) row.wheelchair.push(seat.column);
    rows.set(seat.row, row);
  }

  return [...rows.entries()].map(([row, columns]) => ({
    row,
    ...(columns.open.length === 0 ? {} : { open: columnRanges(columns.open) }),
    ...(columns.taken.length === 0 ? {} : { taken: columnRanges(columns.taken) }),
    ...(columns.wheelchair.length === 0 ? {} : { wheelchair: columnRanges(columns.wheelchair) }),
  }));
}

export function compactSeatSummary(seatMap: NormalizedSeatMap): Record<string, unknown> {
  return {
    ...(seatMap.theaterId === undefined ? {} : { theaterId: seatMap.theaterId }),
    ...(seatMap.theaterName === undefined ? {} : { theaterName: seatMap.theaterName }),
    ...(seatMap.auditoriumId === undefined ? {} : { auditoriumId: seatMap.auditoriumId }),
    totalSeatCount: seatMap.totalSeatCount,
    availableSeatCount: seatMap.availableSeatCount,
    takenSeatCount: seatMap.takenSeatCount,
  };
}
