export const MAX_WRITER_IMAGE_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_WRITER_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function isWriterImageFileAllowed(file: Pick<File, "size" | "type">): boolean {
  return Number.isSafeInteger(file.size) && file.size > 0 && file.size <= MAX_WRITER_IMAGE_FILE_SIZE &&
    ALLOWED_WRITER_IMAGE_TYPES.has(file.type.toLowerCase());
}
