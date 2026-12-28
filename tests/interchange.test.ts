import { describe, expect, it } from "vitest";
import { createInterchangePackage, packageAsNativeFile, readInterchangePackage } from "../src/interchange";

function fileFromText(name: string, value: string): File {
  const blob = new Blob([value], { type: "application/json" });
  return {
    name,
    size: blob.size,
    text: () => blob.text()
  } as File;
}

describe("interchange packages", () => {
  it("creates and reads a valid native project package", async () => {
    const project = { format: "univector-project-v1", shapes: [] };
    const bundle = createInterchangePackage("vector", "Логотип", project);
    const restored = await readInterchangePackage(
      fileFromText("logo.unioffice.json", JSON.stringify(bundle))
    );

    expect(restored.sourceModule).toBe("vector");
    expect(restored.title).toBe("Логотип");
    expect(restored.project).toEqual(project);
  });

  it("round-trips an interchange package back to its native editor file", async () => {
    const project = { format: "unilayout-project-v1", title: "Брошюра", pageCount: 2, blocks: [] };
    const bundle = createInterchangePackage("layout", "Брошюра", project);
    const nativeFile = packageAsNativeFile(bundle);
    const nativeProject = JSON.parse(await nativeFile.text());

    expect(nativeFile.name).toBe("Брошюра.unilayout.json");
    expect(nativeProject).toEqual(project);
  });

  it("round-trips valid native projects for all five editors", async () => {
    const fixtures = [
      {
        module: "writer" as const,
        title: "Документ",
        project: { format: "uniwriter-project-v1", content: "<p>Текст</p>", title: "Документ", pageMargin: 20, pageSize: "A4", pageOrientation: "portrait" },
        extension: ".uniwriter.json"
      },
      {
        module: "pdf" as const,
        title: "PDF",
        project: { format: "unipdf-project-v1", fileName: "document.pdf", page: 1, notes: [], pdfBase64: "JVBERi0=" },
        extension: ".unipdf.json"
      },
      {
        module: "photo" as const,
        title: "Фото",
        project: {
          format: "uniphoto-project-v1",
          layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 64, opacity: 1, visible: true }],
          strokes: []
        },
        extension: ".uniphoto.json"
      },
      {
        module: "vector" as const,
        title: "Вектор",
        project: { format: "univector-project-v1", title: "Вектор", shapes: [] },
        extension: ".univector.json"
      },
      {
        module: "layout" as const,
        title: "Макет",
        project: { format: "unilayout-project-v1", title: "Макет", pageCount: 1, blocks: [] },
        extension: ".unilayout.json"
      }
    ];

    for (const fixture of fixtures) {
      const bundle = createInterchangePackage(fixture.module, fixture.title, fixture.project);
      const restoredBundle = await readInterchangePackage(
        fileFromText("roundtrip.unioffice.json", JSON.stringify(bundle))
      );
      const nativeFile = packageAsNativeFile(restoredBundle);
      expect(nativeFile.name).toBe(fixture.title + fixture.extension);
      expect(JSON.parse(await nativeFile.text())).toEqual(fixture.project);
    }
  });


  it("preserves edits when a native project is packaged and returned to the library", async () => {
    const fixtures = [
      { module: "writer" as const, title: "Текст", project: { format: "uniwriter-project-v1", content: "<p>Исходный</p>" }, edit: (p: any) => { p.content = "<p>Изменённый текст</p>"; }, expected: (p: any) => p.content },
      { module: "pdf" as const, title: "Документ", project: { format: "unipdf-project-v1", fileName: "before.pdf", page: 1, notes: [], pdfBase64: "JVBERi0=" }, edit: (p: any) => { p.fileName = "after.pdf"; }, expected: (p: any) => p.fileName },
      { module: "photo" as const, title: "Фото", project: { format: "uniphoto-project-v1", layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 64, opacity: 1, visible: true }], strokes: [] }, edit: (p: any) => { p.layers[0].x = 24; }, expected: (p: any) => p.layers[0].x },
      { module: "vector" as const, title: "Вектор", project: { format: "univector-project-v1", title: "До", shapes: [] }, edit: (p: any) => { p.title = "После"; }, expected: (p: any) => p.title },
      { module: "layout" as const, title: "Макет", project: { format: "unilayout-project-v1", title: "До", pageCount: 1, blocks: [] }, edit: (p: any) => { p.title = "После"; }, expected: (p: any) => p.title }
    ];

    for (const fixture of fixtures) {
      const edited = structuredClone(fixture.project);
      fixture.edit(edited);
      const packageFile = packageAsNativeFile(createInterchangePackage(fixture.module, fixture.title, edited));
      const restored = JSON.parse(await packageFile.text());
      expect(fixture.expected(restored)).not.toBe(fixture.expected(fixture.project));
      expect(restored).toEqual(edited);
    }
  });

  it("revalidates a package before exporting a native file", () => {
    const corrupted = {
      format: "unioffice-interchange-v1",
      version: 1,
      sourceModule: "vector",
      title: "Повреждённый",
      createdAt: new Date().toISOString(),
      project: { format: "univector-project-v1", shapes: [{ id: "bad" }] }
    };
    expect(() => packageAsNativeFile(corrupted as any)).toThrow("повреждённого пакета");
  });

  it("sanitizes the exported native filename", () => {
    const bundle = createInterchangePackage("layout", "../Моя\nБрошюра", {
      format: "unilayout-project-v1", pageCount: 1, blocks: []
    });
    expect(packageAsNativeFile(bundle).name).toBe("..-Моя Брошюра.unilayout.json");
  });

  it("rejects malformed native editor payloads instead of trusting the package header", async () => {
    expect(() => createInterchangePackage("vector", "Ошибка", {
      format: "univector-project-v1",
      shapes: [{ id: "not-a-number", kind: "rect", x: 0, y: 0, w: 10, h: 10, color: "#000" }]
    })).toThrow("некорректные данные");
    expect(() => createInterchangePackage("pdf", "Ошибка", {
      format: "unipdf-project-v1", fileName: "bad.pdf", page: 1, notes: [], pdfBase64: "bm90IGEgcGRm"
    })).toThrow("некорректные данные");
  });

  it("accepts a photo project that the native Photo editor can reopen", () => {
    const bundle = createInterchangePackage("photo", "Фото", {
      format: "uniphoto-project-v1",
      layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 64, opacity: 1, visible: true }],
      strokes: []
    });
    expect(bundle.sourceModule).toBe("photo");
  });

  it("rejects photo packages that the native Photo editor would refuse", () => {
    const textOnly = {
      format: "uniphoto-project-v1",
      layers: [{ id: "text", name: "Текст", type: "text", text: "Привет", x: 0, y: 0, width: 100, opacity: 1, visible: true }],
      strokes: []
    };
    const missingVisibility = {
      format: "uniphoto-project-v1",
      layers: [{ id: "base", name: "photo.png", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 64, opacity: 1 }],
      strokes: []
    };
    expect(() => createInterchangePackage("photo", "Только текст", textOnly)).toThrow("некорректные данные");
    expect(() => createInterchangePackage("photo", "Без видимости", missingVisibility)).toThrow("некорректные данные");
  });

  it("accepts a valid small PDF native payload", () => {
    const bundle = createInterchangePackage("pdf", "Документ", {
      format: "unipdf-project-v1", fileName: "document.pdf", page: 1, notes: [], pdfBase64: "JVBERi0="
    });
    expect(bundle.sourceModule).toBe("pdf");
  });

  it("rejects a package with a mismatched native project format", async () => {
    const invalid = {
      format: "unioffice-interchange-v1",
      version: 1,
      sourceModule: "photo",
      title: "Повреждённый пакет",
      project: { format: "univector-project-v1" }
    };

    await expect(
      readInterchangePackage(fileFromText("broken.unioffice.json", JSON.stringify(invalid)))
    ).rejects.toThrow("Файл не является корректным пакетом обмена UniOffice.");
  });

  it("rejects invalid file size metadata before parsing", async () => {
    for (const size of [-1, 0, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const malformed = { name: "invalid.unioffice.json", size, text: async () => { throw new Error("Must not parse invalid size"); } } as File;
      await expect(readInterchangePackage(malformed)).rejects.toThrow("Размер пакета UniOffice некорректен");
    }
  });

  it("rejects packages with invalid creation timestamps", async () => {
    const bundle = createInterchangePackage("vector", "Вектор", { format: "univector-project-v1", shapes: [] });
    const invalid = { ...bundle, createdAt: "not-a-date" };
    await expect(readInterchangePackage(fileFromText("invalid-date.unioffice.json", JSON.stringify(invalid))))
      .rejects.toThrow("Файл не является корректным пакетом обмена UniOffice.");
  });

  it("reports malformed JSON with a clear package error", async () => {
    await expect(readInterchangePackage(fileFromText("broken.unioffice.json", "{ invalid json")))
      .rejects.toThrow("Пакет UniOffice повреждён");
  });

  it("reports file read failures without exposing parser errors", async () => {
    const unreadable = {
      name: "unreadable.unioffice.json",
      size: 10,
      text: async () => { throw new DOMException("Read failed", "NotReadableError"); }
    } as File;
    await expect(readInterchangePackage(unreadable))
      .rejects.toThrow("Не удалось прочитать пакет UniOffice");
  });

  it("rejects oversized packages before parsing", async () => {
    const oversized = {
      name: "large.unioffice.json",
      size: 100 * 1024 * 1024 + 1,
      text: async () => {
        throw new Error("Must not parse oversized input");
      }
    } as File;

    await expect(readInterchangePackage(oversized)).rejects.toThrow("превышает лимит 100 МБ");
  });
});
