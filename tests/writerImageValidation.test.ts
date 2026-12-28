import { describe, expect, it } from "vitest";
import { isWriterImageFileAllowed, MAX_WRITER_IMAGE_FILE_SIZE } from "../src/writerImageValidation";

describe("UniWriter image import validation", () => {
  it("accepts supported raster images within the limit", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
      expect(isWriterImageFileAllowed({ size: MAX_WRITER_IMAGE_FILE_SIZE, type })).toBe(true);
    }
  });

  it("rejects oversized, empty, invalid-size and unsupported images", () => {
    expect(isWriterImageFileAllowed({ size: MAX_WRITER_IMAGE_FILE_SIZE + 1, type: "image/png" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: 0, type: "image/png" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: -1, type: "image/png" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: 1.5, type: "image/png" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: Number.NaN, type: "image/png" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: 10, type: "image/svg+xml" })).toBe(false);
    expect(isWriterImageFileAllowed({ size: 10, type: "text/plain" })).toBe(false);
  });
});
