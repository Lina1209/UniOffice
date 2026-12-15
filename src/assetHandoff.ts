export type AssetEditorTarget = "photo" | "vector" | "layout" | "writer" | "pdf";

export type PendingEditorAsset = {
  target: AssetEditorTarget;
  name: string;
  mime: string;
  data: string;
};

const PENDING_KEY = "unioffice:pending-editor-asset:v1";

export function queueAssetForEditor(target: AssetEditorTarget, asset: PendingEditorAsset): void {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...asset, target }));
  window.dispatchEvent(new CustomEvent("unioffice:navigate-editor", { detail: { target } }));
}

export function consumeAssetForEditor(target: AssetEditorTarget): File | null {
  const raw = sessionStorage.getItem(PENDING_KEY);
  if (!raw) return null;
  try {
    const item = JSON.parse(raw) as PendingEditorAsset;
    if (item.target !== target || typeof item.data !== "string" || typeof item.name !== "string") return null;
    sessionStorage.removeItem(PENDING_KEY);
    const match = item.data.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!match) return null;
    const mime = match[1] || item.mime || "application/octet-stream";
    const blob = match[2]
      ? new Blob([Uint8Array.from(atob(match[3]), char => char.charCodeAt(0))], { type: mime })
      : new Blob([decodeURIComponent(match[3])], { type: mime });
    return new File([blob], item.name, { type: mime });
  } catch {
    return null;
  }
}
