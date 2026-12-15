import { describe, expect, it } from "vitest";
import { getUniqueSharedAssetName } from "../src/sharedAssetNames";

describe("shared library filenames", () => {
  it("keeps the original name and adds a suffix before the extension", () => {
    expect(getUniqueSharedAssetName("poster.unioffice.json", ["poster.unioffice.json"]))
      .toBe("poster (2).unioffice.json");
  });

  it("matches existing names without case sensitivity and skips used suffixes", () => {
    expect(getUniqueSharedAssetName("Photo.PNG", ["photo.png", "Photo (2).PNG"]))
      .toBe("Photo (3).PNG");
  });

  it("supports names without extensions", () => {
    expect(getUniqueSharedAssetName("Draft", ["Draft", "Draft (2)"]))
      .toBe("Draft (3)");
  });

  it("keeps long imported names within the library record limit", () => {
    const longName = "a".repeat(220) + ".unioffice.json";
    const first = getUniqueSharedAssetName(longName, []);
    expect(first.length).toBeLessThanOrEqual(180);
    const second = getUniqueSharedAssetName(longName, [first]);
    expect(second.length).toBeLessThanOrEqual(180);
    expect(second).not.toBe(first);
    expect(second.endsWith(".unioffice.json")).toBe(true);
  });

  it("does not alter a unique filename", () => {
    expect(getUniqueSharedAssetName("final.pdf", ["draft.pdf"])).toBe("final.pdf");
  });
});
