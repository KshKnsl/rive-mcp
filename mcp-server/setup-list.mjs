import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  getEditorTargets,
  isManagedRiveServer,
  listAvailableProviders,
  resolveMcpRootForSetup,
  riveSetupPackageVersion,
} from "./setup.mjs";
import { describeCodexProvider, removeCodexServer } from "./setup-toml.mjs";
import {
  parseSetupCliArgs,
  printSetupHelp,
  promptForProviders,
} from "./setup-cli.mjs";
import { writeFile, rename, mkdir } from "node:fs/promises";

const serverName = "rive";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readConfiguration(filePath) {
  try {
    const raw = await readFile(filePath, "utf8");
    return { configuration: JSON.parse(raw), exists: true };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { configuration: {}, exists: false };
    }
    throw error;
  }
}

export async function describeProviderSetup({ home, platform, env } = {}) {
  home ??=
    (platform === "win32" ? env.USERPROFILE || env.HOME : env.HOME) ||
    os.homedir();
  const mcpRoot = resolveMcpRootForSetup({ home, env });
  const targets = getEditorTargets({ home, platform, env, mcpRoot });
  const rows = [];
  for (const target of targets) {
    let status = "missing";
    let detail;
    try {
      if (target.kind === "toml") {
        const described = await describeCodexProvider(target.filePath, mcpRoot);
        status = described.status;
        detail = described.detail;
      } else {
        const { configuration, exists } = await readConfiguration(target.filePath);
        if (!exists) {
          status = "missing";
        } else if (!isRecord(configuration[target.section])) {
          status = "invalid";
          detail = `"${target.section}" is not an object`;
        } else {
          const entry = configuration[target.section][serverName];
          if (!entry) {
            status = "missing";
          } else if (isManagedRiveServer(entry, mcpRoot)) {
            status = "managed";
            detail = entry.args?.[1];
          } else {
            status = "conflict";
            detail = "different server entry";
          }
        }
      }
    } catch (error) {
      status = "error";
      detail = error instanceof Error ? error.message : String(error);
    }
    rows.push({
      id: target.id,
      editor: target.editor,
      filePath: target.filePath,
      status,
      detail,
    });
  }
  return rows;
}

export async function runListSetup({ env = process.env } = {}) {
  const available = listAvailableProviders({ env });
  const rows = await describeProviderSetup({ env });
  console.log(`Rive MCP server package: rive-vscode-mcp-server@${riveSetupPackageVersion}`);
  console.log(`RIVE_MCP_ROOT default in setup: ${env.HOME || process.env.HOME}`);
  console.log("");
  console.log("Configured editors:");
  for (const row of rows) {
    const suffix = row.detail ? ` — ${row.detail}` : "";
    console.log(`  ${row.editor} (${row.id}): ${row.status}${suffix}`);
    console.log(`    ${row.filePath}`);
  }
  if (available.length !== rows.length) {
    console.log("");
    console.log(
      `Available on this platform: ${available.map((item) => item.id).join(", ")}`
    );
  }
}

async function removeManagedServer({ filePath, section, home }) {
  await mkdir(path.dirname(filePath), { recursive: true });
  let writePath = filePath;
  try {
    const { configuration, exists } = await readConfiguration(filePath);
    if (!exists) {
      return "missing";
    }
    if (!isRecord(configuration[section])) {
      return "invalid";
    }
    const entry = configuration[section][serverName];
    if (!entry) {
      return "missing";
    }
    if (!isManagedRiveServer(entry, home)) {
      return "conflict";
    }
  const next = { ...configuration };
    const servers = { ...next[section] };
    delete servers[serverName];
    next[section] = servers;
    const payload = `${JSON.stringify(next, null, 2)}\n`;
    const tempPath = `${writePath}.tmp`;
    await writeFile(tempPath, payload, { mode: 0o600 });
    await rename(tempPath, writePath);
    return "removed";
  } catch (error) {
    throw new Error(
      `Could not update ${writePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

export async function uninstallEditorConfigs({
  providers,
  home,
  platform = process.platform,
  env = process.env,
} = {}) {
  home ??=
    (platform === "win32" ? env.USERPROFILE || env.HOME : env.HOME) ||
    os.homedir();
  const mcpRoot = resolveMcpRootForSetup({ home, env });
  const providerFilter = providers ? new Set(providers) : null;
  const results = [];
  for (const target of getEditorTargets({ home, platform, env, mcpRoot })) {
    if (providerFilter && !providerFilter.has(target.id)) {
      continue;
    }
    try {
      const status =
        target.kind === "toml"
          ? await removeCodexServer({
              filePath: target.filePath,
              expectedMcpRoot: mcpRoot,
            })
          : await removeManagedServer({
              filePath: target.filePath,
              section: target.section,
              home: mcpRoot,
            });
      results.push({ ...target, status });
    } catch (error) {
      results.push({
        ...target,
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

export async function runUninstallSetup({ argv = [], env = process.env } = {}) {
  const parsed = parseSetupCliArgs(["setup", ...argv], env);
  let providers = parsed.providers;
  const needsPrompt =
    providers === null && process.stdin.isTTY && process.stdout.isTTY;
  if (parsed.help) {
    printSetupHelp();
    console.log("\nAlso:\n  ... list\n  ... uninstall [--cursor ...]");
    return;
  }
  if (needsPrompt) {
    const available = listAvailableProviders({ env });
    providers = await promptForProviders(available, env);
    if (providers.length === 0) {
      console.error("No editors selected.");
      process.exitCode = 1;
      return;
    }
  }
  if (providers === null) {
    console.error("Pass provider flags or run uninstall in a TTY.");
    process.exitCode = 1;
    return;
  }
  const results = await uninstallEditorConfigs({ providers, env });
  for (const result of results) {
    if (result.status === "removed") {
      console.log(`Removed Rive MCP from ${result.editor}: ${result.filePath}`);
    } else if (result.status === "missing") {
      console.log(`${result.editor} has no Rive MCP entry: ${result.filePath}`);
    } else if (result.status === "conflict") {
      console.error(
        `${result.editor} has a non-managed "rive" entry; left unchanged: ${result.filePath}`
      );
      process.exitCode = 1;
    } else if (result.status === "error") {
      console.error(`Could not update ${result.editor}: ${result.message}`);
      process.exitCode = 1;
    }
  }
}