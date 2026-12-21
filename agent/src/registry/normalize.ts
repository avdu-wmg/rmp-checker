// Text normalization helpers ported from legacy content.js (v4.3.16).
// Keep behaviour identical unless a change is intentional and covered by tests:
// the server-side comparisons were tuned against the same rules.

const INVISIBLE_CHARS = /[\u200B-\u200D\u2060\uFEFF]/gu;
const APOSTROPHE_VARIANTS = /[\u02BC\u02BB\u2018\u2019\u201A\u201B\u0060\u00B4\uFF07]/gu;

// Latin letters that look like Cyrillic ones and regularly sneak into names
// typed in Excel (most often I/i instead of І/і).
const LATIN_LOOKALIKES: Record<string, string> = {
  I: "І",
  i: "і",
  A: "А",
  a: "а",
  C: "С",
  c: "с",
  E: "Е",
  e: "е",
  H: "Н",
  h: "н",
  K: "К",
  k: "к",
  M: "М",
  m: "м",
  O: "О",
  o: "о",
  P: "Р",
  p: "р",
  T: "Т",
  t: "т",
  X: "Х",
  x: "х",
  Y: "У",
  y: "у",
};
const LATIN_LOOKALIKE_RE = new RegExp(`[${Object.keys(LATIN_LOOKALIKES).join("")}]`, "gu");

/** NFKC, strip zero-width chars, NBSP -> space, collapse whitespace, trim. */
export function clean(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(INVISIBLE_CHARS, "")
    .replace(/\u00A0/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Normalizes a name coming from a spreadsheet: unifies apostrophes to U+0027
 * (the registry does not recognise ʼ ’ ` etc.) and replaces Latin look-alikes
 * with Cyrillic letters.
 */
export function normalizeNameInput(value: unknown): string {
  // Apostrophes are unified *before* clean(): NFKC decomposes U+00B4 (´) into
  // a space + combining accent, so legacy (which did it after) missed it.
  return clean(String(value ?? "").replace(APOSTROPHE_VARIANTS, "'"))
    .replace(APOSTROPHE_VARIANTS, "'")
    .replace(LATIN_LOOKALIKE_RE, (ch) => LATIN_LOOKALIKES[ch] ?? ch);
}

/** Comparison key: normalized name input, lower-cased with the Ukrainian locale. */
export function normalize(value: unknown): string {
  return normalizeNameInput(value).toLocaleLowerCase("uk-UA");
}

/** Identifier comparison key: cleaned and with all whitespace removed. */
export function normalizeId(value: unknown): string {
  return clean(value).replace(/\s+/gu, "");
}

/**
 * Value for `icontains` query params. The apostrophe is dropped entirely
 * because the registry filters it literally and misses records whose
 * apostrophe differs at the DB level. Exact comparison happens afterwards via
 * normalize() on the parsed results.
 */
export function normalizeForQuery(value: unknown): string {
  return normalizeNameInput(value).replace(/'/gu, "");
}

/**
 * Brings a date to DD.MM.YYYY. The server already sends normalized birthdays;
 * this is still used for dates parsed out of registry pages.
 */
export function normalizeDate(value: unknown): string {
  // Excel sometimes stores date strings with a leading apostrophe.
  let text = clean(value).replace(/^'+/u, "");

  // "24.03 1986" -> "24.03.1986"
  text = text.replace(/^(\d{1,2}[./-]\d{1,2})\s+(\d{4})$/u, "$1.$2");

  let match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/u.exec(text);
  if (match) {
    return `${match[1]!.padStart(2, "0")}.${match[2]!.padStart(2, "0")}.${match[3]}`;
  }

  match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/u.exec(text);
  if (match) {
    return `${match[3]!.padStart(2, "0")}.${match[2]!.padStart(2, "0")}.${match[1]}`;
  }

  return text;
}

/**
 * Builds a query string, skipping empty values. Values are cleaned and encoded
 * with encodeURIComponent so a trailing space never turns into a stray "+".
 */
export function buildQuery(parameters: Record<string, string | null | undefined>): string {
  return Object.entries(parameters)
    .filter(([, value]) => value !== null && value !== undefined && clean(value) !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(clean(value))}`)
    .join("&");
}

/** De-duplicates values by their normalizeId() key, keeping first-seen order. */
export function uniqueClean(values: Iterable<unknown>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = clean(value);
    const key = normalizeId(text);
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}
