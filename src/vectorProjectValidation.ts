import { isValidPhotoImageSource } from "./photoProjectValidation";

const KINDS = ["rect", "ellipse", "line", "text", "curve", "freehand", "image"];

function validPoint(point: any): boolean {
  if (!point || typeof point !== "object" ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (point.smooth !== undefined && typeof point.smooth !== "boolean") return false;
  for (const key of ["handleIn", "handleOut"]) {
    const handle = point[key];
    if (handle !== undefined &&
        (!handle || typeof handle !== "object" ||
         !Number.isFinite(handle.x) || !Number.isFinite(handle.y))) return false;
  }
  return true;
}

export function isValidVectorProject(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const project = value as Record<string, any>;
  if (project.format !== "univector-project-v1" ||
      !Array.isArray(project.shapes) || project.shapes.length > 10000) return false;
  return project.shapes.every((shape: any) => {
    if (!shape || typeof shape !== "object" ||
        !Number.isFinite(shape.id) || !KINDS.includes(shape.kind) ||
        ![shape.x, shape.y, shape.w, shape.h].every(Number.isFinite) ||
        typeof shape.color !== "string" || shape.color.length > 100 ||
        (shape.kind === "image" && !isValidPhotoImageSource(shape.src))) return false;
    if (shape.text !== undefined &&
        (typeof shape.text !== "string" || shape.text.length > 100000)) return false;
    if (shape.points !== undefined &&
        (!Array.isArray(shape.points) || shape.points.length > 10000 ||
         !shape.points.every(validPoint))) return false;
    if (shape.clipPolygon !== undefined &&
        (!Array.isArray(shape.clipPolygon) || shape.clipPolygon.length < 3 ||
         shape.clipPolygon.length > 2048 ||
         !shape.clipPolygon.every((point: any) => validPoint(point) &&
           Math.abs(point.x) <= 100 && Math.abs(point.y) <= 100))) return false;
    if (shape.opacity !== undefined &&
        (!Number.isFinite(shape.opacity) || shape.opacity < 0 || shape.opacity > 1)) return false;
    if (shape.strokeWidth !== undefined &&
        (!Number.isFinite(shape.strokeWidth) || shape.strokeWidth < 0 || shape.strokeWidth > 1000)) return false;
    if (shape.gradientStops !== undefined &&
        (!Array.isArray(shape.gradientStops) || shape.gradientStops.length > 100 ||
         !shape.gradientStops.every((stop: any) => stop && typeof stop.color === "string" &&
           stop.color.length <= 100 && Number.isFinite(stop.offset) && stop.offset >= 0 &&
           stop.offset <= 100 && (stop.opacity === undefined ||
             Number.isFinite(stop.opacity) && stop.opacity >= 0 && stop.opacity <= 1)))) return false;
    return true;
  });
}
