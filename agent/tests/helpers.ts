import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REGISTRY_ORIGIN } from "../src/shared/constants";
import type { FetchedDocument, RegistryFetcher } from "../src/registry/types";

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "registry");

export function readFixture(name: string): string {
  return readFileSync(join(FIXTURES_DIR, name), "utf8");
}

export function loadFixture(name: string): Document {
  return new DOMParser().parseFromString(readFixture(name), "text/html");
}

export interface FakeFetcher extends RegistryFetcher {
  requests: string[];
}

/**
 * Fetcher that serves fixtures instead of hitting the registry. `route`
 * returns a fixture name for the requested URL (or a full FetchedDocument
 * to fake redirects); unknown paths fail the test loudly.
 */
export function createFakeFetcher(
  route: (url: URL) => string | FetchedDocument | null,
): FakeFetcher {
  const requests: string[] = [];
  const fetcher = (async (path: string) => {
    requests.push(path);
    const url = new URL(path, REGISTRY_ORIGIN);
    const target = route(url);
    if (target === null) throw new Error(`Unexpected registry request: ${path}`);
    if (typeof target !== "string") return target;
    return { doc: loadFixture(target), finalUrl: url.toString() };
  }) as FakeFetcher;
  fetcher.requests = requests;
  return fetcher;
}
