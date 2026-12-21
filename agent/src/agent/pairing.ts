import { ServerClient, normalizeBaseUrl } from "../server/client";
import { clearToken, loadPairing, savePairing, type PairingSettings } from "./storage";

export function agentVersion(): string {
  return chrome.runtime.getManifest().version;
}

/** Origin pattern for chrome.permissions, e.g. "https://checker.example/*". */
export function originPattern(serverUrl: string): string {
  return `${new URL(normalizeBaseUrl(serverUrl)).origin}/*`;
}

/**
 * Asks the user for host permission to the server origin.
 *
 * Must be called synchronously from a click handler (before any await),
 * otherwise Chrome rejects the request for lack of a user gesture.
 */
export function requestServerPermission(serverUrl: string): Promise<boolean> {
  return chrome.permissions.request({ origins: [originPattern(serverUrl)] });
}

export async function hasServerPermission(serverUrl: string): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: [originPattern(serverUrl)] });
  } catch {
    return false;
  }
}

export function defaultDeviceName(): string {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    "ПК";
  return `Chrome · ${platform}`;
}

export interface PairInput {
  serverUrl: string;
  code: string;
  deviceName: string;
}

/** Exchanges a one-time pairing code for an agent token and stores it. */
export async function pairAgent(input: PairInput): Promise<PairingSettings> {
  const serverUrl = normalizeBaseUrl(input.serverUrl);
  const code = input.code.trim();
  if (!code) throw new Error("Введіть код під'єднання з сервера.");

  const deviceName = input.deviceName.trim() || defaultDeviceName();
  const client = new ServerClient({ baseUrl: serverUrl, agentVersion: agentVersion() });
  const { token, agentId } = await client.pair(code, deviceName);

  return savePairing({ serverUrl, deviceName, token, agentId });
}

export interface UnpairResult {
  settings: PairingSettings;
  /** Set when the server could not be told; the token is forgotten locally anyway. */
  revokeError: string | null;
}

/**
 * Revokes the token on the server (POST /api/agent/revoke) and forgets it
 * locally. The local token is cleared even if the server is unreachable, so
 * the user is never stuck; the operator can still revoke the device on the
 * server's "Агенти" page.
 */
export async function unpairAgent(
  makeClient: (settings: PairingSettings & { token: string }) => Pick<ServerClient, "revoke"> = (
    settings,
  ) =>
    new ServerClient({
      baseUrl: settings.serverUrl,
      agentVersion: agentVersion(),
      token: settings.token,
    }),
): Promise<UnpairResult> {
  const current = await loadPairing();
  let revokeError: string | null = null;

  if (current.serverUrl && current.token) {
    try {
      await makeClient({ ...current, token: current.token }).revoke();
    } catch (error) {
      revokeError = error instanceof Error ? error.message : String(error);
    }
  }

  return { settings: await clearToken(), revokeError };
}
