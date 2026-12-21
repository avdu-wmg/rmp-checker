import { ServerClient, normalizeBaseUrl } from "../server/client";
import { clearToken, savePairing, type PairingSettings } from "./storage";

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

export async function unpairAgent(): Promise<PairingSettings> {
  // TODO: tell the server to revoke the token once it has an endpoint for that.
  return clearToken();
}
