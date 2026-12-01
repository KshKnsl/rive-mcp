import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createDiscoverService,
  formatListRiveSummary,
} from "../mcp-server/discover.mjs";

test("listRiveFiles paginates and caps scan results", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rive-discover-limits-"));
  const fixture = path.resolve("test/fixtures/sample-toggle-animation.riv");
  await Promise.all(
    Array.from({ length: 15 }, (_, index) =>
      cp(fixture, path.join(root, `file-${index + 1}.riv`))
    )
  );

  const { listRiveFiles } = createDiscoverService(root);
  const page = await listRiveFiles({ pattern: "*.riv", limit: 5, offset: 0, maxScan: 10 });
  assert.equal(page.count, 10);
  assert.equal(page.returned, 5);
  assert.equal(page.scanTruncated, true);
  assert.equal(page.files.length, 5);
  assert.equal(page.nextOffset, 5);

  const summary = formatListRiveSummary(page);
  assert.match(summary, /- file-1\.riv/);
  assert.match(summary, /offset=5/);

  await rm(root, { recursive: true, force: true });
});

test("listRiveFiles skips heavy directories during walk", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "rive-discover-skip-"));
  const fixture = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const hidden = path.join(root, "node_modules", "skip.riv");
  await mkdir(path.dirname(hidden), { recursive: true });
  await cp(fixture, hidden);
  await cp(fixture, path.join(root, "visible.riv"));

  const { listRiveFiles } = createDiscoverService(root);
  const result = await listRiveFiles({ pattern: "**/*.riv" });
  assert.equal(result.count, 1);
  assert.equal(result.files[0]?.filePath, "visible.riv");

  await rm(root, { recursive: true, force: true });
});