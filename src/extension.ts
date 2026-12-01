import * as vscode from "vscode";
import { RivePreviewProvider } from "./rivePreview";
import { resolveMcpRoot } from "./mcpRoot";

export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel("Rive VS Code MCP");
  const getMcpRoot = () => resolveMcpRoot();

  const mcpServerProvider =
    typeof vscode.lm?.registerMcpServerDefinitionProvider === "function"
      ? vscode.lm.registerMcpServerDefinitionProvider(
          "rive-vscode-mcp.server",
          {
            provideMcpServerDefinitions: (token) => {
              if (token.isCancellationRequested) {
                return [];
              }
              const mcpRoot = getMcpRoot();
              const server = new vscode.McpStdioServerDefinition(
                "Rive MCP",
                process.execPath,
                [context.asAbsolutePath("mcp.mjs")],
                { RIVE_MCP_ROOT: mcpRoot },
                String(context.extension.packageJSON.version)
              );
              server.cwd = vscode.Uri.file(mcpRoot);
              return [server];
            },
          }
        )
      : undefined;

  const { provider: previewProvider, registration: previewRegistration } =
    RivePreviewProvider.register(context, output);

  const copyMcpInspectPath = vscode.commands.registerCommand(
    "rive-vscode-mcp.copyMcpInspectPath",
    () => previewProvider.copyMcpInspectPath()
  );
  const copyMcpInspectContext = vscode.commands.registerCommand(
    "rive-vscode-mcp.copyMcpInspectContext",
    () => previewProvider.copyMcpInspectContext()
  );

  context.subscriptions.push(
    output,
    copyMcpInspectPath,
    copyMcpInspectContext,
    previewRegistration,
    ...(mcpServerProvider ? [mcpServerProvider] : [])
  );
}