import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { configureEditorConfigs } from "../mcp-server/setup.mjs";

test("configureEditorConfigs uses RIVE_MCP_ROOT for server env but home for config paths", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "rive-mcp-root-home-"));
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "rive-mcp-root-project-"));
  const env = { HOME: home, RIVE_MCP_ROOT: projectRoot };

  const results = await configureEditorConfigs({
    home,
    platform: "linux",
    env,
    providers: ["claude-code", "claude-desktop"],
  });
  assert.ok(results.every((item) => item.status === "written"));

  const claudeCode = JSON.parse(
    await readFile(path.join(home, ".claude.json"), "utf8")
  );
  assert.equal(claudeCode.mcpServers.rive.env.RIVE_MCP_ROOT, projectRoot);

  const claudeDesktop = JSON.parse(
    await readFile(
      path.join(home, ".config", "Claude", "claude_desktop_config.json"),
      "utf8"
    )
  );
  assert.equal(claudeDesktop.mcpServers.rive.env.RIVE_MCP_ROOT, projectRoot);

  await rm(home, { recursive: true, force: true });
  await rm(projectRoot, { recursive: true, force: true });
});