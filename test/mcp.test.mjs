import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "rive-mcp-test-"));
const projectDirectory = path.join(temporaryDirectory, "project");
const outsideFile = path.join(temporaryDirectory, "outside.riv");
const textFile = path.join(projectDirectory, "notes.txt");
const invalidRiveFile = path.join(projectDirectory, "invalid.riv");
const serverPath = path.resolve("mcp.mjs");
let client;
let transport;

before(async () => {
  await mkdir(projectDirectory);
  await writeFile(outsideFile, "outside project");
  await writeFile(textFile, "not a Rive file");
  await writeFile(invalidRiveFile, "invalid Rive data");
  client = new Client({ name: "rive-mcp-test", version: "1.0.0" });
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: projectDirectory,
    stderr: "pipe",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter((entry) => entry[1] !== undefined)
      ),
      RIVE_MCP_ROOT: projectDirectory,
    },
  });
  let serverStderr = "";
  transport.stderr?.on("data", (chunk) => {
    serverStderr += chunk.toString();
  });
  try {
    await client.connect(transport);
  } catch (error) {
    const detail = serverStderr.trim();
    throw new Error(
      `Could not connect to the MCP server${detail ? `: ${detail}` : ""}`,
      { cause: error }
    );
  }
});

after(async () => {
  await client?.close();
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("publishes the read-only Rive inspection tool and rejects unsafe inputs", async () => {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "inspect_rive_file");
  assert.ok(tool, "inspect_rive_file is published");
  assert.equal(tool.annotations?.readOnlyHint, true);
  assert.equal(tool.inputSchema.required.includes("filePath"), true);

  const wrongExtension = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "notes.txt" },
  });
  assert.equal(wrongExtension.isError, true);
  assert.match(wrongExtension.content[0].text, /\.riv extension/);

  const escapedRoot = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "../outside.riv" },
  });
  assert.equal(escapedRoot.isError, true);
  assert.match(escapedRoot.content[0].text, /inside the configured Rive project root/);

  const invalidFile = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "invalid.riv" },
  });
  assert.equal(invalidFile.isError, true);
});

test("exposes optional inspect parameters and returns compact tool text", async () => {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "inspect_rive_file");
  assert.ok(tool?.inputSchema.properties.filePath);
  assert.ok(tool?.inputSchema.properties.artboardName);
  assert.ok(tool?.inputSchema.properties.summary);
  assert.ok(tool?.inputSchema.properties.includeAnimations);
  assert.ok(tool?.inputSchema.properties.includeAnimationDetails);
  assert.ok(tool?.inputSchema.properties.includeStateMachines);
  assert.deepEqual(tool.inputSchema.required, ["filePath"]);

  const response = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "invalid.riv", summary: true },
  });
  assert.equal(response.isError, true);
  assert.ok(response.content[0].text.length < 200);
  assert.doesNotMatch(response.content[0].text, /"artboards"/);
  assert.equal(response.structuredContent, undefined);
});

test("rejects empty file paths and missing riv files", async () => {
  const emptyPath = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "  " },
  });
  assert.equal(emptyPath.isError, true);
  assert.match(emptyPath.content[0].text, /non-empty path/);

  const missing = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "does-not-exist.riv" },
  });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /RIVE_MCP_ROOT=.*project/);
  assert.match(missing.content[0].text, /Set rive-vscode-mcp\.mcpRoot to workspace/);
});

test("reports structuredContent only for successful inspections", async () => {
  const invalid = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "invalid.riv" },
  });
  assert.equal(invalid.isError, true);
  assert.equal(invalid.structuredContent, undefined);
  assert.match(invalid.content[0].text, /^Could not inspect Rive file:/);
});

test("lists read-only Rive MCP tools", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((item) => item.name).sort();
  assert.deepEqual(names, [
    "compare_rive_files",
    "export_rive_artboard",
    "inspect_rive_file",
    "list_rive_files",
  ]);
  for (const tool of tools) {
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool.annotations?.readOnlyHint, true);
  }
});

test("list_rive_files returns project riv paths", async () => {
  const fixtureSource = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const listed = path.join(projectDirectory, "listed.riv");
  const { copyFile } = await import("node:fs/promises");
  await copyFile(fixtureSource, listed);

  const response = await client.callTool({
    name: "list_rive_files",
    arguments: {},
  });
  assert.notEqual(response.isError, true);
  assert.ok(response.structuredContent.files.some((item) => item.filePath === "listed.riv"));
  assert.match(response.content[0].text, /listed\.riv/);
});

test("list_rive_files gives a bounded path preview and narrowing guidance", async () => {
  const { copyFile } = await import("node:fs/promises");
  const fixtureSource = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const directory = path.join(projectDirectory, "many-rive-files");
  await mkdir(directory);

  try {
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        copyFile(
          fixtureSource,
          path.join(directory, `asset-${String(index + 1).padStart(2, "0")}.riv`)
        )
      )
    );

    const response = await client.callTool({
      name: "list_rive_files",
      arguments: { pattern: "many-rive-files/*.riv" },
    });
    assert.notEqual(response.isError, true);
    assert.equal(response.structuredContent.count, 12);
    assert.match(response.content[0].text, /many-rive-files\/asset-01\.riv/);
    assert.match(response.content[0].text, /many-rive-files\/asset-10\.riv/);
    assert.doesNotMatch(response.content[0].text, /many-rive-files\/asset-11\.riv/);
    assert.match(response.content[0].text, /narrow the search with a root-relative pattern/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("inspect_rive_file accepts absolute paths inside the configured root", async () => {
  const fixtureSource = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const target = path.join(projectDirectory, "absolute-path.riv");
  const { copyFile } = await import("node:fs/promises");
  await copyFile(fixtureSource, target);

  const response = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: target, summary: true },
  });
  assert.notEqual(response.isError, true);
  assert.equal(response.structuredContent.fileName, "absolute-path.riv");
  assert.ok(response.structuredContent.artboards.length > 0);
});

test("export_rive_artboard requires a valid artboard", async () => {
  const fixtureSource = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const target = path.join(projectDirectory, "export-target.riv");
  const { copyFile } = await import("node:fs/promises");
  await copyFile(fixtureSource, target);

  const listResponse = await client.callTool({
    name: "inspect_rive_file",
    arguments: { filePath: "export-target.riv", summary: true },
  });
  assert.notEqual(listResponse.isError, true);
  const artboardName = listResponse.structuredContent.artboards[0]?.name;
  assert.ok(artboardName);

  const exported = await client.callTool({
    name: "export_rive_artboard",
    arguments: { filePath: "export-target.riv", artboardName },
  });
  assert.notEqual(exported.isError, true);
  assert.equal(exported.structuredContent.artboards.length, 1);
  assert.equal(exported.structuredContent.artboards[0].name, artboardName);

  const missing = await client.callTool({
    name: "export_rive_artboard",
    arguments: { filePath: "export-target.riv", artboardName: "__missing__" },
  });
  assert.equal(missing.isError, true);
});

test("compare_rive_files reports identical copies", async () => {
  const fixtureSource = path.resolve("test/fixtures/sample-toggle-animation.riv");
  const a = path.join(projectDirectory, "cmp-a.riv");
  const b = path.join(projectDirectory, "cmp-b.riv");
  const { copyFile } = await import("node:fs/promises");
  await copyFile(fixtureSource, a);
  await copyFile(fixtureSource, b);

  const response = await client.callTool({
    name: "compare_rive_files",
    arguments: { filePathA: "cmp-a.riv", filePathB: "cmp-b.riv" },
  });
  assert.notEqual(response.isError, true);
  assert.equal(response.structuredContent.identical, true);
});

