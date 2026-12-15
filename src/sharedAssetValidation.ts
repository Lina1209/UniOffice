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
  if (!value || typeof value !== "object") return false;
  const asset = value as Partial<SharedAssetRecord>;
  return typeof asset.id === "string" && asset.id.length > 0 && asset.id.length <= 200 &&
    typeof asset.name === "string" && asset.name.length > 0 && asset.name.length <= 180 &&
    typeof asset.type === "string" && asset.type.length <= 40 &&
    typeof asset.mime === "string" && asset.mime.length <= 120 &&
    typeof asset.data === "string" && asset.data.length > 0 &&
    Number.isSafeInteger(asset.size) && (asset.size as number) > 0 &&
    (asset.size as number) <= MAX_SHARED_ASSET_ITEM_BYTES &&
    asset.data.length <= Math.ceil(MAX_SHARED_ASSET_ITEM_BYTES * 4 / 3) + 2048 &&
    typeof asset.addedAt === "string" && asset.addedAt.length <= 40;
}

export function getSharedAssetTotalSize(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.reduce((total, item) =>
    total + (isValidSharedAssetRecord(item) ? item.size : 0), 0);
}
