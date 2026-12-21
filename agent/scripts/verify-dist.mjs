// Checks that dist/ is a loadable unpacked extension: every file the
// manifest points at exists, and the modules the content script loader
// imports at runtime are web-accessible on the registry origin.
//
// Usage: node scripts/verify-dist.mjs [distDir]

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REGISTRY_PATTERN = "https://rmp.mvs.gov.ua/*";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Returns a list of problems; empty when dist is fine. */
export function verifyDist(distDir) {
    const problems = [];
    const manifestPath = join(distDir, "manifest.json");
    if (!existsSync(manifestPath)) return [`${manifestPath} not found (run vite build first)`];

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const requireFile = (path, what) => {
        if (!path) problems.push(`manifest has no ${what}`);
        else if (!existsSync(join(distDir, path)))
            problems.push(`${what} ${path} is missing in dist`);
    };

    if (manifest.manifest_version !== 3) problems.push("manifest_version must be 3");
    if (manifest.version !== pkg.version) {
        problems.push(`manifest version ${manifest.version} != package.json ${pkg.version}`);
    }
    requireFile(manifest.background?.service_worker, "background.service_worker");
    requireFile(manifest.side_panel?.default_path, "side_panel.default_path");

    const scripts = (manifest.content_scripts ?? []).filter((s) =>
        s.matches?.includes(REGISTRY_PATTERN),
    );
    const files = scripts.flatMap((s) => s.js ?? []);
    if (files.length === 0) problems.push(`no content script for ${REGISTRY_PATTERN}`);

    const accessible = new Set(
        (manifest.web_accessible_resources ?? [])
            .filter((entry) =>
                entry.matches?.some(
                    (m) => m === REGISTRY_PATTERN || m === "https://*/*" || m === "<all_urls>",
                ),
            )
            .flatMap((entry) => entry.resources ?? []),
    );

    for (const file of files) {
        requireFile(file, "content script");
        if (!existsSync(join(distDir, file))) continue;
        // The loader stub imports the real module via chrome.runtime.getURL().
        const source = readFileSync(join(distDir, file), "utf8");
        for (const match of source.matchAll(
            /chrome\.runtime\.getURL\(\s*["']([^"']+)["']\s*\)/gu,
        )) {
            const imported = match[1];
            requireFile(imported, "content script module");
            if (!accessible.has(imported)) {
                problems.push(`${imported} is not web-accessible on ${REGISTRY_PATTERN}`);
            }
        }
    }

    return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const distDir = resolve(root, process.argv.slice(2).find((arg) => arg !== "--") ?? "dist");
    const problems = verifyDist(distDir);
    if (problems.length > 0) {
        for (const problem of problems) console.error(`verify-dist: ${problem}`);
        process.exit(1);
    }
    console.error(`verify-dist: ${distDir} is a valid unpacked extension`);
}
