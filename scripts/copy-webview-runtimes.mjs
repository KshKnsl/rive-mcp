import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetsDir = path.join(root, "assets");

const copies = [
  {
    from: path.join(root, "node_modules", "@rive-app", "canvas", "rive.js"),
    to: path.join(assetsDir, "rive.js"),
  },
  {
    from: path.join(root, "node_modules", "@rive-app", "canvas", "rive.wasm"),
    to: path.join(assetsDir, "rive.wasm"),
  },
  {
    from: path.join(
      root,
      "node_modules",
      "@2dimensions",
      "flare-js",
      "build",
      "Flare.min.js"
    ),
    to: path.join(assetsDir, "Flare.min.js"),
  },
];

mkdirSync(assetsDir, { recursive: true });

for (const { from, to } of copies) {
  if (!existsSync(from)) {
    console.error(
      `Missing webview runtime dependency.\nRun npm install, then retry.\n  ${from}`
    );
    process.exitCode = 1;
    continue;
  }
  copyFileSync(from, to);
}

if (process.exitCode) {
  process.exit(process.exitCode);
}