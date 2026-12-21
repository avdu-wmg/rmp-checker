# RMP — агент перевірки (Chrome MV3)

Розширення Chrome, яке працює як «браузерний агент» для сервера rmp-checker.
Воно під'єднується до сервера, по одному забирає рядки на перевірку, виконує
запити до ЄВГ, Реєстру зниклих і ДНДЕКЦ у вкладці з авторизованим
`https://rmp.mvs.gov.ua` і повертає на сервер сирі факти. Колонки Excel
(Q/R/S/T/K/L/N) формує сервер.

## Збірка

```bash
pnpm install
pnpm build        # результат у dist/ (+ перевірка маніфесту, scripts/verify-dist.mjs)
pnpm package      # zip з dist/: rmp-checker-agent-<версія>.zip (або pnpm package <файл.zip>)
pnpm test         # vitest + happy-dom, фікстури в tests/fixtures/registry
pnpm dev          # vite з HMR для розробки
```

## Встановлення (розпаковане розширення)

1. Відкрийте `chrome://extensions/` і увімкніть «Режим розробника».
2. «Завантажити розпаковане розширення» → виберіть теку `dist/`.
3. Відкрийте й авторизуйтеся на `https://rmp.mvs.gov.ua`.
4. Натисніть значок розширення — відкриється бокова панель.

## Під'єднання до сервера

1. На сервері в розділі «Агенти» згенеруйте одноразовий код.
2. У боковій панелі вкажіть адресу сервера, код і (за бажанням) назву пристрою,
   натисніть «Під'єднати». Chrome попросить дозвіл на доступ до адреси сервера.
3. Перейдіть у вкладку реєстру й натисніть «Прив'язати активну вкладку».
4. Натисніть «Запустити».

Агент працює, доки відкрита бокова панель і прив'язана вкладка. Якщо сесія
реєстру завершилась або змінилась верстка сторінок, агент повідомляє сервер і
зупиняється.

---

## English summary

Chrome MV3 extension acting as a thin browser agent for the rmp-checker server.
It pairs with the server, claims one row at a time, runs registry lookups from a
content script in the logged-in `rmp.mvs.gov.ua` tab (same-origin `fetch` with
cookies + `DOMParser`) and submits raw facts. The server computes the output
columns.

- **Build:** `pnpm install && pnpm build` → load `dist/` via _Load unpacked_.
  The build ends with `scripts/verify-dist.mjs`, which checks that every file
  the manifest references exists and that the content script modules are
  web-accessible on the registry origin. `pnpm package [out.zip]` zips `dist/`
  (used by the CI and release workflows).
- **Already open registry tabs:** the side panel injects the content script
  with `chrome.scripting.executeScript`, taking the built file names from
  `chrome.runtime.getManifest().content_scripts`.
- **Test:** `pnpm test`. Parsers are pure functions over `Document` and are
  tested against synthetic fixtures in `tests/fixtures/registry/`; anonymized
  real pages can be dropped into `tests/fixtures/registry/real/`.
- **Pairing:** get a one-time code on the server, enter server URL + code in the
  side panel, grant the host permission, bind the registry tab, press Start.

### Layout

| Path              | Purpose                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| `src/registry/`   | Normalization, registry fetcher, EVG / missing register / dndekc parsers |
| `src/content/`    | Content script: runs one pipeline step per message                       |
| `src/agent/`      | Claim → run → submit loop, pipeline, pairing, storage, tab binding       |
| `src/server/`     | Typed client for the agent HTTP API                                      |
| `src/sidepanel/`  | UI; also hosts the agent loop (MV3 service workers idle out)             |
| `src/background/` | Opens the side panel, badge watchdog                                     |
