import { describe, expect, it } from "vitest";
import {
  getSharedAssetDataUrlByteSize,
  getSharedAssetMimeType,
  hasUnsafeSvgReference,
  getSharedAssetTotalSize,
  isValidSharedAssetRecord,
  MAX_SHARED_ASSET_ITEM_BYTES,
  MAX_SHARED_ASSET_TOTAL_BYTES
} from "../src/sharedAssetValidation";

const encodeUtf8Base64 = (value: string) => {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
};

const validAsset = (overrides: Record<string, unknown> = {}) => {
  const size = typeof overrides.size === "number" && Number.isSafeInteger(overrides.size) && overrides.size > 0
    ? overrides.size : 1024;
  return {
    id: "asset-1",
    name: "image.png",
    type: "Изображение",
    mime: "image/png",
    data: "data:image/png;base64," + btoa("x".repeat(size)),
    size,
    addedAt: "2026-12-15T00:00:00.000Z",
    ...overrides
  };
};

describe("shared asset validation", () => {
  it("accepts a well-formed asset within the per-file limit", () => {
    expect(isValidSharedAssetRecord(validAsset())).toBe(true);
  });

  it("rejects invalid or oversized stored sizes and malformed payloads", () => {
    expect(isValidSharedAssetRecord(validAsset({ size: -1 }))).toBe(false);
    expect(isValidSharedAssetRecord(validAsset({ size: Number.NaN }))).toBe(false);
    expect(isValidSharedAssetRecord(validAsset({ size: MAX_SHARED_ASSET_ITEM_BYTES + 1 }))).toBe(false);
    expect(isValidSharedAssetRecord(validAsset({ data: "" }))).toBe(false);
    expect(isValidSharedAssetRecord({ ...validAsset(), size: "1024" })).toBe(false);
  });

  it("accepts MIME parameters produced by FileReader data URLs", () => {
    const html = validAsset({
      name: "document.html",
      type: "Текст",
      mime: "text/html;charset=utf-8",
      data: "data:text/html;charset=utf-8;base64," + encodeUtf8Base64("<p>Текст</p>"),
      size: new TextEncoder().encode("<p>Текст</p>").length
    });
    expect(isValidSharedAssetRecord(html)).toBe(true);

    const svg = validAsset({
      name: "art.svg",
      type: "Изображение",
      mime: "image/svg+xml;charset=utf-8",
      data: "data:image/svg+xml;charset=utf-8;base64," + encodeUtf8Base64("<svg/>"),
      size: new TextEncoder().encode("<svg/>").length
    });
    expect(isValidSharedAssetRecord(svg)).toBe(true);
  });

  it("rejects data URL MIME metadata that does not match the stored MIME", () => {
    expect(isValidSharedAssetRecord(validAsset({
      mime: "text/html;charset=utf-8",
      data: "data:text/html;base64," + btoa("x"),
      size: 1
    }))).toBe(false);
  });

  it("rejects external SVG URLs and script schemes but keeps local fragment references", () => {
    expect(hasUnsafeSvgReference("url(https://example.com/image.svg)")).toBe(true);
    expect(hasUnsafeSvgReference('url("https://example.com/image.svg")')).toBe(true);
    expect(hasUnsafeSvgReference("url(#local-gradient)")).toBe(false);
    expect(hasUnsafeSvgReference("javascript:alert(1)")).toBe(true);
  });

  it("measures the decoded bytes stored in a transformed SVG data URL", () => {
    const sanitizedSvg = '<svg><rect width="10" height="10"/></svg>';
    const data = "data:image/svg+xml;base64," + encodeUtf8Base64(sanitizedSvg);
    expect(getSharedAssetDataUrlByteSize(data)).toBe(new TextEncoder().encode(sanitizedSvg).length);
    expect(getSharedAssetDataUrlByteSize("data:text/plain,not-base64")).toBeNull();
    expect(getSharedAssetDataUrlByteSize("data:text/plain;base64,%%%")).toBeNull();
  });

  it("normalizes sanitized SVG MIME metadata while preserving other MIME parameters", () => {
    expect(getSharedAssetMimeType("drawing.svg", "image/svg+xml;charset=utf-8")).toBe("image/svg+xml");
    expect(getSharedAssetMimeType("page.html", "text/html;charset=utf-8")).toBe("text/html;charset=utf-8");
    expect(getSharedAssetMimeType("unknown.bin", "")).toBe("application/octet-stream");
  });

  it("counts only valid records toward the shared library quota", () => {
    const records = [
      validAsset({ id: "one", size: 1024 }),
      validAsset({ id: "two", size: 2048 }),
      validAsset({ id: "tampered", size: -MAX_SHARED_ASSET_TOTAL_BYTES })
    ];
    expect(getSharedAssetTotalSize(records)).toBe(3072);
    expect(getSharedAssetTotalSize(null)).toBe(0);
  });
});
