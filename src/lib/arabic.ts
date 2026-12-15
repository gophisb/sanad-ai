/** Arabic text helpers: normalisation + keyword matching without any dependency. */

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function normalizeArabic(input: string): string {
  return input
    .replace(DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىئ]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Substring match on normalised text — works well for Arabic morphology. */
export function mentions(normalizedText: string, keywords: string[]): boolean {
  return keywords.some((keyword) => {
    const needle = normalizeArabic(keyword);
    return needle.length > 0 && normalizedText.includes(needle);
  });
}

export function findKeyword(normalizedText: string, keywords: string[]): string | null {
  for (const keyword of keywords) {
    const needle = normalizeArabic(keyword);
    if (needle.length > 0 && normalizedText.includes(needle)) return keyword;
  }
  return null;
}

export function firstLine(text: string, max = 90): string {
  const line = text.split("\n").find((item) => item.trim().length > 0) ?? text;
  const trimmed = line.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

export function slugify(text: string): string {
  const normalized = normalizeArabic(text)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return normalized.length > 0 ? normalized.slice(0, 40) : "report";
}

/** Normalised search tokens: drops the Arabic definite article on longer words. */
export function searchTokens(text: string): string[] {
  return normalizeArabic(text)
    .split(" ")
    .map((token) => (token.length > 4 && token.startsWith("ال") ? token.slice(2) : token))
    .filter((token) => token.length >= 2);
}
