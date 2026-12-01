import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSetupCliArgs } from "../mcp-server/setup-cli.mjs";

test("parseSetupCliArgs reads provider flags and env overrides", () => {
  assert.deepEqual(parseSetupCliArgs(["setup", "--cursor", "--vscode"], {}), {
    help: false,
    providers: ["cursor", "vscode"],
  });
  assert.deepEqual(parseSetupCliArgs(["setup", "--all"], {}), {
    help: false,
    providers: [
      "vscode",
      "cursor",
      "claude-code",
      "claude-desktop",
      "antigravity",
      "codex",
    ],
  });
  assert.deepEqual(
    parseSetupCliArgs(["setup"], { RIVE_MCP_PROVIDERS: "claude-code, cursor" }),
    {
      help: false,
      providers: ["claude-code", "cursor"],
    }
  );
  assert.equal(parseSetupCliArgs(["setup", "--help"], {}).help, true);
});