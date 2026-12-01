import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import {
  describeCodexProvider,
  mergeCodexServerConfig,
  removeCodexServer,
} from "./setup-toml.mjs";

const require = createRequire(import.meta.url);
const packageVersion = require("./package.json").version;
const serverName = "rive";

export function resolveMcpRootForSetup({ home, env }) {
  if (env.RIVE_MCP_ROOT?.trim()) {
    return path.resolve(env.RIVE_MCP_ROOT.trim());
  }
  return home;
}

function resolveMcpRoot(params) {
  return resolveMcpRootForSetup(params);
}

function buildServerConfiguration(mcpRoot) {
  return {
    command: "npx",
    args: ["-y", `rive-vscode-mcp-server@${packageVersion}`],
    env: { RIVE_MCP_ROOT: mcpRoot },
  };
}

function buildCodexServerConfiguration(mcpRoot) {
  return buildServerConfiguration(mcpRoot);
}

function isManagedPackageArg(packageArg) {
  if (typeof packageArg !== "string") {
    return false;
  }
  return /^rive-vscode-mcp-server(?:@[^\s/]+)?$/.test(packageArg);
}

export function isManagedRiveServer(entry, expectedMcpRoot) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return false;
  }
  if (entry.command !== "npx") {
    return false;
  }
  if (!Array.isArray(entry.args) || entry.args.length !== 2) {
    return false;
  }
  if (entry.args[0] !== "-y" || !isManagedPackageArg(entry.args[1])) {
    return false;
  }
  if (entry.type !== undefined && entry.type !== "stdio") {
    return false;
  }
  if (
    entry.env !== undefined &&
    (!entry.env ||
      typeof entry.env !== "object" ||
      Array.isArray(entry.env) ||
      (entry.env.RIVE_MCP_ROOT !== undefined &&
        entry.env.RIVE_MCP_ROOT !== expectedMcpRoot))
  ) {
    return false;
  }
  return true;
}

export function getEditorTargets({ home, platform, env, mcpRoot }) {
  const copilotHome = env.COPILOT_HOME
    ? path.resolve(env.COPILOT_HOME)
    : path.join(home, ".copilot");
  const serverConfiguration = buildServerConfiguration(mcpRoot);
  const targets = [
    {
      id: "vscode",
      editor: "VS Code",
      filePath: path.join(copilotHome, "mcp-config.json"),
      section: "servers",
      kind: "json",
      server: { type: "stdio", ...serverConfiguration },
    },
    {
      id: "cursor",
      editor: "Cursor",
      filePath: path.join(home, ".cursor", "mcp.json"),
      section: "mcpServers",
      kind: "json",
      server: serverConfiguration,
    },
    {
      id: "claude-code",
      editor: "Claude Code",
      filePath: path.join(home, ".claude.json"),
      section: "mcpServers",
      kind: "json",
      server: { type: "stdio", ...serverConfiguration },
    },
    {
      id: "antigravity",
      editor: "Google Antigravity",
      filePath: path.join(home, ".gemini", "config", "mcp_config.json"),
      section: "mcpServers",
      kind: "json",
      server: serverConfiguration,
    },
    {
      id: "codex",
      editor: "Codex / ChatGPT desktop",
      filePath: path.join(home, ".codex", "config.toml"),
      kind: "toml",
      server: buildCodexServerConfiguration(mcpRoot),
    },
  ];

  if (platform === "darwin") {
    targets.push({
      id: "claude-desktop",
      editor: "Claude Desktop",
      filePath: path.join(
        home,
        "Library",
        "Application Support",
        "Claude",
        "claude_desktop_config.json"
      ),
      section: "mcpServers",
      kind: "json",
      server: serverConfiguration,
    });
  } else if (platform === "win32") {
    targets.push({
      id: "claude-desktop",
      editor: "Claude Desktop",
      filePath: path.join(
        env.APPDATA || path.join(home, "AppData", "Roaming"),
        "Claude",
        "claude_desktop_config.json"
      ),
      section: "mcpServers",
      kind: "json",
      server: serverConfiguration,
    });
  } else {
    targets.push({
      id: "claude-desktop",
      editor: "Claude Desktop",
      filePath: path.join(
        home,
        ".config",
        "Claude",
        "claude_desktop_config.json"
      ),
      section: "mcpServers",
      kind: "json",
      server: serverConfiguration,
    });
  }

  return targets;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function writeServerConfiguration({ writePath, configuration, section, serverName, server }) {
  configuration[section] = { ...configuration[section], [serverName]: server };
  const temporaryPath = `${writePath}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(configuration, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporaryPath, writePath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw new Error(`Could not update ${writePath}: ${error.message}`, {
      cause: error,
    });
  }
}

async function mergeServerConfig({ filePath, section, server, expectedMcpRoot }) {
  await mkdir(path.dirname(filePath), { recursive: true });

  let writePath = filePath;
  try {
    await lstat(filePath);
    writePath = await realpath(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }

  let configuration = {};
  try {
    configuration = JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw new Error(`Could not read valid JSON from ${filePath}: ${error.message}`, {
        cause: error,
      });
    }
  }

  if (!isRecord(configuration)) {
    throw new Error(`Expected a JSON object in ${filePath}.`);
  }

  const servers = configuration[section] ?? {};
  if (!isRecord(servers)) {
    throw new Error(`Expected "${section}" to be an object in ${filePath}.`);
  }

  if (Object.hasOwn(servers, serverName)) {
    const existing = servers[serverName];
    if (JSON.stringify(existing) === JSON.stringify(server)) {
      return "unchanged";
    }
    if (isManagedRiveServer(existing, expectedMcpRoot)) {
      await writeServerConfiguration({
        writePath,
        configuration: { ...configuration, [section]: servers },
        section,
        serverName,
        server,
      });
      return "updated";
    }
    return "conflict";
  }

  await writeServerConfiguration({
    writePath,
    configuration: { ...configuration, [section]: servers },
    section,
    serverName,
    server,
  });
  return "written";
}

export function listAvailableProviders({ home, platform, env, mcpRoot } = {}) {
  home ??=
    (platform === "win32" ? env.USERPROFILE || env.HOME : env.HOME) ||
    os.homedir();
  mcpRoot ??= resolveMcpRoot({ home, env });
  return getEditorTargets({ home, platform, env, mcpRoot }).map(({ id, editor }) => ({
    id,
    editor,
  }));
}

export async function configureEditorConfigs({
  home,
  mcpRoot,
  platform = process.platform,
  env = process.env,
  providers,
} = {}) {
  home ??=
    (platform === "win32" ? env.USERPROFILE || env.HOME : env.HOME) ||
    os.homedir();
  mcpRoot ??= resolveMcpRoot({ home, env });
  const providerFilter =
    providers === undefined
      ? null
      : new Set(
          providers.map((provider) => {
            if (typeof provider !== "string") {
              throw new Error("Each provider must be a string id.");
            }
            return provider;
          })
        );
  const results = [];
  for (const target of getEditorTargets({ home, platform, env, mcpRoot })) {
    if (providerFilter && !providerFilter.has(target.id)) {
      continue;
    }
    try {
      const status =
        target.kind === "toml"
          ? await mergeCodexServerConfig({
              filePath: target.filePath,
              server: target.server,
              expectedMcpRoot: mcpRoot,
            })
          : await mergeServerConfig({ ...target, expectedMcpRoot: mcpRoot });
      results.push({
        ...target,
        status,
      });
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

export { packageVersion as riveSetupPackageVersion };