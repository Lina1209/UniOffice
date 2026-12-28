import { describe, expect, it } from "vitest";
import { clampLayoutPosition, getLayoutPageDimensions } from "../src/layoutGeometry";

describe("UniLayout page geometry", () => {
  it("returns portrait and landscape dimensions for all supported formats", () => {
    expect(getLayoutPageDimensions("A4", "portrait")).toEqual({ width: 595, height: 842 });
    expect(getLayoutPageDimensions("A4", "landscape")).toEqual({ width: 842, height: 595 });
    expect(getLayoutPageDimensions("A5", "portrait")).toEqual({ width: 420, height: 595 });
    expect(getLayoutPageDimensions("A5", "landscape")).toEqual({ width: 595, height: 420 });
    expect(getLayoutPageDimensions("Letter", "landscape")).toEqual({ width: 792, height: 612 });
  });

  it("keeps duplicated blocks inside the selected page instead of using A4 bounds", () => {
    expect(clampLayoutPosition(360, 520, 100, 60, 420, 595, 14)).toEqual({ x: 320, y: 535 });
    expect(clampLayoutPosition(700, 500, 200, 100, 595, 420, 8)).toEqual({ x: 395, y: 320 });
  });

  it("handles blocks larger than the selected page without producing negative positions", () => {
    expect(clampLayoutPosition(20, 30, 500, 700, 420, 595, 14)).toEqual({ x: 0, y: 0 });
  });
});
