import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unpairAgent } from "../src/agent/pairing";
import { loadPairing } from "../src/agent/storage";
import { ServerClient, ServerUnreachableError } from "../src/server/client";

/** In-memory chrome.storage.local, enough for storage.ts. */
function stubChromeStorage(initial: Record<string, unknown>) {
  const data = structuredClone(initial);
  vi.stubGlobal("chrome", {
    runtime: { getManifest: () => ({ version: "5.0.0" }) },
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(data, items)),
      },
    },
  });
}

const PAIRED = {
  pairing: {
    serverUrl: "https://checker.example",
    deviceName: "Chrome · Linux",
    token: "secret-token",
    agentId: "agent-1",
  },
};

beforeEach(() => stubChromeStorage(PAIRED));
afterEach(() => vi.unstubAllGlobals());

describe("ServerClient.revoke", () => {
  function client(status: number) {
    const fetchImpl = vi.fn(async () => new Response(null, { status }));
    return {
      fetchImpl,
      client: new ServerClient({
        baseUrl: "https://checker.example/",
        agentVersion: "5.0.0",
        token: "secret-token",
        fetchImpl,
      }),
    };
  }

  it("posts to /api/agent/revoke with the bearer token", async () => {
    const { client: c, fetchImpl } = client(204);
    await c.revoke();
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://checker.example/api/agent/revoke",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer secret-token",
          "X-Agent-Version": "5.0.0",
        }),
      }),
    );
  });

  it("treats 401 as already revoked", async () => {
    await expect(client(401).client.revoke()).resolves.toBeUndefined();
  });

  it("throws on other errors", async () => {
    await expect(client(500).client.revoke()).rejects.toThrow("HTTP 500");
  });
});

describe("unpairAgent", () => {
  it("revokes on the server and forgets the token, keeping the server URL", async () => {
    const revoke = vi.fn(async () => {});
    const makeClient = vi.fn(() => ({ revoke }));

    const result = await unpairAgent(makeClient);

    expect(makeClient).toHaveBeenCalledWith(expect.objectContaining({ token: "secret-token" }));
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(result.revokeError).toBeNull();
    expect(result.settings).toEqual({
      serverUrl: "https://checker.example",
      deviceName: "Chrome · Linux",
      token: null,
      agentId: null,
    });
    expect((await loadPairing()).token).toBeNull();
  });

  it("still forgets the token when the server is unreachable", async () => {
    const revoke = vi.fn(async () => {
      throw new ServerUnreachableError(new TypeError("Failed to fetch"));
    });

    const result = await unpairAgent(() => ({ revoke }));

    expect(result.revokeError).toContain("Failed to fetch");
    expect((await loadPairing()).token).toBeNull();
  });

  it("does not call the server when not paired", async () => {
    stubChromeStorage({});
    const makeClient = vi.fn();
    const result = await unpairAgent(makeClient);
    expect(makeClient).not.toHaveBeenCalled();
    expect(result.revokeError).toBeNull();
  });
});
