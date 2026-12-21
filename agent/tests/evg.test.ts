import { describe, expect, it } from "vitest";
import { LayoutChangedError, HttpStatusError, AuthRequiredError } from "../src/registry/errors";
import { buildEvgPath, parseEvgPage, searchEvg } from "../src/registry/evg";
import type { MissingPerson } from "../src/registry/types";
import { createFakeFetcher, loadFixture } from "./helpers";

const person: MissingPerson = {
  lastName: "ТЕСТОВИЙ",
  firstName: "ІВАН",
  middleName: "ПЕТРОВИЧ",
  birthday: "01.02.1990",
};

describe("buildEvgPath", () => {
  it("searches by last name and birthday", () => {
    const url = new URL(buildEvgPath(person), "https://example.test");
    expect(url.pathname).toBe("/evg/");
    expect(url.searchParams.get("pib")).toBe("ТЕСТОВИЙ");
    expect(url.searchParams.get("missing_person__birthday")).toBe("01.02.1990");
  });

  it("drops the apostrophe from the query value", () => {
    const url = new URL(buildEvgPath({ ...person, lastName: "ОБʼЄКТНИЙ" }), "https://example.test");
    expect(url.searchParams.get("pib")).toBe("ОБЄКТНИЙ");
  });
});

describe("parseEvgPage", () => {
  const doc = loadFixture("evg.html");

  it("finds an exact match by name, birthday and match type", () => {
    expect(parseEvgPage(doc, person)).toEqual({
      exactMatchFound: true,
      matchedFullName: "ТЕСТОВИЙ ІВАН ПЕТРОВИЧ",
    });
  });

  it("tolerates Latin look-alikes and case in the input", () => {
    // Latin "I" in "IВАН", lower-case middle name
    expect(
      parseEvgPage(doc, { ...person, firstName: "IВАН", middleName: "петрович" }).exactMatchFound,
    ).toBe(true);
  });

  it("matches names with a different apostrophe", () => {
    const result = parseEvgPage(doc, {
      lastName: "ОБʼЄКТНИЙ",
      firstName: "ПЕТРО",
      middleName: "ІВАНОВИЧ",
      birthday: "07.07.1970",
    });
    expect(result.exactMatchFound).toBe(true);
  });

  it("requires the birthday to match", () => {
    expect(parseEvgPage(doc, { ...person, birthday: "02.02.1990" }).exactMatchFound).toBe(false);
  });

  it("ignores non-exact match types", () => {
    const result = parseEvgPage(doc, {
      lastName: "ПРИКЛАДНИЙ",
      firstName: "ОЛЕГ",
      middleName: "СТЕПАНОВИЧ",
      birthday: "03.03.1977",
    });
    expect(result.exactMatchFound).toBe(false);
  });

  it("returns not found for an empty table", () => {
    expect(parseEvgPage(loadFixture("evg-empty.html"), person)).toEqual({ exactMatchFound: false });
  });

  it("throws LayoutChangedError when the table is missing", () => {
    expect(() => parseEvgPage(loadFixture("layout-changed.html"), person)).toThrow(
      LayoutChangedError,
    );
  });
});

describe("searchEvg", () => {
  it("returns ok facts", async () => {
    const fetcher = createFakeFetcher(() => "evg.html");
    await expect(searchEvg(person, fetcher)).resolves.toEqual({
      status: "ok",
      exactMatchFound: true,
      matchedFullName: "ТЕСТОВИЙ ІВАН ПЕТРОВИЧ",
    });
    expect(fetcher.requests).toHaveLength(1);
  });

  it("maps HTTP errors to http_error facts", async () => {
    const fetcher = createFakeFetcher(() => {
      throw new HttpStatusError(500);
    });
    await expect(searchEvg(person, fetcher)).resolves.toEqual({
      status: "http_error",
      httpStatus: 500,
      exactMatchFound: false,
    });
  });

  it("propagates auth errors", async () => {
    const fetcher = createFakeFetcher(() => {
      throw new AuthRequiredError();
    });
    await expect(searchEvg(person, fetcher)).rejects.toBeInstanceOf(AuthRequiredError);
  });
});
