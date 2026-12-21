import { REGISTRY_ALLOWED_PREFIXES, REGISTRY_ORIGIN } from "../shared/constants";
import {
  AuthRequiredError,
  ForbiddenPathError,
  HttpStatusError,
  LayoutChangedError,
  NetworkError,
} from "./errors";
import type { FetchedDocument, RegistryFetcher } from "./types";

export function isAllowedRegistryPath(path: string): boolean {
  return REGISTRY_ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** The registry redirects expired sessions to /auth/... */
export function isAuthUrl(url: string): boolean {
  try {
    return new URL(url, REGISTRY_ORIGIN).pathname.startsWith("/auth/");
  } catch {
    return url.includes("/auth/");
  }
}

/**
 * Heuristic for a login page served without a redirect (e.g. 200 with the
 * login form in place of the requested page).
 */
export function looksLikeLoginPage(doc: Document): boolean {
  return Boolean(doc.querySelector('form input[type="password"]'));
}

export function assertAuthenticated(fetched: FetchedDocument): void {
  if (isAuthUrl(fetched.finalUrl) || looksLikeLoginPage(fetched.doc)) {
    throw new AuthRequiredError();
  }
}

/** Returns the element or throws LayoutChangedError naming the registry. */
export function requireElement<E extends Element = Element>(
  doc: ParentNode,
  selector: string,
  registryName: string,
): E {
  const element = doc.querySelector<E>(selector);
  if (!element) {
    throw new LayoutChangedError(
      `Не знайдено таблицю ${registryName}. Можливо, змінилася структура сторінки.`,
    );
  }
  return element;
}

export interface RegistryFetcherOptions {
  origin?: string;
  fetchImpl?: typeof fetch;
  parseHtml?: (html: string) => Document;
}

/**
 * Creates the real fetcher used inside the registry tab. Requests go to the
 * same origin with the user's cookies (credentials: "include").
 */
export function createRegistryFetcher(options: RegistryFetcherOptions = {}): RegistryFetcher {
  const origin = options.origin ?? REGISTRY_ORIGIN;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const parseHtml =
    options.parseHtml ?? ((html: string) => new DOMParser().parseFromString(html, "text/html"));

  return async function fetchDocument(path: string): Promise<FetchedDocument> {
    if (!isAllowedRegistryPath(path)) {
      throw new ForbiddenPathError(path);
    }

    let response: Response;
    try {
      response = await fetchImpl(new URL(path, origin).toString(), {
        method: "GET",
        credentials: "include",
        headers: { Accept: "text/html,application/xhtml+xml" },
        cache: "no-store",
      });
    } catch (error) {
      throw new NetworkError(
        `Помилка мережі під час запиту до реєстру: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (response.status === 401 || response.status === 403 || isAuthUrl(response.url)) {
      throw new AuthRequiredError();
    }

    if (!response.ok) {
      throw new HttpStatusError(response.status);
    }

    const html = await response.text();
    const fetched: FetchedDocument = {
      doc: parseHtml(html),
      finalUrl: response.url || new URL(path, origin).toString(),
    };
    assertAuthenticated(fetched);
    return fetched;
  };
}
