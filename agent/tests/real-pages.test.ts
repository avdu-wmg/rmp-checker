// Runs the parsers against anonymized real registry pages dropped into
// tests/fixtures/registry/real/ (git-ignored, see the README there).
// The kind of page is taken from the file name prefix. Without files the
// suite is skipped.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDndekcRows, parseTotal } from "../src/registry/dndekc";
import { directCells } from "../src/registry/dom";
import { parseEvgPage } from "../src/registry/evg";
import { looksLikeLoginPage } from "../src/registry/http";
import {
  countMissingRegisterRelatives,
  extractQuestionnaireFile,
  findMissingRegisterRecordLink,
  isMissingRegisterDetailDocument,
  missingRegisterRelativePath,
} from "../src/registry/missingRegister";
import { clean, normalize } from "../src/registry/normalize";
import type { MissingPerson, PersonName } from "../src/registry/types";

const REAL_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "registry", "real");

const KINDS = ["evg", "missing-search", "missing-card", "missing-relative", "dndekc"] as const;
type Kind = (typeof KINDS)[number];

function kindOf(file: string): Kind | null {
  // Longest prefix first so "missing-card" does not fall under "missing".
  return (
    [...KINDS].sort((a, b) => b.length - a.length).find((k) => file.startsWith(`${k}-`)) ?? null
  );
}

const files = existsSync(REAL_DIR)
  ? readdirSync(REAL_DIR)
      .filter((file) => file.endsWith(".html"))
      .sort()
  : [];
const byKind = new Map<Kind, string[]>(KINDS.map((kind) => [kind, []]));
const unknown: string[] = [];
for (const file of files) {
  const kind = kindOf(file);
  if (kind) byKind.get(kind)!.push(file);
  else unknown.push(file);
}

function load(file: string): Document {
  return new DOMParser().parseFromString(readFileSync(join(REAL_DIR, file), "utf8"), "text/html");
}

const DUMMY: MissingPerson = {
  lastName: "НЕІСНУЮЧИЙ",
  firstName: "ТЕСТ",
  middleName: "ТЕСТОВИЧ",
  birthday: "01.01.1900",
};

describe.skipIf(files.length === 0)("real registry pages", () => {
  it("every file follows the naming convention", () => {
    expect(unknown).toEqual([]);
  });

  describe.each(byKind.get("evg")!)("ЄВГ %s", (file) => {
    const doc = load(file);

    it("is not a login page and has the results table", () => {
      expect(looksLikeLoginPage(doc)).toBe(false);
      expect(doc.querySelector("table.evg__table")).not.toBeNull();
    });

    it("parses without throwing", () => {
      const result = parseEvgPage(doc, DUMMY);
      expect(result.exactMatchFound).toBe(false);
    });

    it("finds every 'Точне' row by its own name and birthday", () => {
      const rows = doc.querySelectorAll("table.evg__table tbody tr.evg__table-row");
      for (const row of rows) {
        const cells = directCells(row);
        const match = clean(cells[8]?.querySelector(".evg__match-wrapper span")?.textContent);
        if (normalize(match) !== normalize("Точне")) continue;

        const [lastName = "", firstName = "", ...rest] = clean(cells[2]?.textContent).split(" ");
        const person = {
          lastName,
          firstName,
          middleName: rest.join(" "),
          birthday: clean(cells[3]?.textContent),
        };
        expect(parseEvgPage(doc, person), `row ${clean(cells[2]?.textContent)}`).toMatchObject({
          exactMatchFound: true,
        });
      }
    });
  });

  describe.each(byKind.get("missing-search")!)("Реєстр зниклих, пошук %s", (file) => {
    const doc = load(file);

    it("is a results list, not a card", () => {
      expect(looksLikeLoginPage(doc)).toBe(false);
      expect(isMissingRegisterDetailDocument(doc, "/register/missing/?last_name=x")).toBe(false);
    });

    it("returns a structurally valid link result for both modes", () => {
      for (const allowNameVariation of [false, true]) {
        const result = findMissingRegisterRecordLink(doc, DUMMY, { allowNameVariation });
        expect(typeof result.found).toBe("boolean");
        expect(typeof result.ambiguous).toBe("boolean");
        expect(Number.isInteger(result.candidateCount)).toBe(true);
        expect(result.found).toBe(result.path !== "");
      }
    });
  });

  describe.each(byKind.get("missing-card")!)("Реєстр зниклих, картка %s", (file) => {
    const doc = load(file);

    it("is recognised as a card by its text alone", () => {
      expect(looksLikeLoginPage(doc)).toBe(false);
      expect(isMissingRegisterDetailDocument(doc, "")).toBe(true);
    });

    it("extracts the questionnaire flag without throwing", () => {
      const result = extractQuestionnaireFile(doc);
      expect(typeof result.found).toBe("boolean");
      if (result.found) expect(result.fileName).toMatch(/^анкета_/iu);
    });

    it("resolves the relatives tab", () => {
      const path = missingRegisterRelativePath(doc, "/register/missing/00000000/");
      expect(path).toMatch(/^\/register\/missing\/.+\/relative\/?$/u);
    });
  });

  describe.each(byKind.get("missing-relative")!)("Реєстр зниклих, родичі %s", (file) => {
    const doc = load(file);

    it("has the relatives table and counts rows", () => {
      expect(looksLikeLoginPage(doc)).toBe(false);
      expect(doc.querySelector("table.verify-list__table")).not.toBeNull();
      expect(countMissingRegisterRelatives(doc)).toBeGreaterThanOrEqual(0);
    });
  });

  describe.each(byKind.get("dndekc")!)("ДНДЕКЦ %s", (file) => {
    const doc = load(file);

    it("is not a login page and parses with a non-matching owner", () => {
      expect(looksLikeLoginPage(doc)).toBe(false);
      expect(parseDndekcRows(doc, DUMMY)).toEqual([]);
      const total = parseTotal(doc);
      expect(total === null || Number.isInteger(total)).toBe(true);
    });

    it("parses each row when queried by its own owner name", () => {
      const rows = doc.querySelectorAll(
        "table.verify-dndekc__table tbody tr.verify-dndekc__table-row",
      );
      for (const row of rows) {
        const cells = directCells(row);
        if (cells.length < 8) continue;
        const owner: PersonName = {
          lastName: clean(cells[3]?.textContent),
          firstName: clean(cells[4]?.textContent),
          middleName: clean(cells[5]?.textContent),
        };
        const parsed = parseDndekcRows(doc, owner);
        expect(parsed.length).toBeGreaterThan(0);
        for (const candidate of parsed) {
          expect(candidate.cardNumber).not.toBe("");
          expect(typeof candidate.erdr).toBe("string");
          expect(typeof candidate.hasMatch).toBe("boolean");
          expect(typeof candidate.iconCard).toBe("boolean");
          expect(typeof candidate.rowArchived).toBe("boolean");
        }
      }
    });
  });
});
