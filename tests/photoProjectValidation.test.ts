import { describe, expect, it } from "vitest";
import { isValidPhotoImageSource } from "../src/photoProjectValidation";

describe("UniPhoto embedded image validation", () => {
  it("accepts bounded embedded raster images", () => {
    expect(isValidPhotoImageSource("data:image/png;base64,aGVsbG8=")).toBe(true);
    expect(isValidPhotoImageSource("data:image/jpeg;base64,aGVsbG8=")).toBe(true);
  });

  it("rejects remote URLs, unsupported formats and malformed base64", () => {
    expect(isValidPhotoImageSource("https://example.com/photo.png")).toBe(false);
    expect(isValidPhotoImageSource("data:text/html;base64,aGVsbG8=")).toBe(false);
    expect(isValidPhotoImageSource("data:image/png;base64,%%%")).toBe(false);
    expect(isValidPhotoImageSource("data:image/png;base64,aGVsbG8")).toBe(false);
  });

  it("accepts safe embedded SVG but rejects active SVG content", () => {
    const encode = (svg: string) => "data:image/svg+xml;base64," + btoa(svg);
    expect(isValidPhotoImageSource(encode('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'))).toBe(true);
    expect(isValidPhotoImageSource(encode('<svg><script>alert(1)</script></svg>'))).toBe(false);
    expect(isValidPhotoImageSource(encode('<svg><image href="https://evil.example/x"/></svg>'))).toBe(false);
    expect(isValidPhotoImageSource(encode('<svg onload="alert(1)"/>'))).toBe(false);
  });

  it("rejects image payloads exceeding the project source limit", () => {
    expect(isValidPhotoImageSource("data:image/png;base64," + "A".repeat(30 * 1024 * 1024))).toBe(false);
  });
  it("rejects non-canonical Base64 and active SVG style payloads", () => {
    const encode = (svg: string) => "data:image/svg+xml;base64," + btoa(svg);
    expect(isValidPhotoImageSource("data:image/png;base64,AB==")).toBe(false);
    expect(isValidPhotoImageSource("data:image/svg+xml;base64," + btoa(String.fromCharCode(0xff)))).toBe(false);
    expect(isValidPhotoImageSource(encode('<svg><rect style="fill:url(https://evil.example/a)"/></svg>'))).toBe(false);
    expect(isValidPhotoImageSource(encode('<svg><rect style="@import url(https://evil.example/a)"/></svg>'))).toBe(false);
  });

});
