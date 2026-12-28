/** Create a fresh undo/redo baseline when a different document is loaded. */
export function createVectorHistoryBaseline<T>(
  items: T[],
  cloneItem: (item: T) => T
): T[][] {
  return [items.map(cloneItem)];
}
