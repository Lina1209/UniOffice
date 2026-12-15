export function getUniqueSharedAssetName(name: string, existingNames: Iterable<string>): string {
  const used = new Set(Array.from(existingNames, value => value.toLocaleLowerCase()));
  if (!used.has(name.toLocaleLowerCase())) return name;
  const compoundExtension = [".unioffice.json", ".uniwriter.json", ".unipdf.json", ".uniphoto.json", ".univector.json", ".unilayout.json"]
    .find(extension => name.toLowerCase().endsWith(extension));
  const dot = name.lastIndexOf(".");
  const hasExtension = dot > 0;
  const stem = compoundExtension ? name.slice(0, -compoundExtension.length) : hasExtension ? name.slice(0, dot) : name;
  const extension = compoundExtension || (hasExtension ? name.slice(dot) : "");
  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${stem} (${index})${extension}`;
    if (!used.has(candidate.toLocaleLowerCase())) return candidate;
  }
  throw new Error("Не удалось подобрать уникальное имя файла.");
}
