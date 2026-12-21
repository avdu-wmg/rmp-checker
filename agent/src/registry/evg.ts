import { directCells } from "./dom";
import { HttpStatusError } from "./errors";
import { requireElement } from "./http";
import { buildQuery, clean, normalize, normalizeDate, normalizeForQuery } from "./normalize";
import type { EvgFacts, MissingPerson, RegistryFetcher } from "./types";

const EXACT_MATCH_LABEL = normalize("Точне");

// Column layout of table.evg__table (0-based):
//   2 - full name, 3 - birthday, 8 - match type (.evg__match-wrapper span)
const COL_FULL_NAME = 2;
const COL_BIRTHDAY = 3;
const COL_MATCH = 8;

export function buildEvgPath(person: MissingPerson): string {
  const query = buildQuery({
    pib: normalizeForQuery(person.lastName),
    missing_person__birthday: normalizeDate(person.birthday),
  });
  return `/evg/?${query}`;
}

export interface EvgParseResult {
  exactMatchFound: boolean;
  matchedFullName?: string;
}

/**
 * Looks for a row with the same full name, the same birthday and match type
 * "Точне". Throws LayoutChangedError if the results table is missing.
 */
export function parseEvgPage(doc: Document, person: MissingPerson): EvgParseResult {
  const table = requireElement(doc, "table.evg__table", "ЄВГ");

  const expectedName = normalize(
    `${clean(person.lastName)} ${clean(person.firstName)} ${clean(person.middleName)}`,
  );
  const expectedBirthday = normalizeDate(person.birthday);

  for (const row of table.querySelectorAll("tbody tr.evg__table-row")) {
    const cells = directCells(row);
    if (cells.length < 4) continue;

    const fullName = clean(cells[COL_FULL_NAME]?.textContent);
    const rowBirthday = normalizeDate(cells[COL_BIRTHDAY]?.textContent);
    const matchType = clean(
      cells[COL_MATCH]?.querySelector(".evg__match-wrapper span")?.textContent,
    );

    if (
      normalize(fullName) === expectedName &&
      rowBirthday === expectedBirthday &&
      normalize(matchType) === EXACT_MATCH_LABEL
    ) {
      return { exactMatchFound: true, matchedFullName: fullName };
    }
  }

  return { exactMatchFound: false };
}

export async function searchEvg(
  person: MissingPerson,
  fetchDocument: RegistryFetcher,
): Promise<EvgFacts> {
  try {
    const { doc } = await fetchDocument(buildEvgPath(person));
    return { status: "ok", ...parseEvgPage(doc, person) };
  } catch (error) {
    if (error instanceof HttpStatusError) {
      return { status: "http_error", httpStatus: error.status, exactMatchFound: false };
    }
    throw error;
  }
}

export function skippedEvg(): EvgFacts {
  return { status: "skipped", exactMatchFound: false };
}
