// Binding to a logged-in registry tab and running pipeline steps in it.

import { RegistryError, TabUnavailableError, type FailureCode } from "../registry/errors";
import { REGISTRY_ORIGIN, STEP_TIMEOUT_MS } from "../shared/constants";
import {
  MSG_PING,
  MSG_STEP,
  type PingResponse,
  type StepName,
  type StepRequest,
  type StepResponse,
  type StepResultMap,
} from "../shared/messages";
import type { StepRunner } from "./pipeline";
import { loadTabBinding, saveTabBinding, type TabBinding } from "./storage";

const STEP_ATTEMPTS = 3;
const RETRY_BASE_MS = 750;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Step failed inside the content script; carries the code it reported. */
class StepFailedError extends RegistryError {
  constructor(code: FailureCode, message: string) {
    super(code, message);
  }
}

export function isRegistryUrl(url: string | undefined): boolean {
  return Boolean(url?.startsWith(`${REGISTRY_ORIGIN}/`));
}

async function waitForTabReady(tabId: number, timeoutMs = 20_000): Promise<chrome.tabs.Tab> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") return tab;
    await sleep(250);
  }
  throw new TabUnavailableError(
    "Вкладка реєстру ще завантажується. Дочекайтеся відкриття сторінки.",
  );
}

async function ping(tabId: number): Promise<boolean> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, { type: MSG_PING })) as
      PingResponse | undefined;
    return Boolean(response?.ok);
  } catch {
    return false;
  }
}

/**
 * Built content script files for the registry origin, as listed in the
 * manifest. The bundler renames them (hashes, a loader stub), so the built
 * manifest is the only reliable source of the paths for executeScript().
 */
export function registryContentScriptFiles(manifest: chrome.runtime.Manifest): string[] {
  const pattern = `${REGISTRY_ORIGIN}/*`;
  return (manifest.content_scripts ?? [])
    .filter((script) => script.matches?.includes(pattern))
    .flatMap((script) => script.js ?? []);
}

/** Pings until the script answers; the injected loader imports the module asynchronously. */
async function pingUntilReady(tabId: number, attempts = 10, intervalMs = 200): Promise<boolean> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await ping(tabId)) return true;
    await sleep(intervalMs);
  }
  return false;
}

/** Makes sure our content script is listening in the tab (injects it if not). */
export async function ensureContentScript(tabId: number): Promise<void> {
  await waitForTabReady(tabId);
  if (await ping(tabId)) return;

  // Tabs opened before the extension was installed/reloaded have no script.
  const files = registryContentScriptFiles(chrome.runtime.getManifest());
  if (files.length === 0) {
    throw new TabUnavailableError("У маніфесті розширення немає скрипту для сторінки реєстру.");
  }
  await chrome.scripting.executeScript({ target: { tabId }, files });
  if (!(await pingUntilReady(tabId))) {
    throw new TabUnavailableError("Не вдалося підключити розширення до сторінки реєстру.");
  }
}

export async function bindActiveTab(): Promise<TabBinding> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !isRegistryUrl(tab.url)) {
    throw new Error("В активній вкладці відкрийте авторизовану сторінку rmp.mvs.gov.ua.");
  }
  await ensureContentScript(tab.id);

  const binding: TabBinding = { tabId: tab.id, title: tab.title || "RMP", url: tab.url ?? "" };
  await saveTabBinding(binding);
  return binding;
}

/** Returns the stored binding if the tab still exists and still shows the registry. */
export async function validateBinding(): Promise<TabBinding | null> {
  const binding = await loadTabBinding();
  if (!binding) return null;
  try {
    const tab = await chrome.tabs.get(binding.tabId);
    if (!isRegistryUrl(tab.url)) throw new Error("left registry");
    const fresh = { ...binding, title: tab.title || binding.title, url: tab.url ?? binding.url };
    await saveTabBinding(fresh);
    return fresh;
  } catch {
    await saveTabBinding(null);
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new TabUnavailableError("Перевищено час очікування відповіді від вкладки.")),
        ms,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

function isChannelError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /message channel closed|receiving end does not exist|could not establish connection/i.test(
    text,
  );
}

/**
 * Sends one step to the registry tab with retries (3 attempts, 750 ms * n
 * backoff, like legacy). AUTH_REQUIRED and LAYOUT_CHANGED are not retried.
 */
async function sendStep<S extends StepName>(
  request: Extract<StepRequest, { step: S }>,
): Promise<StepResultMap[S]> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= STEP_ATTEMPTS; attempt += 1) {
    try {
      const binding = await validateBinding();
      if (!binding) {
        throw new TabUnavailableError("Вкладку реєстру не прив'язано або її закрито.");
      }
      await ensureContentScript(binding.tabId);

      const response = (await withTimeout(
        chrome.tabs.sendMessage(binding.tabId, request),
        STEP_TIMEOUT_MS,
      )) as StepResponse<S> | undefined;

      if (!response) throw new TabUnavailableError("Сайт не повернув відповідь.");
      if (response.ok) return response.result;
      throw new StepFailedError(response.error.code, response.error.message);
    } catch (error) {
      lastError = error;
      if (
        error instanceof RegistryError &&
        (error.code === "AUTH_REQUIRED" || error.code === "LAYOUT_CHANGED")
      ) {
        break;
      }
      if (attempt < STEP_ATTEMPTS) await sleep(RETRY_BASE_MS * attempt);
    }
  }

  if (isChannelError(lastError)) {
    throw new TabUnavailableError("Зв'язок із прив'язаною вкладкою перервано.");
  }
  throw lastError;
}

/** StepRunner that executes every step in the bound registry tab. */
export const tabStepRunner: StepRunner = {
  evg: (person) => sendStep<"evg">({ type: MSG_STEP, step: "evg", person }),
  missingRegister: (person) =>
    sendStep<"missingRegister">({ type: MSG_STEP, step: "missingRegister", person }),
  dndekc: (owner) => sendStep<"dndekc">({ type: MSG_STEP, step: "dndekc", owner }),
};
