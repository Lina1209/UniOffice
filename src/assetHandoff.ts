export type AssetEditorTarget = "photo" | "vector" | "layout" | "writer" | "pdf";

export type PendingEditorAsset = {
  target: AssetEditorTarget;
  name: string;
  mime: string;
  data: string;
};

const PENDING_KEY = "unioffice:pending-editor-asset:v1";
const MAX_HANDOFF_BYTES = 100 * 1024 * 1024;
const validTarget = (value: unknown): value is AssetEditorTarget =>
  value === "photo" || value === "vector" || value === "layout" || value === "writer" || value === "pdf";

export function queueAssetForEditor(target: AssetEditorTarget, asset: PendingEditorAsset): void {
  if (!validTarget(target) || asset.target !== target || typeof asset.data !== "string" || typeof asset.name !== "string") {
    throw new Error("Не удалось подготовить материал для выбранного редактора.");
  }
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...asset, target }));
    window.dispatchEvent(new CustomEvent("unioffice:navigate-editor", { detail: { target } }));
  } catch {
    throw new Error("Браузер не смог передать файл редактору. Проверьте свободное место и разрешение на локальное хранилище.");
  }
}

export function consumeAssetForEditor(target: AssetEditorTarget): File | null {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const item = JSON.parse(raw) as Partial<PendingEditorAsset>;
    if (item.target !== target || !validTarget(item.target) ||
        typeof item.data !== "string" || typeof item.name !== "string" || !item.name.trim()) return null;

    const match = item.data.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
    if (!match) throw new Error("Неподдерживаемый формат передаваемого файла.");

    const mime = match[1] || (typeof item.mime === "string" ? item.mime : "") || "application/octet-stream";
    let blob: Blob;
    if (match[2]) {
      const encoded = match[3];
      const estimatedSize = Math.floor(encoded.length * 3 / 4);
      if (estimatedSize > MAX_HANDOFF_BYTES) throw new Error("Файл превышает лимит передачи 100 МБ.");
      const binary = atob(encoded);
      if (binary.length > MAX_HANDOFF_BYTES) throw new Error("Файл превышает лимит передачи 100 МБ.");
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      blob = new Blob([bytes], { type: mime });
    } else {
      const decoded = decodeURIComponent(match[3]);
      if (new Blob([decoded]).size > MAX_HANDOFF_BYTES) throw new Error("Файл превышает лимит передачи 100 МБ.");
      blob = new Blob([decoded], { type: mime });
    }

    const file = new File([blob], item.name, { type: mime });
    sessionStorage.removeItem(PENDING_KEY);
    return file;
  } catch {
    // Keep the pending payload if decoding failed so the user can retry or recover it.
    return null;
  }
}
