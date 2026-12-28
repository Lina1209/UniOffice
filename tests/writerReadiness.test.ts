import { describe, expect, it, vi } from "vitest";
import { requireWriterReady } from "../src/writerReadiness";

describe("UniWriter restoration readiness", () => {
  it("allows actions after the initial restore completes", () => {
    const onBlocked = vi.fn();
    expect(requireWriterReady(true, onBlocked)).toBe(true);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it("blocks actions and notifies while the initial restore is pending", () => {
    const onBlocked = vi.fn();
    expect(requireWriterReady(false, onBlocked)).toBe(false);
    expect(onBlocked).toHaveBeenCalledOnce();
  });
});
