import { describe, expect, it } from "vitest";
import { HttpStatusError } from "../src/registry/errors";
import {
  buildFallbackSearchPath,
  buildStrictSearchPath,
  countMissingRegisterRelatives,
  extractQuestionnaireFile,
  findMissingRegisterRecordLink,
  isMissingRegisterDetailDocument,
  looksLikeQuestionnaireFile,
  missingRegisterRelativePath,
  searchMissingRegister,
} from "../src/registry/missingRegister";
import type { MissingPerson } from "../src/registry/types";
import { REGISTRY_ORIGIN } from "../src/shared/constants";
import { createFakeFetcher, loadFixture } from "./helpers";

const person: MissingPerson = {
  lastName: "ТЕСТОВИЙ",
  firstName: "ІВАН",
  middleName: "ПЕТРОВИЧ",
  birthday: "01.02.1990",
};

const gennadiy: MissingPerson = { ...person, firstName: "ГЕНАДІЙ" };

describe("search paths", () => {
  it("strict search passes all name parts", () => {
    const url = new URL(buildStrictSearchPath(person), REGISTRY_ORIGIN);
    expect(url.pathname).toBe("/register/missing/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      birth_date: "01.02.1990",
      last_name: "ТЕСТОВИЙ",
      first_name_ukr__icontains: "ІВАН",
      middle_name_ukr__icontains: "ПЕТРОВИЧ",
    });
  });

  it("fallback search uses only birthday and last name", () => {
    const url = new URL(buildFallbackSearchPath(person), REGISTRY_ORIGIN);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      birth_date: "01.02.1990",
      last_name: "ТЕСТОВИЙ",
    });
  });
});

describe("questionnaire detection", () => {
  it.each([
    ["АНКЕТА_Тестовий_Іван.pdf", true],
    ["анкета_тестовий.pdf", true],
    ["/media/files/%D0%90%D0%9D%D0%9A%D0%95%D0%A2%D0%90_1.pdf", true],
    ["Анкета.pdf", false],
    ["ФОТО_1.jpg", false],
    ["", false],
  ])("%s -> %s", (value, expected) => {
    expect(looksLikeQuestionnaireFile(value)).toBe(expected);
  });

  it("finds the questionnaire file on a record card", () => {
    expect(extractQuestionnaireFile(loadFixture("missing-detail-questionnaire.html"))).toEqual({
      found: true,
      fileName: "АНКЕТА_Тестовий_Іван_Петрович_01.02.1990.pdf",
    });
  });

  it("reports no questionnaire when there is none", () => {
    expect(
      extractQuestionnaireFile(loadFixture("missing-detail-no-questionnaire.html")).found,
    ).toBe(false);
  });
});

describe("isMissingRegisterDetailDocument", () => {
  it("recognises a card by its 'ID реєстрового запису' label", () => {
    const doc = loadFixture("missing-detail-questionnaire.html");
    // URL deliberately looks like the list, so only the text marker can match
    expect(isMissingRegisterDetailDocument(doc, `${REGISTRY_ORIGIN}/register/missing/?x=1`)).toBe(
      true,
    );
  });

  it("does not treat the search list as a card", () => {
    const doc = loadFixture("missing-list.html");
    expect(
      isMissingRegisterDetailDocument(
        doc,
        `${REGISTRY_ORIGIN}/register/missing/?birth_date=01.02.1990`,
      ),
    ).toBe(false);
  });
});

describe("findMissingRegisterRecordLink", () => {
  it("picks the row whose birthday matches", () => {
    const result = findMissingRegisterRecordLink(loadFixture("missing-list.html"), person);
    expect(result).toEqual({
      found: true,
      ambiguous: false,
      candidateCount: 2,
      path: "/register/missing/1001/",
    });
  });

  it("refuses to choose between equal candidates", () => {
    const result = findMissingRegisterRecordLink(
      loadFixture("missing-list-ambiguous.html"),
      person,
    );
    expect(result).toEqual({ found: false, ambiguous: true, candidateCount: 2, path: "" });
  });

  it("requires the exact name in strict mode", () => {
    const result = findMissingRegisterRecordLink(
      loadFixture("missing-list-fallback.html"),
      gennadiy,
    );
    expect(result.found).toBe(false);
    expect(result.candidateCount).toBe(0);
  });

  it("allows first-name variation in fallback mode", () => {
    const result = findMissingRegisterRecordLink(
      loadFixture("missing-list-fallback.html"),
      gennadiy,
      {
        allowNameVariation: true,
      },
    );
    expect(result).toMatchObject({ found: true, path: "/register/missing/3001/" });
  });
});

describe("relatives", () => {
  it("resolves the 'Родичі' tab relative to the card URL", () => {
    const doc = loadFixture("missing-detail-no-questionnaire.html");
    expect(missingRegisterRelativePath(doc, `${REGISTRY_ORIGIN}/register/missing/3001/`)).toBe(
      "/register/missing/3001/relative/",
    );
  });

  it("falls back to <card>/relative/ when the tab is absent", () => {
    const doc = loadFixture("missing-relatives-empty.html");
    expect(missingRegisterRelativePath(doc, `${REGISTRY_ORIGIN}/register/missing/42/`)).toBe(
      "/register/missing/42/relative/",
    );
  });

  it("counts relatives rows", () => {
    expect(countMissingRegisterRelatives(loadFixture("missing-relatives.html"))).toBe(2);
    expect(countMissingRegisterRelatives(loadFixture("missing-relatives-empty.html"))).toBe(0);
  });
});

describe("searchMissingRegister", () => {
  it("strict search -> card with questionnaire, relatives not opened", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.pathname === "/register/missing/") return "missing-list.html";
      if (url.pathname === "/register/missing/1001/") return "missing-detail-questionnaire.html";
      return null;
    });

    await expect(searchMissingRegister(person, fetcher)).resolves.toEqual({
      status: "ok",
      recordFound: true,
      ambiguous: false,
      candidateCount: 2,
      fallbackUsed: false,
      questionnaireFound: true,
      relativesChecked: false,
      relativesCount: 0,
    });
    expect(fetcher.requests).toHaveLength(2);
  });

  it("fallback search -> card without questionnaire -> relatives", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.pathname === "/register/missing/") {
        return url.searchParams.has("first_name_ukr__icontains")
          ? "missing-list-empty.html"
          : "missing-list-fallback.html";
      }
      if (url.pathname === "/register/missing/3001/") return "missing-detail-no-questionnaire.html";
      if (url.pathname === "/register/missing/3001/relative/") return "missing-relatives.html";
      return null;
    });

    await expect(searchMissingRegister(gennadiy, fetcher)).resolves.toEqual({
      status: "ok",
      recordFound: true,
      ambiguous: false,
      candidateCount: 1,
      fallbackUsed: true,
      questionnaireFound: false,
      relativesChecked: true,
      relativesCount: 2,
    });
    expect(fetcher.requests).toHaveLength(4);
  });

  it("uses the card directly when the search redirects to it", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.pathname === "/register/missing/") {
        return {
          doc: loadFixture("missing-detail-questionnaire.html"),
          finalUrl: `${REGISTRY_ORIGIN}/register/missing/1001/`,
        };
      }
      return null;
    });

    const facts = await searchMissingRegister(person, fetcher);
    expect(facts).toMatchObject({
      recordFound: true,
      questionnaireFound: true,
      fallbackUsed: false,
    });
    expect(fetcher.requests).toHaveLength(1);
  });

  it("reports ambiguous results without opening a card", async () => {
    const fetcher = createFakeFetcher((url) =>
      url.pathname === "/register/missing/" ? "missing-list-ambiguous.html" : null,
    );
    await expect(searchMissingRegister(person, fetcher)).resolves.toMatchObject({
      status: "ok",
      recordFound: false,
      ambiguous: true,
      candidateCount: 2,
      fallbackUsed: true,
    });
  });

  it("maps HTTP errors to http_error facts", async () => {
    const fetcher = createFakeFetcher(() => {
      throw new HttpStatusError(502);
    });
    await expect(searchMissingRegister(person, fetcher)).resolves.toMatchObject({
      status: "http_error",
      httpStatus: 502,
      recordFound: false,
    });
  });
});
