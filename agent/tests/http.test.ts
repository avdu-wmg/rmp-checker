import { describe, expect, it, vi } from "vitest";
import {
  AuthRequiredError,
  ForbiddenPathError,
  HttpStatusError,
  NetworkError,
} from "../src/registry/errors";
import { createRegistryFetcher, isAllowedRegistryPath } from "../src/registry/http";
import { readFixture } from "./helpers";

function fakeResponse(body: string, init: { status?: number; url: string }): Response {
  const response = new Response(body, { status: init.status ?? 200 });
  Object.defineProperty(response, "url", { value: init.url });
  return response;
}

describe("isAllowedRegistryPath", () => {
  it.each([
    ["/evg/?pib=x", true],
    ["/dndekc/?page=2", true],
    ["/register/missing/1/relative/", true],
    ["/admin/", false],
    ["https://evil.test/evg/", false],
  ])("%s -> %s", (path, expected) => {
    expect(isAllowedRegistryPath(path)).toBe(expected);
  });
});

describe("createRegistryFetcher", () => {
  const origin = "https://rmp.mvs.gov.ua";

  it("fetches with cookies and parses HTML", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse(readFixture("evg.html"), { url: `${origin}/evg/?pib=x` }),
    );
    const fetcher = createRegistryFetcher({ origin, fetchImpl });

    const { doc, finalUrl } = await fetcher("/evg/?pib=x");
    expect(doc.querySelector("table.evg__table")).not.toBeNull();
    expect(finalUrl).toBe(`${origin}/evg/?pib=x`);
    expect(fetchImpl).toHaveBeenCalledWith(
      `${origin}/evg/?pib=x`,
      expect.objectContaining({ credentials: "include", method: "GET" }),
    );
  });

  it("rejects paths outside the allowlist without a request", async () => {
    const fetchImpl = vi.fn();
    const fetcher = createRegistryFetcher({ origin, fetchImpl });
    await expect(fetcher("/admin/")).rejects.toBeInstanceOf(ForbiddenPathError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("detects a redirect to /auth/", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse("<html></html>", { url: `${origin}/auth/login/?next=/evg/` }),
    );
    await expect(createRegistryFetcher({ origin, fetchImpl })("/evg/")).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
  });

  it("detects a login form served in place of the page", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse(readFixture("login.html"), { url: `${origin}/evg/` }),
    );
    await expect(createRegistryFetcher({ origin, fetchImpl })("/evg/")).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
  });

  it("turns non-2xx into HttpStatusError", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse("oops", { status: 500, url: `${origin}/evg/` }),
    );
    const error = await createRegistryFetcher({ origin, fetchImpl })("/evg/").catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(HttpStatusError);
    expect((error as HttpStatusError).status).toBe(500);
  });

  it("wraps fetch failures into NetworkError", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createRegistryFetcher({ origin, fetchImpl })("/evg/")).rejects.toBeInstanceOf(
      NetworkError,
    );
  });
});
