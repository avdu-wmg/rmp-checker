// Behaviour checks against legacy content.js (v4.3.16) for edge cases the
// fixture-based tests do not cover. Pages are built inline to keep each case
// next to its assertion.

import { describe, expect, it } from "vitest";
import { collectDndekcRows, parseDndekcRows, searchDndekc } from "../src/registry/dndekc";
import { LayoutChangedError } from "../src/registry/errors";
import {
  extractQuestionnaireFile,
  findMissingRegisterRecordLink,
  searchMissingRegister,
} from "../src/registry/missingRegister";
import type { FetchedDocument, MissingPerson, Owner } from "../src/registry/types";
import { REGISTRY_ORIGIN } from "../src/shared/constants";
import { createFakeFetcher } from "./helpers";

function html(body: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`,
    "text/html",
  );
}

function page(body: string, path: string): FetchedDocument {
  return { doc: html(body), finalUrl: new URL(path, REGISTRY_ORIGIN).toString() };
}

const owner: Owner = {
  lastName: "ТЕСТОВИЙ",
  firstName: "ІВАН",
  middleName: "ПЕТРОВИЧ",
  kp: "12023000000000001",
};

function dndekcRow(card: string, erdr: string, opts: { href?: string; linkText?: string } = {}) {
  const link =
    opts.href !== undefined
      ? `<span data-href="${opts.href}">${opts.linkText ?? card}</span>`
      : card;
  return `<tr class="verify-dndekc__table-row">
    <td>${link}</td><td>01.01.2024</td><td>${erdr}</td>
    <td>ТЕСТОВИЙ</td><td>ІВАН</td><td>ПЕТРОВИЧ</td><td>Ні</td><td></td><td></td>
  </tr>`;
}

function dndekcTable(rows: string[], extra = ""): string {
  return `${extra}<table class="verify-dndekc__table"><tbody>${rows.join("")}</tbody></table>`;
}

describe("dndekc parity", () => {
  it("falls back to the whole cell when the card link text is empty", () => {
    const doc = html(
      dndekcTable([
        `<tr class="verify-dndekc__table-row">
          <td><span data-href="/dndekc/1/"></span> АЦК-77</td><td></td><td>КП-1</td>
          <td>ТЕСТОВИЙ</td><td>ІВАН</td><td>ПЕТРОВИЧ</td><td>Так</td><td></td><td></td>
        </tr>`,
      ]),
    );
    const [row] = parseDndekcRows(doc, owner);
    expect(row?.cardNumber).toBe("АЦК-77");
    expect(row?.href).toBe("/dndekc/1/");
  });

  it("de-duplicates rows without a link by card number + ERDR", async () => {
    const fetcher = createFakeFetcher((url) =>
      page(dndekcTable([dndekcRow("АЦК-1", "КП 1"), dndekcRow("АЦК-1", "КП1")]), url.pathname),
    );
    const result = await collectDndekcRows(owner, null, fetcher);
    expect(result.candidates).toHaveLength(1);
  });

  it("keeps looking for #total on later pages", async () => {
    const fetcher = createFakeFetcher((url) => {
      const n = Number(url.searchParams.get("page") ?? "1");
      if (n === 1)
        return page(dndekcTable([dndekcRow("АЦК-1", "1", { href: "/dndekc/1/" })]), url.pathname);
      if (n === 2) {
        return page(
          dndekcTable(
            [dndekcRow("АЦК-2", "2", { href: "/dndekc/2/" })],
            '<span id="total">2</span>',
          ),
          url.pathname,
        );
      }
      return null; // a third page must not be requested
    });

    const result = await collectDndekcRows(owner, null, fetcher);
    expect(result.candidates.map((c) => c.cardNumber)).toEqual(["АЦК-1", "АЦК-2"]);
    expect(fetcher.requests).toHaveLength(2);
  });

  it("falls back to row icons when an archive query hits a changed layout", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.searchParams.has("is_archive")) return page("<p>нова верстка</p>", url.pathname);
      if (url.searchParams.has("page")) return page(dndekcTable([]), url.pathname);
      return page(
        dndekcTable([
          dndekcRow("АЦК-1", "1", { href: "/dndekc/1/" }).replace(
            "<td></td><td></td>\n  </tr>",
            '<td><svg><use href="#icon-ack"></use></svg></td><td></td></tr>',
          ),
        ]),
        url.pathname,
      );
    });

    const facts = await searchDndekc(owner, fetcher);
    expect(facts.status).toBe("ok");
    expect(facts.candidates).toHaveLength(1);
    expect(facts.candidates[0]).toMatchObject({ rowArchived: true, archived: true });
  });

  it("reports a changed layout of the main query as an error", async () => {
    const fetcher = createFakeFetcher((url) => page("<p>нова верстка</p>", url.pathname));
    await expect(searchDndekc(owner, fetcher)).rejects.toBeInstanceOf(LayoutChangedError);
  });
});

const person: MissingPerson = {
  lastName: "ТЕСТОВА",
  firstName: "МАРІЯ",
  middleName: "ІВАНІВНА",
  birthday: "01.02.1980",
};

describe("missing register parity", () => {
  it("follows a record opened via inline onclick", () => {
    const doc = html(`<table><tbody>
      <tr onclick="window.location='/register/missing/abc/'"><td>ТЕСТОВА МАРІЯ ІВАНІВНА</td><td>01.02.1980</td></tr>
    </tbody></table>`);
    expect(findMissingRegisterRecordLink(doc, person)).toMatchObject({
      found: true,
      path: "/register/missing/abc/",
    });
  });

  it("ignores links to other origins", () => {
    const doc = html(
      `<ul><li><a href="https://evil.example/register/missing/1/">ТЕСТОВА МАРІЯ ІВАНІВНА 01.02.1980</a></li></ul>`,
    );
    expect(findMissingRegisterRecordLink(doc, person).found).toBe(false);
  });

  it("prefers the canonical card path over a deeper one", () => {
    const doc = html(`<table><tbody>
      <tr><td><a href="/register/missing/1/files/">ТЕСТОВА МАРІЯ ІВАНІВНА</a></td></tr>
      <tr><td><a href="/register/missing/1/">ТЕСТОВА МАРІЯ ІВАНІВНА</a></td></tr>
    </tbody></table>`);
    expect(findMissingRegisterRecordLink(doc, person)).toMatchObject({
      found: true,
      path: "/register/missing/1/",
    });
  });

  it("finds the questionnaire in an URL-encoded href", () => {
    const doc = html(`<a href="/media/files/%D0%90%D0%9D%D0%9A%D0%95%D0%A2%D0%90_x.pdf">файл</a>`);
    expect(extractQuestionnaireFile(doc)).toEqual({ found: true, fileName: "АНКЕТА_x.pdf" });
  });

  it("finds the questionnaire in plain text and in raw attributes", () => {
    expect(extractQuestionnaireFile(html("<p>Файли: анкета_Тестова.pdf</p>"))).toEqual({
      found: true,
      fileName: "анкета_Тестова.pdf",
    });
    expect(extractQuestionnaireFile(html('<div title="АНКЕТА_1.pdf"></div>')).found).toBe(true);
  });

  it("matches the prefix anywhere in raw HTML as the last resort (legacy)", () => {
    expect(extractQuestionnaireFile(html("<p>НЕАНКЕТА_1</p>")).found).toBe(true);
  });

  it("runs the fallback when the strict search is ambiguous", async () => {
    const twoRows = `<table><tbody>
      <tr><td><a href="/register/missing/1/">ТЕСТОВА МАРІЯ ІВАНІВНА</a></td></tr>
      <tr><td><a href="/register/missing/2/">ТЕСТОВА МАРІЯ ІВАНІВНА</a></td></tr>
    </tbody></table>`;
    const fetcher = createFakeFetcher((url) =>
      url.pathname === "/register/missing/" ? page(twoRows, url.pathname + url.search) : null,
    );

    const facts = await searchMissingRegister(person, fetcher);
    expect(fetcher.requests).toHaveLength(2);
    expect(facts).toMatchObject({
      status: "ok",
      recordFound: false,
      ambiguous: true,
      candidateCount: 2,
      fallbackUsed: true,
    });
  });

  it("leaves relatives unchecked when the card has no relatives tab and no canonical path", async () => {
    const fetcher = createFakeFetcher((url) => {
      if (url.pathname === "/register/missing/") {
        return page(
          `<ul><li><a href="/register/missing/a/b/">ТЕСТОВА МАРІЯ ІВАНІВНА 01.02.1980</a></li></ul>`,
          url.pathname + url.search,
        );
      }
      if (url.pathname === "/register/missing/a/b/") return page("<p>Картка</p>", url.pathname);
      return null;
    });

    const facts = await searchMissingRegister(person, fetcher);
    expect(facts).toMatchObject({
      recordFound: true,
      questionnaireFound: false,
      relativesChecked: false,
      relativesCount: 0,
      fallbackUsed: false,
    });
  });
});
