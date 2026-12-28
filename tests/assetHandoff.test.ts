import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeAssetForEditor, getRecoveredAssetsForEditor, queueAssetForEditor, removeRecoveredAssetForEditor, restorePendingAssetForEditor } from "../src/assetHandoff";
import { loadLocalProject, saveLocalProject } from "../src/projectStorage";
import { createInterchangePackage, packageAsNativeFile } from "../src/interchange";

const pendingKey = (target: string) => "unioffice:pending-editor-asset:v2:" + target;
const LEGACY_PENDING_KEY = "unioffice:pending-editor-asset:v1";
const RECOVERY_KEY = (target: string) => "unioffice:pending-editor-asset:recovery:v1:" + target;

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
  it("rejects unsafe filename and MIME metadata before persisting a handoff", async () => {
    await expect(queueAssetForEditor("writer", {
      target: "writer", name: "x".repeat(256), mime: "text/plain", data: "data:text/plain,ok"
    })).rejects.toThrow("проверьте файл и его размер");
    await expect(queueAssetForEditor("writer", {
      target: "writer", name: "safe.txt", mime: "x".repeat(201), data: "data:text/plain,ok"
    })).rejects.toThrow("проверьте файл и его размер");
    await expect(loadLocalProject(pendingKey("writer"))).resolves.toBeNull();
  });

  it("does not consume a payload intended for another editor", async () => {
    await queueAssetForEditor("photo", {
      target: "photo",
      name: "portrait.png",
      mime: "image/png",
      data: "data:image/png;base64,aGVsbG8="
    });

    await expect(consumeAssetForEditor("vector")).resolves.toBeNull();
    await expect(loadLocalProject(pendingKey("photo"))).resolves.toMatchObject({ target: "photo" });
    await expect(consumeAssetForEditor("photo")).resolves.toMatchObject({ name: "portrait.png" });
    await expect(loadLocalProject(pendingKey("photo"))).resolves.toBeNull();
  });

  it("keeps handoffs for different editors separate when queued before either opens", async () => {
    await queueAssetForEditor("photo", {
      target: "photo", name: "portrait.png", mime: "image/png",
      data: "data:image/png;base64,aGVsbG8="
    });
    await queueAssetForEditor("vector", {
      target: "vector", name: "logo.svg", mime: "image/svg+xml",
      data: "data:image/svg+xml;base64,PHN2Zy8+"
    });

    const [photo, vector] = await Promise.all([
      consumeAssetForEditor("photo"),
      consumeAssetForEditor("vector")
    ]);
    expect(photo?.name).toBe("portrait.png");
    expect(vector?.name).toBe("logo.svg");
    expect(await loadLocalProject(pendingKey("photo"))).toBeNull();
    expect(await loadLocalProject(pendingKey("vector"))).toBeNull();
  });

  it("can consume an item queued with the previous single-slot format", async () => {
    await saveLocalProject(LEGACY_PENDING_KEY, {
      target: "writer", name: "legacy.txt", mime: "text/plain",
      data: "data:text/plain,old"
    });
    const file = await consumeAssetForEditor("writer");
    expect(file?.name).toBe("legacy.txt");
    expect(await file?.text()).toBe("old");
    expect(await loadLocalProject(LEGACY_PENDING_KEY)).toBeNull();
  });

  it("allows only one of two simultaneous consumers to take a queued file", async () => {
    await queueAssetForEditor("photo", {
      target: "photo",
      name: "single.png",
      mime: "image/png",
      data: "data:image/png;base64,aGVsbG8="
    });

    const [first, second] = await Promise.all([
      consumeAssetForEditor("photo"),
      consumeAssetForEditor("photo")
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(await loadLocalProject(pendingKey("photo"))).toBeNull();
  });

  it("restores malformed payloads so they remain available for recovery", async () => {
    await queueAssetForEditor("pdf", {
      target: "pdf",
      name: "broken.pdf",
      mime: "application/pdf",
      data: "data:not-a-data-url"
    });

    await expect(consumeAssetForEditor("pdf")).resolves.toBeNull();
    await expect(loadLocalProject(pendingKey("pdf"))).resolves.toMatchObject({
      target: "pdf",
      name: "broken.pdf"
    });
  });

  it("preserves an unconsumed file when another file is queued for the same editor", async () => {
    await queueAssetForEditor("pdf", { target: "pdf", name: "first.pdf", mime: "application/pdf", data: "data:application/pdf;base64,Zmlyc3Q=" });
    await queueAssetForEditor("pdf", { target: "pdf", name: "second.pdf", mime: "application/pdf", data: "data:application/pdf;base64,c2Vjb25k" });
    await expect(loadLocalProject(pendingKey("pdf"))).resolves.toMatchObject({ name: "second.pdf" });
    await expect(getRecoveredAssetsForEditor("pdf")).resolves.toMatchObject([{ name: "first.pdf" }]);
    const received = await consumeAssetForEditor("pdf");
    expect(received?.name).toBe("second.pdf");
  });
  it("preserves every concurrently queued file as pending or recovery", async () => {
    const assets = ["one.pdf", "two.pdf", "three.pdf"].map(name => ({
      target: "pdf" as const,
      name,
      mime: "application/pdf",
      data: "data:application/pdf;base64," + btoa(name)
    }));

    await Promise.all(assets.map(asset => queueAssetForEditor("pdf", asset)));

    const pending = await loadLocalProject<{ name: string }>(pendingKey("pdf"));
    const recovered = await getRecoveredAssetsForEditor("pdf");
    const preservedNames = [pending?.name, ...recovered.map(item => item.name)].filter(Boolean).sort();
    expect(preservedNames).toEqual(["one.pdf", "three.pdf", "two.pdf"]);
    expect(new Set(preservedNames).size).toBe(assets.length);
  });

  it("does not overwrite a newer queued file when restoring a failed handoff", async () => {
    const newer = {
      target: "pdf" as const, name: "newer.pdf", mime: "application/pdf",
      data: "data:application/pdf;base64,bmV3ZXI="
    };
    const failed = {
      target: "pdf" as const, name: "failed.pdf", mime: "application/pdf",
      data: "data:application/pdf;base64,ZmFpbGVk"
    };
    await queueAssetForEditor("pdf", newer);
    await restorePendingAssetForEditor("pdf", failed);

    await expect(loadLocalProject(pendingKey("pdf"))).resolves.toMatchObject({ name: "newer.pdf" });
    await expect(loadLocalProject<unknown[]>(RECOVERY_KEY("pdf"))).resolves.toMatchObject([
      { name: "failed.pdf" }
    ]);
  });

  it("allows users to inspect and remove a preserved recovery item", async () => {
    const failed = { target: "pdf" as const, name: "failed.pdf", mime: "application/pdf", data: "data:application/pdf;base64,ZmFpbGVk" };
    await queueAssetForEditor("pdf", { target: "pdf", name: "newer.pdf", mime: "application/pdf", data: "data:application/pdf;base64,bmV3ZXI=" });
    await restorePendingAssetForEditor("pdf", failed);
    await expect(getRecoveredAssetsForEditor("pdf")).resolves.toMatchObject([{ name: "failed.pdf" }]);
    const recovered = await getRecoveredAssetsForEditor("pdf");
    await removeRecoveredAssetForEditor("pdf", recovered[0].recoveryId);
    await expect(getRecoveredAssetsForEditor("pdf")).resolves.toEqual([]);
  });
  it("keeps recovery entries from the previous format visible and removable", async () => {
    await saveLocalProject(RECOVERY_KEY("pdf"), [{ target: "pdf", name: "legacy-failed.pdf", mime: "application/pdf", data: "data:application/pdf;base64,b2xk" }]);
    const recovered = await getRecoveredAssetsForEditor("pdf");
    expect(recovered).toHaveLength(1);
    expect(recovered[0].name).toBe("legacy-failed.pdf");
    expect(recovered[0].recoveryId).toBeTruthy();
    await removeRecoveredAssetForEditor("pdf", recovered[0].recoveryId);
    await expect(getRecoveredAssetsForEditor("pdf")).resolves.toEqual([]);
  });
  it("removes the intended recovery records when removals happen concurrently", async () => {
    await queueAssetForEditor("pdf", { target: "pdf", name: "current.pdf", mime: "application/pdf", data: "data:application/pdf;base64,Y3VycmVudA==" });
    await restorePendingAssetForEditor("pdf", { target: "pdf", name: "first.pdf", mime: "application/pdf", data: "data:application/pdf;base64,Zmlyc3Q=" });
    await restorePendingAssetForEditor("pdf", { target: "pdf", name: "second.pdf", mime: "application/pdf", data: "data:application/pdf;base64,c2Vjb25k" });
    const recovered = await getRecoveredAssetsForEditor("pdf");
    expect(recovered).toHaveLength(2);
    await Promise.all(recovered.map(item => removeRecoveredAssetForEditor("pdf", item.recoveryId)));
    await expect(getRecoveredAssetsForEditor("pdf")).resolves.toEqual([]);
  });
  it("restores a failed handoff to the pending slot when it is still empty", async () => {
    const failed = {
      target: "pdf" as const, name: "failed.pdf", mime: "application/pdf",
      data: "data:application/pdf;base64,ZmFpbGVk"
    };
    await restorePendingAssetForEditor("pdf", failed);
    await expect(loadLocalProject(pendingKey("pdf"))).resolves.toMatchObject({ name: "failed.pdf" });
    await expect(loadLocalProject(RECOVERY_KEY("pdf"))).resolves.toEqual([]);
  });

  it("moves native projects through the handoff queue for every editor", async () => {
    const fixtures = [
      { target: "writer" as const, module: "writer" as const, title: "Документ", project: { format: "uniwriter-project-v1", content: "<p>Текст</p>" } },
      { target: "pdf" as const, module: "pdf" as const, title: "PDF", project: { format: "unipdf-project-v1", fileName: "document.pdf", page: 1, notes: [], pdfBase64: "JVBERi0=" } },
      { target: "photo" as const, module: "photo" as const, title: "Фото", project: { format: "uniphoto-project-v1", layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 64, opacity: 1, visible: true }], strokes: [] } },
      { target: "vector" as const, module: "vector" as const, title: "Вектор", project: { format: "univector-project-v1", shapes: [] } },
      { target: "layout" as const, module: "layout" as const, title: "Макет", project: { format: "unilayout-project-v1", pageCount: 1, blocks: [] } }
    ];

    for (const fixture of fixtures) {
      const nativeFile = packageAsNativeFile(createInterchangePackage(fixture.module, fixture.title, fixture.project));
      const bytes = new Uint8Array(await nativeFile.arrayBuffer());
      const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
      await queueAssetForEditor(fixture.target, {
        target: fixture.target,
        name: nativeFile.name,
        mime: nativeFile.type,
        data: "data:application/json;base64," + btoa(binary)
      });

      const received = await consumeAssetForEditor(fixture.target);
      expect(received?.name).toBe(nativeFile.name);
      expect(JSON.parse(await received!.text())).toEqual(fixture.project);
      await expect(loadLocalProject(pendingKey(fixture.target))).resolves.toBeNull();
    }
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


  it("rejects corrupted handoff metadata before constructing a File", async () => {
    await saveLocalProject(pendingKey("writer"), {
      target: "writer", name: "x".repeat(256), mime: "text/plain", data: "data:text/plain,ok"
    });
    await expect(consumeAssetForEditor("writer")).resolves.toBeNull();
    await expect(loadLocalProject(pendingKey("writer"))).resolves.toMatchObject({
      name: "x".repeat(256)
    });
  });

  it("rejects invalid stored MIME metadata and preserves the original handoff", async () => {
    await saveLocalProject(pendingKey("writer"), {
      target: "writer", name: "document.txt", mime: 42, data: "data:text/plain,ok"
    });
    await expect(consumeAssetForEditor("writer")).resolves.toBeNull();
    await expect(loadLocalProject(pendingKey("writer"))).resolves.toMatchObject({
      name: "document.txt", mime: 42
    });
  });

});
