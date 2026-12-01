import {
  configureEditorConfigs,
  listAvailableProviders,
  riveSetupPackageVersion,
} from "./setup.mjs";
import {
  parseSetupCliArgs,
  printSetupHelp,
  promptForProviders,
} from "./setup-cli.mjs";

export async function runInteractiveSetup({ argv = process.argv.slice(2), env = process.env } = {}) {
  const parsed = parseSetupCliArgs(argv, env);
  if (parsed.help) {
    printSetupHelp();
    return { help: true, results: [] };
  }

  let providers = parsed.providers;
  const needsPrompt =
    providers === null &&
    process.stdin.isTTY &&
    process.stdout.isTTY;

  if (needsPrompt) {
    const available = listAvailableProviders({ env });
    providers = await promptForProviders(available, env);
    if (providers.length === 0) {
      console.error("No editors selected. Rerun setup or pass flags such as --cursor or --all.");
      process.exitCode = 1;
      return { help: false, results: [] };
    }
  }

  if (providers === null) {
    console.error(
      "No providers selected. Use interactive setup in a TTY, pass --all, or choose providers with --cursor, --vscode, or --only=cursor,vscode."
    );
    printSetupHelp();
    process.exitCode = 1;
    return { help: false, results: [] };
  }

  const results = await configureEditorConfigs({ providers, env });
  for (const result of results) {
    if (result.status === "written") {
      console.log(`Configured ${result.editor}: ${result.filePath}`);
    } else if (result.status === "updated") {
      console.log(
        `Updated ${result.editor}: ${result.filePath} (rive-vscode-mcp-server@${riveSetupPackageVersion})`
      );
    } else if (result.status === "unchanged") {
      console.log(
        `${result.editor} already has Rive MCP ${riveSetupPackageVersion} configured.`
      );
    } else if (result.status === "conflict") {
      console.error(
        `${result.editor} already has a different "rive" server entry; left it unchanged: ${result.filePath}`
      );
      process.exitCode = 1;
    } else {
      console.error(`Could not configure ${result.editor}: ${result.message}`);
      process.exitCode = 1;
    }
  }
  if (results.length > 0) {
    console.log("Restart the configured editors to load the Rive MCP server.");
  }
  return { help: false, results };
}