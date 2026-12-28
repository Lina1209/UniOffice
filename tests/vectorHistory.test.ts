import { describe, expect, it } from "vitest";
import { createVectorHistoryBaseline } from "../src/vectorHistory";

describe("UniVector document history baseline", () => {
  it("starts a newly loaded document with one undo snapshot", () => {
    const shapes = [{ id: 1, points: [{ x: 10, y: 20 }] }];
    const baseline = createVectorHistoryBaseline(shapes, shape => ({
      ...shape,
      points: shape.points.map(point => ({ ...point }))
    }));

    expect(baseline).toHaveLength(1);
    expect(baseline[0]).toEqual(shapes);
    expect(baseline[0]).not.toBe(shapes);
    expect(baseline[0][0]).not.toBe(shapes[0]);
    expect(baseline[0][0].points[0]).not.toBe(shapes[0].points[0]);
  });

  it("supports an empty document without stale snapshots", () => {
    expect(createVectorHistoryBaseline([], item => item)).toEqual([[]]);
  });
});
