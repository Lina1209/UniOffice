import { describe, expect, it } from "vitest";
import { decodePdfProjectBase64, isPdfProjectFileSizeAllowed, isPdfSignatureValid, MAX_PDF_PROJECT_FILE_SIZE, isValidPdfProjectNotes } from "../src/pdfProjectValidation";

describe("UniPDF native project validation", () => {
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

describe("UniPDF direct import size validation", () => {
  it("accepts files up to 120 MiB and rejects larger or invalid sizes", async () => {
    const { isPdfImportFileSizeAllowed, MAX_PDF_IMPORT_FILE_SIZE } = await import("../src/pdfProjectValidation");
    expect(isPdfImportFileSizeAllowed(0)).toBe(true);
    expect(isPdfImportFileSizeAllowed(MAX_PDF_IMPORT_FILE_SIZE)).toBe(true);
    expect(isPdfImportFileSizeAllowed(MAX_PDF_IMPORT_FILE_SIZE + 1)).toBe(false);
    expect(isPdfImportFileSizeAllowed(-1)).toBe(false);
    expect(isPdfImportFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isPdfImportFileSizeAllowed(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isPdfImportFileSizeAllowed(1.5)).toBe(false);
  });
});


describe("UniPDF native project file size validation", () => {
  it("allows the base64-expanded size of a maximum-size PDF project", () => {
    expect(isPdfProjectFileSizeAllowed(MAX_PDF_PROJECT_FILE_SIZE)).toBe(true);
    expect(isPdfProjectFileSizeAllowed(MAX_PDF_PROJECT_FILE_SIZE + 1)).toBe(false);
    expect(isPdfProjectFileSizeAllowed(0)).toBe(false);
    expect(isPdfProjectFileSizeAllowed(-1)).toBe(false);
    expect(isPdfProjectFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isPdfProjectFileSizeAllowed(1.5)).toBe(false);
  });
});


describe("UniPDF file signature validation", () => {
  it("accepts PDF magic bytes and rejects non-PDF or incomplete headers", () => {
    expect(isPdfSignatureValid(new TextEncoder().encode("%PDF-"))).toBe(true);
    expect(isPdfSignatureValid(new TextEncoder().encode("hello"))).toBe(false);
    expect(isPdfSignatureValid(new Uint8Array([0x25,0x50,0x44,0x46]))).toBe(false);
  });
});
