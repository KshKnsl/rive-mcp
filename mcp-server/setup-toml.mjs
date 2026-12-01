import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse, stringify } from "smol-toml";
import { isManagedRiveServer } from "./setup.mjs";

const serverName = "rive";

function codexEntryToComparable(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return entry;
  }
  return {
    command: entry.command,
    args: entry.args,
    env: entry.env,
  };
}

export function isManagedRiveCodexEntry(entry, expectedMcpRoot) {
  return isManagedRiveServer(codexEntryToComparable(entry), expectedMcpRoot);
}

async function readToml(filePath) {
  try {
    const raw = await readFile(filePath, "utf8");
    const document = raw.trim() === "" ? {} : parse(raw);
    if (document && typeof document === "object" && !Array.isArray(document)) {
      return { document, exists: true, writePath: filePath };
    }
    throw new Error(`Expected a TOML table in ${filePath}.`);
  } catch (error) {
    if (error.code === "ENOENT") {
      return { document: {}, exists: false, writePath: filePath };
    }
    throw error;
  }
}

async function resolveWritePath(filePath) {
  let writePath = filePath;
  try {
    await lstat(filePath);
    writePath = await realpath(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
  return writePath;
}

export async function mergeCodexServerConfig({ filePath, server, expectedMcpRoot }) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const writePath = await resolveWritePath(filePath);
  const { document, exists } = await readToml(writePath);

  const mcpServers =
    document.mcp_servers && typeof document.mcp_servers === "object" && !Array.isArray(document.mcp_servers)
      ? { ...document.mcp_servers }
      : {};

  const existing = mcpServers[serverName];
  if (existing) {
    if (JSON.stringify(codexEntryToComparable(existing)) === JSON.stringify(codexEntryToComparable(server))) {
      return exists ? "unchanged" : "written";
    }
    if (isManagedRiveCodexEntry(existing, expectedMcpRoot)) {
      mcpServers[serverName] = server;
      const next = { ...document, mcp_servers: mcpServers };
      await writeTomlAtomic(writePath, next);
      return exists ? "updated" : "written";
    }
    return "conflict";
  }

  mcpServers[serverName] = server;
  const next = { ...document, mcp_servers: mcpServers };
  await writeTomlAtomic(writePath, next);
  return "written";
}

async function writeTomlAtomic(writePath, document) {
  const temporaryPath = `${writePath}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, `${stringify(document)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporaryPath, writePath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw new Error(`Could not update ${writePath}: ${error.message}`, { cause: error });
  }
}

export async function describeCodexProvider(filePath, expectedMcpRoot) {
  try {
    const { document, exists } = await readToml(filePath);
    if (!exists) {
      return { status: "missing" };
    }
    const mcpServers = document.mcp_servers;
    if (!mcpServers || typeof mcpServers !== "object" || Array.isArray(mcpServers)) {
      return { status: "invalid", detail: "mcp_servers is not a table" };
    }
    const entry = mcpServers[serverName];
    if (!entry) {
      return { status: "missing" };
    }
    if (isManagedRiveCodexEntry(entry, expectedMcpRoot)) {
      return { status: "managed", detail: Array.isArray(entry.args) ? entry.args[1] : undefined };
    }
    return { status: "conflict", detail: "different server entry" };
  } catch (error) {
    return {
      status: "error",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function removeCodexServer({ filePath, expectedMcpRoot }) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const writePath = await resolveWritePath(filePath);
  const { document, exists } = await readToml(writePath);
  if (!exists) {
    return "missing";
  }
  const mcpServers = document.mcp_servers;
  if (!mcpServers || typeof mcpServers !== "object" || Array.isArray(mcpServers)) {
    return "invalid";
  }
  const entry = mcpServers[serverName];
  if (!entry) {
    return "missing";
  }
  if (!isManagedRiveCodexEntry(entry, expectedMcpRoot)) {
    return "conflict";
  }
  const nextServers = { ...mcpServers };
  delete nextServers[serverName];
  const next = { ...document, mcp_servers: nextServers };
  await writeTomlAtomic(writePath, next);
  return "removed";
}