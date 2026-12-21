// Side panel UI.
//
// NOTE: the agent loop lives here, in the side panel page, on purpose. An MV3
// service worker is terminated after ~30 s without events, which would kill a
// long-running claim/heartbeat loop. The side panel stays alive while it is
// open, so the agent works only while the panel is open in some window.

import {
  AgentLoop,
  type AgentPhase,
  type LogLevel,
  type LoopState,
  type StopReason,
} from "../agent/loop";
import {
  agentVersion,
  defaultDeviceName,
  hasServerPermission,
  pairAgent,
  requestServerPermission,
  unpairAgent,
} from "../agent/pairing";
import { bindActiveTab, isRegistryUrl, tabStepRunner, validateBinding } from "../agent/registryTab";
import {
  clearToken,
  isPaired,
  loadPairing,
  saveRuntimeStatus,
  saveTabBinding,
  type PairingSettings,
  type TabBinding,
} from "../agent/storage";
import { ServerClient } from "../server/client";

const MAX_LOG_ENTRIES = 300;

function $<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const ui = {
  pairingStatus: $("pairing-status"),
  pairingForm: $<HTMLFormElement>("pairing-form"),
  serverUrl: $<HTMLInputElement>("server-url"),
  pairCode: $<HTMLInputElement>("pair-code"),
  deviceName: $<HTMLInputElement>("device-name"),
  pairButton: $<HTMLButtonElement>("pair-button"),
  pairedInfo: $("paired-info"),
  pairedServer: $("paired-server"),
  pairedDevice: $("paired-device"),
  pairedAgentId: $("paired-agent-id"),
  unpairButton: $<HTMLButtonElement>("unpair-button"),
  bindTab: $<HTMLButtonElement>("bind-tab-button"),
  boundTabStatus: $("bound-tab-status"),
  agentPhase: $("agent-phase"),
  start: $<HTMLButtonElement>("start-button"),
  stop: $<HTMLButtonElement>("stop-button"),
  currentTask: $("current-task"),
  currentTaskLabel: $("current-task-label"),
  currentTaskStep: $("current-task-step"),
  counterDone: $("counter-done"),
  counterFailed: $("counter-failed"),
  counterEmpty: $("counter-empty"),
  status: $("status-text"),
  logList: $<HTMLOListElement>("log-list"),
  clearLog: $<HTMLButtonElement>("clear-log"),
};

const state: {
  pairing: PairingSettings | null;
  binding: TabBinding | null;
  loop: AgentLoop | null;
  loopState: LoopState | null;
} = {
  pairing: null,
  binding: null,
  loop: null,
  loopState: null,
};

const PHASE_LABELS: Record<AgentPhase, string> = {
  stopped: "Зупинено",
  claiming: "Запит завдання",
  idle: "Очікування завдань",
  working: "Виконання",
  submitting: "Надсилання",
  backoff: "Повтор з'єднання",
};

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function setStatus(text: string, kind: "" | "success" | "error" = ""): void {
  ui.status.textContent = text;
  ui.status.className = `status${kind ? ` ${kind}` : ""}`;
}

function setPill(
  element: HTMLElement,
  text: string,
  kind: "muted" | "ok" | "warn" | "error",
): void {
  element.textContent = text;
  element.className = `pill pill-${kind}`;
}

function renderPairing(): void {
  const pairing = state.pairing;
  const paired = pairing !== null && isPaired(pairing);

  ui.pairingForm.hidden = paired;
  ui.pairedInfo.hidden = !paired;
  setPill(ui.pairingStatus, paired ? "Під'єднано" : "Не під'єднано", paired ? "ok" : "muted");

  if (pairing) {
    if (!ui.serverUrl.value) ui.serverUrl.value = pairing.serverUrl;
    if (!ui.deviceName.value) ui.deviceName.value = pairing.deviceName;
    ui.pairedServer.textContent = pairing.serverUrl;
    ui.pairedDevice.textContent = pairing.deviceName;
    ui.pairedAgentId.textContent = pairing.agentId ?? "";
  }
  ui.unpairButton.disabled = Boolean(state.loop?.running);
  renderControls();
}

function renderBinding(): void {
  if (!state.binding) {
    ui.boundTabStatus.textContent = "Вкладку не прив'язано";
    ui.boundTabStatus.className = "bound-tab-status not-bound";
    ui.bindTab.textContent = "Прив'язати активну вкладку";
  } else {
    ui.boundTabStatus.textContent = `Прив'язано: ${state.binding.title} · вкладка ${state.binding.tabId}`;
    ui.boundTabStatus.className = "bound-tab-status";
    ui.bindTab.textContent = "Переприв'язати активну вкладку";
  }
  renderControls();
}

function renderLoopState(): void {
  const loopState = state.loopState;
  const phase = loopState?.phase ?? "stopped";

  const pillKind = phase === "stopped" ? "muted" : phase === "backoff" ? "warn" : "ok";
  const label = loopState?.stopRequested ? "Зупиняється…" : PHASE_LABELS[phase];
  setPill(ui.agentPhase, label, pillKind);

  const task = loopState?.currentTask ?? null;
  ui.currentTask.hidden = !task;
  ui.currentTaskLabel.textContent = task?.label ?? "";
  ui.currentTaskStep.textContent = task?.step ? `Крок: ${task.step}` : "";

  ui.counterDone.textContent = String(loopState?.counters.done ?? 0);
  ui.counterFailed.textContent = String(loopState?.counters.failed ?? 0);
  ui.counterEmpty.textContent = String(loopState?.counters.emptyClaims ?? 0);

  renderControls();
}

function renderControls(): void {
  const running = Boolean(state.loop?.running);
  const paired = state.pairing !== null && isPaired(state.pairing);

  ui.start.disabled = running || !paired || !state.binding;
  ui.stop.disabled = !running || Boolean(state.loopState?.stopRequested);
  ui.bindTab.disabled = running;
  ui.unpairButton.disabled = running;
}

function appendLog(level: LogLevel, message: string): void {
  ui.logList.querySelector(".empty-state")?.remove();

  const item = document.createElement("li");
  item.className = `log-${level}`;
  const time = document.createElement("time");
  const now = new Date();
  time.dateTime = now.toISOString();
  time.textContent = now.toLocaleTimeString("uk-UA");
  const text = document.createElement("span");
  text.textContent = message;
  item.append(time, text);
  ui.logList.append(item);

  while (ui.logList.children.length > MAX_LOG_ENTRIES) {
    ui.logList.firstElementChild?.remove();
  }
  ui.logList.scrollTop = ui.logList.scrollHeight;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function onPairSubmit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const serverUrl = ui.serverUrl.value.trim();

  // chrome.permissions.request() needs the user gesture, so it has to be
  // called before anything else is awaited in this handler.
  let permissionRequest: Promise<boolean>;
  try {
    permissionRequest = requestServerPermission(serverUrl);
  } catch {
    setStatus("Некоректна адреса сервера.", "error");
    return;
  }

  ui.pairButton.disabled = true;
  setStatus("Під'єднання до сервера…");
  try {
    if (!(await permissionRequest)) {
      throw new Error("Без дозволу на доступ до сервера агент не зможе працювати.");
    }
    state.pairing = await pairAgent({
      serverUrl,
      code: ui.pairCode.value,
      deviceName: ui.deviceName.value,
    });
    ui.pairCode.value = "";
    setStatus("Агент під'єднано до сервера.", "success");
    appendLog("success", `Під'єднано до ${state.pairing.serverUrl}`);
  } catch (error) {
    setStatus(errorText(error), "error");
  } finally {
    ui.pairButton.disabled = false;
    renderPairing();
  }
}

async function onUnpair(): Promise<void> {
  if (state.loop?.running) return;
  if (!confirm("Від'єднати агент від сервера?")) return;
  const { settings, revokeError } = await unpairAgent();
  state.pairing = settings;
  if (revokeError) {
    appendLog(
      "warn",
      `Сервер не підтвердив відключення (${revokeError}). Токен видалено з браузера; за потреби відключіть пристрій на сторінці «Агенти».`,
    );
  } else {
    appendLog("info", "Агент від'єднано від сервера.");
  }
  setStatus("Агент від'єднано. Введіть новий код під'єднання.");
  renderPairing();
}

async function onBindTab(): Promise<void> {
  ui.bindTab.disabled = true;
  setStatus("Підключення до активної вкладки…");
  try {
    state.binding = await bindActiveTab();
    setStatus("Бокову панель прив'язано до вкладки реєстру.", "success");
  } catch (error) {
    state.binding = null;
    await saveTabBinding(null);
    setStatus(errorText(error), "error");
  } finally {
    renderBinding();
  }
}

async function onStart(): Promise<void> {
  const pairing = state.pairing;
  if (!pairing || !isPaired(pairing) || state.loop?.running) return;

  state.binding = await validateBinding();
  renderBinding();
  if (!state.binding) {
    setStatus("Прив'яжіть вкладку з авторизованим rmp.mvs.gov.ua.", "error");
    return;
  }
  if (!(await hasServerPermission(pairing.serverUrl))) {
    setStatus("Немає дозволу на доступ до сервера. Під'єднайте агент повторно.", "error");
    return;
  }

  const client = new ServerClient({
    baseUrl: pairing.serverUrl,
    agentVersion: agentVersion(),
    token: pairing.token,
  });

  const loop = new AgentLoop({
    client,
    runner: tabStepRunner,
    events: {
      onState: (loopState) => {
        state.loopState = loopState;
        renderLoopState();
        void saveRuntimeStatus({ running: loopState.phase !== "stopped", lastTickAt: Date.now() });
      },
      onLog: appendLog,
      onStopped: (reason, message) => void onLoopStopped(reason, message),
    },
  });
  state.loop = loop;

  setStatus("Агент працює. Не закривайте бокову панель і вкладку реєстру.", "success");
  renderControls();
  void loop.start();
}

async function onLoopStopped(reason: StopReason, message: string): Promise<void> {
  setStatus(message, reason === "user" ? "" : "error");
  await saveRuntimeStatus({ running: false, lastTickAt: Date.now() });

  if (reason === "unauthorized") {
    state.pairing = await clearToken();
    renderPairing();
  }
  if (reason === "tab_unavailable") {
    state.binding = await validateBinding();
    renderBinding();
  }
  renderControls();
}

function onStop(): void {
  state.loop?.stop();
  setStatus("Зупинка після завершення поточного завдання…");
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ---------------------------------------------------------------------------
// Tab tracking
// ---------------------------------------------------------------------------

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId !== state.binding?.tabId) return;
  state.binding = null;
  void saveTabBinding(null);
  renderBinding();
  if (state.loop?.running) {
    appendLog("warn", "Прив'язану вкладку закрито. Агент зупиниться після поточного завдання.");
    state.loop.stop();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId !== state.binding?.tabId) return;
  if (changeInfo.url && !isRegistryUrl(changeInfo.url)) {
    state.binding = null;
    void saveTabBinding(null);
    renderBinding();
    if (state.loop?.running) {
      appendLog("warn", "Прив'язана вкладка залишила сайт реєстру. Агент зупиниться.");
      state.loop.stop();
    }
    return;
  }
  if (changeInfo.title && state.binding) {
    state.binding = { ...state.binding, title: changeInfo.title };
    renderBinding();
  }
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

ui.pairingForm.addEventListener("submit", (event) => void onPairSubmit(event));
ui.unpairButton.addEventListener("click", () => void onUnpair());
ui.bindTab.addEventListener("click", () => void onBindTab());
ui.start.addEventListener("click", () => void onStart());
ui.stop.addEventListener("click", onStop);
ui.clearLog.addEventListener("click", () => {
  ui.logList.replaceChildren();
});

async function init(): Promise<void> {
  // A fresh panel never has a running loop; reset a stale flag left behind
  // when the panel was closed mid-run.
  await saveRuntimeStatus({ running: false, lastTickAt: Date.now() });

  state.pairing = await loadPairing();
  if (!state.pairing.deviceName) ui.deviceName.placeholder = defaultDeviceName();
  state.binding = await validateBinding();

  renderPairing();
  renderBinding();
  renderLoopState();

  if (isPaired(state.pairing) && state.binding) {
    setStatus("Готово до запуску.");
  }
  // TODO: optional auto-start after the panel is reopened (setting in storage).

  // Keep the watchdog timestamp fresh during long steps (dndekc paging can
  // take minutes without any loop state change).
  setInterval(() => {
    if (state.loop?.running) void saveRuntimeStatus({ running: true, lastTickAt: Date.now() });
  }, 20_000);
}

void init();
