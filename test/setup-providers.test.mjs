import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import { configureEditorConfigs, riveSetupPackageVersion } from "../mcp-server/setup.mjs";

const expectedPackageArg = `rive-vscode-mcp-server@${riveSetupPackageVersion}`;

test("configures Antigravity and Codex MCP entries", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "rive-mcp-new-providers-"));
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "rive-mcp-new-root-"));
  const results = await configureEditorConfigs({
    home,
    platform: "linux",
    env: { HOME: home, RIVE_MCP_ROOT: projectRoot },
    providers: ["antigravity", "codex"],
  });

  assert.deepEqual(
    results.map(({ id, status }) => [id, status]),
    [
      ["antigravity", "written"],
      ["codex", "written"],
    ]
  );

  const antigravity = JSON.parse(
    await readFile(path.join(home, ".gemini", "config", "mcp_config.json"), "utf8")
  );
  assert.deepEqual(antigravity.mcpServers.rive, {
    command: "npx",
    args: ["-y", expectedPackageArg],
    env: { RIVE_MCP_ROOT: projectRoot },
  });

  const codexRaw = await readFile(path.join(home, ".codex", "config.toml"), "utf8");
  const codex = parse(codexRaw);
  assert.equal(codex.mcp_servers.rive.command, "npx");
  assert.deepEqual(codex.mcp_servers.rive.args, ["-y", expectedPackageArg]);
  assert.equal(codex.mcp_servers.rive.env.RIVE_MCP_ROOT, projectRoot);

  await rm(home, { recursive: true, force: true });
  await rm(projectRoot, { recursive: true, force: true });
});