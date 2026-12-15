import { isValidPhotoImageSource } from "./photoProjectValidation";

export function isValidLayoutProject(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const project = value as Record<string, unknown>;
  if (project.format !== "unilayout-project-v1" || !Array.isArray(project.blocks) ||
      project.blocks.length > 10000) return false;
  const pageCount = project.pageCount;
  if (pageCount !== undefined &&
      (!Number.isSafeInteger(pageCount) || (pageCount as number) < 1 || (pageCount as number) > 500)) return false;
  return project.blocks.every((block: any) => {
    if (!block || typeof block !== "object" ||
        !Number.isSafeInteger(block.id) ||
        (block.type !== "text" && block.type !== "image") ||
        typeof block.text !== "string" || block.text.length > 100000 ||
        ![block.x, block.y, block.width, block.height, block.page].every(Number.isFinite) ||
        block.width <= 0 || block.width > 20000 ||
        block.height <= 0 || block.height > 20000 ||
        block.page < 1 || block.page > 500 ||
        (pageCount !== undefined && block.page > (pageCount as number)) ||
        !Number.isFinite(block.fontSize) || block.fontSize < 1 || block.fontSize > 500 ||
        typeof block.color !== "string" || block.color.length > 100 ||
        !["left", "center", "right"].includes(block.align)) return false;
    if (block.type === "image" && !isValidPhotoImageSource(block.src)) return false;
    if (block.imageFit !== undefined && !["contain", "cover", "fill"].includes(block.imageFit)) return false;
    return true;
  });
}
