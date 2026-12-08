import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createDiscoverService, globPatternToRegExp } from "../mcp-server/discover.mjs";

test("globPatternToRegExp matches nested riv files", () => {
  const pattern = globPatternToRegExp("**/animations/*.riv");
  assert.match("assets/animations/foo.riv", pattern);
  assert.doesNotMatch("assets/foo.riv", pattern);
});

test("listRiveFiles finds fixtures under root", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rive-discover-"));
  const nested = path.join(root, "pkg", "anims");
  await mkdir(nested, { recursive: true });
  const fixture = path.resolve("test/fixtures/sample-toggle-animation.riv");
  await cp(fixture, path.join(nested, "toggle.riv"));
  await cp(fixture, path.join(root, "top.riv"));
  const flrFixture = path.resolve("test/fixtures/legacy-flare.flr");
  await cp(flrFixture, path.join(root, "legacy.flr"));

  const { listRiveFiles } = createDiscoverService(root);
  const all = await listRiveFiles();
  assert.equal(all.count, 3);
  assert.ok(all.files.some((item) => item.filePath === "top.riv"));
  assert.ok(all.files.some((item) => item.filePath === "pkg/anims/toggle.riv"));
  assert.ok(all.files.some((item) => item.filePath === "legacy.flr"));

  const flrOnly = await listRiveFiles({ pattern: "**/*.flr" });
  assert.equal(flrOnly.count, 1);
  assert.equal(flrOnly.files[0].filePath, "legacy.flr");

  const filtered = await listRiveFiles({ pattern: "pkg/**/*.riv" });
  assert.equal(filtered.count, 1);
  assert.equal(filtered.files[0].filePath, "pkg/anims/toggle.riv");

  await rm(root, { recursive: true, force: true });
});