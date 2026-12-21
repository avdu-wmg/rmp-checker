import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "../package.json";
import { REGISTRY_ORIGIN } from "./shared/constants";

export default defineManifest({
  manifest_version: 3,
  name: "RMP — агент перевірки",
  short_name: "RMP агент",
  version: pkg.version,
  description:
    "Агент для сервера перевірки: виконує запити до ЄВГ, Реєстру зниклих і ДНДЕКЦ у вкладці реєстру та передає результати на сервер.",
  minimum_chrome_version: "116",
  permissions: ["sidePanel", "storage", "alarms", "tabs", "scripting"],
  host_permissions: [`${REGISTRY_ORIGIN}/*`],
  // The server URL is set by the user at pairing time, so its origin is
  // requested at runtime via chrome.permissions.request().
  optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
  action: {
    default_title: "Відкрити панель агента",
  },
  side_panel: {
    default_path: "src/sidepanel/index.html",
  },
  background: {
    service_worker: "src/background/service-worker.ts",
    type: "module",
  },
  content_scripts: [
    {
      matches: [`${REGISTRY_ORIGIN}/*`],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
});
