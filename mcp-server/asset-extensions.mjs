export const RIVE_ASSET_EXTENSIONS = [".riv", ".flr"];

export function isRiveAssetExtension(filePath) {
  const extension = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  return RIVE_ASSET_EXTENSIONS.includes(extension);
}

export function assetFormatFromPath(filePath) {
  const extension = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  if (extension === ".riv") {
    return "riv";
  }
  if (extension === ".flr") {
    return "flr";
  }
  return null;
}

export function allowedExtensionsLabel() {
  return RIVE_ASSET_EXTENSIONS.join(", ");
}