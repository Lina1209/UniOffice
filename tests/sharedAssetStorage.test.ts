import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLocalProject } from "../src/projectStorage";
import { saveBlobToSharedLibrary } from "../src/sharedAssetStorage";

const KEY = "unioffice:shared-assets:v1";

class TestFileReader {
  result: string | ArrayBuffer | null = null;
  onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;\n  onabort: ((event: ProgressEvent<FileReader>) => void) | null = null;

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
  it("rejects when reading a prepared file is aborted", async () => {\n    class AbortedFileReader {\n      onload: ((event: ProgressEvent<FileReader>) => void) | null = null;\n      onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;\n      onabort: ((event: ProgressEvent<FileReader>) => void) | null = null;\n      readAsDataURL() { queueMicrotask(() => this.onabort?.({} as ProgressEvent<FileReader>)); }\n    }\n    vi.stubGlobal("FileReader", AbortedFileReader);\n    await expect(saveBlobToSharedLibrary(new Blob(["data"]), "aborted.txt"))\n      .rejects.toThrow("Чтение подготовленного файла отменено");\n    await expect(loadLocalProject(KEY)).resolves.toBeNull();\n  });\n\n  it("returns the actual collision-safe name and stores each version", async () => {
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
