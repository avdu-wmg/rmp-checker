// Service worker: opens the side panel on toolbar click and keeps the action
// badge in sync with the agent state. The agent loop itself lives in the
// side panel page (MV3 service workers are suspended when idle).

import { loadRuntimeStatus } from "../agent/storage";

const WATCHDOG_ALARM = "agent-watchdog";
/** The side panel ticks at least every ~30 s while running (idle backoff cap). */
const STALE_AFTER_MS = 90_000;

async function configureSidePanel(): Promise<void> {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.error("[rmp-agent] failed to configure side panel", error);
  }
}

async function refreshBadge(): Promise<void> {
  const status = await loadRuntimeStatus();
  if (!status?.running) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }
  const stale = Date.now() - status.lastTickAt > STALE_AFTER_MS;
  await chrome.action.setBadgeBackgroundColor({ color: stale ? "#b42318" : "#027a48" });
  await chrome.action.setBadgeText({ text: stale ? "!" : "ON" });
  await chrome.action.setTitle({
    title: stale
      ? "Агент не відповідає. Відкрийте бокову панель."
      : "Агент працює",
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void configureSidePanel();
  void chrome.alarms.create(WATCHDOG_ALARM, { periodInMinutes: 1 });
});

chrome.runtime.onStartup.addListener(() => {
  void configureSidePanel();
  void chrome.alarms.create(WATCHDOG_ALARM, { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === WATCHDOG_ALARM) void refreshBadge();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && "agentStatus" in changes) void refreshBadge();
});

void configureSidePanel();
