# Working on Fandango MCP

Guidance for coding agents and people changing this repository. For what the project is and how to install it, read [README.md](README.md).

## Where assistant guidance lives

There are two audiences, and they read different things.

- **An assistant using the server** (Claude, ChatGPT, Codex) never sees this file. It sees the `INSTRUCTIONS` string in `src/server.ts` and each tool's `description` and input `.describe()` text. Put anything about how to use the tools there. Keep the first 512 characters of `INSTRUCTIONS` self-contained: some clients only keep that much in view when deciding whether to use the server.
- **An agent editing this code** reads this file. `CLAUDE.md` imports it, so Claude Code and Codex share one set of rules.

## Rules to keep

- **Read-only.** Only GET requests to `https://www.fandango.com` on the allowlisted `/napi/` paths in `src/fandango/client.ts`. Never add a request to `tickets.fandango.com`, or to cart, checkout, account, payment or ticketing paths. `test/safety.test.ts` guards this; a new endpoint needs an allowlist entry and a test.
- **Stateless.** The server stores nothing about the user. Preferences such as party size, radius and favorite theaters arrive as tool inputs on every call. The 45-second request cache in the client is the only memory, and it holds Fandango responses, not user data.
- **Small responses.** Claude Code rejects tool results over about 25,000 tokens. Responses are compact JSON capped at 60,000 characters (`src/tools/response.ts`). Return summaries and counts, not raw seat lists, and let the caller opt in to detail.
- **Plain verdicts.** `fandango_find_showings` returns verdicts and one-sentence summaries with no seat or row labels. Keep it that way; raw seats belong to `fandango_seat_availability`.
- **stdio only.** `console.log` would corrupt the protocol stream. Log to stderr if you must log.

## Layout

- `src/index.ts`, `src/server.ts` - startup, server instructions.
- `src/config.ts` - environment settings. Blank or unsubstituted `${user_config.x}` values count as unset.
- `src/fandango/client.ts` - the only place that fetches. Allowlist, timeout, cache.
- `src/fandango/types.ts` - zod schemas for Fandango's responses and the normalized shapes everything else uses.
- `src/fandango/judge.ts` - seat verdicts. Rows are ordered front to back by `y` (Fandango draws the screen at the top), adjacency comes from each seat's neighbor ids, and the front-row cutoff scales with room size.
- `src/fandango/find.ts` - radius search, time window, and per-showing judgment behind `fandango_find_showings`.
- `src/fandango/scan.ts`, `select.ts` - multi-day scan and nearest-theater selection for the older tools.
- `src/tools/` - one file per MCP tool, plus `compact.ts` and `response.ts` for output shaping.
- `test/` - node:test suites; network is always faked.
- `scripts/pack-mcpb.mjs` - builds the Claude Desktop bundle. `manifest.json` lists the tools for it, so add new tools there too.
- `docs/api-spec.md` - the observed Fandango endpoints.

## Commands

- `pnpm run verify` - type-check, tests and build. Run it before finishing.
- `pnpm run dev` - run the server from source.
- `pnpm run live-smoke --mode <mode>` - one real request against Fandango.
- `pnpm run pack:mcpb` - build `artifacts/fandango-mcp.mcpb`.

Use pnpm, not npm. `@anthropic-ai/mcpb` is run with `pnpm dlx` on purpose: as a dependency it brings in packages with known advisories.

## Adding or changing a tool

1. Normalize any new Fandango fields in `src/fandango/types.ts`.
2. Put the logic in `src/fandango/` and keep the file in `src/tools/` to input schema, a call and output shaping.
3. Register it in `src/tools/index.ts`, list it in `manifest.json` and the README table, and mention it in `INSTRUCTIONS` if it changes how the tools fit together.
4. Add tests with a fake fetch, then check a live call and the response size.

When Fandango changes a response shape, the schemas throw `SCHEMA_CHANGED` with the failing paths. Fix the schema in `types.ts` rather than loosening the check.
