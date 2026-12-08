import { readFile } from "node:fs/promises";
import path from "node:path";

const ANIMATION_NODE_TYPES = new Set([
  "animation",
  "linearAnimation",
  "keyedAnimation",
  "nestedAnimation",
]);

const STATE_MACHINE_NODE_TYPES = new Set(["stateMachine", "state_machine"]);

function walkObjectTree(node, visitor) {
  if (!node || typeof node !== "object") {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      walkObjectTree(item, visitor);
    }
    return;
  }
  visitor(node);
  for (const value of Object.values(node)) {
    walkObjectTree(value, visitor);
  }
}

function collectAnimationNames(root) {
  const names = new Set();
  walkObjectTree(root, (node) => {
    if (typeof node.name !== "string" || node.name.trim() === "") {
      return;
    }
    if (typeof node.type === "string" && ANIMATION_NODE_TYPES.has(node.type)) {
      names.add(node.name);
    }
  });
  return [...names].sort();
}

function collectStateMachines(root) {
  const machines = [];
  walkObjectTree(root, (node) => {
    if (typeof node.name !== "string" || node.name.trim() === "") {
      return;
    }
    if (typeof node.type === "string" && STATE_MACHINE_NODE_TYPES.has(node.type)) {
      machines.push({ name: node.name, inputs: [] });
    }
  });
  return machines;
}

function extractArtboard(node) {
  const width = Number(node.width) || 0;
  const height = Number(node.height) || 0;
  const animationNames = collectAnimationNames(node);
  const animations = animationNames.map((name) => ({ name }));
  const stateMachines = collectStateMachines(node);
  return {
    name: node.name,
    size: { width, height },
    bounds: { x: 0, y: 0, width, height },
    animations,
    stateMachines,
  };
}

export function inspectFlrDocument(document) {
  const artboards = [];
  walkObjectTree(document, (node) => {
    if (node.type === "artboard" && typeof node.name === "string") {
      artboards.push(extractArtboard(node));
    }
  });

  const deduped = [];
  const seen = new Set();
  for (const artboard of artboards) {
    if (seen.has(artboard.name)) {
      continue;
    }
    seen.add(artboard.name);
    deduped.push(artboard);
  }
  deduped.sort((a, b) => a.name.localeCompare(b.name));
  return deduped;
}

export async function loadFlrInspection(resolvedPath, fileStats) {
  const raw = await readFile(resolvedPath, "utf8");
  let document;
  try {
    document = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `The .flr file is not valid JSON (legacy Flare runtime export expected). ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    throw new Error("The .flr file must contain a JSON object.");
  }
  const artboards = inspectFlrDocument(document);
  if (artboards.length === 0) {
    throw new Error("No artboards found in this .flr file.");
  }
  return {
    fileName: path.basename(resolvedPath),
    sizeBytes: fileStats.size,
    format: "flr",
    artboards,
  };
}