import { describe, expect, it } from "vitest";
import { isValidVectorProject } from "../src/vectorProjectValidation";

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
