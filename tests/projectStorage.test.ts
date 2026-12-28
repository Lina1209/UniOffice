import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadLocalProject, saveLocalProject, takeLocalProject, updateLocalProject } from "../src/projectStorage";

function clearDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("unioffice-projects");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion was blocked by an open connection."));
  });
}

describe("projectStorage", () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  it("saves and restores a project record", async () => {
    const project = { title: "Тестовый документ", version: 1 };
    await saveLocalProject("writer:test", project);
    await expect(loadLocalProject("writer:test")).resolves.toEqual(project);
  });

  it("keeps the newest value when several autosaves are requested concurrently", async () => {
    const writes = Array.from({ length: 30 }, (_, version) =>
      saveLocalProject("writer:autosave", { version })
    );
    await Promise.all(writes);
    await expect(loadLocalProject<{ version: number }>("writer:autosave")).resolves.toEqual({ version: 29 });
  });

  it("serializes concurrent updates without losing changes", async () => {
    await saveLocalProject("counter", { value: 0 });
    await Promise.all(
      Array.from({ length: 24 }, () =>
        updateLocalProject<{ value: number }>("counter", current => ({
          value: (current?.value ?? 0) + 1
        }))
      )
    );
    await expect(loadLocalProject("counter")).resolves.toEqual({ value: 24 });
  });

  it("atomically takes a record only for the matching consumer", async () => {
    await saveLocalProject("handoff", { target: "photo", name: "portrait.png" });
    await expect(takeLocalProject<{ target: string; name: string }>("handoff", value => value?.target === "vector")).resolves.toBeNull();
    await expect(loadLocalProject("handoff")).resolves.toEqual({ target: "photo", name: "portrait.png" });
    await expect(takeLocalProject<{ target: string; name: string }>("handoff", value => value?.target === "photo")).resolves.toEqual({ target: "photo", name: "portrait.png" });
    await expect(loadLocalProject("handoff")).resolves.toBeNull();
  });


  it("orders updates and takes with saves for the same key", async () => {
    await saveLocalProject("mixed-writes", { value: 0 });
    const update = updateLocalProject<{ value: number }>("mixed-writes", current => ({ value: (current?.value ?? 0) + 1 }));
    const save = saveLocalProject("mixed-writes", { value: 10 });
    await Promise.all([update, save]);
    await expect(loadLocalProject("mixed-writes")).resolves.toEqual({ value: 10 });

    const take = takeLocalProject<{ value: number }>("mixed-writes");
    const laterSave = saveLocalProject("mixed-writes", { value: 20 });
    await Promise.all([take, laterSave]);
    await expect(loadLocalProject("mixed-writes")).resolves.toEqual({ value: 20 });
  });

  it("does not overwrite a record when an update callback fails", async () => {
    await saveLocalProject("protected", { value: "original" });
    await expect(
      updateLocalProject<{ value: string }>("protected", () => {
        throw new Error("intentional test failure");
      })
    ).rejects.toThrow("intentional test failure");
    await expect(loadLocalProject("protected")).resolves.toEqual({ value: "original" });
  });
});
