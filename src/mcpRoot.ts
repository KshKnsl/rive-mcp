import * as vscode from "vscode";
import { homedir } from "node:os";
import * as path from "node:path";

export type McpRootMode = "home" | "workspace";

const CONFIG_SECTION = "rive-vscode-mcp";
const CONFIG_KEY = "mcpRoot";

export function getMcpRootMode(): McpRootMode {
  const value = vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<McpRootMode>(CONFIG_KEY, "workspace");
  return value === "workspace" ? "workspace" : "home";
}

export function resolveMcpRoot(): string {
  if (getMcpRootMode() === "workspace") {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) {
      return folder.uri.fsPath;
    }
  }
  return homedir();
}

export function relativeMcpFilePath(absolutePath: string): string {
  const root = resolveMcpRoot();
  const relative = path.relative(root, absolutePath);
  if (relative === "" || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return absolutePath;
  }
  return relative.split(path.sep).join("/");
}
