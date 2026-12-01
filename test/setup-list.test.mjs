import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  describeProviderSetup,
  uninstallEditorConfigs,
} from "../mcp-server/setup-list.mjs";
import { configureEditorConfigs } from "../mcp-server/setup.mjs";

test("describeProviderSetup reports missing configs", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "rive-setup-list-"));
  const rows = await describeProviderSetup({ home, platform: "darwin", env: { HOME: home } });
  assert.ok(rows.length > 0);
  assert.ok(rows.every((row) => row.status === "missing"));
  await rm(home, { recursive: true, force: true });
});

test("uninstallEditorConfigs removes managed entries", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "rive-setup-uninstall-"));
  const env = { HOME: home };
  await configureEditorConfigs({ providers: ["cursor"], home, env });
  const cursorConfig = path.join(home, ".cursor", "mcp.json");
  const before = JSON.parse(await readFile(cursorConfig, "utf8"));
  assert.ok(before.mcpServers?.rive);

  const results = await uninstallEditorConfigs({ providers: ["cursor"], home, env });
  assert.equal(results[0]?.status, "removed");
  const after = JSON.parse(await readFile(cursorConfig, "utf8"));
  assert.equal(after.mcpServers?.rive, undefined);
  await rm(home, { recursive: true, force: true });
});