// Missing persons register (/register/missing/).
//
// Flow, as in legacy v4.3.16:
//   1. Strict search: birth_date + last_name + first/middle name (icontains).
//   2. If no single record card was identified, fallback search by
//      birth_date + last_name only, allowing first/middle name variations
//      (e.g. "Генадій" in the spreadsheet vs "Геннадій" in the registry).
//   3. On the record card look for a file whose name starts with "АНКЕТА_".
//      The name inside the file name is intentionally NOT compared.
//   4. If there is no questionnaire, open the "Родичі" tab (relative/) and
//      count relatives rows.

import { REGISTRY_ORIGIN } from "../shared/constants";
import { safeDecodeURIComponent, trimTrailingSlashes } from "./dom";
import { HttpStatusError } from "./errors";
import { assertAuthenticated } from "./http";
import { buildQuery, clean, normalize, normalizeDate } from "./normalize";
import type {
  FetchedDocument,
  MissingPerson,
  MissingRegisterFacts,
  RegistryFetcher,
} from "./types";

const LIST_PATH = "/register/missing/";
const DETAIL_PATH_RE = /^\/register\/missing\/[^/]+$/u;
const QUESTIONNAIRE_PREFIX_RE = /^анкета_/iu;

// Legacy compared the normalized page text against a literal "id реєстрового
// запису" written with a Latin "i", but normalize() turns Latin I/i into
// Cyrillic І/і, so that check could never match and only the URL fallback
// worked. Normalizing the marker the same way fixes it.
const DETAIL_MARKER = normalize("ID реєстрового запису");
const RELATIVES_TAB_LABEL = normalize("Родичі");

export interface MissingRegisterOptions {
  origin?: string;
}

// ---------------------------------------------------------------------------
// Query building
// ---------------------------------------------------------------------------

export function buildStrictSearchPath(person: MissingPerson): string {
  return `${LIST_PATH}?${buildQuery({
    birth_date: normalizeDate(person.birthday),
    last_name: clean(person.lastName),
    first_name_ukr__icontains: clean(person.firstName),
    middle_name_ukr__icontains: clean(person.middleName),
  })}`;
}

export function buildFallbackSearchPath(person: MissingPerson): string {
  return `${LIST_PATH}?${buildQuery({
    birth_date: normalizeDate(person.birthday),
    last_name: clean(person.lastName),
  })}`;
}

// ---------------------------------------------------------------------------
// Questionnaire ("АНКЕТА_...") detection
// ---------------------------------------------------------------------------

function fileLeaf(value: string): string {
  return safeDecodeURIComponent(value).split(/[?#]/u)[0]!.split(/[\\/]/u).pop()?.trim() ?? "";
}

export function looksLikeQuestionnaireFile(value: unknown): boolean {
  const text = clean(value);
  if (!text) return false;
  const decoded = safeDecodeURIComponent(text);
  return QUESTIONNAIRE_PREFIX_RE.test(fileLeaf(text)) || /(?:^|\s)анкета_/iu.test(decoded);
}

export interface QuestionnaireResult {
  found: boolean;
  fileName: string;
}

export function extractQuestionnaireFile(doc: Document): QuestionnaireResult {
  const selector =
    "a[href], [download], [data-href], [data-file], [data-url], iframe[src], object[data], embed[src]";

  for (const element of doc.querySelectorAll(selector)) {
    const values = [
      element.textContent,
      element.getAttribute("download"),
      element.getAttribute("href"),
      element.getAttribute("data-href"),
      element.getAttribute("data-file"),
      element.getAttribute("data-url"),
      element.getAttribute("src"),
      element.getAttribute("data"),
    ];

    for (const value of values) {
      const text = clean(value);
      if (!text || !looksLikeQuestionnaireFile(text)) continue;
      return { found: true, fileName: fileLeaf(text) || text };
    }
  }

  // Fallback: literal prefix in the visible text.
  const bodyText = clean(doc.documentElement?.textContent ?? "");
  const textMatch = bodyText.match(/(?:^|\s)(анкета_[^\s<>"']+)/iu);
  if (textMatch?.[1]) {
    return { found: true, fileName: clean(textMatch[1]) };
  }

  // Last resort: the name only exists in raw HTML/attributes.
  const html = doc.documentElement?.innerHTML ?? "";
  const htmlMatch = html.match(/анкета_[^<>"']+/iu);
  if (htmlMatch) {
    return { found: true, fileName: clean(htmlMatch[0]) };
  }

  return { found: false, fileName: "" };
}

// ---------------------------------------------------------------------------
// Search results list -> record card
// ---------------------------------------------------------------------------

export function isMissingRegisterDetailDocument(
  doc: Document,
  finalUrl: string,
  options: MissingRegisterOptions = {},
): boolean {
  const pageText = normalize(doc.documentElement?.textContent ?? "");
  if (pageText.includes(DETAIL_MARKER)) return true;

  // The list lives at /register/missing/, a card at a child path of it.
  try {
    const url = new URL(finalUrl, options.origin ?? REGISTRY_ORIGIN);
    const path = trimTrailingSlashes(url.pathname);
    return path.startsWith(LIST_PATH) && path !== trimTrailingSlashes(LIST_PATH);
  } catch {
    return false;
  }
}

/** Resolves a link value to a same-origin record path, or "" if it is not one. */
export function missingRegisterDetailPath(value: unknown, origin = REGISTRY_ORIGIN): string {
  const text = clean(value);
  if (!text) return "";

  try {
    const url = new URL(text, new URL(LIST_PATH, origin));
    if (url.origin !== origin) return "";
    const path = trimTrailingSlashes(url.pathname);
    if (!path.startsWith(LIST_PATH) || path === trimTrailingSlashes(LIST_PATH)) return "";
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

function isCanonicalDetailPath(path: string, origin: string): boolean {
  try {
    return DETAIL_PATH_RE.test(trimTrailingSlashes(new URL(path, origin).pathname));
  } catch {
    return false;
  }
}

function targetFromElement(element: Element, origin: string): string {
  const direct = ["href", "data-href", "data-url", "data-link", "data-path"].map((name) =>
    element.getAttribute(name),
  );
  for (const value of direct) {
    const path = missingRegisterDetailPath(value, origin);
    if (path) return path;
  }

  // Rows that open the card via inline onclick: only take string literals
  // that resolve into /register/missing/, nothing is executed.
  const onclick = clean(element.getAttribute("onclick"));
  if (onclick) {
    for (const match of onclick.matchAll(/["']([^"']+)["']/gu)) {
      const path = missingRegisterDetailPath(match[1], origin);
      if (path) return path;
    }
  }
  return "";
}

/** Smallest ancestor holding one search result (row, list item, card). */
function candidateContext(element: Element, origin: string): Element {
  const preferred = element.closest(
    "tr, [role='row'], li, article, .table-row, .list-row, .card, [data-row]",
  );
  if (preferred) return preferred;

  let current: Element | null = element;
  for (let depth = 0; depth < 5 && current?.parentElement; depth += 1) {
    current = current.parentElement;
    if (current === element.ownerDocument.body) break;
    if (missingRegisterDetailPath(current.getAttribute("data-href"), origin)) return current;
  }
  return element.parentElement ?? element;
}

function textHasFullName(text: string, person: MissingPerson): boolean {
  const normalizedText = normalize(text);
  const parts = [person.lastName, person.firstName, person.middleName]
    .map((value) => normalize(value))
    .filter(Boolean);
  return parts.length === 3 && parts.every((part) => normalizedText.includes(part));
}

function textHasSurname(text: string, person: MissingPerson): boolean {
  const surname = normalize(person.lastName);
  return Boolean(surname) && normalize(text).includes(surname);
}

function textHasBirthday(text: string, person: MissingPerson): boolean {
  const birthday = normalizeDate(person.birthday);
  if (!birthday) return false;
  const [day, month, year] = birthday.split(".");
  const variants = [
    birthday,
    `${day}/${month}/${year}`,
    `${day}-${month}-${year}`,
    `${year}-${month}-${day}`,
  ];
  const normalizedText = clean(text);
  return variants.some((variant) => normalizedText.includes(variant));
}

interface LinkCandidate {
  path: string;
  score: number;
  birthdayMatch: boolean;
}

export interface RecordLinkResult {
  found: boolean;
  ambiguous: boolean;
  candidateCount: number;
  path: string;
}

/**
 * Picks the record card link for the person from a search results page.
 * Never chooses a random record when several candidates score the same.
 */
export function findMissingRegisterRecordLink(
  doc: Document,
  person: MissingPerson,
  options: MissingRegisterOptions & { allowNameVariation?: boolean } = {},
): RecordLinkResult {
  const origin = options.origin ?? REGISTRY_ORIGIN;
  const allowNameVariation = Boolean(options.allowNameVariation);
  const expectedFullName = normalize(`${person.lastName} ${person.firstName} ${person.middleName}`);
  const byPath = new Map<string, LinkCandidate>();

  for (const element of doc.querySelectorAll(
    "a[href], [data-href], [data-url], [data-link], [data-path], [onclick]",
  )) {
    const path = targetFromElement(element, origin);
    if (!path) continue;

    const context = candidateContext(element, origin);
    const combinedText = clean(`${clean(context.textContent)} ${clean(element.textContent)}`);

    const exactNameMatch = textHasFullName(combinedText, person);
    const surnameMatch = textHasSurname(combinedText, person);
    const birthdayMatch = textHasBirthday(combinedText, person);

    if (allowNameVariation ? !surnameMatch : !exactNameMatch) continue;

    const exactFullNameInText = normalize(combinedText).includes(expectedFullName);
    const score =
      10 +
      (surnameMatch ? 10 : 0) +
      (birthdayMatch ? 20 : 0) +
      (exactNameMatch ? 20 : 0) +
      (exactFullNameInText ? 5 : 0) +
      (isCanonicalDetailPath(path, origin) ? 20 : 0);

    const existing = byPath.get(path);
    if (!existing || score > existing.score) {
      byPath.set(path, { path, score, birthdayMatch });
    }
  }

  const candidates = [...byPath.values()].sort((a, b) => b.score - a.score);
  if (candidates.length === 0) {
    return { found: false, ambiguous: false, candidateCount: 0, path: "" };
  }

  // A birthday shown in the result row is the most reliable criterion.
  const birthdayMatches = candidates.filter((candidate) => candidate.birthdayMatch);
  if (birthdayMatches.length === 1) {
    return {
      found: true,
      ambiguous: false,
      candidateCount: candidates.length,
      path: birthdayMatches[0]!.path,
    };
  }
  if (birthdayMatches.length > 1) {
    const [first, second] = birthdayMatches as [LinkCandidate, LinkCandidate];
    return first.score > second.score
      ? { found: true, ambiguous: false, candidateCount: birthdayMatches.length, path: first.path }
      : { found: false, ambiguous: true, candidateCount: birthdayMatches.length, path: "" };
  }

  // The server already filtered by birth_date; if the date is not rendered,
  // only follow an unambiguous best candidate.
  const [first, second] = candidates;
  if (!second || first!.score > second.score) {
    return { found: true, ambiguous: false, candidateCount: candidates.length, path: first!.path };
  }
  return { found: false, ambiguous: true, candidateCount: candidates.length, path: "" };
}

// ---------------------------------------------------------------------------
// Record card -> relatives tab
// ---------------------------------------------------------------------------

export function missingRegisterRelativePath(
  doc: Document,
  recordUrl: string,
  options: MissingRegisterOptions = {},
): string {
  const origin = options.origin ?? REGISTRY_ORIGIN;
  let baseUrl: URL;
  try {
    baseUrl = new URL(recordUrl || LIST_PATH, origin);
  } catch {
    baseUrl = new URL(LIST_PATH, origin);
  }

  // Usual markup: <a class="tabs-button-link-white" href="relative/">Родичі</a>
  for (const anchor of doc.querySelectorAll("a[href]")) {
    const href = clean(anchor.getAttribute("href"));
    if (!href) continue;
    try {
      const url = new URL(href, baseUrl);
      if (url.origin !== origin) continue;
      const isRelativePath = /\/relative$/u.test(trimTrailingSlashes(url.pathname));
      const isRelativeTab = normalize(anchor.textContent).includes(RELATIVES_TAB_LABEL);
      if (isRelativePath && isRelativeTab) return `${url.pathname}${url.search}`;
    } catch {
      // ignore malformed href
    }
  }

  // Fallback: the tab got renamed but the card has the canonical path.
  const recordPath = trimTrailingSlashes(baseUrl.pathname);
  if (DETAIL_PATH_RE.test(recordPath)) return `${recordPath}/relative/`;

  return "";
}

export function countMissingRegisterRelatives(doc: Document): number {
  const table = doc.querySelector("table.verify-list__table");
  if (!table) return 0;
  return table.querySelectorAll("tbody tr.verify-list__table-row, tbody tr[data-href]").length;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

type PartialFacts = Omit<MissingRegisterFacts, "status" | "httpStatus" | "fallbackUsed">;

async function inspectDetail(
  fetched: FetchedDocument,
  fetchDocument: RegistryFetcher,
  candidateCount: number,
  options: MissingRegisterOptions,
): Promise<PartialFacts> {
  const base: PartialFacts = {
    recordFound: true,
    ambiguous: false,
    candidateCount,
    questionnaireFound: false,
    relativesChecked: false,
    relativesCount: 0,
  };

  if (extractQuestionnaireFile(fetched.doc).found) {
    // Questionnaire found: the relatives tab is not opened.
    return { ...base, questionnaireFound: true };
  }

  const relativePath = missingRegisterRelativePath(fetched.doc, fetched.finalUrl, options);
  if (!relativePath) return base;

  const relatives = await fetchDocument(relativePath);
  assertAuthenticated(relatives);
  return {
    ...base,
    relativesChecked: true,
    relativesCount: countMissingRegisterRelatives(relatives.doc),
  };
}

async function openSearchResult(
  fetched: FetchedDocument,
  person: MissingPerson,
  fetchDocument: RegistryFetcher,
  options: MissingRegisterOptions & { allowNameVariation: boolean },
): Promise<PartialFacts> {
  assertAuthenticated(fetched);

  // The registry may redirect a search with a single hit straight to the card.
  if (isMissingRegisterDetailDocument(fetched.doc, fetched.finalUrl, options)) {
    return inspectDetail(fetched, fetchDocument, 1, options);
  }

  const link = findMissingRegisterRecordLink(fetched.doc, person, options);
  if (!link.found) {
    return {
      recordFound: false,
      ambiguous: link.ambiguous,
      candidateCount: link.candidateCount,
      questionnaireFound: false,
      relativesChecked: false,
      relativesCount: 0,
    };
  }

  const detail = await fetchDocument(link.path);
  assertAuthenticated(detail);
  return inspectDetail(
    { doc: detail.doc, finalUrl: detail.finalUrl || link.path },
    fetchDocument,
    link.candidateCount,
    options,
  );
}

export async function searchMissingRegister(
  person: MissingPerson,
  fetchDocument: RegistryFetcher,
  options: MissingRegisterOptions = {},
): Promise<MissingRegisterFacts> {
  try {
    const strict = await openSearchResult(
      await fetchDocument(buildStrictSearchPath(person)),
      person,
      fetchDocument,
      { ...options, allowNameVariation: false },
    );
    if (strict.recordFound) {
      return { status: "ok", fallbackUsed: false, ...strict };
    }

    const fallback = await openSearchResult(
      await fetchDocument(buildFallbackSearchPath(person)),
      person,
      fetchDocument,
      { ...options, allowNameVariation: true },
    );
    return { status: "ok", fallbackUsed: true, ...fallback };
  } catch (error) {
    if (error instanceof HttpStatusError) {
      return { ...skippedMissingRegister(), status: "http_error", httpStatus: error.status };
    }
    throw error;
  }
}

export function skippedMissingRegister(): MissingRegisterFacts {
  return {
    status: "skipped",
    recordFound: false,
    ambiguous: false,
    candidateCount: 0,
    fallbackUsed: false,
    questionnaireFound: false,
    relativesChecked: false,
    relativesCount: 0,
  };
}
