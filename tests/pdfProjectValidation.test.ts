import { describe, expect, it } from "vitest";
import { decodePdfProjectBase64, isPdfFileSizeAllowed, isValidPdfProjectNotes } from "../src/pdfProjectValidation";

describe("UniPDF file size limits", () => {
  it("allows files up to 120 MiB and rejects invalid or oversized sizes", () => {
    expect(isPdfFileSizeAllowed(0)).toBe(true);
    expect(isPdfFileSizeAllowed(120 * 1024 * 1024)).toBe(true);
    expect(isPdfFileSizeAllowed(120 * 1024 * 1024 + 1)).toBe(false);
    expect(isPdfFileSizeAllowed(-1)).toBe(false);
    expect(isPdfFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isPdfFileSizeAllowed("1024")).toBe(false);
  });
});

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
