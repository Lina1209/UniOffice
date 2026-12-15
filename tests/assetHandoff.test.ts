import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeAssetForEditor, queueAssetForEditor } from "../src/assetHandoff";

const values = new Map<string, string>();

afterEach(() => {
  values.clear();
  vi.unstubAllGlobals();
});

describe("assetHandoff", () => {
  it("does not consume a payload intended for another editor", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    queueAssetForEditor("photo", {
      target: "photo",
      name: "portrait.png",
      mime: "image/png",
      data: "data:image/png;base64,aGVsbG8="
    });

    expect(consumeAssetForEditor("vector")).toBeNull();
    expect(values.size).toBe(1);
    expect(consumeAssetForEditor("photo")?.name).toBe("portrait.png");
    expect(values.size).toBe(0);
  });

  it("keeps malformed payloads available for recovery", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    });
    values.set("unioffice:pending-editor-asset:v1", JSON.stringify({
      target: "pdf",
      name: "broken.pdf",
      mime: "application/pdf",
      data: "not-a-data-url"
    }));

    expect(consumeAssetForEditor("pdf")).toBeNull();
    expect(values.size).toBe(1);
  });
});
