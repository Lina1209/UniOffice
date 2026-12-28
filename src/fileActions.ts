export type SaveFileResult = "saved" | "downloaded" | "cancelled";

export async function saveFileAs(blob: Blob, suggestedName: string): Promise<SaveFileResult> {
  const picker = (window as any).showSaveFilePicker;
  if (typeof picker === "function") {
    let handle: any;
    try {
      handle = await picker({ suggestedName });
    } catch (error) {
      if ((error as any)?.name === "AbortError") return "cancelled";
      throw error;
    }

    // Keep the destination's temporary write uncommitted if writing or closing fails.
    const writable = await handle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (error) {
      try {
        await writable.abort?.();
      } catch {
        // Preserve the original write/close error for the caller.
      }
      throw error;
    }
    return "saved";
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = suggestedName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "downloaded";
}
