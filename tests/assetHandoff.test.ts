import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeAssetForEditor, queueAssetForEditor } from "../src/assetHandoff";
import { loadLocalProject } from "../src/projectStorage";

const PENDING_KEY = "unioffice:pending-editor-asset:v1";

class TestFile extends Blob {
  readonly name: string;
  readonly lastModified = Date.now();
  constructor(parts: BlobPart[], name: string, options?: BlobPropertyBag) {
    super(parts, options);
    this.name = name;
  }
}

function clearDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("unioffice-projects");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion was blocked by an open connection."));
  });
}

beforeEach(async () => {
  await clearDatabase();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal("File", TestFile);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("assetHandoff", () => {
  it("does not consume a payload intended for another editor", async () => {
    await queueAssetForEditor("photo", {
      target: "photo",
      name: "portrait.png",
      mime: "image/png",
      data: "data:image/png;base64,aGVsbG8="
    });

    await expect(consumeAssetForEditor("vector")).resolves.toBeNull();
    await expect(loadLocalProject(PENDING_KEY)).resolves.toMatchObject({ target: "photo" });
    await expect(consumeAssetForEditor("photo")).resolves.toMatchObject({ name: "portrait.png" });
    await expect(loadLocalProject(PENDING_KEY)).resolves.toBeNull();
  });

  it("restores malformed payloads so they remain available for recovery", async () => {
    await queueAssetForEditor("pdf", {
      target: "pdf",
      name: "broken.pdf",
      mime: "application/pdf",
      data: "data:not-a-data-url"
    });

    await expect(consumeAssetForEditor("pdf")).resolves.toBeNull();
    await expect(loadLocalProject(PENDING_KEY)).resolves.toMatchObject({
      target: "pdf",
      name: "broken.pdf"
    });
  });

  it("supports data URLs with MIME parameters such as charset", async () => {
    await queueAssetForEditor("writer", {
      target: "writer",
      name: "hello.txt",
      mime: "text/plain",
      data: "data:text/plain;charset=utf-8;base64,aGVsbG8="
    });

    const file = await consumeAssetForEditor("writer");
    expect(file?.type).toBe("text/plain");
    expect(await file?.text()).toBe("hello");
  });

  it("decodes percent-encoded text data URLs", async () => {
    await queueAssetForEditor("writer", {
      target: "writer",
      name: "Привет.txt",
      mime: "text/plain",
      data: "data:text/plain;charset=utf-8,%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82"
    });

    const file = await consumeAssetForEditor("writer");
    expect(await file?.text()).toBe("Привет");
  });

  it("transfers files larger than typical session storage quotas", async () => {
    const contents = "x".repeat(4 * 1024 * 1024);
    await queueAssetForEditor("writer", {
      target: "writer",
      name: "large.txt",
      mime: "text/plain",
      data: "data:text/plain;base64," + btoa(contents)
    });

    const file = await consumeAssetForEditor("writer");
    expect(file?.size).toBe(4 * 1024 * 1024);
    expect(await file?.text()).toBe(contents);
  });


});
