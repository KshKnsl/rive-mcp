import { readdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isRiveAssetExtension } from "./asset-extensions.mjs";

const SKIP_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  "Library",
  "Caches",
  ".cache",
  ".npm",
  ".local",
  "target",
  "build",
  "dist",
  "DerivedData",
  ".Trash",
  "__pycache__",
  ".venv",
  "vendor",
  "Applications",
  "Volumes",
  ".cursor",
  ".vscode",
  ".npm",
  "go",
  ".cargo",
  "Pods",
]);

function escapeRegExp(char) {
  return char.replace(/[\\^$+?.()|{}[\]]/g, "\\$&");
}

/** Simple glob: `*`, `?`, and `**` (path segments). Patterns are matched against posix-style paths relative to root. */
export function globPatternToRegExp(pattern) {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\//, "");
  let regex = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        index += 1;
        if (normalized[index + 1] === "/") {
          index += 1;
          regex += "(?:.*/)?";
        } else {
          regex += ".*";
        }
      } else {
        regex += "[^/]*";
      }
    } else if (char === "?") {
      regex += "[^/]";
    } else if (char === "/") {
      regex += "/";
    } else {
      regex += escapeRegExp(char);
    }
  }
  regex += "$";
  return new RegExp(regex, "i");
}

function isBroadPattern(pattern) {
  const normalized = (pattern ?? "").trim().toLowerCase();
  return (
    normalized === "" ||
    normalized === "**/*.riv" ||
    normalized === "*.riv" ||
    normalized === "**/*.flr" ||
    normalized === "*.flr" ||
    normalized === "**/*.{riv,flr}" ||
    normalized === "*.{riv,flr}"
  );
}

function pathMatchesPattern(posixRelative, pattern) {
  if (pattern === "**/*.{riv,flr}" || pattern === "*.{riv,flr}") {
    return isRiveAssetExtension(posixRelative);
  }
  return globPatternToRegExp(pattern).test(posixRelative);
}

function shouldSkipDirectory(name) {
  return SKIP_DIR_NAMES.has(name);
}

export function formatListRiveSummary(result) {
  const listedFiles = result.files;
  const pathLines = listedFiles.map(
    ({ filePath, sizeBytes }) => `- ${filePath} (${sizeBytes} bytes)`
  );
  const lines = [
    `${result.count} matching Rive asset file${result.count === 1 ? "" : "s"} (.riv / .flr) under ${result.rootPath} (pattern: ${result.pattern}).`,
  ];
  if (result.scanTruncated) {
    lines.push(
      `Scan stopped after ${result.scanCap} matches; narrow with a pattern (e.g. **/Projects/**/*.riv) or raise maxScan.`
    );
  }
  if (listedFiles.length > 0) {
    lines.push(
      `Paths (offset ${result.offset}, showing ${listedFiles.length} of ${result.count}):`
    );
    lines.push(...pathLines);
  } else {
    lines.push("Paths: (none in this page)");
  }
  if (result.nextOffset !== null) {
    lines.push(
      `More results: call list_rive_files with offset=${result.nextOffset} and the same pattern/limit.`
    );
  }
  if (result.largeRootHint) {
    lines.push(
      "Tip: set RIVE_MCP_ROOT to your project folder (not home) so discovery stays fast."
    );
  }
  return lines.filter(Boolean).join("\n");
}

export function createDiscoverService(rootPath) {
  const resolvedRootPromise = realpath(rootPath);
  const homeRoot = os.homedir();

  async function walkRiveFiles(dirPath, state) {
    if (state.matches.length >= state.scanCap) {
      state.scanTruncated = true;
      return;
    }
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (state.matches.length >= state.scanCap) {
        state.scanTruncated = true;
        return;
      }
      const absolutePath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDirectory(entry.name)) {
          continue;
        }
        await walkRiveFiles(absolutePath, state);
        continue;
      }
      if (!entry.isFile() || !isRiveAssetExtension(entry.name)) {
        continue;
      }
      const relative = path.relative(state.root, absolutePath);
      if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        continue;
      }
      const posixRelative = relative.split(path.sep).join("/");
      if (!pathMatchesPattern(posixRelative, state.pattern)) {
        continue;
      }
      let sizeBytes = 0;
      try {
        sizeBytes = (await stat(absolutePath)).size;
      } catch {
        continue;
      }
      state.matches.push({ filePath: posixRelative, sizeBytes });
    }
  }

  async function listRiveFiles({
    pattern = "**/*.{riv,flr}",
    limit,
    offset = 0,
    maxScan,
  } = {}) {
    const root = await resolvedRootPromise;
    const normalizedPattern = pattern?.trim() || "**/*.{riv,flr}";
    const broad = isBroadPattern(normalizedPattern);
    const largeRoot =
      root === homeRoot ||
      root === path.resolve(homeRoot) ||
      root.startsWith(`${homeRoot}${path.sep}`);

    const scanCap = maxScan ?? (broad && largeRoot ? 300 : broad ? 600 : 2000);
    const pageLimit = Math.min(Math.max(1, limit ?? (largeRoot ? 25 : 50)), 200);
    const pageOffset = Math.max(0, offset);

    const state = {
      root,
      pattern: normalizedPattern,
      scanCap,
      matches: [],
      scanTruncated: false,
    };

    await walkRiveFiles(root, state);
    state.matches.sort((a, b) => a.filePath.localeCompare(b.filePath));

    const totalMatches = state.matches.length;
    const page = state.matches.slice(pageOffset, pageOffset + pageLimit);

    return {
      rootPath: root,
      pattern: normalizedPattern,
      count: totalMatches,
      scanCap,
      scanTruncated: state.scanTruncated,
      offset: pageOffset,
      limit: pageLimit,
      returned: page.length,
      nextOffset:
        pageOffset + page.length < totalMatches ? pageOffset + page.length : null,
      limitedResponse: page.length < totalMatches,
      largeRootHint: largeRoot && broad,
      files: page,
    };
  }

  return { listRiveFiles, globPatternToRegExp, formatListRiveSummary };
}