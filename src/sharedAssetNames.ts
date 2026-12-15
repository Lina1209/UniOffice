const MAX_SHARED_ASSET_NAME_LENGTH = 180;

export function getUniqueSharedAssetName(name: string, existingNames: Iterable<string>): string {
  const compoundExtension = [".unioffice.json", ".uniwriter.json", ".unipdf.json", ".uniphoto.json", ".univector.json", ".unilayout.json"]
    .find(extension => name.toLowerCase().endsWith(extension));
  const dot = name.lastIndexOf(".");
  const hasExtension = dot > 0;
  const originalStem = compoundExtension ? name.slice(0, -compoundExtension.length) : hasExtension ? name.slice(0, dot) : name;
  const extension = compoundExtension || (hasExtension ? name.slice(dot) : "");
  const safeExtension = extension.slice(-MAX_SHARED_ASSET_NAME_LENGTH + 1);
  const maxStemLength = Math.max(1, MAX_SHARED_ASSET_NAME_LENGTH - safeExtension.length);
  const stem = originalStem.slice(0, maxStemLength);
  const baseName = stem + safeExtension;
  const used = new Set(Array.from(existingNames, value => value.toLocaleLowerCase()));
  if (!used.has(baseName.toLocaleLowerCase())) return baseName;
  for (let index = 2; index < 10000; index += 1) {
    const suffix = ` (${index})`;
    const candidateStem = stem.slice(0, Math.max(1, MAX_SHARED_ASSET_NAME_LENGTH - safeExtension.length - suffix.length));
    const candidate = candidateStem + suffix + safeExtension;
    if (!used.has(candidate.toLocaleLowerCase())) return candidate;
  }
  throw new Error("Не удалось подобрать уникальное имя файла.");
}
