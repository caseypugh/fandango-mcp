import { z } from "zod";

import { DEFAULT_USER_AGENT, FANDANGO_ORIGIN } from "./meta.js";

const envSchema = z.object({
  FANDANGO_BASE_URL: z.string().url().default(FANDANGO_ORIGIN),
  FANDANGO_USER_AGENT: z.string().trim().min(1).default(DEFAULT_USER_AGENT),
  FANDANGO_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(15_000),
});

export interface FandangoConfig {
  baseUrl: string;
  userAgent: string;
  request: { timeoutMs: number };
}

/**
 * Claude Desktop passes optional bundle settings the user left blank as an
 * empty string, or as the unsubstituted "${user_config.x}" placeholder. Treat
 * both as "not set" so the defaults apply.
 */
function settingOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || /^\$\{[^}]*\}$/.test(trimmed)) return undefined;
  return trimmed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): FandangoConfig {
  const parsed = envSchema.safeParse({
    FANDANGO_BASE_URL: settingOrUndefined(env.FANDANGO_BASE_URL),
    FANDANGO_USER_AGENT: settingOrUndefined(env.FANDANGO_USER_AGENT),
    FANDANGO_REQUEST_TIMEOUT_MS: settingOrUndefined(env.FANDANGO_REQUEST_TIMEOUT_MS),
  });

  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid Fandango MCP configuration: ${message}`);
  }

  return {
    baseUrl: parsed.data.FANDANGO_BASE_URL,
    userAgent: parsed.data.FANDANGO_USER_AGENT,
    request: { timeoutMs: parsed.data.FANDANGO_REQUEST_TIMEOUT_MS },
  };
}
