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
      "Inspect Rive .riv files inside the configured project root. For discovery, use list_rive_files with a root-relative glob when you know part of the path or filename (for example **/*booster*.riv); use a returned filePath directly with inspect_rive_file. The default list searches the whole root and its text response shows at most 10 paths. Use export_rive_artboard for one artboard and summary=true on inspect_rive_file to reduce payload size.",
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