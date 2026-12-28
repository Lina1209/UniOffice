const MAX_PDF_PROJECT_BYTES = 120 * 1024 * 1024;

// Base64 expands the PDF by roughly one third; leave room for JSON metadata.
export const MAX_PDF_PROJECT_FILE_SIZE = Math.ceil(MAX_PDF_PROJECT_BYTES / 3) * 4 + 10 * 1024 * 1024;

export function isPdfProjectFileSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size > 0 && size <= MAX_PDF_PROJECT_FILE_SIZE;
}

export function decodePdfProjectBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 ||
      value.length > Math.ceil(MAX_PDF_PROJECT_BYTES / 3) * 4 ||
      value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  try {
    const binary = atob(value);
    if (binary.length > MAX_PDF_PROJECT_BYTES || btoa(binary) !== value ||
        binary.length < 5 || binary.slice(0, 5) !== "%PDF-") return null;
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    return null;
  }
}

export function isValidPdfProjectNotes(value: unknown): value is Array<{
  id: string; page: number; text: string; createdAt: string;
}> {
  if (!Array.isArray(value) || value.length > 10000) return false;
  const ids = new Set<string>();
  return value.every((note: any) => {
    if (!note || typeof note !== "object" || Array.isArray(note) ||
        typeof note.id !== "string" || !note.id.trim() || note.id.length > 200 || ids.has(note.id) ||
        !Number.isSafeInteger(note.page) || note.page < 1 ||
        typeof note.text !== "string" || note.text.length > 10000 ||
        typeof note.createdAt !== "string" || !note.createdAt.trim() || note.createdAt.length > 100) return false;
    ids.add(note.id);
    return true;
  });
}

/** Maximum size for a PDF selected for direct import, checked before reading bytes. */
export const MAX_PDF_IMPORT_FILE_SIZE = 120 * 1024 * 1024;

export function isPdfImportFileSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size >= 0 && size <= MAX_PDF_IMPORT_FILE_SIZE;
}


/** Verify the PDF magic bytes before allocating the full file buffer. */
export function isPdfSignatureValid(header: Uint8Array): boolean {
  return header.length === 5 && header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46 && header[4] === 0x2d;
}
