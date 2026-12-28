import { describe, expect, it } from "vitest";
import { isLayoutImageImportFileSizeAllowed, MAX_LAYOUT_IMAGE_IMPORT_FILE_SIZE, isValidLayoutProject } from "../src/layoutProjectValidation";

const baseBlock = {
  id: 1, type: "text", text: "Заголовок", x: 10, y: 20,
  width: 300, height: 80, page: 1, fontSize: 24,
  color: "#202b42", align: "left"
};

describe("UniLayout native project validation", () => {
  it("accepts a valid text layout project", () => {
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [baseBlock]
    })).toBe(true);
  });

  it("rejects malformed geometry, oversized text and excessive page counts", () => {
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [{ ...baseBlock, width: -1 }]
    })).toBe(false);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [{ ...baseBlock, text: "x".repeat(100001) }]
    })).toBe(false);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [{ ...baseBlock, page: 501 }]
    })).toBe(false);
  });

  it("rejects blocks outside the declared page count and invalid page counts", () => {
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", pageCount: 1, blocks: [{ ...baseBlock, page: 2 }]
    })).toBe(false);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", pageCount: 0, blocks: [baseBlock]
    })).toBe(false);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", pageCount: 501, blocks: [baseBlock]
    })).toBe(false);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", pageCount: 2, blocks: [{ ...baseBlock, page: 2 }]
    })).toBe(true);
  });

  it("accepts embedded raster images and rejects remote or active image sources", () => {
    const image = { ...baseBlock, type: "image", src: "data:image/png;base64,aGVsbG8=" };
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [image]
    })).toBe(true);
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [{ ...image, src: "https://example.com/a.png" }]
    })).toBe(false);
    const unsafeSvg = "data:image/svg+xml;base64," + btoa('<svg><script>alert(1)</script></svg>');
    expect(isValidLayoutProject({
      format: "unilayout-project-v1", blocks: [{ ...image, src: unsafeSvg }]
    })).toBe(false);
  });
});

describe("UniLayout identifier and typography validation", () => {
  it("rejects duplicate block ids and malformed optional typography", () => {
    expect(isValidLayoutProject({ format: "unilayout-project-v1", blocks: [baseBlock, { ...baseBlock }] })).toBe(false);
    expect(isValidLayoutProject({ format: "unilayout-project-v1", blocks: [{ ...baseBlock, fontWeight: "heavy" }] })).toBe(false);
    expect(isValidLayoutProject({ format: "unilayout-project-v1", blocks: [{ ...baseBlock, page: 1.5 }] })).toBe(false);
  });
});


describe("UniLayout image import size limits", () => {
  it("accepts images up to 20 MiB and rejects invalid or oversized files", () => {
    expect(isLayoutImageImportFileSizeAllowed(1)).toBe(true);
    expect(isLayoutImageImportFileSizeAllowed(MAX_LAYOUT_IMAGE_IMPORT_FILE_SIZE)).toBe(true);
    expect(isLayoutImageImportFileSizeAllowed(MAX_LAYOUT_IMAGE_IMPORT_FILE_SIZE + 1)).toBe(false);
    expect(isLayoutImageImportFileSizeAllowed(0)).toBe(false);
    expect(isLayoutImageImportFileSizeAllowed(-1)).toBe(false);
    expect(isLayoutImageImportFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isLayoutImageImportFileSizeAllowed(1.5)).toBe(false);
  });
});
