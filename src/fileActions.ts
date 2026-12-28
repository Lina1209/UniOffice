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

    // Once the user has selected a destination, write failures must be
    // reported rather than mistaken for a successful save.
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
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
