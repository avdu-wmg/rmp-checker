// dndekc register (/dndekc/): cards where the person is the owner.
//
// 1. Collect all rows whose last/first/middle name equal the owner exactly,
//    following pagination (?page=N) until a page adds nothing new or #total
//    is reached.
// 2. Determine the archive status with two extra queries (is_archive=True and
//    is_archive=False). The icon in the filter toolbar is global and is NOT
//    treated as a status of a particular row.
//
// The server decides how candidates turn into the K/L/R/S/T columns
// (e.g. "Потребує перевірки" for several cards, ordering by the KP number).

import { DNDEKC_MAX_PAGES } from "../shared/constants";
import { directCells, hasIcon } from "./dom";
import { AuthRequiredError, HttpStatusError } from "./errors";
import { requireElement } from "./http";
import { buildQuery, clean, normalize, normalizeForQuery, normalizeId } from "./normalize";
import type { DndekcCandidate, DndekcFacts, Owner, PersonName, RegistryFetcher } from "./types";

const ROW_SELECTOR = "tbody tr.verify-dndekc__table-row";
const CARD_LINK_SELECTOR = '[data-href^="/dndekc/"]';
const YES = normalize("Так");

// Column layout of table.verify-dndekc__table (0-based):
//   0 - card number (link with data-href), 2 - ERDR number,
//   3/4/5 - last/first/middle name, 6 - "Наявність збігу", 8 - match type
const COL_CARD = 0;
const COL_ERDR = 2;
const COL_LAST = 3;
const COL_FIRST = 4;
const COL_MIDDLE = 5;
const COL_HAS_MATCH = 6;
const MIN_CELLS = 8;

/** Row as parsed from the page; `href` is only used for de-duplication. */
export interface ParsedDndekcRow extends Omit<DndekcCandidate, "archived"> {
  href: string;
}

export function candidateKey(
  candidate: Pick<ParsedDndekcRow, "href" | "cardNumber" | "erdr">,
): string {
  return (
    clean(candidate.href) || `${normalizeId(candidate.cardNumber)}|${normalizeId(candidate.erdr)}`
  );
}

export function buildDndekcPath(owner: PersonName, archive: boolean | null, page = 1): string {
  const params: Record<string, string> = {
    ownerLastName__icontains: normalizeForQuery(owner.lastName),
    ownerFirstName__icontains: normalizeForQuery(owner.firstName),
    ownerMiddleName__icontains: normalizeForQuery(owner.middleName),
  };
  if (archive !== null) params.is_archive = archive ? "True" : "False";
  if (page > 1) params.page = String(page);
  return `/dndekc/?${buildQuery(params)}`;
}

/** Parses rows of one results page, keeping only exact full-name matches. */
export function parseDndekcRows(doc: Document, owner: PersonName): ParsedDndekcRow[] {
  const table = requireElement(doc, "table.verify-dndekc__table", "ДНДЕКЦ");
  const expected = {
    lastName: normalize(owner.lastName),
    firstName: normalize(owner.firstName),
    middleName: normalize(owner.middleName),
  };

  const rows: ParsedDndekcRow[] = [];
  for (const row of table.querySelectorAll(ROW_SELECTOR)) {
    const cells = directCells(row);
    if (cells.length < MIN_CELLS) continue;

    const lastName = clean(cells[COL_LAST]?.textContent);
    const firstName = clean(cells[COL_FIRST]?.textContent);
    const middleName = clean(cells[COL_MIDDLE]?.textContent);
    if (
      normalize(lastName) !== expected.lastName ||
      normalize(firstName) !== expected.firstName ||
      normalize(middleName) !== expected.middleName
    ) {
      continue;
    }

    const cardCell = cells[COL_CARD];
    rows.push({
      href: clean(row.querySelector(CARD_LINK_SELECTOR)?.getAttribute("data-href")),
      // `||` on purpose: an empty link text falls back to the whole cell (legacy).
      cardNumber: clean(
        cardCell?.querySelector(CARD_LINK_SELECTOR)?.textContent || cardCell?.textContent,
      ),
      erdr: clean(cells[COL_ERDR]?.textContent),
      lastName,
      firstName,
      middleName,
      hasMatch: normalize(cells[COL_HAS_MATCH]?.textContent) === YES,
      // Only icons inside this row count; toolbar icons are not per-record.
      iconCard: hasIcon(row, "icon-card"),
      rowArchived: hasIcon(row, "icon-ack"),
    });
  }
  return rows;
}

export function countTableRows(doc: Document): number {
  return doc.querySelectorAll(`table.verify-dndekc__table ${ROW_SELECTOR}`).length;
}

/** Value of #total on the page, or null if absent/unparseable. */
export function parseTotal(doc: Document): number | null {
  const parsed = Number.parseInt(clean(doc.querySelector("#total")?.textContent), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/** True if the page confirms the archive filter we asked for. */
export function archiveCheckboxIsChecked(doc: Document, archive: boolean): boolean {
  const input = doc.querySelector<HTMLInputElement>(
    archive ? "#archive-dndekc" : "#no-archive-dndekc",
  );
  return Boolean(
    input &&
    (input.checked ||
      input.hasAttribute("checked") ||
      normalize(input.getAttribute("aria-checked")) === "true"),
  );
}

export interface CollectResult {
  candidates: ParsedDndekcRow[];
  /** Page reported the archive checkbox as checked (only for archive !== null). */
  acknowledgedArchiveFilter: boolean;
}

export async function collectDndekcRows(
  owner: PersonName,
  archive: boolean | null,
  fetchDocument: RegistryFetcher,
): Promise<CollectResult> {
  const candidates: ParsedDndekcRow[] = [];
  const seen = new Set<string>();
  let acknowledgedArchiveFilter = false;
  let total: number | null = null;

  // If ?page is ignored and the same page comes back, the "nothing new"
  // check below stops the loop.
  for (let page = 1; page <= DNDEKC_MAX_PAGES; page += 1) {
    const { doc } = await fetchDocument(buildDndekcPath(owner, archive, page));
    const pageRows = parseDndekcRows(doc, owner);

    if (archive !== null && archiveCheckboxIsChecked(doc, archive)) {
      acknowledgedArchiveFilter = true;
    }
    // Legacy keeps looking for #total until some page provides it.
    if (total === null) total = parseTotal(doc);

    let added = 0;
    for (const row of pageRows) {
      const key = candidateKey(row);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      candidates.push(row);
      added += 1;
    }

    // NOTE: legacy compares the number of *matching* rows with #total (which
    // counts all icontains hits), so for partial-name hits it pages until a
    // page adds nothing. Kept as is; it only costs an extra request.
    if (countTableRows(doc) === 0 || added === 0 || (total !== null && seen.size >= total)) {
      break;
    }
  }

  return { candidates, acknowledgedArchiveFilter };
}

function setsEqual<T>(left: Set<T>, right: Set<T>): boolean {
  if (left.size !== right.size) return false;
  for (const value of left) if (!right.has(value)) return false;
  return true;
}

/**
 * Pure part of the archive check: decides `archived` for each base row given
 * the results of the is_archive=True / is_archive=False queries. Falls back
 * to the per-row #icon-ack when the filter does not look effective.
 */
export function resolveArchiveStatus(
  base: ParsedDndekcRow[],
  archivedResult: CollectResult,
  activeResult: CollectResult,
): DndekcCandidate[] {
  const baseKeys = new Set(base.map(candidateKey));
  const archivedKeys = new Set(archivedResult.candidates.map(candidateKey));
  const activeKeys = new Set(activeResult.candidates.map(candidateKey));

  const bothReturnedBase = setsEqual(archivedKeys, baseKeys) && setsEqual(activeKeys, baseKeys);
  const allBaseCovered = [...baseKeys].every((key) => archivedKeys.has(key) || activeKeys.has(key));
  const overlap = [...archivedKeys].some((key) => activeKeys.has(key));

  const filteringEffective =
    (archivedResult.acknowledgedArchiveFilter && activeResult.acknowledgedArchiveFilter) ||
    (allBaseCovered && !bothReturnedBase && !overlap);

  return base.map((row) => {
    const key = candidateKey(row);
    let archived = row.rowArchived;
    if (filteringEffective) {
      if (archivedKeys.has(key) && !activeKeys.has(key)) archived = true;
      else if (activeKeys.has(key) && !archivedKeys.has(key)) archived = false;
    }
    return toCandidate(row, archived);
  });
}

function toCandidate(row: ParsedDndekcRow, archived: boolean): DndekcCandidate {
  // Drop `href`: it is an internal de-duplication key, not part of the facts.
  const { href: _href, ...rest } = row;
  return { ...rest, archived };
}

async function applyArchiveStatus(
  owner: PersonName,
  base: ParsedDndekcRow[],
  fetchDocument: RegistryFetcher,
): Promise<DndekcCandidate[]> {
  try {
    const archivedResult = await collectDndekcRows(owner, true, fetchDocument);
    const activeResult = await collectDndekcRows(owner, false, fetchDocument);
    return resolveArchiveStatus(base, archivedResult, activeResult);
  } catch (error) {
    // An expired session must still stop the task; anything else just means
    // we fall back to the per-row icon (legacy behaviour).
    if (error instanceof AuthRequiredError) throw error;
    console.warn("[rmp-agent] archive status check failed, using row icons", error);
    return base.map((row) => toCandidate(row, row.rowArchived));
  }
}

export async function searchDndekc(
  owner: Owner,
  fetchDocument: RegistryFetcher,
): Promise<DndekcFacts> {
  try {
    const base = await collectDndekcRows(owner, null, fetchDocument);
    if (base.candidates.length === 0) {
      return { status: "ok", candidates: [] };
    }
    const candidates = await applyArchiveStatus(owner, base.candidates, fetchDocument);
    return { status: "ok", candidates };
  } catch (error) {
    if (error instanceof HttpStatusError) {
      return { status: "http_error", httpStatus: error.status, candidates: [] };
    }
    throw error;
  }
}

export function skippedDndekc(): DndekcFacts {
  return { status: "skipped", candidates: [] };
}
