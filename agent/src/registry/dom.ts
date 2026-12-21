// Small DOM helpers shared by the registry parsers.

/** Direct <td> children of a row (avoids relying on `:scope >` support). */
export function directCells(row: Element): HTMLTableCellElement[] {
  return Array.from(row.children).filter(
    (child): child is HTMLTableCellElement => child.tagName === "TD",
  );
}

/** True if the container has an SVG <use> pointing at `#iconId`. */
export function hasIcon(container: ParentNode, iconId: string): boolean {
  return Array.from(container.querySelectorAll("use")).some((use) => {
    const href = use.getAttribute("href") || use.getAttribute("xlink:href") || "";
    return href.includes(`#${iconId}`);
  });
}

export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Pathname without trailing slashes, e.g. "/register/missing/12/" -> "/register/missing/12". */
export function trimTrailingSlashes(pathname: string): string {
  return pathname.replace(/\/+$/u, "");
}
