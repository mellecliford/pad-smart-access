export type Lang = "en" | "fr";

export function langFromTags(tags: string[]): Lang {
  for (const raw of tags) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    const primary = t.split(/[-_;,]/)[0];
    if (primary === "fr" || t.startsWith("fr")) return "fr";
    if (primary === "en" || t.startsWith("en")) return "en";
  }
  return "fr";
}

export function langFromAcceptLanguage(header: string | null | undefined): Lang {
  const tags = (header ?? "")
    .split(",")
    .map((part) => part.split(";")[0]?.trim() ?? "")
    .filter(Boolean);
  return langFromTags(tags);
}
