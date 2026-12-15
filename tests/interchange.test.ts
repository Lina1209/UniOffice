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
    const project = { format: "univector-project-v1", shapes: [{ id: "shape-1" }] };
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
