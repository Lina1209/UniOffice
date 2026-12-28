import { describe, expect, it } from "vitest";
import { isPhotoImageFileSizeAllowed, MAX_PHOTO_IMPORT_FILE_SIZE, isValidPhotoImageSource, isValidPhotoProject } from "../src/photoProjectValidation";

describe("UniPhoto image import size limit", () => {
  it("accepts files up to 20 MiB and rejects larger or invalid sizes", () => {
    expect(isPhotoImageFileSizeAllowed(0)).toBe(true);
    expect(isPhotoImageFileSizeAllowed(MAX_PHOTO_IMPORT_FILE_SIZE)).toBe(true);
    expect(isPhotoImageFileSizeAllowed(MAX_PHOTO_IMPORT_FILE_SIZE + 1)).toBe(false);
    expect(isPhotoImageFileSizeAllowed(-1)).toBe(false);
    expect(isPhotoImageFileSizeAllowed(Number.NaN)).toBe(false);
    expect(isPhotoImageFileSizeAllowed(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isPhotoImageFileSizeAllowed(1.5)).toBe(false);
  });
});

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

describe("UniPhoto native project validation", () => {
  const validProject = () => ({
    format: "uniphoto-project-v1",
    layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,aGVsbG8=", x: 0, y: 0, width: 100, opacity: 1, visible: true }],
    strokes: [{ id: "stroke-1", layerId: "base", mode: "brush", points: [{ x: 1, y: 2 }], size: 4, color: "#000000" }]
  });

  it("accepts a valid native Photo project", () => {
    expect(isValidPhotoProject(validProject())).toBe(true);
  });

  it("rejects malformed layers, invalid image sources and oversized strokes", () => {
    const duplicateIds = validProject();
    duplicateIds.layers.push({ ...duplicateIds.layers[0] });
    expect(isValidPhotoProject(duplicateIds)).toBe(false);

    const invalidWidth = validProject();
    invalidWidth.layers[0].width = -1;
    expect(isValidPhotoProject(invalidWidth)).toBe(false);

    const remoteImage = validProject();
    remoteImage.layers[0].src = "https://example.com/image.png";
    expect(isValidPhotoProject(remoteImage)).toBe(false);

    const invalidStroke = validProject();
    invalidStroke.strokes[0].size = 9999;
    expect(isValidPhotoProject(invalidStroke)).toBe(false);
  });

  it("rejects project records with no image layer or dangling stroke layer references", () => {
    const noImage: any = validProject();
    noImage.layers[0].type = "text";
    noImage.layers[0].text = "Text";
    delete noImage.layers[0].src;
    expect(isValidPhotoProject(noImage)).toBe(false);

    const dangling: any = validProject();
    dangling.strokes[0].layerId = "missing";
    expect(isValidPhotoProject(dangling)).toBe(false);
  });
});

describe("UniPhoto extended payload validation", () => {
  const project = (): any => ({
    format: "uniphoto-project-v1",
    layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,aGVsbG8=", x: 0, y: 0, width: 100, opacity: 1, visible: true }],
    strokes: [{ id: "stroke-1", layerId: "base", mode: "brush", points: [{ x: 1, y: 2 }], size: 4, color: "#000000" }]
  });

  it("rejects duplicate stroke ids and malformed clipping data", () => {
    const duplicate = project();
    duplicate.strokes.push({ ...duplicate.strokes[0] });
    expect(isValidPhotoProject(duplicate)).toBe(false);

    const invalidClip = project();
    invalidClip.strokes[0].clip = { x: 0, y: 0, width: -1, height: 20 };
    expect(isValidPhotoProject(invalidClip)).toBe(false);
  });

  it("rejects unsafe layer masks and out-of-range adjustments", () => {
    const invalidMask = project();
    invalidMask.layers[0].maskRect = { x: 0, y: 0, width: -2, height: 10 };
    expect(isValidPhotoProject(invalidMask)).toBe(false);

    const invalidAdjustment = project();
    invalidAdjustment.adjustments = { brightness: 9999 };
    expect(isValidPhotoProject(invalidAdjustment)).toBe(false);
  });

  it("rejects malformed undo and redo history snapshots", () => {
    const invalidHistory = project();
    invalidHistory.history = { undo: [{ layers: [], strokes: [] }], redo: [] };
    expect(isValidPhotoProject(invalidHistory)).toBe(false);
  });
});
