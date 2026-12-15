const MAX_PDF_PROJECT_BYTES = 120 * 1024 * 1024;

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
  return Array.isArray(value) && value.length <= 10000 &&
    value.every((note: any) => note && typeof note.id === "string" && note.id.length <= 200 &&
      Number.isSafeInteger(note.page) && note.page > 0 &&
      typeof note.text === "string" && note.text.length <= 10000 &&
      typeof note.createdAt === "string" && note.createdAt.length <= 100);
}
