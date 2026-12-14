type Point = { x: number; y: number; smooth?: boolean; handleIn?: { x: number; y: number }; handleOut?: { x: number; y: number } };

type TransformableShape = {
  x: number; y: number; w: number; h: number;
  kind: string; points?: Point[]; rotation?: number;
};

export function applySvgAncestorTransforms<T extends TransformableShape>(shape: T, node: Element): T {
  const transforms: string[] = [];
  let current: Element | null = node;
  while (current) {
    const value = current.getAttribute("transform");
    if (value) transforms.unshift(value);
    current = current.parentElement;
  }
  // SVG transform lists and nested groups compose right-to-left:
  // apply the innermost/latest operation first, then its ancestors.
  const operations = transforms.flatMap(value =>
    Array.from(value.matchAll(/(translate|scale|rotate|matrix|skewX|skewY)\s*\(([^)]*)\)/g)).map(match => ({
      type: match[1],
      values: match[2].trim().split(/[\s,]+/).map(Number)
    }))
  ).reverse();
  if (!operations.length) return shape;
  const applyPoint = (point: Point): Point => {
    let x = point.x, y = point.y;
    for (const operation of operations) {
      const values = operation.values;
      if (operation.type === "translate") {
        x += Number.isFinite(values[0]) ? values[0] : 0;
        y += Number.isFinite(values[1]) ? values[1] : 0;
      } else if (operation.type === "scale") {
        const sx = Number.isFinite(values[0]) ? values[0] : 1;
        const sy = Number.isFinite(values[1]) ? values[1] : sx;
        x *= sx; y *= sy;
      } else if (operation.type === "rotate") {
        const angle = (Number.isFinite(values[0]) ? values[0] : 0) * Math.PI / 180;
        const cx = values.length > 2 && Number.isFinite(values[1]) ? values[1] : 0;
        const cy = values.length > 2 && Number.isFinite(values[2]) ? values[2] : 0;
        const dx = x - cx, dy = y - cy;
        x = cx + dx * Math.cos(angle) - dy * Math.sin(angle);
        y = cy + dx * Math.sin(angle) + dy * Math.cos(angle);
      } else if (operation.type === "matrix" && values.length >= 6 && values.every(Number.isFinite)) {
        const [a, b, c, d, e, f] = values;
        const nextX = a * x + c * y + e;
        const nextY = b * x + d * y + f;
        x = nextX; y = nextY;
      } else if (operation.type === "skewX") {
        x += Math.tan((values[0] || 0) * Math.PI / 180) * y;
      } else if (operation.type === "skewY") {
        y += Math.tan((values[0] || 0) * Math.PI / 180) * x;
      }
    }
    return { ...point, x, y };
  };
  if (shape.points?.length) {
    shape.points = shape.points.map(applyPoint);
    return shape;
  }
  if (shape.kind === "line") {
    const first = applyPoint({ x: shape.x, y: shape.y });
    const second = applyPoint({ x: shape.x + shape.w, y: shape.y + shape.h });
    shape.x = first.x; shape.y = first.y;
    shape.w = second.x - first.x; shape.h = second.y - first.y;
    return shape;
  }
  const center = applyPoint({ x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 });
  let sx = 1, sy = 1, rotation = 0;
  for (const operation of operations) {
    if (operation.type === "scale") {
      const a = Number.isFinite(operation.values[0]) ? operation.values[0] : 1;
      sx *= Math.abs(a);
      sy *= Math.abs(Number.isFinite(operation.values[1]) ? operation.values[1] : a);
    }
    if (operation.type === "rotate") rotation += Number.isFinite(operation.values[0]) ? operation.values[0] : 0;
    if (operation.type === "matrix" && operation.values.length >= 6 && operation.values.every(Number.isFinite)) {
      const [a, b, c] = operation.values;
      sx *= Math.hypot(a, b);
      sy *= Math.hypot(c, operation.values[3]);
      rotation += Math.atan2(b, a) * 180 / Math.PI;
    }
  }
  shape.w = Math.max(1, shape.w * sx);
  shape.h = Math.max(1, shape.h * sy);
  shape.x = center.x - shape.w / 2;
  shape.y = center.y - shape.h / 2;
  if (rotation) shape.rotation = ((shape.rotation || 0) + rotation) % 360;
  const skewX = operations.filter(operation => operation.type === "skewX").reduce((sum, operation) => sum + (operation.values[0] || 0), 0);
  const skewY = operations.filter(operation => operation.type === "skewY").reduce((sum, operation) => sum + (operation.values[0] || 0), 0);
  if (skewX) (shape as T & { skewX?: number }).skewX = skewX;
  if (skewY) (shape as T & { skewY?: number }).skewY = skewY;
  return shape;
}
