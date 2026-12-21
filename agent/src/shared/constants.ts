export const REGISTRY_ORIGIN = "https://rmp.mvs.gov.ua";

/** Paths the content script is allowed to GET on the registry. */
export const REGISTRY_ALLOWED_PREFIXES = ["/evg/", "/dndekc/", "/register/missing/"] as const;

/** How long the side panel waits for one pipeline step from the registry tab. */
export const STEP_TIMEOUT_MS = 90_000;

/** Upper bound for the dndekc paging loop (legacy used the same limit). */
export const DNDEKC_MAX_PAGES = 100;
