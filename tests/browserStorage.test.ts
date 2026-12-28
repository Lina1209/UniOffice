import { afterEach, describe, expect, it, vi } from "vitest";
import { safeGetStorageItem, safeSetStorageItem } from "../src/browserStorage";

describe("browserStorage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads and writes local storage when available", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value)
    });
    expect(safeSetStorageItem("margin", "24")).toBe(true);
    expect(safeGetStorageItem("margin")).toBe("24");
  });

  it("does not throw when browser storage access is denied", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new DOMException("Access denied", "SecurityError"); },
      setItem: () => { throw new DOMException("Access denied", "SecurityError"); }
    });
    expect(safeGetStorageItem("document")).toBeNull();
    expect(safeSetStorageItem("document", "content")).toBe(false);
  });

  it("handles unavailable localStorage", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(safeGetStorageItem("document")).toBeNull();
    expect(safeSetStorageItem("document", "content")).toBe(false);
  });
});
