import { saveBlobToSharedLibrary } from "./sharedAssetStorage";
import { decodePdfProjectBase64, isValidPdfProjectNotes } from "./pdfProjectValidation";
import { isValidVectorProject } from "./vectorProjectValidation";
import { isValidLayoutProject } from "./layoutProjectValidation";
import { isValidPhotoImageSource } from "./photoProjectValidation";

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
  if (!Array.isArray(project.layers) || project.layers.length === 0 || project.layers.length > 10000 ||
      !Array.isArray(project.strokes) || project.strokes.length > 10000) return false;
  const layerIds = new Set<string>();
  let hasImageLayer = false;
  for (const layer of project.layers) {
    if (!layer || typeof layer !== "object" || typeof layer.id !== "string" ||
        layer.id.length > 200 || layerIds.has(layer.id) ||
        typeof layer.name !== "string" || layer.name.length > 500 ||
        (layer.type !== "image" && layer.type !== "text") ||
        ![layer.x, layer.y, layer.width, layer.opacity].every(Number.isFinite) ||
        layer.width <= 0 || layer.width > 20000 || layer.opacity < 0 || layer.opacity > 1 ||
        typeof layer.visible !== "boolean") return false;
    layerIds.add(layer.id);
    if (layer.type === "image") {
      if (!isValidPhotoImageSource(layer.src)) return false;
      hasImageLayer = true;
    }
    if (layer.type === "text" && (typeof layer.text !== "string" || layer.text.length > 100000)) return false;
  }
  if (!hasImageLayer) return false;
  return project.strokes.every((stroke: any) => stroke && typeof stroke.id === "string" &&
    stroke.id.length <= 200 && (stroke.mode === "brush" || stroke.mode === "eraser") &&
    Array.isArray(stroke.points) && stroke.points.length <= 200000 &&
    stroke.points.every((point: any) => point && Number.isFinite(point.x) && Number.isFinite(point.y)) &&
    Number.isFinite(stroke.size) && stroke.size > 0 && stroke.size <= 500);
}

export function createInterchangePackage(sourceModule: InterchangeModule, title: string, project: Record<string, unknown>): InterchangePackage {
  if (!isValidInterchangeProject(sourceModule, project)) {
    throw new Error("Проект не соответствует формату или содержит некорректные данные.");
  }
  return { format: "unioffice-interchange-v1", version: 1, sourceModule, title: title.slice(0, 180) || "Проект UniOffice", createdAt: new Date().toISOString(), project };
}

export async function readInterchangePackage(file: File): Promise<InterchangePackage> {
  if (file.size > 100 * 1024 * 1024) throw new Error("Пакет UniOffice превышает лимит 100 МБ.");
  const value = JSON.parse(await file.text());
  if (value?.format !== "unioffice-interchange-v1" || value.version !== 1 ||
      !["writer", "pdf", "photo", "vector", "layout"].includes(value.sourceModule) ||
      typeof value.title !== "string" || value.title.length > 180 ||
      !isValidInterchangeProject(value.sourceModule as InterchangeModule, value.project)) {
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
