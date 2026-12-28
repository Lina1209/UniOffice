const MAX_PHOTO_IMAGE_SOURCE_LENGTH = 30 * 1024 * 1024;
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
    if (!layer || typeof layer !== "object" || typeof layer.id !== "string" ||
        !layer.id || layer.id.length > 200 || ids.has(layer.id) ||
        typeof layer.name !== "string" || layer.name.length > 500 ||
        (layer.type !== "image" && layer.type !== "text") ||
        ![layer.x, layer.y, layer.width, layer.opacity].every(Number.isFinite) ||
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
    if (layer.color !== undefined && (typeof layer.color !== "string" || layer.color.length > 100)) return false;
    if (layer.blendMode !== undefined && (typeof layer.blendMode !== "string" || layer.blendMode.length > 40)) return false;
    if (layer.groupId !== undefined && (typeof layer.groupId !== "string" || layer.groupId.length > 200)) return false;
    for (const key of ["flipX", "flipY", "locked", "maskInverted"]) {
      if (layer[key] !== undefined && typeof layer[key] !== "boolean") return false;
    }
    for (const key of ["maskPolygon"]) {
      if (layer[key] !== undefined && (!Array.isArray(layer[key]) || layer[key].length > 20000 ||
          !layer[key].every((point: any) => point && Number.isFinite(point.x) && Number.isFinite(point.y)))) return false;
    }
  }
  if (!hasImageLayer) return false;

  return project.strokes.every((stroke: any) => stroke && typeof stroke === "object" &&
    typeof stroke.id === "string" && stroke.id.length > 0 && stroke.id.length <= 200 &&
    (stroke.mode === "brush" || stroke.mode === "eraser") &&
    Array.isArray(stroke.points) && stroke.points.length <= 200000 &&
    stroke.points.every((point: any) => point && Number.isFinite(point.x) && Number.isFinite(point.y)) &&
    Number.isFinite(stroke.size) && stroke.size > 0 && stroke.size <= 500 &&
    (stroke.color === undefined || typeof stroke.color === "string" && stroke.color.length <= 100) &&
    (stroke.layerId === undefined || typeof stroke.layerId === "string" && ids.has(stroke.layerId)) &&
    (stroke.opacity === undefined || Number.isFinite(stroke.opacity) && stroke.opacity >= 0 && stroke.opacity <= 1) &&
    (stroke.clipPolygon === undefined || Array.isArray(stroke.clipPolygon) &&
      stroke.clipPolygon.length >= 3 && stroke.clipPolygon.length <= 2048 &&
      stroke.clipPolygon.every((point: any) => point && Number.isFinite(point.x) && Number.isFinite(point.y))));
}
