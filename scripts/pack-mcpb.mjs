// Builds artifacts/fandango-mcp.mcpb, the one-file bundle Claude Desktop installs.
// The server is bundled into a single file so the bundle needs no node_modules.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const stage = join(root, "artifacts", "mcpb");
const output = join(root, "artifacts", "fandango-mcp.mcpb");

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "dist"), { recursive: true });

await build({
  entryPoints: [join(root, "src", "index.ts")],
  outfile: join(stage, "dist", "index.js"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  legalComments: "none",
  logLevel: "warning",
});

copyFileSync(join(root, "manifest.json"), join(stage, "manifest.json"));
copyFileSync(join(root, "LICENSE"), join(stage, "LICENSE"));
// Marks the bundled file as CommonJS wherever the bundle is unpacked.
writeFileSync(join(stage, "package.json"), `${JSON.stringify({ name: "fandango-mcp", private: true, type: "commonjs" }, null, 2)}\n`);

// The packer runs through `pnpm dlx` at a pinned version, so its own dependencies stay out of this project.
const mcpb = ["dlx", "@anthropic-ai/mcpb@2.1.2"];
execFileSync("pnpm", [...mcpb, "validate", join(stage, "manifest.json")], { stdio: "inherit" });
execFileSync("pnpm", [...mcpb, "pack", stage, output], { stdio: "inherit" });
console.log(`\nBundle written to ${output}`);
