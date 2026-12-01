import { stdout as output } from "node:process";

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
};

export function renderProviderMenu(
  availableProviders,
  selectedIds,
  { mcpRootHint, activeIndex = -1, pendingInput = "", message = "", keyboard = true } = {}
) {
  const useColor = output.isTTY === true;
  const bold = useColor ? ANSI.bold : "";
  const dim = useColor ? ANSI.dim : "";
  const cyan = useColor ? ANSI.cyan : "";
  const green = useColor ? ANSI.green : "";
  const reset = useColor ? ANSI.reset : "";

  const lines = [
    "",
    `${bold}Rive MCP setup${reset}`,
    `${dim}Select editors to receive the managed \`rive\` MCP server.${reset}`,
  ];
  if (mcpRootHint) {
    lines.push(`${dim}RIVE_MCP_ROOT: ${cyan}${mcpRootHint}${reset}${dim}`);
  }
  lines.push("");

  for (const [index, provider] of availableProviders.entries()) {
    const picked = selectedIds.has(provider.id);
    const box = picked ? `${green}[x]${reset}` : "[ ]";
    const active = index === activeIndex ? `${cyan}>${reset}` : " ";
    lines.push(
      `  ${active} ${box}  ${bold}${index + 1}.${reset}  ${provider.editor}  ${dim}(${provider.id})${reset}`
    );
  }

  lines.push("");
  if (keyboard) {
    lines.push(
      `${dim}  ↑/↓ move  Space toggle  Enter confirm  Type numbers (e.g. ${bold}1,3${reset})  ${bold}a${reset} all  ${bold}c${reset} clear  ${bold}q${reset} cancel${reset}`
    );
    if (pendingInput) {
      lines.push(`${dim}  Selection: ${pendingInput}${reset}`);
    }
  } else {
    lines.push(
      `${dim}  Toggle:${reset} type numbers (e.g. ${bold}1${reset} or ${bold}1,3,5${reset})  ${dim}|${reset}  ${bold}a${reset} all  ${bold}c${reset} clear  ${bold}Enter${reset} confirm  ${bold}q${reset} cancel`
    );
  }
  if (message) {
    lines.push(`${dim}  ${message}${reset}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function applyProviderSelectionKey(availableProviders, selectedIds, state, key) {
  const { name, sequence = "", ctrl = false, meta = false } = key;
  if ((ctrl && name === "c") || name === "escape") {
    return { action: "cancel" };
  }
  if (name === "up" || name === "down") {
    const direction = name === "up" ? -1 : 1;
    state.activeIndex =
      (state.activeIndex + direction + availableProviders.length) %
      availableProviders.length;
    state.message = "";
    return { action: "updated" };
  }
  if (name === "space" || sequence === " ") {
    if (state.pendingInput) {
      state.pendingInput += " ";
    } else {
      const provider = availableProviders[state.activeIndex];
      if (selectedIds.has(provider.id)) {
        selectedIds.delete(provider.id);
      } else {
        selectedIds.add(provider.id);
      }
    }
    state.message = "";
    return { action: "updated" };
  }
  if (name === "backspace") {
    state.pendingInput = state.pendingInput.slice(0, -1);
    state.message = "";
    return { action: "updated" };
  }
  if (name === "return" || name === "enter") {
    if (state.pendingInput.trim()) {
      const input = state.pendingInput;
      state.pendingInput = "";
      return { action: "submit", input };
    }
    return selectedIds.size > 0
      ? { action: "confirm" }
      : { action: "empty" };
  }
  if (!state.pendingInput && name === "a") {
    for (const provider of availableProviders) {
      selectedIds.add(provider.id);
    }
    return { action: "updated" };
  }
  if (!state.pendingInput && name === "c") {
    selectedIds.clear();
    return { action: "updated" };
  }
  if (!state.pendingInput && name === "q") {
    return { action: "cancel" };
  }
  if (!ctrl && !meta && /^[\x20-\x7e]$/.test(sequence)) {
    state.pendingInput += sequence;
    state.message = "";
  }
  return { action: "updated" };
}

export function applyProviderSelectionInput(availableProviders, selectedIds, rawInput) {
  const input = rawInput.trim().toLowerCase();
  if (input === "") {
    return { action: "noop" };
  }
  if (input === "q" || input === "quit" || input === "exit") {
    return { action: "cancel" };
  }
  if (input === "a" || input === "all") {
    for (const provider of availableProviders) {
      selectedIds.add(provider.id);
    }
    return { action: "updated" };
  }
  if (input === "c" || input === "clear" || input === "none") {
    selectedIds.clear();
    return { action: "updated" };
  }
  if (input === "done" || input === "ok" || input === "go") {
    return { action: "confirm" };
  }

  const tokens = input.split(/[\s,]+/).filter(Boolean);
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const index = Number(token) - 1;
      const provider = availableProviders[index];
      if (!provider) {
        throw new Error(`No option ${token}. Choose 1–${availableProviders.length}.`);
      }
      if (selectedIds.has(provider.id)) {
        selectedIds.delete(provider.id);
      } else {
        selectedIds.add(provider.id);
      }
      continue;
    }
    const id = token;
    const provider = availableProviders.find((item) => item.id === id);
    if (!provider) {
      throw new Error(`Unknown provider "${token}".`);
    }
    if (selectedIds.has(provider.id)) {
      selectedIds.delete(provider.id);
    } else {
      selectedIds.add(provider.id);
    }
  }
  return { action: "updated" };
}