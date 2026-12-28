import { describe, expect, it } from "vitest";
import { isValidVectorProject, isVectorSvgImportShapeCountAllowed, isVectorSvgPathDataAllowed, isVectorSvgPathTokenCountAllowed, MAX_VECTOR_SVG_IMPORT_SHAPES, MAX_VECTOR_SVG_PATH_DATA_CHARS, MAX_VECTOR_SVG_PATH_TOKENS } from "../src/vectorProjectValidation";

const baseShape = {
  id: 1, kind: "rect", x: 10, y: 20, w: 120, h: 80, color: "#5266dc"
};

describe("UniVector native project validation", () => {
  it("accepts a valid vector project and optional bezier handles", () => {
    expect(isValidVectorProject({
      format: "univector-project-v1",
      shapes: [{ ...baseShape, kind: "curve", points: [
        { x: 10, y: 20, smooth: true, handleIn: { x: 5, y: 18 }, handleOut: { x: 15, y: 22 } },
        { x: 50, y: 60 }
      ] }]
    })).toBe(true);
  });

  it("rejects malformed geometry, point handles and oversized content", () => {
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: [{ ...baseShape, w: Infinity }]
    })).toBe(false);
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: [{ ...baseShape, points: [{ x: 1, y: 2, handleOut: { x: NaN, y: 3 } }] }]
    })).toBe(false);
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: [{ ...baseShape, text: "x".repeat(100001) }]
    })).toBe(false);
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: Array(10001).fill(baseShape)
    })).toBe(false);
  });

  it("rejects remote or active image sources", () => {
    expect(isValidVectorProject({
      format: "univector-project-v1",
      shapes: [{ ...baseShape, kind: "image", src: "https://example.com/image.png" }]
    })).toBe(false);
    const unsafeSvg = "data:image/svg+xml;base64," + btoa('<svg><script>alert(1)</script></svg>');
    expect(isValidVectorProject({
      format: "univector-project-v1",
      shapes: [{ ...baseShape, kind: "image", src: unsafeSvg }]
    })).toBe(false);
  });

  it("checks optional rendering values without requiring them", () => {
    expect(isValidVectorProject({
      format: "univector-project-v1",
      shapes: [{ ...baseShape, opacity: 0.5, strokeWidth: 2,
        gradientStops: [{ offset: 0, color: "#000", opacity: 1 }] }]
    })).toBe(true);
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: [{ ...baseShape, opacity: 2 }]
    })).toBe(false);
    expect(isValidVectorProject({
      format: "univector-project-v1", shapes: [{ ...baseShape,
        gradientStops: [{ offset: 120, color: "#fff" }] }]
    })).toBe(false);
  });
});

describe("UniVector identifier and rendering validation", () => {
  it("rejects duplicate ids and invalid optional rendering properties", () => {
    expect(isValidVectorProject({ format: "univector-project-v1", shapes: [baseShape, { ...baseShape }] })).toBe(false);
    expect(isValidVectorProject({ format: "univector-project-v1", shapes: [{ ...baseShape, gradientType: "conic" }] })).toBe(false);
    expect(isValidVectorProject({ format: "univector-project-v1", shapes: [{ ...baseShape, rotation: Infinity }] })).toBe(false);
    expect(isValidVectorProject({ format: "univector-project-v1", shapes: [{ ...baseShape, fontSize: -5 }] })).toBe(false);
  });
});


describe("UniVector SVG import complexity limits", () => {
  it("caps imported shapes and total document objects", () => {
    expect(isVectorSvgImportShapeCountAllowed(1, 0)).toBe(true);
    expect(isVectorSvgImportShapeCountAllowed(MAX_VECTOR_SVG_IMPORT_SHAPES, 5000)).toBe(true);
    expect(isVectorSvgImportShapeCountAllowed(MAX_VECTOR_SVG_IMPORT_SHAPES + 1, 0)).toBe(false);
    expect(isVectorSvgImportShapeCountAllowed(5001, 0)).toBe(false);
    expect(isVectorSvgImportShapeCountAllowed(1, 10000)).toBe(false);
    expect(isVectorSvgImportShapeCountAllowed(0, 0)).toBe(false);
    expect(isVectorSvgImportShapeCountAllowed(1.5, 0)).toBe(false);
  });

  it("caps SVG path and polygon input before expensive parsing", () => {
    expect(isVectorSvgPathDataAllowed(0)).toBe(true);
    expect(isVectorSvgPathDataAllowed(MAX_VECTOR_SVG_PATH_DATA_CHARS)).toBe(true);
    expect(isVectorSvgPathDataAllowed(MAX_VECTOR_SVG_PATH_DATA_CHARS + 1)).toBe(false);
    expect(isVectorSvgPathDataAllowed(-1)).toBe(false);
    expect(isVectorSvgPathTokenCountAllowed(MAX_VECTOR_SVG_PATH_TOKENS)).toBe(true);
    expect(isVectorSvgPathTokenCountAllowed(MAX_VECTOR_SVG_PATH_TOKENS + 1)).toBe(false);
    expect(isVectorSvgPathTokenCountAllowed(Number.NaN)).toBe(false);
  });
});
