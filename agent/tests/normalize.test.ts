import { describe, expect, it } from "vitest";
import {
  buildQuery,
  clean,
  normalize,
  normalizeDate,
  normalizeForQuery,
  normalizeId,
  normalizeNameInput,
  uniqueClean,
} from "../src/registry/normalize";

describe("clean", () => {
  it("trims, collapses whitespace and drops NBSP / zero-width chars", () => {
    expect(clean("  ТЕСТОВИЙ\u00A0\u00A0ІВАН\u200B ")).toBe("ТЕСТОВИЙ ІВАН");
    expect(clean("\uFEFFА\tБ\nВ")).toBe("А Б В");
  });

  it("handles null and undefined", () => {
    expect(clean(null)).toBe("");
    expect(clean(undefined)).toBe("");
  });
});

describe("normalizeNameInput", () => {
  it("replaces Latin look-alikes with Cyrillic letters", () => {
    // "I" in ВIТАЛЬОВИЧ is Latin here
    expect(normalizeNameInput("ВIТАЛЬОВИЧ")).toBe("ВІТАЛЬОВИЧ");
    expect(normalizeNameInput("TECTOВИЙ")).toBe("ТЕСТОВИЙ");
  });

  it("unifies apostrophe variants to U+0027", () => {
    for (const apostrophe of ["\u02BC", "\u2019", "\u2018", "`", "\u00B4", "\uFF07"]) {
      expect(normalizeNameInput(`ОБ${apostrophe}ЄКТНИЙ`)).toBe("ОБ'ЄКТНИЙ");
    }
  });
});

describe("normalize", () => {
  it("lower-cases with the Ukrainian locale after input normalization", () => {
    expect(normalize(" ТЕСТОВИЙ  IВАН ")).toBe("тестовий іван");
    expect(normalize("Точне")).toBe("точне");
  });

  it("treats the same name with different apostrophes as equal", () => {
    expect(normalize("ОБʼЄКТНИЙ")).toBe(normalize("Об'єктний"));
  });
});

describe("normalizeForQuery", () => {
  it("drops apostrophes entirely", () => {
    expect(normalizeForQuery("ОБʼЄКТНИЙ")).toBe("ОБЄКТНИЙ");
  });
});

describe("normalizeId", () => {
  it("removes all whitespace", () => {
    expect(normalizeId(" 1202 3000 0000 ")).toBe("120230000000");
  });
});

describe("normalizeDate", () => {
  it.each([
    ["01.02.1990", "01.02.1990"],
    ["1.2.1990", "01.02.1990"],
    ["1/2/1990", "01.02.1990"],
    ["01-02-1990", "01.02.1990"],
    ["'16.04.2003", "16.04.2003"],
    ["24.03 1986", "24.03.1986"],
    ["1990-02-01", "01.02.1990"],
    ["1990-02-01T00:00:00", "01.02.1990"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeDate(input)).toBe(expected);
  });

  it("returns unrecognised input cleaned but unchanged", () => {
    expect(normalizeDate(" 24.03 86 ")).toBe("24.03 86");
  });
});

describe("buildQuery", () => {
  it("skips empty values and encodes with encodeURIComponent", () => {
    expect(
      buildQuery({
        pib: "ТЕСТОВИЙ ",
        empty: "  ",
        missing: null,
        other: undefined,
        d: "01.02.1990",
      }),
    ).toBe("pib=%D0%A2%D0%95%D0%A1%D0%A2%D0%9E%D0%92%D0%98%D0%99&d=01.02.1990");
  });

  it("never produces '+' for spaces", () => {
    expect(buildQuery({ q: "А Б" })).toBe("q=%D0%90%20%D0%91");
  });
});

describe("uniqueClean", () => {
  it("de-duplicates by whitespace-insensitive key keeping order", () => {
    expect(uniqueClean(["АЦК 1", "АЦК1", " АЦК-2 ", "", null])).toEqual(["АЦК 1", "АЦК-2"]);
  });
});
