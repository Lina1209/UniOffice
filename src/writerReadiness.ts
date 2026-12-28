/** Prevent document actions from racing the initial IndexedDB restore. */
export function requireWriterReady(ready: boolean, onBlocked: () => void): boolean {
  if (ready) return true;
  onBlocked();
  return false;
}
