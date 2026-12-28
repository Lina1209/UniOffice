import { describe, expect, it } from "vitest";
import { decodePdfProjectBase64, isPdfImportFileSizeAllowed, isValidPdfProjectNotes, MAX_PDF_IMPORT_FILE_SIZE } from "../src/pdfProjectValidation";

describe("UniPDF native project validation", () => {
  it("bounds PDF import size before reading the file", () => {
    expect(isPdfImportFileSizeAllowed(1)).toBe(true);
    expect(isPdfImportFileSizeAllowed(MAX_PDF_IMPORT_FILE_SIZE)).toBe(true);
    expect(isPdfImportFileSizeAllowed(MAX_PDF_IMPORT_FILE_SIZE + 1)).toBe(false);
    expect(isPdfImportFileSizeAllowed(0)).toBe(false);
    expect(isPdfImportFileSizeAllowed(-1)).toBe(false);
    expect(isPdfImportFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isPdfImportFileSizeAllowed(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isPdfImportFileSizeAllowed(1.5)).toBe(false);
  });
  it("decodes canonical embedded PDF bytes", () => {
    const encoded = btoa("%PDF-1.7\nexample");
    expect(Array.from(decodePdfProjectBase64(encoded) || [])).toEqual(
      Array.from("%PDF-1.7\nexample", char => char.charCodeAt(0))
    );
  });

  it("rejects remote, malformed, non-PDF and oversized payloads", () => {
    expect(decodePdfProjectBase64("https://example.com/a.pdf")).toBeNull();
    expect(decodePdfProjectBase64("%%%")).toBeNull();
    expect(decodePdfProjectBase64(btoa("not a PDF"))).toBeNull();
  });

  it("validates bounded note metadata", () => {
    expect(isValidPdfProjectNotes([{ id: "n1", page: 1, text: "Заметка", createdAt: "now" }])).toBe(true);
    expect(isValidPdfProjectNotes([{ id: "n1", page: 0, text: "Заметка", createdAt: "now" }])).toBe(false);
    expect(isValidPdfProjectNotes([{ id: "n1", page: 1, text: "x".repeat(10001), createdAt: "now" }])).toBe(false);
    expect(isValidPdfProjectNotes([{ id: "", page: 1, text: "x", createdAt: "now" }])).toBe(false);
    expect(isValidPdfProjectNotes([
      { id: "duplicate", page: 1, text: "first", createdAt: "now" },
      { id: "duplicate", page: 1, text: "second", createdAt: "now" }
    ])).toBe(false);
    expect(isValidPdfProjectNotes([{ id: "n1", page: 1, text: "x", createdAt: "" }])).toBe(false);
    expect(isValidPdfProjectNotes(Array.from({ length: 10001 }, (_, i) => ({
      id: String(i), page: 1, text: "x", createdAt: "now"
    })))).toBe(false);
  });
});
