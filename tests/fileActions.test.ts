import { afterEach, describe, expect, it, vi } from "vitest";
import { saveFileAs } from "../src/fileActions";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saveFileAs", () => {
  it("reports cancellation when the user closes the save picker", async () => {
    const picker = vi.fn().mockRejectedValue(Object.assign(new Error("Cancelled"), { name: "AbortError" }));
    vi.stubGlobal("window", { showSaveFilePicker: picker });

    await expect(saveFileAs(new Blob(["data"]), "draft.txt")).resolves.toBe("cancelled");
    expect(picker).toHaveBeenCalledWith({ suggestedName: "draft.txt" });
  });

  it("reports success only after the selected file has been written and closed", async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const write = vi.fn().mockResolvedValue(undefined);
    const createWritable = vi.fn().mockResolvedValue({ write, close });
    vi.stubGlobal("window", { showSaveFilePicker: vi.fn().mockResolvedValue({ createWritable }) });

    await expect(saveFileAs(new Blob(["data"]), "draft.txt")).resolves.toBe("saved");
    expect(write).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("aborts the temporary file when writing fails", async () => {
    const abort = vi.fn().mockResolvedValue(undefined);
    const write = vi.fn().mockRejectedValue(new Error("Disk full"));
    const close = vi.fn();
    vi.stubGlobal("window", {
      showSaveFilePicker: vi.fn().mockResolvedValue({
        createWritable: vi.fn().mockResolvedValue({ write, close, abort })
      })
    });

    await expect(saveFileAs(new Blob(["data"]), "draft.txt")).rejects.toThrow("Disk full");
    expect(abort).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it("aborts the temporary file when closing fails", async () => {
    const abort = vi.fn().mockResolvedValue(undefined);
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockRejectedValue(new Error("Close failed"));
    vi.stubGlobal("window", {
      showSaveFilePicker: vi.fn().mockResolvedValue({
        createWritable: vi.fn().mockResolvedValue({ write, close, abort })
      })
    });

    await expect(saveFileAs(new Blob(["data"]), "draft.txt")).rejects.toThrow("Close failed");
    expect(abort).toHaveBeenCalledTimes(1);
  });
});
