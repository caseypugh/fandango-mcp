import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { FandangoError } from "../fandango/errors.js";

/**
 * Claude Code rejects tool results above roughly 25,000 tokens. Staying under
 * this many characters keeps a response comfortably inside that limit.
 */
export const MAX_RESPONSE_CHARS = 60_000;

export function textResponse(data: Record<string, unknown>, leadingText?: string): CallToolResult {
  const json = JSON.stringify(data);
  const size = json.length + (leadingText?.length ?? 0);

  if (size > MAX_RESPONSE_CHARS) {
    return errorResponse(
      new FandangoError(
        "RESPONSE_TOO_LARGE",
        "The result is too large to return. Narrow the request: lower maxTheaters, pass theaterIds, add a format filter, scan fewer days, or leave includeShowtimes off.",
        { responseChars: size, maxResponseChars: MAX_RESPONSE_CHARS },
      ).toResult(),
    );
  }

  return {
    content: [
      ...(leadingText === undefined ? [] : [{ type: "text" as const, text: leadingText }]),
      { type: "text" as const, text: json },
    ],
  };
}

function errorResponse(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    isError: true,
  };
}

function failure(error: unknown): CallToolResult {
  if (error instanceof FandangoError) return errorResponse(error.toResult());
  return errorResponse({
    error: { code: "UNKNOWN", message: error instanceof Error ? error.message : String(error) },
  });
}

export async function runTool(fn: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    return textResponse(await fn());
  } catch (error) {
    return failure(error);
  }
}

/** Like runTool, but puts a plain-text block (such as a rendered seat map) ahead of the JSON. */
export async function runToolWithText(
  fn: () => Promise<{ text: string; data: Record<string, unknown> }>,
): Promise<CallToolResult> {
  try {
    const result = await fn();
    return textResponse(result.data, result.text);
  } catch (error) {
    return failure(error);
  }
}
