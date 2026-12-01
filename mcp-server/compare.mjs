import path from "node:path";

function indexByName(items) {
  const map = new Map();
  for (const item of items) {
    map.set(item.name, item);
  }
  return map;
}

function animationNames(artboard) {
  return (artboard.animations ?? []).map((item) => item.name).sort();
}

function stateMachineSummary(artboard) {
  return (artboard.stateMachines ?? [])
    .map((machine) => ({
      name: machine.name,
      inputCount: machine.inputs?.length ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function summarizeFile(result) {
  const artboards = result.artboards.map((artboard) => ({
    name: artboard.name,
    size: artboard.size,
    animationNames: animationNames(artboard),
    stateMachines: stateMachineSummary(artboard),
  }));
  artboards.sort((a, b) => a.name.localeCompare(b.name));
  return {
    fileName: result.fileName,
    sizeBytes: result.sizeBytes,
    artboardCount: artboards.length,
    artboards,
  };
}

function artboardDiff(left, right) {
  const diffs = [];
  if (
    left.size.width !== right.size.width ||
    left.size.height !== right.size.height
  ) {
    diffs.push({
      field: "size",
      left: left.size,
      right: right.size,
    });
  }
  const leftAnimations = left.animationNames.join("\0");
  const rightAnimations = right.animationNames.join("\0");
  if (leftAnimations !== rightAnimations) {
    diffs.push({
      field: "animations",
      onlyInLeft: left.animationNames.filter((name) => !right.animationNames.includes(name)),
      onlyInRight: right.animationNames.filter((name) => !left.animationNames.includes(name)),
    });
  }
  const leftMachines = left.stateMachines.map((item) => item.name).join("\0");
  const rightMachines = right.stateMachines.map((item) => item.name).join("\0");
  if (leftMachines !== rightMachines) {
    diffs.push({
      field: "stateMachines",
      onlyInLeft: left.stateMachines
        .map((item) => item.name)
        .filter((name) => !right.stateMachines.some((machine) => machine.name === name)),
      onlyInRight: right.stateMachines
        .map((item) => item.name)
        .filter((name) => !left.stateMachines.some((machine) => machine.name === name)),
    });
  }
  return diffs;
}

export function createCompareService({ inspectRiveFile }) {
  async function compareRiveFiles(filePathA, filePathB) {
    const [inspectionA, inspectionB] = await Promise.all([
      inspectRiveFile(filePathA),
      inspectRiveFile(filePathB),
    ]);
    const summaryA = summarizeFile(inspectionA);
    const summaryB = summarizeFile(inspectionB);
    const mapA = indexByName(summaryA.artboards);
    const mapB = indexByName(summaryB.artboards);
    const allNames = [...new Set([...mapA.keys(), ...mapB.keys()])].sort();

    const artboardComparisons = [];
    for (const name of allNames) {
      const left = mapA.get(name);
      const right = mapB.get(name);
      if (!left) {
        artboardComparisons.push({
          name,
          status: "onlyInRight",
        });
        continue;
      }
      if (!right) {
        artboardComparisons.push({
          name,
          status: "onlyInLeft",
        });
        continue;
      }
      const differences = artboardDiff(left, right);
      artboardComparisons.push({
        name,
        status: differences.length === 0 ? "identical" : "different",
        differences,
      });
    }

    const identical =
      summaryA.sizeBytes === summaryB.sizeBytes &&
      artboardComparisons.every((item) => item.status === "identical");

    return {
      fileA: {
        filePath: filePathA,
        ...summaryA,
      },
      fileB: {
        filePath: filePathB,
        ...summaryB,
      },
      identical,
      artboardComparisons,
    };
  }

  function formatCompareSummary(result) {
    const sameSize =
      result.fileA.sizeBytes === result.fileB.sizeBytes
        ? "same size"
        : `sizes ${result.fileA.sizeBytes} vs ${result.fileB.sizeBytes} bytes`;
    const changed = result.artboardComparisons.filter(
      (item) => item.status !== "identical"
    ).length;
    const headline = result.identical
      ? `${path.basename(result.fileA.filePath)} and ${path.basename(result.fileB.filePath)} match (${sameSize}, ${result.fileA.artboardCount} artboards).`
      : `${path.basename(result.fileA.filePath)} vs ${path.basename(result.fileB.filePath)}: ${changed} artboard difference${changed === 1 ? "" : "s"} (${sameSize}).`;
    return headline;
  }

  return { compareRiveFiles, formatCompareSummary };
}