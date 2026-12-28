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
  const match = asset.data.match(/^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match || match[1] !== asset.mime ||
      asset.data.length > Math.ceil(MAX_SHARED_ASSET_ITEM_BYTES * 4 / 3) + 2048) return false;
  try {
    const binary = atob(match[2]);
    return binary.length === asset.size && btoa(binary) === match[2];
  } catch {
    return false;
  }
}

export function getSharedAssetTotalSize(value: unknown): number {
  if (!Array.isArray(value)) return Number.POSITIVE_INFINITY;
  let total = 0;
  for (const item of value) {
    if (!isValidSharedAssetRecord(item)) return Number.POSITIVE_INFINITY;
    total += item.size;
    if (!Number.isSafeInteger(total) || total > MAX_SHARED_ASSET_TOTAL_BYTES) {
      return Number.POSITIVE_INFINITY;
    }
  }
  return total;
}
