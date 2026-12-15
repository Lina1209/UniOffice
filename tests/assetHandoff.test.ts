import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeAssetForEditor, queueAssetForEditor } from "../src/assetHandoff";
import { loadLocalProject } from "../src/projectStorage";

const PENDING_KEY = "unioffice:pending-editor-asset:v1";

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

  it("rejects oversized queued payloads before writing them", async () => {
    await expect(queueAssetForEditor("writer", {
      target: "writer",
      name: "too-large.txt",
      mime: "text/plain",
      data: "data:text/plain;base64," + "A".repeat(140 * 1024 * 1024 + 1)
    })).rejects.toThrow("проверьте файл и его размер");
    await expect(loadLocalProject(PENDING_KEY)).resolves.toBeNull();
  });
});
