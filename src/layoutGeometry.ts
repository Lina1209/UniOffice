export type LayoutPageSize = "A4" | "A5" | "Letter";
export type LayoutPageOrientation = "portrait" | "landscape";

export function getLayoutPageDimensions(
  pageSize: LayoutPageSize,
  orientation: LayoutPageOrientation
): { width: number; height: number } {
  const sizes: Record<LayoutPageSize, [number, number]> = {
    A4: [595, 842],
    A5: [420, 595],
    Letter: [612, 792]
  };
  const [width, height] = sizes[pageSize];
  return orientation === "landscape"
    ? { width: height, height: width }
    : { width, height };
}

export function clampLayoutPosition(
  x: number,
  y: number,
  blockWidth: number,
  blockHeight: number,
  pageWidth: number,
  pageHeight: number,
  offset = 0
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(Math.max(0, pageWidth - blockWidth), x + offset)),
    y: Math.max(0, Math.min(Math.max(0, pageHeight - blockHeight), y + offset))
  };
}
