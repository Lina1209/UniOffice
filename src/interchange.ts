import { saveBlobToSharedLibrary } from "./sharedAssetStorage";

export type InterchangeModule = "writer" | "pdf" | "photo" | "vector" | "layout";
export type InterchangePackage = {
  format: "unioffice-interchange-v1";
  version: 1;
  sourceModule: InterchangeModule;
  title: string;
  createdAt: string;
  project: Record<string, unknown>;
};

const formats: Record<InterchangeModule, string> = {
  writer: "uniwriter-project-v1",
  pdf: "unipdf-project-v1",
  photo: "uniphoto-project-v1",
  vector: "univector-project-v1",
  layout: "unilayout-project-v1"
};

export function createInterchangePackage(sourceModule: InterchangeModule, title: string, project: Record<string, unknown>): InterchangePackage {
  if (!project || typeof project !== "object" || project.format !== formats[sourceModule]) {
    throw new Error("Проект не соответствует формату выбранного редактора.");
  }
  return { format: "unioffice-interchange-v1", version: 1, sourceModule, title: title.slice(0, 180) || "Проект UniOffice", createdAt: new Date().toISOString(), project };
}

export async function readInterchangePackage(file: File): Promise<InterchangePackage> {
  if (file.size > 100 * 1024 * 1024) throw new Error("Пакет UniOffice превышает лимит 100 МБ.");
  const value = JSON.parse(await file.text());
  if (value?.format !== "unioffice-interchange-v1" || value.version !== 1 ||
      !["writer", "pdf", "photo", "vector", "layout"].includes(value.sourceModule) ||
      typeof value.title !== "string" || !value.project || typeof value.project !== "object" ||
      value.project.format !== formats[value.sourceModule as InterchangeModule]) {
    throw new Error("Файл не является корректным пакетом обмена UniOffice.");
  }
  return value as InterchangePackage;
}

export function packageAsNativeFile(bundle: InterchangePackage): File {
  const extensions: Record<InterchangeModule, string> = {
    writer: ".uniwriter.json", pdf: ".unipdf.json", photo: ".uniphoto.json",
    vector: ".univector.json", layout: ".unilayout.json"
  };
  const blob = new Blob([JSON.stringify(bundle.project)], { type: "application/json" });
  return new File([blob], (bundle.title || "project") + extensions[bundle.sourceModule], { type: "application/json" });
}

export async function saveInterchangePackageToLibrary(sourceModule: InterchangeModule, title: string, project: Record<string, unknown>): Promise<void> {
  const bundle = createInterchangePackage(sourceModule, title, project);
  const safeTitle = (title || "project").replace(/[^a-zа-яё0-9-_]+/gi, "-").slice(0, 100);
  await saveBlobToSharedLibrary(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }), safeTitle + ".unioffice.json");
}
