export type SharedAssetRecord = {
  id: string;
  name: string;
  type: string;
  mime: string;
  data: string;
  size: number;
  addedAt: string;
};

export const MAX_SHARED_ASSET_ITEM_BYTES = 20 * 1024 * 1024;
export const MAX_SHARED_ASSET_TOTAL_BYTES = 100 * 1024 * 1024;

export function hasUnsafeSvgReference(value: string): boolean {
  return /javascript:/i.test(value) || /url\\(\\s*(?:(?!#)[^)])+\\)/i.test(value);
}

export function getSharedAssetDataUrlByteSize(data: string): number | null {
  const match = data.match(/^data:[^,]+;base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match) return null;
  try {
    const binary = atob(match[1]);
    return btoa(binary) === match[1] ? binary.length : null;
  } catch {
    return null;
  }
}

export function isValidSharedAssetRecord(value: unknown): value is SharedAssetRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const asset = value as Partial<SharedAssetRecord>;
  if (typeof asset.id !== "string" || !asset.id.trim() || asset.id.length > 200 ||
      typeof asset.name !== "string" || !asset.name.trim() || asset.name.length > 180 ||
      /[\x00-\x1f\x7f]/.test(asset.name) ||
      typeof asset.type !== "string" || asset.type.length > 40 ||
      typeof asset.mime !== "string" || asset.mime.length > 120 ||
      typeof asset.data !== "string" || !asset.data ||
      !Number.isSafeInteger(asset.size) || (asset.size as number) <= 0 ||
      (asset.size as number) > MAX_SHARED_ASSET_ITEM_BYTES ||
      typeof asset.addedAt !== "string" || !asset.addedAt || asset.addedAt.length > 40 ||
      !Number.isFinite(Date.parse(asset.addedAt))) return false;

  // Library records are written as canonical base64 data URLs. Validate the
  // payload and its actual decoded byte count before trusting stored metadata.
  const match = asset.data.match(/^data:([^,]+),([A-Za-z0-9+/]*={0,2})$/);
  if (!match ||
      asset.data.length > Math.ceil(MAX_SHARED_ASSET_ITEM_BYTES * 4 / 3) + 2048) return false;
  const metadata = match[1].split(";");
  if (metadata.pop()?.toLowerCase() !== "base64" ||
      metadata.join(";").toLowerCase() !== asset.mime.toLowerCase()) return false;
  const decodedSize = getSharedAssetDataUrlByteSize(asset.data);
  return decodedSize !== null && decodedSize === asset.size;
}

export function getSharedAssetTotalSize(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.reduce((total, item) => {
    if (!isValidSharedAssetRecord(item)) return total;
    const next = total + item.size;
    return Number.isSafeInteger(next) ? next : Number.POSITIVE_INFINITY;
  }, 0);
}

/** Returns the MIME metadata matching the bytes written to the library data URL. */
export function getSharedAssetMimeType(fileName: string, fileType: string): string {
  const essence = fileType.split(";")[0].trim().toLowerCase();
  if (essence === "image/svg+xml" || /\.svg$/i.test(fileName)) return "image/svg+xml";
  return fileType || "application/octet-stream";
}
