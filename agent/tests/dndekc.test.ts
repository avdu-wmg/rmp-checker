import { describe, expect, it } from "vitest";
import {
  archiveCheckboxIsChecked,
  buildDndekcPath,
  collectDndekcRows,
  parseDndekcRows,
  parseTotal,
  resolveArchiveStatus,
  searchDndekc,
} from "../src/registry/dndekc";
import { AuthRequiredError, HttpStatusError, LayoutChangedError } from "../src/registry/errors";
import type { Owner } from "../src/registry/types";
import { REGISTRY_ORIGIN } from "../src/shared/constants";
import { createFakeFetcher, loadFixture } from "./helpers";

const owner: Owner = {
  lastName: "ТЕСТОВИЙ",
  firstName: "ІВАН",
  middleName: "ПЕТРОВИЧ",
  kp: "12023000000000003",
};

/** Routes dndekc requests by is_archive/page like the real registry would. */
function dndekcRoute(url: URL): string | null {
  if (url.pathname !== "/dndekc/") return null;
  const page = Number(url.searchParams.get("page") ?? "1");
  const archive = url.searchParams.get("is_archive");

  if (archive === "True") return page === 1 ? "dndekc-archive-true.html" : "dndekc-empty.html";
  if (archive === "False") return page === 1 ? "dndekc-archive-false.html" : "dndekc-empty.html";
  if (page === 1) return "dndekc-page1.html";
  if (page === 2) return "dndekc-page2.html";
  return "dndekc-empty.html";
}

describe("buildDndekcPath", () => {
  it("builds owner query with optional archive flag and page", () => {
    const url = new URL(
      buildDndekcPath({ ...owner, lastName: "ОБʼЄКТНИЙ" }, true, 3),
      REGISTRY_ORIGIN,
    );
    expect(url.pathname).toBe("/dndekc/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      ownerLastName__icontains: "ОБЄКТНИЙ",
      ownerFirstName__icontains: "ІВАН",
      ownerMiddleName__icontains: "ПЕТРОВИЧ",
      is_archive: "True",
      page: "3",
    });
  });

  it("omits is_archive and page=1 by default", () => {
    const url = new URL(buildDndekcPath(owner, null), REGISTRY_ORIGIN);
    expect(url.searchParams.has("is_archive")).toBe(false);
    expect(url.searchParams.has("page")).toBe(false);
  });
});

describe("parseDndekcRows", () => {
  const doc = loadFixture("dndekc-page1.html");

  it("keeps only exact full-name matches and skips short rows", () => {
    const rows = parseDndekcRows(doc, owner);
    expect(rows.map((row) => row.cardNumber)).toEqual(["АЦК-0001", "АЦК-0003"]);
  });

  it("reads per-row fields and icons, ignoring toolbar icons", () => {
    const [first, second] = parseDndekcRows(doc, owner);
    expect(first).toEqual({
      href: "/dndekc/5001/",
      cardNumber: "АЦК-0001",
      erdr: "12023000000000001",
      lastName: "ТЕСТОВИЙ",
      firstName: "ІВАН",
      middleName: "ПЕТРОВИЧ",
      hasMatch: true,
      iconCard: true,
      rowArchived: false,
    });
    expect(second).toMatchObject({ hasMatch: false, iconCard: false, rowArchived: true });
  });

  it("supports xlink:href icons", () => {
    const [row] = parseDndekcRows(loadFixture("dndekc-page2.html"), owner);
    expect(row?.iconCard).toBe(true);
  });

  it("matches input with Latin look-alikes", () => {
    // Latin "I" and "P"
    const rows = parseDndekcRows(doc, { ...owner, firstName: "IВАН", middleName: "ПЕТPОВИЧ" });
    expect(rows).toHaveLength(2);
  });

  it("throws LayoutChangedError without the table", () => {
    expect(() => parseDndekcRows(loadFixture("layout-changed.html"), owner)).toThrow(
      LayoutChangedError,
    );
  });
});

describe("page helpers", () => {
  it("parses #total", () => {
    expect(parseTotal(loadFixture("dndekc-page1.html"))).toBe(4);
    expect(parseTotal(loadFixture("layout-changed.html"))).toBeNull();
  });

  it("detects the confirmed archive filter", () => {
    expect(archiveCheckboxIsChecked(loadFixture("dndekc-archive-true.html"), true)).toBe(true);
    expect(archiveCheckboxIsChecked(loadFixture("dndekc-archive-true.html"), false)).toBe(false);
    expect(archiveCheckboxIsChecked(loadFixture("dndekc-archive-false.html"), false)).toBe(true);
    expect(archiveCheckboxIsChecked(loadFixture("dndekc-page1.html"), true)).toBe(false);
  });
});

describe("collectDndekcRows", () => {
  it("follows pagination until an empty page", async () => {
    const fetcher = createFakeFetcher(dndekcRoute);
    const result = await collectDndekcRows(owner, null, fetcher);
    expect(result.candidates.map((row) => row.cardNumber)).toEqual([
      "АЦК-0001",
      "АЦК-0003",
      "АЦК-0004",
    ]);
    expect(fetcher.requests).toHaveLength(3);
    expect(result.acknowledgedArchiveFilter).toBe(false);
  });

  it("stops when a page repeats (page param ignored by the server)", async () => {
    const fetcher = createFakeFetcher((url) =>
      url.pathname === "/dndekc/" ? "dndekc-page1.html" : null,
    );
    const result = await collectDndekcRows(owner, null, fetcher);
    expect(result.candidates).toHaveLength(2);
    expect(fetcher.requests).toHaveLength(2);
  });

  it("stops once #total is reached", async () => {
    const fetcher = createFakeFetcher(dndekcRoute);
    const result = await collectDndekcRows(owner, true, fetcher);
    expect(result.candidates.map((row) => row.cardNumber)).toEqual(["АЦК-0003"]);
    expect(result.acknowledgedArchiveFilter).toBe(true);
    expect(fetcher.requests).toHaveLength(1);
  });
});

describe("resolveArchiveStatus", () => {
  const base = parseDndekcRows(loadFixture("dndekc-page1.html"), owner);

  it("uses the archive queries when the filter is effective", () => {
    const result = resolveArchiveStatus(
      base,
      { candidates: [base[1]!], acknowledgedArchiveFilter: true },
      { candidates: [base[0]!], acknowledgedArchiveFilter: true },
    );
    expect(result.map((c) => [c.cardNumber, c.archived])).toEqual([
      ["АЦК-0001", false],
      ["АЦК-0003", true],
    ]);
    expect(result[0]).not.toHaveProperty("href");
  });

  it("falls back to row icons when both queries return everything", () => {
    const result = resolveArchiveStatus(
      base,
      { candidates: base, acknowledgedArchiveFilter: false },
      { candidates: base, acknowledgedArchiveFilter: false },
    );
    expect(result.map((c) => c.archived)).toEqual([false, true]);
  });

  it("treats disjoint, covering results as effective even without the checkbox", () => {
    // Row icon says "archived" for АЦК-0003, but the queries say otherwise.
    const result = resolveArchiveStatus(
      base,
      { candidates: [base[0]!], acknowledgedArchiveFilter: false },
      { candidates: [base[1]!], acknowledgedArchiveFilter: false },
    );
    expect(result.map((c) => c.archived)).toEqual([true, false]);
  });
});

describe("searchDndekc", () => {
  it("collects candidates across pages with archive status", async () => {
    const fetcher = createFakeFetcher(dndekcRoute);
    const facts = await searchDndekc(owner, fetcher);

    expect(facts.status).toBe("ok");
    expect(facts.candidates.map((c) => [c.cardNumber, c.erdr, c.iconCard, c.archived])).toEqual([
      ["АЦК-0001", "12023000000000001", true, false],
      ["АЦК-0003", "12023000000000003", false, true],
      ["АЦК-0004", "12024000000000004", true, false],
    ]);
  });

  it("returns ok with no candidates and skips archive queries", async () => {
    const fetcher = createFakeFetcher((url) =>
      url.pathname === "/dndekc/" ? "dndekc-empty.html" : null,
    );
    await expect(searchDndekc(owner, fetcher)).resolves.toEqual({ status: "ok", candidates: [] });
    expect(fetcher.requests).toHaveLength(1);
  });

  it("falls back to row icons if an archive query fails", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.searchParams.has("is_archive")) throw new HttpStatusError(500);
      return dndekcRoute(url);
    });
    const facts = await searchDndekc(owner, fetcher);
    expect(facts.candidates.map((c) => c.archived)).toEqual([false, true, false]);
  });

  it("does not swallow an expired session during the archive check", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.searchParams.has("is_archive")) throw new AuthRequiredError();
      return dndekcRoute(url);
    });
    await expect(searchDndekc(owner, fetcher)).rejects.toBeInstanceOf(AuthRequiredError);
  });

  it("maps HTTP errors to http_error facts", async () => {
    const fetcher = createFakeFetcher(() => {
      throw new HttpStatusError(503);
    });
    await expect(searchDndekc(owner, fetcher)).resolves.toEqual({
      status: "http_error",
      httpStatus: 503,
      candidates: [],
    });
  });
});
