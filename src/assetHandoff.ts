import { takeLocalProject, updateLocalProject, updateLocalProjects } from "./projectStorage";

export type AssetEditorTarget = "photo" | "vector" | "layout" | "writer" | "pdf";

export type PendingEditorAsset = {
  target: AssetEditorTarget;
  name: string;
  mime: string;
  data: string;
};

export type RecoveredEditorAsset = Partial<PendingEditorAsset> & { recoveryId: string };

const PENDING_KEY_PREFIX = "unioffice:pending-editor-asset:v2:";
const LEGACY_PENDING_KEY = "unioffice:pending-editor-asset:v1";
const RECOVERY_KEY_PREFIX = "unioffice:pending-editor-asset:recovery:v1:";
const pendingKeyFor = (target: AssetEditorTarget) => PENDING_KEY_PREFIX + target;
const MAX_HANDOFF_BYTES = 100 * 1024 * 1024;
const MAX_HANDOFF_DATA_CHARS = 140 * 1024 * 1024;
const MAX_HANDOFF_BASE64_CHARS = Math.ceil(MAX_HANDOFF_BYTES / 3) * 4 + 8;
const validTarget = (value: unknown): value is AssetEditorTarget =>
  value === "photo" || value === "vector" || value === "layout" || value === "writer" || value === "pdf";

export async function queueAssetForEditor(target: AssetEditorTarget, asset: PendingEditorAsset): Promise<void> {
  if (!validTarget(target) || !asset || asset.target !== target ||
      typeof asset.data !== "string" || !asset.data.startsWith("data:") ||
      asset.data.length > MAX_HANDOFF_DATA_CHARS ||
      (/(?:^|;)base64,/i.test(asset.data.slice(0, 256)) &&
        asset.data.length - asset.data.indexOf(",") - 1 > MAX_HANDOFF_BASE64_CHARS) ||
      typeof asset.name !== "string" || !asset.name.trim() || asset.name.length > 255 ||
      /[\x00-\x1f\x7f]/.test(asset.name) ||
      typeof asset.mime !== "string" || asset.mime.length > 200) {
    throw new Error("Не удалось подготовить материал для выбранного редактора: проверьте файл и его размер.");
  }
  try {
    const pendingKey = pendingKeyFor(target);
    const recoveryKey = RECOVERY_KEY_PREFIX + target;
    await updateLocalProjects<unknown>([pendingKey, recoveryKey], current => {
      const existing = current[pendingKey];
      const recoveryItems = Array.isArray(current[recoveryKey]) ? current[recoveryKey] as RecoveredEditorAsset[] : [];
      const nextRecovery = existing && typeof existing === "object"
        ? [...recoveryItems.slice(-9), { ...(existing as Partial<PendingEditorAsset>), recoveryId: createRecoveryId() }]
        : recoveryItems;
      return { [pendingKey]: { ...asset, target }, [recoveryKey]: nextRecovery };
    });
  } catch {
    throw new Error("Не удалось подготовить передачу файла. Проверьте свободное место в браузере.");
  }
  try {
    window.dispatchEvent(new CustomEvent("unioffice:navigate-editor", { detail: { target } }));
  } catch {
    throw new Error("Файл сохранён для передачи, но редактор не открылся. Переключитесь в нужный редактор и повторите.");
  }
}

export async function restorePendingAssetForEditor(
  target: AssetEditorTarget,
  item: Partial<PendingEditorAsset>
): Promise<void> {
  const pendingKey = pendingKeyFor(target);
  const recoveryKey = RECOVERY_KEY_PREFIX + target;
  const recoveryId = createRecoveryId();
  await updateLocalProjects<unknown>([pendingKey, recoveryKey], current => {
    const existingPending = current[pendingKey];
    const existingRecovery = current[recoveryKey];
    const recoveryItems = Array.isArray(existingRecovery) ? existingRecovery as RecoveredEditorAsset[] : [];
    if (existingPending === null) {
      return {
        [pendingKey]: item,
        [recoveryKey]: recoveryItems
      };
    }
    return {
      [pendingKey]: existingPending,
      [recoveryKey]: [...recoveryItems.slice(-9), { ...item, recoveryId }]
    };
  });
}

function createRecoveryId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function getRecoveredAssetsForEditor(target: AssetEditorTarget): Promise<RecoveredEditorAsset[]> {
  // Assign IDs to records created by earlier versions so they remain visible and removable.
  return updateLocalProject<RecoveredEditorAsset[]>(RECOVERY_KEY_PREFIX + target, current => {
    const items = Array.isArray(current) ? current : [];
    return items
      .filter(item => Boolean(item && typeof item === "object" && !Array.isArray(item)))
      .map(item => {
        const recovered = item as Partial<RecoveredEditorAsset>;
        return typeof recovered.recoveryId === "string" && recovered.recoveryId
          ? recovered as RecoveredEditorAsset
          : { ...recovered, recoveryId: createRecoveryId() } as RecoveredEditorAsset;
      });
  });
}

export async function removeRecoveredAssetForEditor(target: AssetEditorTarget, recoveryId: string): Promise<void> {
  await updateLocalProject<RecoveredEditorAsset[]>(RECOVERY_KEY_PREFIX + target, current => {
    const items = Array.isArray(current) ? current : [];
    return items.filter(item => item.recoveryId !== recoveryId);
  });
}

export async function consumeAssetForEditor(target: AssetEditorTarget): Promise<File | null> {
  let item: Partial<PendingEditorAsset> | null;
  try {
    item = await takeLocalProject<Partial<PendingEditorAsset>>(
      pendingKeyFor(target),
      value => Boolean(value && value.target === target)
    );
    // Read a queued item from the previous single-slot format for upgrade compatibility.
    if (!item) {
      item = await takeLocalProject<Partial<PendingEditorAsset>>(
        LEGACY_PENDING_KEY,
        value => Boolean(value && value.target === target)
      );
    }
  } catch {
    return null;
  }
  if (!item) return null;

  try {
    if (!validTarget(item.target) || item.target !== target ||
        typeof item.data !== "string" || item.data.length > MAX_HANDOFF_DATA_CHARS ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 ||
        /[\\x00-\\x1f\\x7f]/.test(item.name) ||
        (item.mime !== undefined && (typeof item.mime !== "string" || item.mime.length > 200))) {
      throw new Error("Повреждены данные передачи файла или превышен допустимый размер.");
    }

    const match = item.data.match(/^data:([^,]*),([\\s\\S]*)$/);
    if (!match) throw new Error("Неподдерживаемый формат передаваемого файла.");

    const metadata = match[1];
    const isBase64 = /(?:^|;)base64$/i.test(metadata);
    const declaredMime = metadata.split(";")[0];
    const mime = declaredMime || (typeof item.mime === "string" ? item.mime : "") || "application/octet-stream";
    let blob: Blob;
    if (isBase64) {
      const encoded = match[2];
      if (encoded.length > Math.ceil(MAX_HANDOFF_BYTES / 3) * 4 + 8) {
        throw new Error("Файл превышает лимит передачи 100 МБ.");
      }
      const binary = atob(encoded);
      if (binary.length > MAX_HANDOFF_BYTES || btoa(binary) !== encoded) {
        throw new Error("Файл превышает лимит или содержит повреждённые данные.");
      }
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      blob = new Blob([bytes], { type: mime });
    } else {
      const decoded = decodeURIComponent(match[2]);
      if (new TextEncoder().encode(decoded).byteLength > MAX_HANDOFF_BYTES) {
        throw new Error("Файл превышает лимит передачи 100 МБ.");
      }
      blob = new Blob([decoded], { type: mime });
    }

    return new File([blob], item.name, { type: mime });
  } catch {
    // Restore malformed or undecodable data so the user can retry or recover it.
    try { await restorePendingAssetForEditor(target, item); } catch { /* keep the original error path quiet */ }
    return null;
  }
}
