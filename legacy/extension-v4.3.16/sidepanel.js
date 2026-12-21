(() => {
  "use strict";

  const elements = {
    bindTab: document.getElementById("bind-tab-button"),
    boundTabStatus: document.getElementById("bound-tab-status"),
    startRow: document.getElementById("start-row"),
    delayMs: document.getElementById("delay-ms"),
    uiScale: document.getElementById("ui-scale"),
    zoomValue: document.getElementById("zoom-value"),
    zoomOut: document.getElementById("zoom-out"),
    zoomIn: document.getElementById("zoom-in"),
    zoomReset: document.getElementById("zoom-reset"),
    inputFile: document.getElementById("input-file"),
    inputDrop: document.getElementById("input-drop"),
    inputFileName: document.getElementById("input-file-name"),
    inputFileHint: document.getElementById("input-file-hint"),
    inputMeta: document.getElementById("input-meta"),
    clearInput: document.getElementById("clear-input"),
    start: document.getElementById("start-button"),
    resume: document.getElementById("resume-button"),
    stop: document.getElementById("stop-button"),
    download: document.getElementById("download-button"),
    progressTitle: document.getElementById("progress-title"),
    progressCount: document.getElementById("progress-count"),
    progressBar: document.getElementById("progress-bar"),
    elapsed: document.getElementById("elapsed-time"),
    status: document.getElementById("status-text"),
    log: document.getElementById("log-list"),
    logPanel: document.getElementById("log-panel"),
    logToggle: document.getElementById("log-toggle"),
    logToggleIcon: document.getElementById("log-toggle-icon"),
    panelScroll: document.querySelector(".panel-scroll"),
    main: document.querySelector("main")
  };

  const state = {
    inputFile: null,
    inputBook: null,
    outputBook: null,
    rows: [],
    stopped: false,
    running: false,
    resultBlob: null,
    resultName: "",
    tabId: null,
    tabTitle: "",
    tabUrl: "",
    logs: [],
    nextIndex: 0,
    resumeAvailable: false,
    elapsedMs: 0,
    timerStartedAt: null,
    timerId: null
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function clean(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
      .replace(/\u00A0/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  function setStatus(text, kind = "") {
    elements.status.textContent = text;
    elements.status.className = `status${kind ? ` ${kind}` : ""}`;
  }

  function setProgress(done, total, title) {
    elements.progressTitle.textContent = title;
    elements.progressCount.textContent = `${done} / ${total}`;
    elements.progressBar.max = Math.max(total, 1);
    elements.progressBar.value = done;
  }

  function formatDuration(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds]
      .map((part) => String(part).padStart(2, "0"))
      .join(":");
  }

  function currentElapsedMs() {
    return state.elapsedMs + (
      state.timerStartedAt === null
        ? 0
        : Date.now() - state.timerStartedAt
    );
  }

  function renderElapsed() {
    elements.elapsed.textContent = formatDuration(currentElapsedMs());
  }

  function startTimer() {
    if (state.timerStartedAt !== null) return;
    state.timerStartedAt = Date.now();
    renderElapsed();
    state.timerId = window.setInterval(renderElapsed, 250);
  }

  function pauseTimer() {
    if (state.timerStartedAt !== null) {
      state.elapsedMs += Date.now() - state.timerStartedAt;
      state.timerStartedAt = null;
    }
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    renderElapsed();
  }

  function resetTimer() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
    }
    state.timerId = null;
    state.timerStartedAt = null;
    state.elapsedMs = 0;
    renderElapsed();
  }

  function bytesLabel(size) {
    if (size < 1024) return `${size} Б`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`;
    return `${(size / 1024 / 1024).toFixed(1)} МБ`;
  }

  function validStartRow() {
    return Math.max(1, Number.parseInt(elements.startRow.value, 10) || 3);
  }

  function validDelay() {
    return Math.min(
      10000,
      Math.max(0, Number.parseInt(elements.delayMs.value, 10) || 0)
    );
  }

  function validUiScale(value = elements.uiScale.value) {
    const parsed = Number.parseInt(value, 10) || 100;
    return Math.min(125, Math.max(70, Math.round(parsed / 5) * 5));
  }

  function applyUiScale(value, { persist = false } = {}) {
    const percent = validUiScale(value);
    const scale = percent / 100;

    elements.uiScale.value = String(percent);
    elements.zoomValue.value = `${percent}%`;
    elements.zoomValue.textContent = `${percent}%`;

    /*
      CSS zoom змінює розмір усього інтерфейсу. Щоб масштабований main
      і далі точно займав увесь viewport, задаємо обернені логічні розміри.
    */
    elements.main.style.zoom = String(scale);
    elements.main.style.width = `${window.innerWidth / scale}px`;
    elements.main.style.height = `${window.innerHeight / scale}px`;

    if (persist) {
      chrome.storage.local.set({ uiScale: percent });
    }
  }

  async function saveSettings() {
    await chrome.storage.local.set({
      startRow: validStartRow(),
      delayMs: validDelay(),
      uiScale: validUiScale()
    });
  }

  async function loadSettings() {
    const values = await chrome.storage.local.get({
      startRow: 3,
      delayMs: 300,
      uiScale: 100
    });
    elements.startRow.value = values.startRow;
    elements.delayMs.value = values.delayMs;
    applyUiScale(values.uiScale);
  }

  function resumeRowNumber() {
    return state.rows[state.nextIndex]?.row || "";
  }

  function updateButtons() {
    const hasFile = Boolean(state.inputFile && state.inputBook);
    const isBound = Number.isInteger(state.tabId);

    elements.bindTab.disabled = state.running;
    elements.start.disabled = state.running || !hasFile || !isBound;
    elements.stop.disabled = !state.running;
    elements.download.disabled = state.running || !state.resultBlob;

    const canResume = (
      !state.running &&
      state.resumeAvailable &&
      hasFile &&
      isBound &&
      state.outputBook &&
      state.nextIndex < state.rows.length
    );

    elements.resume.hidden = !state.resumeAvailable;
    elements.resume.disabled = !canResume;
    elements.resume.textContent = resumeRowNumber()
      ? `Продовжити з рядка ${resumeRowNumber()}`
      : "Продовжити перевірку";
  }

  function outputFileName() {
    const original = state.inputFile?.name || "result.xlsx";
    const base = original.replace(/\.xlsx$/i, "");
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = now.getFullYear();
    const hh = String(now.getHours()).padStart(2, "0");
    const min = String(now.getMinutes()).padStart(2, "0");
    return `${base} ${dd}_${mm}_${yyyy} ${hh}-${min}.xlsx`;
  }

  function renderBinding() {
    if (!Number.isInteger(state.tabId)) {
      elements.boundTabStatus.textContent = "Вкладку не прив’язано";
      elements.boundTabStatus.className = "bound-tab-status not-bound";
      elements.bindTab.textContent = "Прив’язати активну вкладку";
      updateButtons();
      return;
    }

    const label = clean(state.tabTitle) || "RMP";
    elements.boundTabStatus.textContent =
      `Прив’язано: ${label} · вкладка ${state.tabId}`;
    elements.boundTabStatus.className = "bound-tab-status";
    elements.bindTab.textContent = "Переприв’язати активну вкладку";
    updateButtons();
  }

  async function clearBinding(message = "Вкладку не прив’язано") {
    state.tabId = null;
    state.tabTitle = "";
    state.tabUrl = "";
    await chrome.storage.session.remove([
      "rmpBoundTabId",
      "rmpBoundTabTitle",
      "rmpBoundTabUrl"
    ]);
    renderBinding();
    elements.boundTabStatus.textContent = message;
  }

  async function waitForTabReady(tabId, timeoutMs = 20000) {
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return tab;
      await sleep(250);
    }

    throw new Error("Вкладка ще завантажується. Дочекайтеся відкриття сторінки.");
  }

  async function ensureContentScript(tabId) {
    await waitForTabReady(tabId);

    try {
      const ping = await chrome.tabs.sendMessage(tabId, {
        type: "RMP_BATCH_PING"
      });
      if (ping?.ok) return;
    } catch (_) {
      // Спроба ін’єкції нижче.
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });

    const ping = await chrome.tabs.sendMessage(tabId, {
      type: "RMP_BATCH_PING"
    });

    if (!ping?.ok) {
      throw new Error("Не вдалося підключити розширення до сторінки сайту.");
    }
  }

  async function getActiveRmpTab() {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });

    if (!tab?.id || !tab.url?.startsWith("https://rmp.mvs.gov.ua/")) {
      throw new Error(
        "В активній вкладці відкрийте авторизовану сторінку rmp.mvs.gov.ua."
      );
    }

    return tab;
  }

  async function bindActiveTab() {
    if (state.running) return;

    elements.bindTab.disabled = true;
    setStatus("Підключення до активної вкладки…");

    try {
      const tab = await getActiveRmpTab();
      await ensureContentScript(tab.id);

      state.tabId = tab.id;
      state.tabTitle = tab.title || "RMP";
      state.tabUrl = tab.url || "";

      await chrome.storage.session.set({
        rmpBoundTabId: state.tabId,
        rmpBoundTabTitle: state.tabTitle,
        rmpBoundTabUrl: state.tabUrl
      });

      renderBinding();
      setStatus("Бокову панель прив’язано до вкладки реєстру.", "success");
    } catch (error) {
      await clearBinding();
      setStatus(error?.message || String(error), "error");
    } finally {
      elements.bindTab.disabled = false;
      updateButtons();
    }
  }

  async function loadBinding() {
    const saved = await chrome.storage.session.get({
      rmpBoundTabId: null,
      rmpBoundTabTitle: "",
      rmpBoundTabUrl: ""
    });

    if (!Number.isInteger(saved.rmpBoundTabId)) {
      renderBinding();
      return;
    }

    try {
      const tab = await chrome.tabs.get(saved.rmpBoundTabId);
      if (!tab.url?.startsWith("https://rmp.mvs.gov.ua/")) {
        throw new Error("Збережена вкладка більше не містить сайт реєстру.");
      }

      state.tabId = tab.id;
      state.tabTitle = tab.title || saved.rmpBoundTabTitle || "RMP";
      state.tabUrl = tab.url || saved.rmpBoundTabUrl || "";
      renderBinding();
    } catch (_) {
      await clearBinding("Прив’язана вкладка була закрита");
    }
  }

  async function getBoundRmpTab() {
    if (!Number.isInteger(state.tabId)) {
      throw new Error("Спочатку натисніть «Прив’язати активну вкладку».");
    }

    let tab;
    try {
      tab = await chrome.tabs.get(state.tabId);
    } catch (_) {
      await clearBinding("Прив’язана вкладка була закрита");
      throw new Error("Прив’язана вкладка була закрита. Прив’яжіть іншу вкладку.");
    }

    if (!tab.url?.startsWith("https://rmp.mvs.gov.ua/")) {
      await clearBinding("Прив’язана вкладка залишила сайт реєстру");
      throw new Error(
        "У прив’язаній вкладці більше не відкрито rmp.mvs.gov.ua."
      );
    }

    state.tabTitle = tab.title || state.tabTitle;
    state.tabUrl = tab.url || state.tabUrl;
    renderBinding();
    return tab;
  }

  function configureDropZone(zone, input, onFile) {
    zone.addEventListener("click", () => input.click());
    zone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener("change", () => onFile(input.files?.[0] || null));

    for (const eventName of ["dragenter", "dragover"]) {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.add("dragover");
      });
    }

    for (const eventName of ["dragleave", "drop"]) {
      zone.addEventListener(eventName, (event) => {
        event.preventDefault();
        zone.classList.remove("dragover");
      });
    }

    zone.addEventListener("drop", (event) => {
      onFile(event.dataTransfer?.files?.[0] || null);
    });
  }

  function resetProcessingState() {
    state.outputBook = null;
    state.resultBlob = null;
    state.resultName = "";
    state.logs = [];
    state.nextIndex = 0;
    state.resumeAvailable = false;
    state.stopped = false;
    resetTimer();
    renderLog();
    setProgress(0, state.rows.length, "Готово до запуску");
    elements.download.textContent = "Завантажити результат";
  }

  async function selectInputFile(file) {
    state.inputBook = null;
    state.rows = [];
    resetProcessingState();

    if (!file) {
      state.inputFile = null;
      elements.inputFileName.textContent = "Файл не вибрано";
      elements.inputFileHint.textContent =
        "Перетягніть XLSX сюди або натисніть, щоб відкрити";
      elements.inputDrop.classList.remove("has-file");
      elements.inputMeta.textContent = "Очікується файл формату XLSX";
      elements.inputMeta.className = "file-meta";
      elements.clearInput.hidden = true;
      setStatus(
        "Прив’яжіть авторизовану вкладку rmp.mvs.gov.ua і додайте Excel файл."
      );
      updateButtons();
      return;
    }

    state.inputFile = file;
    elements.inputFileName.textContent = file.name;
    elements.inputFileHint.textContent =
      "Натисніть або перетягніть інший файл для заміни";
    elements.inputDrop.classList.add("has-file");
    elements.inputMeta.textContent = "Читання файлу…";
    elements.inputMeta.className = "file-meta";
    elements.clearInput.hidden = false;

    try {
      state.inputBook = await XlsxLite.open(file);
      state.rows = state.inputBook.getDataRows(validStartRow());
      elements.inputMeta.textContent =
        `${bytesLabel(file.size)} · рядків до обробки: ${state.rows.length}`;
      elements.inputMeta.className = "file-meta ok";
      setProgress(0, state.rows.length, "Готово до запуску");
      setStatus(`Файл «${file.name}» готовий.`, "success");
    } catch (error) {
      state.inputBook = null;
      state.rows = [];
      elements.inputMeta.textContent = error.message;
      elements.inputMeta.className = "file-meta error";
      setStatus(error.message, "error");
    }

    updateButtons();
  }

  function messageWithTimeout(tabId, payload, timeoutMs = 90000) {
    let timeoutId;

    return Promise.race([
      chrome.tabs.sendMessage(tabId, payload),
      new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => {
          const error = new Error(
            "Перевищено час очікування відповіді від вкладки."
          );
          error.code = "MESSAGE_TIMEOUT";
          reject(error);
        }, timeoutMs);
      })
    ]).finally(() => {
      if (timeoutId) window.clearTimeout(timeoutId);
    });
  }

  async function sendRequest(type, source) {
    let lastError;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const tab = await getBoundRmpTab();
        await ensureContentScript(tab.id);

        const response = await messageWithTimeout(tab.id, {
          type,
          source
        });

        if (!response?.ok) {
          const error = new Error(
            response?.error || "Сайт не повернув відповідь."
          );
          error.code = response?.code;
          throw error;
        }

        const result = response.result;
        const delay = validDelay();
        if (delay) await sleep(delay);
        return result;
      } catch (error) {
        lastError = error;

        if (
          error?.code === "LAYOUT_OR_AUTH" ||
          attempt === 3
        ) {
          break;
        }

        await sleep(750 * attempt);
      }
    }

    const text = clean(lastError?.message);
    if (
      /message channel closed|receiving end does not exist|could not establish connection/i.test(text)
    ) {
      const error = new Error(
        "Зв’язок із прив’язаною вкладкою перервано."
      );
      error.code = "CHANNEL_CLOSED";
      throw error;
    }

    throw lastError;
  }

  // Записує накопичені примітки/помилки у стовпець N поточного рядка.
  function writeNotes(book, row, notes) {
    if (!notes.length) return;
    book.setText(
      `N${row}`,
      notes.join("; "),
      [`N${row}`]
    );
  }

  // Низькорівнева версія sendRequest: не кидає виняток при HTTP-помилках,
  // а повертає об'єкт відповіді як є, щоб sidepanel міг накопичити
  // httpError у notes і продовжити обробку наступних рядків.
  // tabId передається ззовні — щоб не робити getBoundRmpTab() на кожен запит.
  async function sendRequestRaw(tabId, type, source) {
    let lastError;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await messageWithTimeout(tabId, { type, source });

        if (!response?.ok && response?.code !== "HTTP") {
          const error = new Error(
            response?.error || "Сайт не повернув відповідь."
          );
          error.code = response?.code;
          throw error;
        }

        // Повертаємо розширену відповідь: result + validationErrors + httpError.
        // Delay НЕ тут — застосовується один раз після всіх запитів рядка.
        return {
          result: response.result || { found: false },
          validationErrors: response.validationErrors || [],
          httpError: response.httpError || null
        };
      } catch (error) {
        lastError = error;

        if (
          error?.code === "LAYOUT_OR_AUTH" ||
          attempt === 3
        ) {
          break;
        }

        await sleep(750 * attempt);
      }
    }

    const text = clean(lastError?.message);
    if (
      /message channel closed|receiving end does not exist|could not establish connection/i.test(text)
    ) {
      const error = new Error(
        "Зв'язок із прив'язаною вкладкою перервано."
      );
      error.code = "CHANNEL_CLOSED";
      throw error;
    }

    throw lastError;
  }

  function writeOutputHeaders(book) {
    book.setTextIfBlank("Q1", "Анкета ЄВГ", ["P1"]);
    book.setTextIfBlank("R1", "Номер АЦК", ["Q1", "P1"]);
    book.setTextIfBlank(
      "S1",
      "Номер кримінального провадження",
      ["R1", "P1"]
    );
    book.setTextIfBlank("T1", "Приєднання АЦК", ["S1", "P1"]);
  }

  function writeEvg(book, row, result) {
    const found = Boolean(result.found || result.questionnaireFound);

    book.setText(
      `Q${row}`,
      found ? "Так" : "Ні",
      [`P${row}`, `Q${row}`]
    );
  }

  function writeDndekc(book, row, result) {
    book.setText(
      `K${row}`,
      result.found ? "Так" : "Ні",
      [`K${row}`, `J${row}`]
    );
    book.setText(
      `L${row}`,
      result.found && result.hasMatch ? "Так" : "Ні",
      [`L${row}`, `K${row}`]
    );
    book.setText(
      `R${row}`,
      result.found ? result.cardNumber : "",
      [`R${row}`, `P${row}`]
    );
    book.setText(
      `S${row}`,
      result.found ? result.erdr : "",
      [`S${row}`, `R${row}`, `P${row}`]
    );
    book.setText(
      `T${row}`,
      result.found
        ? (
          result.attachmentStatus ||
          (
            Number(result.candidateCount || 0) > 1
              ? "Потребує перевірки"
              : (
                result.archived
                  ? "Архівний"
                  : (
                    result.attachedAck
                      ? "Так"
                      : "Ні"
                  )
              )
          )
        )
        : "Ні",
      [`T${row}`, `S${row}`, `P${row}`]
    );
  }

  function buildLogElement(item) {
    const row = document.createElement("div");
    row.className = "log-row";

    const number = document.createElement("div");
    number.className = "log-number";
    number.textContent = `#${item.row}`;

    const content = document.createElement("div");
    content.className = "log-content";

    const name = document.createElement("div");
    name.className = "log-name";
    name.textContent = item.name || "Без ПІБ";

    content.append(name);

    if (item.ownerName && item.ownerName !== item.name) {
      const owner = document.createElement("div");
      owner.className = "log-note";
      owner.textContent = `ДНДЕКЦ: ${item.ownerName}`;
      content.append(owner);
    }

    const badges = document.createElement("div");
    badges.className = "log-badges";
    badges.append(
      badge(
        `ЄВГ: ${item.evg ? "Так" : "Ні"}`,
        item.evg ? "yes" : "no"
      )
    );

    if (item.registerChecked) {
      badges.append(
        badge(
          `Анкета РЗ: ${item.questionnaireRegister ? "Так" : "Ні"}`,
          item.questionnaireRegister ? "yes" : "no"
        )
      );

      // «Родичі» є третім кроком і перевіряються тільки якщо АНКЕТА_ не знайдена.
      if (!item.questionnaireRegister) {
        badges.append(
          badge(
            `Родичі РЗ: ${item.relativesRegister ? "Так" : "Ні"}`,
            item.relativesRegister ? "yes" : "no"
          )
        );
      }
    }

    badges.append(
      badge(
        `ДНДЕКЦ: ${item.dnd ? "Так" : "Ні"}`,
        item.dnd ? "yes" : "no"
      ),
      badge(
        `Збіг: ${item.hasMatch ? "Так" : "Ні"}`,
        item.hasMatch ? "yes" : "no"
      )
    );

    if (item.candidateCount > 1) {
      badges.append(
        badge(`Записів: ${item.candidateCount}`, "warn")
      );
    }

    if (item.attachmentStatus) {
      badges.append(
        badge(
          `Приєднання АЦК: ${item.attachmentStatus}`,
          (
            item.archived ||
            item.candidateCount > 1
          ) ? "warn" : "info"
        )
      );
    }

    content.append(badges);

    if (item.cardNumber) {
      const card = document.createElement("div");
      card.className = "log-note";
      card.textContent = `АЦК: ${item.cardNumber}`;
      content.append(card);
    }

    if (item.erdr) {
      const erdr = document.createElement("div");
      erdr.className = "log-note";
      erdr.textContent = `КП: ${item.erdr}`;
      content.append(erdr);
    }

    if (item.note) {
      const note = document.createElement("div");
      note.className = "log-note";
      note.textContent = item.note;
      content.append(note);
    }

    row.append(number, content);
    return row;
  }

  function scrollLogToBottom() {
    const moveToBottom = () => {
      elements.log.scrollTop = elements.log.scrollHeight;
    };

    window.requestAnimationFrame(() => {
      moveToBottom();
      window.requestAnimationFrame(moveToBottom);
      window.setTimeout(moveToBottom, 50);
    });
  }

  function logRow(record) {
    state.logs.push(record);

    const empty = elements.log.querySelector(".empty-state");
    if (empty) empty.remove();

    elements.log.append(buildLogElement(record));
    scrollLogToBottom();
  }

  function badge(text, type) {
    const span = document.createElement("span");
    span.className = `badge ${type}`;
    span.textContent = text;
    return span;
  }

  function renderLog() {
    elements.log.replaceChildren();

    if (!state.logs.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent =
        "Після запуску тут з’являться результати по рядках.";
      elements.log.append(empty);
      return;
    }

    for (const item of state.logs) {
      elements.log.append(buildLogElement(item));
    }

    scrollLogToBottom();
  }

  async function prepareOutputBook() {
    state.outputBook = await XlsxLite.open(state.inputFile);
    writeOutputHeaders(state.outputBook);
  }

  async function finalizeResult(partial = false) {
    state.resultBlob = await state.outputBook.toBlob();
    state.resultName = outputFileName();
    elements.download.textContent = partial
      ? "Завантажити частковий результат"
      : "Завантажити результат";
    updateButtons();
  }

  async function processRows({ resume }) {
    if (state.running) return;

    if (!state.inputFile || !state.inputBook) {
      setStatus("Спочатку виберіть коректний Excel файл.", "error");
      return;
    }

    try {
      await getBoundRmpTab();
    } catch (error) {
      setStatus(error?.message || String(error), "error");
      return;
    }

    await saveSettings();

    if (!resume) {
      state.rows = state.inputBook.getDataRows(validStartRow());

      if (!state.rows.length) {
        setStatus(
          "Починаючи з указаного рядка даних не знайдено.",
          "error"
        );
        return;
      }

      resetProcessingState();
      await prepareOutputBook();
    } else if (
      !state.outputBook ||
      state.nextIndex >= state.rows.length
    ) {
      setStatus("Немає незавершеної перевірки для продовження.", "error");
      return;
    }

    state.running = true;
    state.stopped = false;
    state.resumeAvailable = false;
    state.resultBlob = null;
    updateButtons();
    startTimer();

    const total = state.rows.length;

    setProgress(
      state.nextIndex,
      total,
      resume ? "Продовження обробки" : "Обробка"
    );

    try {
      const tab = await getBoundRmpTab();
      await ensureContentScript(tab.id);

      setStatus(
        resume
          ? `Продовження з рядка ${resumeRowNumber()}…`
          : `Підготовлено ${total} рядків.`
      );

      for (
        let index = state.nextIndex;
        index < state.rows.length;
        index += 1
      ) {
        if (state.stopped) break;

        const item = state.rows[index];
        const missingName = clean(
          `${item.missingLastName} ${item.missingFirstName} ${item.missingMiddleName}`
        );
        const ownerName = clean(
          `${item.ownerLastName} ${item.ownerFirstName} ${item.ownerMiddleName}`
        );

        setProgress(
          state.nextIndex,
          total,
          `Рядок ${item.row}: ЄВГ`
        );
        setStatus(
          `${missingName || "Без ПІБ"} — перевірка ЄВГ…`
        );

        let evg = { found: false };
        let missingRegister = {
          found: false,
          questionnaireFound: false,
          relativesFound: false,
          relativesCount: 0,
          fileName: "",
          checked: false
        };
        let dnd = { found: false };
        const notes = [];

        const hasMissingPersonData = [
          item.missingLastName,
          item.missingFirstName,
          item.missingMiddleName,
          item.missingBirthday
        ].every((value) => clean(value) !== "");

        if (hasMissingPersonData) {
          // --- ЄВГ ---
          const evgResponse = await sendRequestRaw(tab.id, "RMP_BATCH_EVG", {
            lastName: clean(item.missingLastName),
            firstName: clean(item.missingFirstName),
            middleName: clean(item.missingMiddleName),
            birthday: clean(item.missingBirthday)
          });

          // Накопичуємо помилки валідації (дата, алфавіт) — вони однакові
          // для ЄВГ і Реєстру зниклих, тому додаємо один раз.
          for (const ve of (evgResponse.validationErrors || [])) {
            if (!notes.includes(ve)) notes.push(ve);
          }
          if (evgResponse.httpError) notes.push(evgResponse.httpError);

          evg = evgResponse.result || { found: false };

          // Реєстр зниклих є резервним кроком: відкриваємо його тільки якщо
          // ЄВГ не дав позитивного результату.
          if (!evg.found) {
            setStatus(
              `${missingName || "Без ПІБ"} — перевірка анкети/родичів у Реєстрі зниклих…`
            );

            // --- Реєстр зниклих ---
            // Усередині content.js послідовність така:
            // 1) знайти картку; 2) знайти АНКЕТА_; 3) якщо анкети немає —
            // перейти у relative/ і перевірити наявність хоча б одного родича.
            const missingResponse = await sendRequestRaw(tab.id, "RMP_BATCH_MISSING_REGISTER", {
              lastName: clean(item.missingLastName),
              firstName: clean(item.missingFirstName),
              middleName: clean(item.missingMiddleName),
              birthday: clean(item.missingBirthday)
            });

            if (missingResponse.httpError) notes.push(missingResponse.httpError);
            missingRegister = {
              ...(missingResponse.result || {}),
              found: Boolean(missingResponse.result?.found),
              questionnaireFound: Boolean(missingResponse.result?.questionnaireFound),
              relativesFound: Boolean(missingResponse.result?.relativesFound),
              relativesCount: Number(missingResponse.result?.relativesCount || 0),
              fileName: missingResponse.result?.fileName || "",
              checked: true
            };

            // У N пишемо тільки факт знайденої АНКЕТА_.
            // Якщо Q стало «Так» лише через наявність родичів — у N нічого не додаємо.
            if (missingRegister.questionnaireFound) {
              notes.push("Анкета знайдена в РЗ");
            }
          }
        } else {
          notes.push("ЄВГ/Реєстр зниклих: відсутні дані у C–F");
        }

        evg.questionnaireFound = Boolean(missingRegister.found);
        writeEvg(state.outputBook, item.row, evg);

        if (state.stopped) break;

        setProgress(
          state.nextIndex,
          total,
          `Рядок ${item.row}: ДНДЕКЦ`
        );
        setStatus(
          `${ownerName || "Без ПІБ"} — перевірка ДНДЕКЦ…`
        );

        const hasOwnerData = [
          item.ownerLastName,
          item.ownerFirstName,
          item.ownerMiddleName
        ].every((value) => clean(value) !== "");

        if (hasOwnerData) {
          // Примітка: attached_rz=True не використовується API ДНДЕКЦ — не передаємо.
          const dndResponse = await sendRequestRaw(tab.id, "RMP_BATCH_DNDEKC", {
            lastName: clean(item.ownerLastName),
            firstName: clean(item.ownerFirstName),
            middleName: clean(item.ownerMiddleName),
            kp: clean(item.kp)
          });

          for (const ve of (dndResponse.validationErrors || [])) {
            if (!notes.includes(ve)) notes.push(ve);
          }
          if (dndResponse.httpError) notes.push(dndResponse.httpError);
          dnd = dndResponse.result || { found: false };
        } else {
          notes.push("ДНДЕКЦ: відсутні дані у H–J");
        }

        writeDndekc(state.outputBook, item.row, dnd);
        writeNotes(state.outputBook, item.row, notes);

        state.nextIndex = index + 1;

        setProgress(
          state.nextIndex,
          total,
          "Обробка"
        );

        logRow({
          row: item.row,
          name: missingName || ownerName,
          ownerName,
          evg: Boolean(evg.found),
          questionnaireEvg: Boolean(evg.found),
          registerChecked: Boolean(missingRegister.checked),
          questionnaireRegister: Boolean(missingRegister.questionnaireFound),
          relativesRegister: Boolean(missingRegister.relativesFound),
          dnd: Boolean(dnd.found),
          hasMatch: Boolean(dnd.found && dnd.hasMatch),
          cardNumber: dnd.cardNumber || "",
          erdr: dnd.erdr || "",
          candidateCount: Number(dnd.candidateCount || 0),
          archived: Boolean(dnd.archived),
          attachmentStatus: dnd.attachmentStatus || "",
          note: notes.join("; ")
        });

        // Один delay на рядок (а не на кожен із 3 запитів).
        const delay = validDelay();
        if (delay) await sleep(delay);
        else await sleep(0);
      }

      pauseTimer();

      if (state.stopped && state.nextIndex < total) {
        state.resumeAvailable = true;
        setStatus(
          `Перевірку зупинено. Можна продовжити з рядка ${resumeRowNumber()}. ` +
          `Пройшло ${formatDuration(state.elapsedMs)}.`,
          "error"
        );
        setProgress(
          state.nextIndex,
          total,
          "Зупинено"
        );
        await finalizeResult(true);
        return;
      }

      setStatus("Формування XLSX…");
      await finalizeResult(false);
      state.resumeAvailable = false;
      setProgress(total, total, "Завершено");
      setStatus(
        `Перевірку завершено за ${formatDuration(state.elapsedMs)}. ` +
        "Результат готовий до завантаження.",
        "success"
      );
    } catch (error) {
      console.error(error);
      pauseTimer();

      state.resumeAvailable = (
        Boolean(state.outputBook) &&
        state.nextIndex < state.rows.length
      );

      const row = resumeRowNumber();
      const continuation = row
        ? ` Після відновлення зв’язку натисніть «Продовжити з рядка ${row}».`
        : "";

      setStatus(
        `${error?.message || String(error)}${continuation} ` +
        `Пройшло ${formatDuration(state.elapsedMs)}.`,
        "error"
      );

      elements.progressTitle.textContent = row
        ? `Помилка на рядку ${row}`
        : "Помилка";

      if (state.outputBook) {
        try {
          await finalizeResult(true);
        } catch (exportError) {
          console.error("[RMP Excel] Не вдалося створити частковий файл:", exportError);
        }
      }
    } finally {
      pauseTimer();
      state.running = false;
      updateButtons();
    }
  }

  async function downloadResult() {
    if (!state.resultBlob) return;

    const url = URL.createObjectURL(state.resultBlob);

    try {
      await chrome.downloads.download({
        url,
        filename: state.resultName,
        saveAs: true
      });
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }

  configureDropZone(
    elements.inputDrop,
    elements.inputFile,
    selectInputFile
  );

  elements.bindTab.addEventListener("click", bindActiveTab);

  elements.clearInput.addEventListener("click", (event) => {
    event.stopPropagation();
    elements.inputFile.value = "";
    selectInputFile(null);
  });

  elements.startRow.addEventListener("change", async () => {
    await saveSettings();

    if (state.inputBook) {
      state.rows = state.inputBook.getDataRows(validStartRow());
      resetProcessingState();
      elements.inputMeta.textContent =
        `${bytesLabel(state.inputFile.size)} · рядків до обробки: ${state.rows.length}`;
      setStatus(
        "Початковий рядок змінено. Запустіть перевірку заново."
      );
    }

    updateButtons();
  });

  elements.delayMs.addEventListener("change", saveSettings);

  elements.start.addEventListener("click", () => {
    processRows({ resume: false });
  });

  elements.resume.addEventListener("click", () => {
    processRows({ resume: true });
  });

  elements.stop.addEventListener("click", () => {
    state.stopped = true;
    elements.stop.disabled = true;
    setStatus("Зупинка після завершення поточного запиту…");
  });

  elements.download.addEventListener("click", downloadResult);

  chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabId === state.tabId) {
      clearBinding("Прив’язана вкладка була закрита");
      if (state.running) {
        state.stopped = true;
      }
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (tabId !== state.tabId) return;

    if (
      changeInfo.url &&
      !changeInfo.url.startsWith("https://rmp.mvs.gov.ua/")
    ) {
      clearBinding("Прив’язана вкладка залишила сайт реєстру");
      if (state.running) {
        state.stopped = true;
      }
      return;
    }

    if (changeInfo.title) {
      state.tabTitle = changeInfo.title;
      renderBinding();
    }
  });

  elements.logToggle.addEventListener("click", () => {
    const collapsed = elements.logPanel.classList.toggle("is-collapsed");
    elements.logToggle.setAttribute(
      "aria-expanded",
      collapsed ? "false" : "true"
    );
    elements.logToggleIcon.textContent = collapsed ? "▶" : "▼";

    if (!collapsed) {
      scrollLogToBottom();
    }
  });

  elements.uiScale.addEventListener("input", () => {
    applyUiScale(elements.uiScale.value);
  });

  elements.uiScale.addEventListener("change", () => {
    applyUiScale(elements.uiScale.value, { persist: true });
  });

  elements.zoomOut.addEventListener("click", () => {
    applyUiScale(validUiScale() - 5, { persist: true });
  });

  elements.zoomIn.addEventListener("click", () => {
    applyUiScale(validUiScale() + 5, { persist: true });
  });

  elements.zoomReset.addEventListener("click", () => {
    applyUiScale(100, { persist: true });
  });

  window.addEventListener("resize", () => {
    applyUiScale(validUiScale());
    scrollLogToBottom();
  });

  Promise.all([
    loadSettings(),
    loadBinding()
  ]).finally(() => {
    renderElapsed();
    updateButtons();
    applyUiScale(validUiScale());
  });
})();
