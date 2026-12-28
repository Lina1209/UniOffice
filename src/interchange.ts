import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { decodePdfProjectBase64, isValidPdfProjectNotes } from "./pdfProjectValidation";
import { isValidVectorProject } from "./vectorProjectValidation";
import { isValidLayoutProject } from "./layoutProjectValidation";
import { isValidPhotoProject } from "./photoProjectValidation";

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

export function isValidInterchangeProject(sourceModule: InterchangeModule, value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const project = value as Record<string, any>;
  if (project.format !== formats[sourceModule]) return false;
  if (sourceModule === "writer") {
    return typeof project.content === "string" && project.content.length <= 20_000_000 &&
      (project.title === undefined || typeof project.title === "string" && project.title.length <= 180);
  }
  if (sourceModule === "pdf") {
    return decodePdfProjectBase64(project.pdfBase64) !== null &&
      typeof project.fileName === "string" && project.fileName.length <= 200 &&
      Number.isSafeInteger(project.page) && project.page > 0 &&
      isValidPdfProjectNotes(project.notes);
  }
  if (sourceModule === "vector") return isValidVectorProject(project);
  if (sourceModule === "layout") return isValidLayoutProject(project);
  if (sourceModule === "photo") return isValidPhotoProject(project);
  return false;
}

export function createInterchangePackage(sourceModule: InterchangeModule, title: string, project: Record<string, unknown>): InterchangePackage {
  if (!isValidInterchangeProject(sourceModule, project)) {
    throw new Error("Проект не соответствует формату или содержит некорректные данные.");
  }
  return { format: "unioffice-interchange-v1", version: 1, sourceModule, title: title.slice(0, 180) || "Проект UniOffice", createdAt: new Date().toISOString(), project };
}

export const MAX_INTERCHANGE_PACKAGE_BYTES = 100 * 1024 * 1024;

export function isInterchangeFileSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size > 0 && size <= MAX_INTERCHANGE_PACKAGE_BYTES;
}

export async function readInterchangePackage(file: File): Promise<InterchangePackage> {
  if (!file || !isInterchangeFileSizeAllowed(file.size)) {
    throw new Error("Размер пакета UniOffice некорректен или превышает лимит 100 МБ.");
  }
  let source: string;
  try {
    source = await file.text();
  } catch {
    throw new Error("Не удалось прочитать пакет UniOffice. Проверьте файл и повторите попытку.");
  }

  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("Пакет UniOffice повреждён: файл содержит некорректный JSON.");
  }

  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (value as any).format !== "unioffice-interchange-v1" || (value as any).version !== 1 ||
      typeof (value as any).createdAt !== "string" || !Number.isFinite(Date.parse((value as any).createdAt)) ||
      !["writer", "pdf", "photo", "vector", "layout"].includes((value as any).sourceModule) ||
      typeof (value as any).title !== "string" || (value as any).title.length > 180 ||
      !isValidInterchangeProject((value as any).sourceModule as InterchangeModule, (value as any).project)) {
    throw new Error("Файл не является корректным пакетом обмена UniOffice.");
  }
  return value as InterchangePackage;
}

export function packageAsNativeFile(bundle: InterchangePackage): File {
  const extensions: Record<InterchangeModule, string> = {
    writer: ".uniwriter.json", pdf: ".unipdf.json", photo: ".uniphoto.json",
    vector: ".univector.json", layout: ".unilayout.json"
  };
  if (!bundle || bundle.format !== "unioffice-interchange-v1" || bundle.version !== 1 ||
      !Object.prototype.hasOwnProperty.call(extensions, bundle.sourceModule) ||
      typeof bundle.title !== "string" || bundle.title.length > 180 ||
      !isValidInterchangeProject(bundle.sourceModule, bundle.project)) {
    throw new Error("Нельзя создать native-файл из повреждённого пакета UniOffice.");
  }
  const safeTitle = (bundle.title || "project")
    .replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").slice(0, 120) || "project";
  const blob = new Blob([JSON.stringify(bundle.project)], { type: "application/json" });
  return new File([blob], safeTitle + extensions[bundle.sourceModule], { type: "application/json" });
}

export async function saveInterchangePackageToLibrary(sourceModule: InterchangeModule, title: string, project: Record<string, unknown>): Promise<string> {
  const bundle = createInterchangePackage(sourceModule, title, project);
  const safeTitle = (title || "project").replace(/[^a-zа-яё0-9-_]+/gi, "-").slice(0, 100);
  return saveBlobToSharedLibrary(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }), safeTitle + ".unioffice.json");
}
