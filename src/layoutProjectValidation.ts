export const MAX_LAYOUT_IMAGE_IMPORT_FILE_SIZE = 20 * 1024 * 1024;

export function isLayoutImageImportFileSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size > 0 && size <= MAX_LAYOUT_IMAGE_IMPORT_FILE_SIZE;
}

import { isValidPhotoImageSource } from "./photoProjectValidation";

export function isValidLayoutProject(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const project = value as Record<string, any>;
  if (project.format !== "unilayout-project-v1" || !Array.isArray(project.blocks) ||
      project.blocks.length > 10000) return false;
  const pageCount = project.pageCount;
  if (pageCount !== undefined &&
      (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 500)) return false;
  const ids = new Set<number>();
  return project.blocks.every((block: any) => {
    if (!block || typeof block !== "object" || Array.isArray(block) ||
        !Number.isSafeInteger(block.id) || ids.has(block.id) ||
        (block.type !== "text" && block.type !== "image") ||
        typeof block.text !== "string" || block.text.length > 100000 ||
        ![block.x, block.y, block.width, block.height, block.page].every(Number.isFinite) ||
        Math.abs(block.x) > 100000 || Math.abs(block.y) > 100000 ||
        block.width <= 0 || block.width > 20000 ||
        block.height <= 0 || block.height > 20000 ||
        !Number.isSafeInteger(block.page) || block.page < 1 || block.page > 500 ||
        (pageCount !== undefined && block.page > pageCount) ||
        !Number.isFinite(block.fontSize) || block.fontSize < 1 || block.fontSize > 500 ||
        typeof block.color !== "string" || block.color.length > 100 ||
        !["left", "center", "right"].includes(block.align)) return false;
    ids.add(block.id);
    if (block.type === "image" && !isValidPhotoImageSource(block.src)) return false;
    if (block.imageFit !== undefined && !["contain", "cover", "fill"].includes(block.imageFit)) return false;
    if (block.fontFamily !== undefined && (typeof block.fontFamily !== "string" || block.fontFamily.length > 200)) return false;
    if (block.fontWeight !== undefined && block.fontWeight !== "normal" && block.fontWeight !== "bold") return false;
    if (block.fontStyle !== undefined && block.fontStyle !== "normal" && block.fontStyle !== "italic") return false;
    return true;
  });
}
