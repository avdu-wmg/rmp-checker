// Typed wrappers around chrome.storage.
//
// local   - pairing data and settings, survives browser restarts.
// session - registry tab binding and runtime status (tab ids are not stable
//           across restarts, so they must not be persisted).

export interface PairingSettings {
  serverUrl: string;
  deviceName: string;
  token: string | null;
  agentId: string | null;
}

export interface TabBinding {
  tabId: number;
  title: string;
  url: string;
}

/** Written by the side panel; the service worker reads it for the badge watchdog. */
export interface AgentRuntimeStatus {
  running: boolean;
  /** Date.now() of the last loop iteration. */
  lastTickAt: number;
}

const PAIRING_DEFAULTS: PairingSettings = {
  serverUrl: "",
  deviceName: "",
  token: null,
  agentId: null,
};

const KEY_PAIRING = "pairing";
const KEY_BINDING = "registryTab";
const KEY_STATUS = "agentStatus";

export async function loadPairing(): Promise<PairingSettings> {
  const stored = await chrome.storage.local.get(KEY_PAIRING);
  return { ...PAIRING_DEFAULTS, ...(stored[KEY_PAIRING] as Partial<PairingSettings> | undefined) };
}

export async function savePairing(patch: Partial<PairingSettings>): Promise<PairingSettings> {
  const next = { ...(await loadPairing()), ...patch };
  await chrome.storage.local.set({ [KEY_PAIRING]: next });
  return next;
}

/** Forgets the token but keeps server URL and device name for re-pairing. */
export async function clearToken(): Promise<PairingSettings> {
  return savePairing({ token: null, agentId: null });
}

export function isPaired(settings: PairingSettings): settings is PairingSettings & {
  token: string;
  agentId: string;
} {
  return Boolean(settings.serverUrl && settings.token && settings.agentId);
}

export async function loadTabBinding(): Promise<TabBinding | null> {
  const stored = await chrome.storage.session.get(KEY_BINDING);
  return (stored[KEY_BINDING] as TabBinding | undefined) ?? null;
}

export async function saveTabBinding(binding: TabBinding | null): Promise<void> {
  if (binding) await chrome.storage.session.set({ [KEY_BINDING]: binding });
  else await chrome.storage.session.remove(KEY_BINDING);
}

export async function saveRuntimeStatus(status: AgentRuntimeStatus): Promise<void> {
  await chrome.storage.session.set({ [KEY_STATUS]: status });
}

export async function loadRuntimeStatus(): Promise<AgentRuntimeStatus | null> {
  const stored = await chrome.storage.session.get(KEY_STATUS);
  return (stored[KEY_STATUS] as AgentRuntimeStatus | undefined) ?? null;
}
