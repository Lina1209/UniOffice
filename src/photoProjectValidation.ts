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
