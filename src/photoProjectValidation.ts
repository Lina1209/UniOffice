const MAX_PHOTO_IMAGE_SOURCE_LENGTH = 30 * 1024 * 1024;
export const MAX_PHOTO_IMPORT_FILE_SIZE = 20 * 1024 * 1024;

/** Reject oversized or invalid File.size values before reading image bytes into memory. */
export function isPhotoImageFileSizeAllowed(size: number): boolean {
  return Number.isSafeInteger(size) && size >= 0 && size <= MAX_PHOTO_IMPORT_FILE_SIZE;
}
const PHOTO_IMAGE_DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/i;

/** Accept only bounded, canonical embedded image data; reject remote URLs and active SVG payloads. */
export function isValidPhotoImageSource(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_PHOTO_IMAGE_SOURCE_LENGTH) return false;
  const match = PHOTO_IMAGE_DATA_URL.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;

  try {
    const binary = atob(match[2]);
    // atob alone accepts some non-canonical padding bits; round-trip to enforce canonical Base64.
    if (btoa(binary) !== match[2]) return false;
    if (match[1].toLowerCase() !== "svg+xml") return true;

    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const svg = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return /^\s*<svg[\s>]/i.test(svg) &&
      !/<\s*(script|foreignObject|iframe|object|embed|audio|video|style)\b/i.test(svg) &&
      !/\bon[a-z]+\s*=/i.test(svg) &&
      !/javascript\s*:/i.test(svg) &&
      !/@import\b|expression\s*\(|-moz-binding|\bbehavior\s*:/i.test(svg) &&
      !/url\(\s*["']?\s*(?!#)[^)]+\)/i.test(svg) &&
      !/\b(?:href|xlink:href)\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|jpg|webp|gif);base64,)/i.test(svg);
  } catch {
    return false;
  }
}


function isValidPhotoPoint(value: unknown): boolean {
  return Boolean(value && typeof value === "object" &&
    Number.isFinite((value as any).x) && Number.isFinite((value as any).y) &&
    Math.abs((value as any).x) <= 100000 && Math.abs((value as any).y) <= 100000);
}

function isValidPhotoStroke(value: unknown, layerIds: Set<string>): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const stroke = value as Record<string, any>;
  return typeof stroke.id === "string" && stroke.id.length > 0 && stroke.id.length <= 200 &&
    (stroke.mode === "brush" || stroke.mode === "eraser") &&
    Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 200000 &&
    stroke.points.every(isValidPhotoPoint) &&
    Number.isFinite(stroke.size) && stroke.size > 0 && stroke.size <= 500 &&
    typeof stroke.color === "string" && stroke.color.length <= 100 &&
    (stroke.preset === undefined || ["soft", "hard", "marker", "pencil"].includes(stroke.preset)) &&
    (stroke.layerId === undefined || typeof stroke.layerId === "string" && layerIds.has(stroke.layerId)) &&
    (stroke.opacity === undefined || Number.isFinite(stroke.opacity) && stroke.opacity >= 0 && stroke.opacity <= 1) &&
    (stroke.clipPolygonInverted === undefined || typeof stroke.clipPolygonInverted === "boolean") &&
    (stroke.clip === undefined || Boolean(stroke.clip && [stroke.clip.x, stroke.clip.y, stroke.clip.width, stroke.clip.height].every(Number.isFinite) &&
      stroke.clip.width > 0 && stroke.clip.height > 0 && stroke.clip.width <= 20000 && stroke.clip.height <= 20000)) &&
    (stroke.clipPolygon === undefined || Array.isArray(stroke.clipPolygon) &&
      stroke.clipPolygon.length >= 3 && stroke.clipPolygon.length <= 2048 &&
      stroke.clipPolygon.every(isValidPhotoPoint));
}

/** Validate the native Photo editor payload before restoring untrusted project data. */
export function isValidPhotoProject(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const project = value as Record<string, any>;
  if (project.format !== "uniphoto-project-v1" ||
      !Array.isArray(project.layers) || project.layers.length === 0 || project.layers.length > 10000 ||
      !Array.isArray(project.strokes) || project.strokes.length > 10000) return false;

  const ids = new Set<string>();
  let hasImageLayer = false;
  for (const layer of project.layers) {
    if (!layer || typeof layer !== "object" || Array.isArray(layer) ||
        typeof layer.id !== "string" || !layer.id || layer.id.length > 200 || ids.has(layer.id) ||
        typeof layer.name !== "string" || layer.name.length > 500 ||
        (layer.type !== "image" && layer.type !== "text") ||
        ![layer.x, layer.y, layer.width, layer.opacity].every(Number.isFinite) ||
        Math.abs(layer.x) > 100000 || Math.abs(layer.y) > 100000 ||
        layer.width <= 0 || layer.width > 20000 || layer.opacity < 0 || layer.opacity > 1 ||
        typeof layer.visible !== "boolean") return false;
    ids.add(layer.id);
    if (layer.type === "image") {
      if (!isValidPhotoImageSource(layer.src)) return false;
      hasImageLayer = true;
    } else if (typeof layer.text !== "string" || layer.text.length > 100000) {
      return false;
    }
    if (layer.height !== undefined && (!Number.isFinite(layer.height) || layer.height <= 0 || layer.height > 20000)) return false;
    if (layer.sourceWidth !== undefined && (!Number.isFinite(layer.sourceWidth) || layer.sourceWidth <= 0 || layer.sourceWidth > 50000)) return false;
    if (layer.rotation !== undefined && (!Number.isFinite(layer.rotation) || Math.abs(layer.rotation) > 36000)) return false;
    if (layer.fontSize !== undefined && (!Number.isFinite(layer.fontSize) || layer.fontSize < 1 || layer.fontSize > 1000)) return false;
    if (layer.fontFamily !== undefined && (typeof layer.fontFamily !== "string" || layer.fontFamily.length > 200)) return false;
    if (layer.fontWeight !== undefined && layer.fontWeight !== "normal" && layer.fontWeight !== "bold") return false;
    if (layer.fontStyle !== undefined && layer.fontStyle !== "normal" && layer.fontStyle !== "italic") return false;
    if (layer.color !== undefined && (typeof layer.color !== "string" || layer.color.length > 100)) return false;
    if (layer.blendMode !== undefined && (typeof layer.blendMode !== "string" ||
        !["source-over","source-in","source-out","source-atop","destination-over","destination-in","destination-out","destination-atop","lighter","copy","xor","multiply","screen","overlay","darken","lighten","color-dodge","color-burn","hard-light","soft-light","difference","exclusion","hue","saturation","color","luminosity"].includes(layer.blendMode))) return false;
    if (layer.groupId !== undefined && (typeof layer.groupId !== "string" || layer.groupId.length > 200)) return false;
    for (const key of ["flipX", "flipY", "locked", "maskInverted"]) {
      if (layer[key] !== undefined && typeof layer[key] !== "boolean") return false;
    }
    if (layer.maskPolygon !== undefined && (!Array.isArray(layer.maskPolygon) || layer.maskPolygon.length > 20000 ||
        !layer.maskPolygon.every(isValidPhotoPoint))) return false;
    if (layer.maskRect !== undefined && (!layer.maskRect || typeof layer.maskRect !== "object" ||
        ![layer.maskRect.x, layer.maskRect.y, layer.maskRect.width, layer.maskRect.height].every(Number.isFinite) ||
        layer.maskRect.width <= 0 || layer.maskRect.height <= 0 ||
        layer.maskRect.width > 20000 || layer.maskRect.height > 20000)) return false;
  }
  if (!hasImageLayer) return false;

  const strokeIds = new Set<string>();
  for (const stroke of project.strokes) {
    if (!isValidPhotoStroke(stroke, ids) || strokeIds.has(stroke.id)) return false;
    strokeIds.add(stroke.id);
  }
  if (project.redoStrokes !== undefined && (!Array.isArray(project.redoStrokes) ||
      project.redoStrokes.length > 10000 || !project.redoStrokes.every((stroke: unknown) => isValidPhotoStroke(stroke, ids)))) return false;

  if (project.adjustments !== undefined) {
    const a = project.adjustments;
    if (!a || typeof a !== "object" ||
        (a.brightness !== undefined && (!Number.isFinite(a.brightness) || a.brightness < 0 || a.brightness > 500)) ||
        (a.contrast !== undefined && (!Number.isFinite(a.contrast) || a.contrast < 0 || a.contrast > 500)) ||
        (a.saturate !== undefined && (!Number.isFinite(a.saturate) || a.saturate < 0 || a.saturate > 500)) ||
        (a.gray !== undefined && (!Number.isFinite(a.gray) || a.gray < 0 || a.gray > 100)) ||
        (a.rotate !== undefined && (!Number.isFinite(a.rotate) || Math.abs(a.rotate) > 36000))) return false;
  }
  if (project.selection !== undefined && project.selection !== null &&
      (!project.selection || typeof project.selection !== "object" ||
       ![project.selection.x, project.selection.y, project.selection.width, project.selection.height].every(Number.isFinite) ||
       project.selection.width < 0 || project.selection.height < 0 ||
       project.selection.width > 20000 || project.selection.height > 20000)) return false;
  if (project.polygonSelection !== undefined && (!Array.isArray(project.polygonSelection) ||
      project.polygonSelection.length > 20000 || !project.polygonSelection.every(isValidPhotoPoint))) return false;
  if (project.polygonSelectionInverted !== undefined && typeof project.polygonSelectionInverted !== "boolean") return false;
  if (project.history !== undefined) {
    const history = project.history;
    if (!history || typeof history !== "object" ||
        !Array.isArray(history.undo) || history.undo.length > 10 ||
        !Array.isArray(history.redo) || history.redo.length > 10) return false;
    for (const snapshot of [...history.undo, ...history.redo]) {
      if (!snapshot || typeof snapshot !== "object" ||
          !isValidPhotoProject({ format: "uniphoto-project-v1", layers: snapshot.layers, strokes: snapshot.strokes }) ||
          !["brightness", "contrast", "saturate"].every(key =>
            snapshot[key] === undefined || Number.isFinite(snapshot[key]) && snapshot[key] >= 0 && snapshot[key] <= 500) ||
          (snapshot.gray !== undefined && (!Number.isFinite(snapshot.gray) || snapshot.gray < 0 || snapshot.gray > 100)) ||
          (snapshot.rotate !== undefined && (!Number.isFinite(snapshot.rotate) || Math.abs(snapshot.rotate) > 36000))) return false;
    }
  }
  return true;
}
