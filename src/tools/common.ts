import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

export const READ_ONLY_TOOL_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: true,
};

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

/** Shared inputs that keep multi-theater results small enough for one tool response. */
export const theaterSelectionSchema = {
  theaterIds: z
    .array(z.string().trim().min(1))
    .max(25)
    .optional()
    .describe("Only include these Fandango theater ids, for example [\"AANEM\"]."),
  maxTheaters: z
    .number()
    .int()
    .positive()
    .max(25)
    .optional()
    .describe("Maximum theaters to return, nearest first. Default: 5."),
  maxDistanceMiles: z.number().positive().optional().describe("Only include theaters within this many miles."),
};

export function todayLocalDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00`);
  parsed.setDate(parsed.getDate() + days);
  return todayLocalDate(parsed);
}
