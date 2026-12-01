import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import os from "node:os";
import path from "node:path";
import {
  applyProviderSelectionKey,
  applyProviderSelectionInput,
  renderProviderMenu,
} from "./setup-prompt.mjs";
import { resolveMcpRootForSetup } from "./setup.mjs";

export const PROVIDER_IDS = [
  "vscode",
  "cursor",
  "claude-code",
  "claude-desktop",
  "antigravity",
  "codex",
];

const providerIdSet = new Set(PROVIDER_IDS);

export function normalizeProviderList(providers) {
  if (!Array.isArray(providers) || providers.length === 0) {
    return [];
  }
  const normalized = [];
  for (const provider of providers) {
    const id = provider.trim().toLowerCase();
    if (!providerIdSet.has(id)) {
      throw new Error(`Unknown provider "${provider}". Choose from: ${PROVIDER_IDS.join(", ")}.`);
    }
    if (!normalized.includes(id)) {
      normalized.push(id);
    }
  }
  return normalized;
}

export function parseSetupCliArgs(argv, env = process.env) {
  const selected = new Set();
  let all = false;

  for (const arg of argv) {
    if (arg === "setup") {
      continue;
    }
    if (arg === "--all") {
      all = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      return { help: true, providers: null };
    }
    if (arg.startsWith("--only=")) {
      for (const part of arg.slice("--only=".length).split(",")) {
        selected.add(part.trim().toLowerCase());
      }
      continue;
    }
    if (arg.startsWith("--") && providerIdSet.has(arg.slice(2))) {
      selected.add(arg.slice(2));
    }
  }

  if (env.RIVE_MCP_PROVIDERS?.trim()) {
    for (const part of env.RIVE_MCP_PROVIDERS.split(",")) {
      selected.add(part.trim().toLowerCase());
    }
  }

  if (all) {
    return { help: false, providers: [...PROVIDER_IDS] };
  }
  if (selected.size > 0) {
    return { help: false, providers: normalizeProviderList([...selected]) };
  }
  return { help: false, providers: null };
}

export function printSetupHelp() {
  output.write(`Rive MCP setup

Usage:
  npx -y rive-vscode-mcp-server              Interactive checklist (TTY only)
  npx -y rive-vscode-mcp-server setup        Same as above
  npx -y rive-vscode-mcp-server setup --all  Configure every supported editor
  npx -y rive-vscode-mcp-server setup --cursor --vscode
  npx -y rive-vscode-mcp-server setup --only=cursor,claude-code
  npx -y rive-vscode-mcp-server list
  npx -y rive-vscode-mcp-server uninstall --cursor

Providers:
  vscode         VS Code global MCP (Copilot mcp-config.json)
  cursor         Cursor (~/.cursor/mcp.json)
  claude-code    Claude Code (~/.claude.json)
  claude-desktop Claude Desktop app config
  antigravity    Google Antigravity (~/.gemini/config/mcp_config.json)
  codex          Codex CLI and ChatGPT desktop app (~/.codex/config.toml)

Environment:
  RIVE_MCP_PROVIDERS   Comma-separated provider ids (non-interactive setups)
`);
}

export async function promptForProviders(availableProviders, env = process.env) {
  if (availableProviders.length === 0) {
    throw new Error("No MCP providers are available on this platform.");
  }

  const home =
    (process.platform === "win32" ? env.USERPROFILE || env.HOME : env.HOME) ||
    os.homedir();
  const mcpRootHint = resolveMcpRootForSetup({ home, env });
  const selected = new Set();

  if (input.isTTY && typeof input.setRawMode === "function") {
    return promptForProvidersWithKeys(availableProviders, selected, mcpRootHint);
  }

  const readline = createInterface({ input, output });

  try {
    while (true) {
      output.write(
        renderProviderMenu(availableProviders, selected, {
          mcpRootHint,
          keyboard: false,
        }) + "\n"
      );
      const answer = await readline.question("Select > ");

      let result;
      try {
        result = applyProviderSelectionInput(availableProviders, selected, answer);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        output.write(`\n  ! ${message}\n\n`);
        continue;
      }

      if (result.action === "cancel") {
        return [];
      }
      if (result.action === "confirm") {
        return [...selected];
      }
      if (answer.trim() === "") {
        if (selected.size === 0) {
          output.write("\n  Pick at least one editor, or type q to cancel.\n\n");
          continue;
        }
        return [...selected];
      }
    }
  } finally {
    readline.close();
  }
}

async function promptForProvidersWithKeys(availableProviders, selected, mcpRootHint) {
  emitKeypressEvents(input);
  const wasRaw = input.isRaw === true;
  const state = {
    activeIndex: 0,
    pendingInput: "",
    message: "",
  };

  function render() {
    output.write("\x1b[2J\x1b[H");
    output.write(
      renderProviderMenu(availableProviders, selected, {
        mcpRootHint,
        activeIndex: state.activeIndex,
        pendingInput: state.pendingInput,
        message: state.message,
      }) + "\n"
    );
  }

  input.setRawMode(true);
  input.resume();
  output.write("\x1b[?25l");
  render();

  try {
    return await new Promise((resolve) => {
      const onKeypress = (_character, key = {}) => {
        let result;
        try {
          result = applyProviderSelectionKey(availableProviders, selected, state, key);
          if (result.action === "submit") {
            result = applyProviderSelectionInput(
              availableProviders,
              selected,
              result.input
            );
          }
        } catch (error) {
          state.message = error instanceof Error ? error.message : String(error);
          render();
          return;
        }

        if (result.action === "confirm") {
          input.off("keypress", onKeypress);
          resolve([...selected]);
          return;
        }
        if (result.action === "cancel") {
          input.off("keypress", onKeypress);
          resolve([]);
          return;
        }
        if (result.action === "empty") {
          state.message = "Pick at least one editor, or press q to cancel.";
        } else {
          state.message = "";
        }
        render();
      };

      input.on("keypress", onKeypress);
    });
  } finally {
    input.setRawMode(wasRaw);
    output.write("\x1b[?25h\n");
  }
}