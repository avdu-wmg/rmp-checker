import { describe, expect, it } from "vitest";
import { isRegistryUrl, registryContentScriptFiles } from "../src/agent/registryTab";

describe("registryContentScriptFiles", () => {
  it("returns the built content script files for the registry origin", () => {
    const manifest = {
      manifest_version: 3,
      name: "x",
      version: "5.0.0",
      content_scripts: [
        { matches: ["https://example.org/*"], js: ["assets/other.js"] },
        { matches: ["https://rmp.mvs.gov.ua/*"], js: ["assets/index.ts-loader-abc.js"] },
      ],
    } satisfies chrome.runtime.Manifest;
    expect(registryContentScriptFiles(manifest)).toEqual(["assets/index.ts-loader-abc.js"]);
  });

  it("returns nothing when the manifest has no content scripts", () => {
    expect(registryContentScriptFiles({ manifest_version: 3, name: "x", version: "1" })).toEqual(
      [],
    );
  });
});

describe("isRegistryUrl", () => {
  it("accepts only registry pages", () => {
    expect(isRegistryUrl("https://rmp.mvs.gov.ua/evg/")).toBe(true);
    expect(isRegistryUrl("https://rmp.mvs.gov.ua.evil.example/")).toBe(false);
    expect(isRegistryUrl(undefined)).toBe(false);
  });
});
