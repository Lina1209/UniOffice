import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLocalProject } from "../src/projectStorage";
import { saveBlobToSharedLibrary } from "../src/sharedAssetStorage";
import { isValidSharedAssetRecord } from "../src/sharedAssetValidation";

const KEY = "unioffice:shared-assets:v1";

class TestFileReader {
  result: string | ArrayBuffer | null = null;
  onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onabort: ((event: ProgressEvent<FileReader>) => void) | null = null;

  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then(buffer => {
      const bytes = new Uint8Array(buffer);
      let binary = "";
      bytes.forEach(byte => { binary += String.fromCharCode(byte); });
      this.result = `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
      this.onload?.({} as ProgressEvent<FileReader>);
    }).catch(() => this.onerror?.({} as ProgressEvent<FileReader>));
  }
}

function clearDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("unioffice-projects");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion was blocked."));
  });
}

beforeEach(async () => {
  await clearDatabase();
  vi.stubGlobal("FileReader", TestFileReader);
});

afterEach(() => vi.unstubAllGlobals());

describe("sharedAssetStorage", () => {
  it("rejects when reading a prepared file is aborted", async () => {
    class AbortedFileReader {
      onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
      onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;
      onabort: ((event: ProgressEvent<FileReader>) => void) | null = null;
      readAsDataURL() { queueMicrotask(() => this.onabort?.({} as ProgressEvent<FileReader>)); }
    }
    vi.stubGlobal("FileReader", AbortedFileReader);
    await expect(saveBlobToSharedLibrary(new Blob(["data"]), "aborted.txt"))
      .rejects.toThrow("Чтение подготовленного файла отменено");
    await expect(loadLocalProject(KEY)).resolves.toBeNull();
  });


  it("rejects library records whose data URL or declared byte size is inconsistent", () => {
    const valid = {
      id: "asset-1", name: "note.txt", type: "Текст", mime: "text/plain",
      data: "data:text/plain;base64,aGVsbG8=", size: 5,
      addedAt: "2026-12-28T12:00:00.000Z"
    };
    expect(isValidSharedAssetRecord(valid)).toBe(true);
    expect(isValidSharedAssetRecord({ ...valid, size: 6 })).toBe(false);
    expect(isValidSharedAssetRecord({ ...valid, data: "data:text/plain;base64,@@@" })).toBe(false);
    expect(isValidSharedAssetRecord({ ...valid, mime: "image/png" })).toBe(false);
  });

  it("does not silently discard a corrupted library record during a new save", async () => {
    const corrupted = [{
      id: "broken", name: "broken.txt", type: "Текст", mime: "text/plain",
      data: "data:text/plain;base64,aGVsbG8=", size: 99,
      addedAt: "2026-12-28T12:00:00.000Z"
    }];
    const { saveLocalProject } = await import("../src/projectStorage");
    await saveLocalProject(KEY, corrupted);
    await expect(saveBlobToSharedLibrary(new Blob(["new"]), "new.txt"))
      .rejects.toThrow("повреждённая запись");
    await expect(loadLocalProject(KEY)).resolves.toEqual(corrupted);
  });

  it("returns the actual collision-safe name and stores each version", async () => {
    const firstName = await saveBlobToSharedLibrary(
      new Blob(["first"], { type: "text/plain" }),
      "notes.txt"
    );
    const secondName = await saveBlobToSharedLibrary(
      new Blob(["second"], { type: "text/plain" }),
      "notes.txt"
    );

    expect(firstName).toBe("notes.txt");
    expect(secondName).toBe("notes (2).txt");
    const saved = await loadLocalProject<Array<{ name: string; size: number }>>(KEY);
    expect(saved?.map(asset => asset.name)).toEqual(["notes.txt", "notes (2).txt"]);
    expect(saved?.map(asset => asset.size)).toEqual([5, 6]);
  });

  it("returns a unique name for concurrent saves with the same requested filename", async () => {
    const results = await Promise.all([
      saveBlobToSharedLibrary(new Blob(["one"], { type: "text/plain" }), "draft.txt"),
      saveBlobToSharedLibrary(new Blob(["two"], { type: "text/plain" }), "draft.txt")
    ]);

    expect(new Set(results).size).toBe(2);
    expect(results.sort()).toEqual(["draft (2).txt", "draft.txt"]);
  });
});
