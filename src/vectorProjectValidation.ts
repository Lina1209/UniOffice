import { isValidPhotoImageSource } from "./photoProjectValidation";

const KINDS = ["rect", "ellipse", "line", "text", "curve", "freehand", "image"];

function validPoint(point: any): boolean {
  if (!point || typeof point !== "object" || Array.isArray(point) ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
      Math.abs(point.x) > 100000 || Math.abs(point.y) > 100000) return false;
  if (point.smooth !== undefined && typeof point.smooth !== "boolean") return false;
  for (const key of ["handleIn", "handleOut"]) {
    const handle = point[key];
    if (handle !== undefined &&
        (!handle || typeof handle !== "object" || Array.isArray(handle) ||
         !Number.isFinite(handle.x) || !Number.isFinite(handle.y) ||
         Math.abs(handle.x) > 100000 || Math.abs(handle.y) > 100000)) return false;
  }
  return true;
}

function optionalString(shape: any, key: string, max = 200): boolean {
  return shape[key] === undefined || typeof shape[key] === "string" && shape[key].length <= max;
}

function optionalNumber(shape: any, key: string, min: number, max: number): boolean {
  return shape[key] === undefined || Number.isFinite(shape[key]) && shape[key] >= min && shape[key] <= max;
}

function optionalBoolean(shape: any, key: string): boolean {
  return shape[key] === undefined || typeof shape[key] === "boolean";
}

export function isValidVectorProject(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const project = value as Record<string, any>;
  if (project.format !== "univector-project-v1" ||
      !Array.isArray(project.shapes) || project.shapes.length > 10000) return false;
  const ids = new Set<number>();
  return project.shapes.every((shape: any) => {
    if (!shape || typeof shape !== "object" || Array.isArray(shape) ||
        !Number.isSafeInteger(shape.id) || ids.has(shape.id) || shape.id < 0 ||
        !KINDS.includes(shape.kind) ||
        ![shape.x, shape.y, shape.w, shape.h].every(Number.isFinite) ||
        Math.abs(shape.x) > 100000 || Math.abs(shape.y) > 100000 ||
        Math.abs(shape.w) > 20000 || Math.abs(shape.h) > 20000 ||
        typeof shape.color !== "string" || shape.color.length > 100 ||
        (shape.kind === "image" && !isValidPhotoImageSource(shape.src))) return false;
    ids.add(shape.id);
    if (!optionalString(shape, "text", 100000) ||
        !optionalString(shape, "fillColor", 100) ||
        !optionalString(shape, "strokeColor", 100) ||
        !optionalString(shape, "gradientStart", 100) ||
        !optionalString(shape, "gradientEnd", 100) ||
        !optionalString(shape, "fontFamily", 200)) return false;
    for (const key of ["fillEnabled", "strokeEnabled", "flipX", "flipY", "closed", "curveNodes"]) {
      if (!optionalBoolean(shape, key)) return false;
    }
    if (shape.fontWeight !== undefined && shape.fontWeight !== "normal" && shape.fontWeight !== "bold") return false;
    if (shape.fontStyle !== undefined && shape.fontStyle !== "normal" && shape.fontStyle !== "italic") return false;
    if (shape.textAnchor !== undefined && !["start", "middle", "end"].includes(shape.textAnchor)) return false;
    if (shape.strokeDash !== undefined && !["solid", "dashed", "dotted"].includes(shape.strokeDash)) return false;
    if (shape.lineCap !== undefined && !["butt", "round", "square"].includes(shape.lineCap)) return false;
    if (shape.lineJoin !== undefined && !["miter", "round", "bevel"].includes(shape.lineJoin)) return false;
    if (shape.gradientType !== undefined && !["linear", "radial"].includes(shape.gradientType)) return false;
    if (!optionalNumber(shape, "opacity", 0, 1) ||
        !optionalNumber(shape, "strokeWidth", 0, 1000) ||
        !optionalNumber(shape, "rotation", -36000, 36000) ||
        !optionalNumber(shape, "skewX", -36000, 36000) ||
        !optionalNumber(shape, "skewY", -36000, 36000) ||
        !optionalNumber(shape, "gradientAngle", -36000, 36000) ||
        !optionalNumber(shape, "gradientCenterX", -100000, 100000) ||
        !optionalNumber(shape, "gradientCenterY", -100000, 100000) ||
        !optionalNumber(shape, "gradientRadius", 0, 20000) ||
        !optionalNumber(shape, "fontSize", 1, 1000)) return false;
    if (shape.groupId !== undefined && (!Number.isSafeInteger(shape.groupId) || shape.groupId < 0)) return false;
    if (shape.points !== undefined &&
        (!Array.isArray(shape.points) || shape.points.length > 10000 ||
         !shape.points.every(validPoint))) return false;
    if (shape.clipPolygon !== undefined &&
        (!Array.isArray(shape.clipPolygon) || shape.clipPolygon.length < 3 ||
         shape.clipPolygon.length > 2048 ||
         !shape.clipPolygon.every((point: any) => validPoint(point) &&
           Math.abs(point.x) <= 100 && Math.abs(point.y) <= 100))) return false;
    if (shape.gradientStops !== undefined &&
        (!Array.isArray(shape.gradientStops) || shape.gradientStops.length > 100 ||
         !shape.gradientStops.every((stop: any) => stop && typeof stop === "object" &&
           typeof stop.color === "string" && stop.color.length <= 100 &&
           Number.isFinite(stop.offset) && stop.offset >= 0 && stop.offset <= 100 &&
           (stop.opacity === undefined ||
             Number.isFinite(stop.opacity) && stop.opacity >= 0 && stop.opacity <= 1)))) return false;
    return true;
  });
}


export const MAX_VECTOR_SVG_IMPORT_SHAPES = 5000;
export const MAX_VECTOR_SVG_PATH_DATA_CHARS = 100000;
export const MAX_VECTOR_SVG_PATH_TOKENS = 20000;

export function isVectorSvgImportShapeCountAllowed(importedShapeCount: number, existingShapeCount: number): boolean {
  return Number.isSafeInteger(importedShapeCount) && Number.isSafeInteger(existingShapeCount) &&
    importedShapeCount > 0 && existingShapeCount >= 0 &&
    importedShapeCount <= MAX_VECTOR_SVG_IMPORT_SHAPES &&
    existingShapeCount + importedShapeCount <= 10000;
}

export function isVectorSvgPathDataAllowed(length: number): boolean {
  return Number.isSafeInteger(length) && length >= 0 && length <= MAX_VECTOR_SVG_PATH_DATA_CHARS;
}

export function isVectorSvgPathTokenCountAllowed(count: number): boolean {
  return Number.isSafeInteger(count) && count >= 0 && count <= MAX_VECTOR_SVG_PATH_TOKENS;
}
