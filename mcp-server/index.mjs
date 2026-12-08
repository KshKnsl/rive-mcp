#!/usr/bin/env node

import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runInteractiveSetup } from "./setup-runner.mjs";
import { runListSetup, runUninstallSetup } from "./setup-list.mjs";
import { createInspectService } from "./inspect.mjs";
import { createDiscoverService } from "./discover.mjs";
import { createCompareService } from "./compare.mjs";
import { registerRiveTools } from "./tools.mjs";

const require = createRequire(import.meta.url);
const extensionPackage = require("./package.json");
const rootPath = await realpath(process.env.RIVE_MCP_ROOT || process.cwd());
const inspectService = createInspectService(rootPath);
const { getRuntime, inspectRiveFile, formatToolTextSummary } = inspectService;
const { listRiveFiles } = createDiscoverService(rootPath);
const { compareRiveFiles, formatCompareSummary } = createCompareService({
  inspectRiveFile,
});

const server = new McpServer(
  { name: "rive-vscode-mcp", version: extensionPackage.version },
  {
    instructions:
      "Inspect Rive .riv and legacy Flare .flr (JSON) files inside RIVE_MCP_ROOT (prefer a project folder, not home). list_rive_files discovers **/*.{riv,flr}. Use inspect_rive_file on returned paths. export_rive_artboard works for .riv; .flr has animation names only (no WASM timing). Use inspect summary=true to keep payloads small.",
  }
);

registerRiveTools(server, {
  inspectRiveFile,
  formatToolTextSummary,
  listRiveFiles,
  compareRiveFiles,
  formatCompareSummary,
});

const transport = new StdioServerTransport();
const entryPath =
  process.argv[1] && (await realpath(process.argv[1]));
const isDirectExecution =
  entryPath === fileURLToPath(import.meta.url) ||
  entryPath === fileURLToPath(new URL("./cli.mjs", import.meta.url));
const args = process.argv.slice(2);

async function runCliCommand() {
  if (args.length === 0) {
    return false;
  }
  const [command, ...rest] = args;
  if (command === "list") {
    await runListSetup({ env: process.env });
    return true;
  }
  if (command === "uninstall") {
    await runUninstallSetup({ argv: rest, env: process.env });
    return true;
  }
  if (command === "setup") {
    if (rest[0] === "list") {
      await runListSetup({ env: process.env });
      return true;
    }
    if (rest[0] === "uninstall") {
      await runUninstallSetup({ argv: rest.slice(1), env: process.env });
      return true;
    }
  }
  return false;
}

const cliHandled = isDirectExecution && (await runCliCommand());
const setupRequested =
  isDirectExecution &&
  !cliHandled &&
  (args.includes("setup") ||
    (args.length === 0 && process.stdin.isTTY && process.stdout.isTTY));

if (setupRequested) {
  await runInteractiveSetup({ argv: args });
} else if (!cliHandled) {
  await getRuntime();
  await server.connect(transport);
}