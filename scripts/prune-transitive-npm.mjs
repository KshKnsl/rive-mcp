import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

for (const relativePath of [
  "node_modules/npm",
  "node_modules/.bin/npm",
  "node_modules/.bin/npx",
]) {
  rmSync(path.join(repositoryRoot, relativePath), { recursive: true, force: true });
}