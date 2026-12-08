import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createInspectService } from "../mcp-server/inspect.mjs";
import { inspectFlrDocument } from "../mcp-server/inspect-flr.mjs";

const fixturesRoot = path.resolve("test/fixtures");

test("inspectFlrDocument reads artboards and animation names", () => {
  const document = {
    artboards: {
      children: [
        {
          type: "artboard",
          name: "Hero",
          width: 200,
          height: 100,
          children: [{ type: "linearAnimation", name: "Intro" }],
        },
      ],
    },
  };
  const artboards = inspectFlrDocument(document);
  assert.equal(artboards.length, 1);
  assert.equal(artboards[0].name, "Hero");
  assert.deepEqual(artboards[0].animations.map((item) => item.name), ["Intro"]);
});

test("inspectRiveFile loads legacy .flr fixtures", async () => {
  const service = createInspectService(fixturesRoot);
  const result = await service.inspectRiveFile("legacy-flare.flr");
  assert.equal(result.format, "flr");
  assert.equal(result.fileName, "legacy-flare.flr");
  assert.equal(result.artboards[0]?.name, "Toggle");
  assert.deepEqual(
    result.artboards[0]?.animations?.map((item) => item.name).sort(),
    ["active", "idle"]
  );
});