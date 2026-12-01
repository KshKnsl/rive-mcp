import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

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

export function createDiscoverService(rootPath) {
  const maxEntries = 2000;

  async function walkRiveFiles(dirPath, matches, onEntry) {
    if (matches.length >= maxEntries) {
      return;
    }
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= maxEntries) {
        return;
      }
      if (entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }
      const absolutePath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        await walkRiveFiles(absolutePath, matches, onEntry);
        continue;
      }
      if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== ".riv") {
        continue;
      }
      await onEntry(absolutePath);
    }
  }

  async function listRiveFiles({ pattern = "**/*.riv" } = {}) {
    const root = await realpath(rootPath);
    const matcher =
      typeof pattern === "string" && pattern.trim() !== ""
        ? globPatternToRegExp(pattern.trim())
        : globPatternToRegExp("**/*.riv");
    const files = [];

    await walkRiveFiles(root, files, async (absolutePath) => {
      const resolved = await realpath(absolutePath);
      const relative = path.relative(root, resolved);
      if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        return;
      }
      const posixRelative = relative.split(path.sep).join("/");
      if (!matcher.test(posixRelative)) {
        return;
      }
      const fileStats = await stat(resolved);
      files.push({
        filePath: posixRelative,
        sizeBytes: fileStats.size,
      });
    });

    files.sort((a, b) => a.filePath.localeCompare(b.filePath));
    return {
      rootPath: root,
      pattern: pattern?.trim() || "**/*.riv",
      count: files.length,
      truncated: files.length >= maxEntries,
      files,
    };
  }

  return { listRiveFiles, globPatternToRegExp };
}