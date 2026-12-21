(() => {
  "use strict";

  if (globalThis.__RMP_EXCEL_CONTENT_V43__) return;
  globalThis.__RMP_EXCEL_CONTENT_V43__ = true;

  function clean(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
      .replace(/\u00A0/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  // Нормалізація ПІБ, які приходять з Excel.
  // Окрім пробілів та невидимих символів, прибираємо типові
  // латинські символи, які в українському ПІБ візуально замінюють
  // кириличні (найчастіше I/i замість І/і).
  // Також нормалізуємо всі варіанти апострофа до стандартного U+0027,
  // бо Excel може зберігати ʼ (U+02BC), ʻ (U+02BB), ' (U+2018),
  // ' (U+2019), ` (U+0060) тощо — і сервер їх не розпізнає.
  function normalizeNameInput(value) {
    return clean(value)
      .replace(/[\u02BC\u02BB\u2018\u2019\u201A\u201B\u0060\u00B4\uFF07]/gu, "\u0027")
      .replace(/I/gu, "І")
      .replace(/i/gu, "і")
      .replace(/A/gu, "А")
      .replace(/a/gu, "а")
      .replace(/C/gu, "С")
      .replace(/c/gu, "с")
      .replace(/E/gu, "Е")
      .replace(/e/gu, "е")
      .replace(/H/gu, "Н")
      .replace(/h/gu, "н")
      .replace(/K/gu, "К")
      .replace(/k/gu, "к")
      .replace(/M/gu, "М")
      .replace(/m/gu, "м")
      .replace(/O/gu, "О")
      .replace(/o/gu, "о")
      .replace(/P/gu, "Р")
      .replace(/p/gu, "р")
      .replace(/T/gu, "Т")
      .replace(/t/gu, "т")
      .replace(/X/gu, "Х")
      .replace(/x/gu, "х")
      .replace(/Y/gu, "У")
      .replace(/y/gu, "у");
  }

  function normalize(value) {
    return normalizeNameInput(value)
      .replace(/[ʼʻ‘’‚‛`´＇]/gu, "'")
      .toLocaleLowerCase("uk-UA");
  }

  function normalizeId(value) {
    return clean(value).replace(/\s+/gu, "");
  }

  function normalizeDate(value) {
    // Прибираємо ведучий апостроф, який Excel іноді додає до дати-рядка
    // (наприклад, `'16.04.2003 зберігається як '16.04.2003).
    let text = clean(value).replace(/^'+/, "");

    // Замінюємо пробіл між частинами дати на крапку:
    // «24.03 1986» → «24.03.1986», «24.03 86» не зачіпаємо.
    text = text.replace(
      /^(\d{1,2}[.\/-]\d{1,2})\s+(\d{4})$/,
      "$1.$2"
    );

    let match = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/.exec(text);
    if (match) {
      return `${String(match[1]).padStart(2, "0")}.${String(match[2]).padStart(2, "0")}.${match[3]}`;
    }

    match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(text);
    if (match) {
      return `${String(match[3]).padStart(2, "0")}.${String(match[2]).padStart(2, "0")}.${match[1]}`;
    }

    return text;
  }

  // Перевіряє, чи рядок є коректною датою у форматі DD.MM.YYYY.
  function isValidDate(text) {
    const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
    if (!match) return false;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    if (month < 1 || month > 12) return false;
    if (day < 1 || day > 31) return false;
    // Перевірка реальної кількості днів у місяці.
    const date = new Date(year, month - 1, day);
    return (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    );
  }

  // Перевіряє, чи рядок містить лише символи, допустимі для українського
  // ПІБ: кирилиця, апостроф, пробіл, дефіс.
  function hasNonUkrainianChars(text) {
    return /[^\u0400-\u04FF\u0027\u02BC\s\-]/u.test(text);
  }

  // Нормалізація для API-запитів icontains: прибираємо апостроф зовсім,
  // бо Django icontains з апострофом буквально фільтрує і не знаходить
  // записи де апостроф відрізняється на рівні БД.
  // Порівняння точне ПІБ відбувається після — через normalize() на результатах.
  function normalizeForQuery(value) {
    return normalizeNameInput(value).replace(/'/gu, "");
  }

  function buildQuery(parameters) {
    return Object.entries(parameters)
      .filter(([, value]) => value !== null && value !== undefined && clean(value) !== "")
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(clean(value))}`)
      .join("&");
  }

  function hasIcon(container, iconId) {
    return [...container.querySelectorAll("use")].some((use) => {
      const href =
        use.getAttribute("href") ||
        use.getAttribute("xlink:href") ||
        "";

      return href.includes(`#${iconId}`);
    });
  }

  function uniqueClean(values) {
    const seen = new Set();
    const result = [];

    for (const value of values) {
      const text = clean(value);
      const key = normalizeId(text);
      if (!text || seen.has(key)) continue;
      seen.add(key);
      result.push(text);
    }

    return result;
  }

  function setsEqual(left, right) {
    if (left.size !== right.size) return false;
    for (const value of left) {
      if (!right.has(value)) return false;
    }
    return true;
  }

  async function fetchDocument(path) {
    if (!path.startsWith("/evg/") && !path.startsWith("/dndekc/") && !path.startsWith("/register/missing/")) {
      throw new Error("Заборонений шлях запиту.");
    }

    const response = await fetch(new URL(path, location.origin), {
      method: "GET",
      credentials: "include",
      headers: {
        Accept: "text/html,application/xhtml+xml"
      },
      cache: "no-store"
    });

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.code = "HTTP";
      throw error;
    }

    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");

    return {
      doc,
      finalUrl: response.url
    };
  }

  function assertTable(doc, finalUrl, selector, registryName) {
    const table = doc.querySelector(selector);

    if (!table) {
      const error = new Error(
        finalUrl.includes("/auth/")
          ? "Сесія завершена. Авторизуйтеся на сайті повторно."
          : `Не знайдено таблицю ${registryName}. Можливо, змінилася структура сторінки.`
      );
      error.code = "LAYOUT_OR_AUTH";
      throw error;
    }

    return table;
  }

  async function searchEvg(source) {
    const lastName = normalizeForQuery(source.lastName);
    const birthday = normalizeDate(source.birthday);

    const query = buildQuery({
      pib: lastName,
      missing_person__birthday: birthday
    });

    const { doc, finalUrl } = await fetchDocument(`/evg/?${query}`);
    const table = assertTable(doc, finalUrl, "table.evg__table", "ЄВГ");

    const expectedName = normalize(
      `${clean(source.lastName)} ${clean(source.firstName)} ${clean(source.middleName)}`
    );
    const expectedBirthday = birthday;

    const rows = [...table.querySelectorAll("tbody tr.evg__table-row")];

    for (const row of rows) {
      const cells = [...row.querySelectorAll(":scope > td")];
      if (cells.length < 4) continue;

      const fullName = clean(cells[2]?.textContent);
      const rowBirthday = normalizeDate(cells[3]?.textContent);
      const matchType = clean(
        cells[8]?.querySelector(".evg__match-wrapper span")?.textContent
      );

      if (
        normalize(fullName) === expectedName &&
        rowBirthday === expectedBirthday &&
        normalize(matchType) === "точне"
      ) {
        return {
          found: true,
          fullName,
          birthday: rowBirthday,
          matchType
        };
      }
    }

    return { found: false };
  }


  function looksLikeQuestionnaireFile(value) {
    const text = clean(value);
    if (!text) return false;

    // Для Реєстру зниклих перевіряємо тільки стабільний префікс файла
    // «АНКЕТА_». ПІБ усередині назви файла навмисно НЕ звіряємо, бо
    // у Реєстрі та Excel можуть відрізнятися написання імені/по батькові.
    const decoded = (() => {
      try {
        return decodeURIComponent(text);
      } catch (_) {
        return text;
      }
    })();

    const leaf = decoded
      .split(/[?#]/u)[0]
      .split(/[\\/]/u)
      .pop()
      .trim();

    return /^анкета_/iu.test(leaf) || /(?:^|\s)анкета_/iu.test(decoded);
  }

  function extractQuestionnaireFile(doc) {
    // Основний варіант — назва файла є текстом посилання/кнопки або
    // одним з атрибутів елемента. Порівнюємо лише префікс «АНКЕТА_».
    for (const element of doc.querySelectorAll(
      "a[href], [download], [data-href], [data-file], [data-url], iframe[src], object[data], embed[src]"
    )) {
      const values = [
        element.textContent,
        element.getAttribute("download"),
        element.getAttribute("href"),
        element.getAttribute("data-href"),
        element.getAttribute("data-file"),
        element.getAttribute("data-url"),
        element.getAttribute("src"),
        element.getAttribute("data")
      ];

      for (const value of values) {
        const text = clean(value);
        if (!text || !looksLikeQuestionnaireFile(text)) continue;

        let decoded = text;
        try {
          decoded = decodeURIComponent(text);
        } catch (_) {
          // Залишаємо початковий текст, якщо це не URL-encoded рядок.
        }

        const fileName = decoded
          .split(/[?#]/u)[0]
          .split(/[\\/]/u)
          .pop()
          .trim();

        return {
          found: true,
          fileName: fileName || text
        };
      }
    }

    // Резерв: шукаємо буквальний префікс «АНКЕТА_» у видимому тексті.
    // Усе після префікса може містити будь-яке написання ПІБ.
    const bodyText = clean(doc.documentElement?.textContent || "");
    const textMatch = bodyText.match(/(?:^|\s)(анкета_[^\s<>"']+)/iu);
    if (textMatch) {
      return {
        found: true,
        fileName: clean(textMatch[1])
      };
    }

    // Ще один резерв для випадку, коли ім'я файла є тільки у сирому HTML
    // або в атрибуті, але не потрапило в textContent.
    const html = doc.documentElement?.innerHTML || "";
    const htmlMatch = html.match(/анкета_[^<>"']+/iu);
    if (htmlMatch) {
      return {
        found: true,
        fileName: clean(htmlMatch[0])
      };
    }

    return {
      found: false,
      fileName: ""
    };
  }

  function isMissingRegisterDetailDocument(doc, finalUrl = "") {
    const pageText = normalize(doc.documentElement?.textContent || "");
    if (pageText.includes("id реєстрового запису")) return true;

    // Додаткова перевірка URL. Список має шлях /register/missing/,
    // а картка — дочірній шлях після /register/missing/.
    try {
      const url = new URL(finalUrl || location.href, location.origin);
      const path = url.pathname.replace(/\/+$/u, "");
      return path.startsWith("/register/missing/") && path !== "/register/missing";
    } catch (_) {
      return false;
    }
  }

  function missingRegisterDetailPath(value) {
    const text = clean(value);
    if (!text) return "";

    try {
      const url = new URL(text, new URL("/register/missing/", location.origin));
      if (url.origin !== location.origin) return "";

      const pathWithoutTrailingSlash = url.pathname.replace(/\/+$/u, "");
      if (
        !pathWithoutTrailingSlash.startsWith("/register/missing/") ||
        pathWithoutTrailingSlash === "/register/missing"
      ) {
        return "";
      }

      return `${url.pathname}${url.search}`;
    } catch (_) {
      return "";
    }
  }

  function missingRecordTextMatches(text, source) {
    const normalizedText = normalize(text);
    const expectedParts = [
      source.lastName,
      source.firstName,
      source.middleName
    ]
      .map((value) => normalize(value))
      .filter(Boolean);

    return expectedParts.length === 3 &&
      expectedParts.every((part) => normalizedText.includes(part));
  }

  function missingRecordSurnameMatches(text, source) {
    const surname = normalize(source.lastName);
    return Boolean(surname) && normalize(text).includes(surname);
  }

  function missingRecordTextHasBirthday(text, source) {
    const birthday = normalizeDate(source.birthday);
    if (!birthday) return false;

    const [day, month, year] = birthday.split(".");
    const variants = [
      birthday,
      `${day}/${month}/${year}`,
      `${day}-${month}-${year}`,
      `${year}-${month}-${day}`
    ];

    const normalizedText = clean(text);
    return variants.some((variant) => normalizedText.includes(variant));
  }

  function candidateContext(element) {
    // У реєстрі посилання може лежати безпосередньо в tr/data-href,
    // або всередині клітинки/картки. Шукаємо найменший батьківський блок,
    // який містить дані конкретного результату, але не беремо всю таблицю.
    const preferred = element.closest(
      "tr, [role='row'], li, article, .table-row, .list-row, .card, [data-row]"
    );
    if (preferred) return preferred;

    let current = element;
    for (let depth = 0; depth < 5 && current?.parentElement; depth += 1) {
      current = current.parentElement;
      if (current === element.ownerDocument?.body) break;
      if (missingRegisterDetailPath(
        current.getAttribute?.("data-href") || ""
      )) {
        return current;
      }
    }

    return element.parentElement || element;
  }

  function missingRegisterTargetFromElement(element) {
    const directValues = [
      element.getAttribute("href"),
      element.getAttribute("data-href"),
      element.getAttribute("data-url"),
      element.getAttribute("data-link"),
      element.getAttribute("data-path")
    ];

    for (const value of directValues) {
      const path = missingRegisterDetailPath(value);
      if (path) return path;
    }

    // Резерв для рядків, які відкривають картку через inline onclick.
    // Беремо тільки рядкові значення, які після нормалізації ведуть у
    // /register/missing/, тому довільний JavaScript не виконується.
    const onclick = clean(element.getAttribute("onclick"));
    if (onclick) {
      for (const match of onclick.matchAll(/["']([^"']+)["']/gu)) {
        const path = missingRegisterDetailPath(match[1]);
        if (path) return path;
      }
    }

    return "";
  }

  function isCanonicalMissingRegisterDetailPath(path) {
    try {
      const url = new URL(path, location.origin);
      const normalizedPath = url.pathname.replace(/\/+$/u, "");
      return /^\/register\/missing\/[^/]+$/u.test(normalizedPath);
    } catch (_) {
      return false;
    }
  }

  function findMissingRegisterRecordLink(doc, source, options = {}) {
    const allowNameVariation = Boolean(options.allowNameVariation);
    const byPath = new Map();

    for (const element of doc.querySelectorAll(
      "a[href], [data-href], [data-url], [data-link], [data-path], [onclick]"
    )) {
      const path = missingRegisterTargetFromElement(element);
      if (!path) continue;

      const context = candidateContext(element);
      const contextText = clean(context?.textContent || element.textContent || "");
      const linkText = clean(element.textContent || "");
      const combinedText = clean(`${contextText} ${linkText}`);

      const exactNameMatch = missingRecordTextMatches(combinedText, source);
      const surnameMatch = missingRecordSurnameMatches(combinedText, source);
      const birthdayMatch = missingRecordTextHasBirthday(combinedText, source);

      // Звичайний режим: як і раніше віддаємо перевагу точному ПІБ.
      // Резервний режим: допускаємо розбіжність у власному імені/по батькові,
      // але обов'язково вимагаємо те саме прізвище. Дата додатково підвищує
      // надійність і є головним критерієм у fallback-пошуку.
      if (allowNameVariation) {
        if (!surnameMatch) continue;
      } else if (!exactNameMatch) {
        continue;
      }

      const expectedFullName = normalize(
        `${source.lastName} ${source.firstName} ${source.middleName}`
      );
      const exactFullNameInText = normalize(combinedText).includes(expectedFullName);

      const score =
        10 +
        (surnameMatch ? 10 : 0) +
        (birthdayMatch ? 20 : 0) +
        (exactNameMatch ? 20 : 0) +
        (exactFullNameInText ? 5 : 0) +
        (isCanonicalMissingRegisterDetailPath(path) ? 20 : 0);

      const existing = byPath.get(path);
      if (!existing || score > existing.score) {
        byPath.set(path, {
          path,
          score,
          birthdayMatch,
          exactNameMatch,
          exactFullNameInText,
          text: combinedText
        });
      }
    }

    const candidates = [...byPath.values()]
      .sort((left, right) => right.score - left.score);

    if (!candidates.length) {
      return {
        found: false,
        ambiguous: false,
        candidateCount: 0,
        path: ""
      };
    }

    // Якщо дата присутня у рядку результату, вона є найнадійнішим
    // критерієм. Це дозволяє відкрити картку БЛАНАР ГЕННАДІЙ... навіть
    // коли в Excel записано ГЕНАДІЙ..., якщо прізвище і дата збігаються.
    const birthdayMatches = candidates.filter((candidate) => candidate.birthdayMatch);
    if (birthdayMatches.length === 1) {
      return {
        found: true,
        ambiguous: false,
        candidateCount: candidates.length,
        path: birthdayMatches[0].path
      };
    }

    if (birthdayMatches.length > 1) {
      if (birthdayMatches[0].score > birthdayMatches[1].score) {
        return {
          found: true,
          ambiguous: false,
          candidateCount: birthdayMatches.length,
          path: birthdayMatches[0].path
        };
      }

      return {
        found: false,
        ambiguous: true,
        candidateCount: birthdayMatches.length,
        path: ""
      };
    }

    // У fallback-запиті сервер уже фільтрує за birth_date + last_name.
    // Якщо дата не виведена в HTML, дозволяємо перехід лише для одного
    // однозначного URL. ПІБ усередині файла АНКЕТА_ потім не перевіряємо.
    if (candidates.length === 1 || candidates[0].score > candidates[1].score) {
      return {
        found: true,
        ambiguous: false,
        candidateCount: candidates.length,
        path: candidates[0].path
      };
    }

    return {
      found: false,
      ambiguous: true,
      candidateCount: candidates.length,
      path: ""
    };
  }

  function missingRegisterRelativePath(doc, recordUrl = "") {
    const baseUrl = (() => {
      try {
        return new URL(recordUrl || location.href, location.origin);
      } catch (_) {
        return new URL(location.href);
      }
    })();

    // Основний варіант у картці Реєстру:
    // <a class="tabs-button-link-white" href="relative/">Родичі</a>
    for (const anchor of doc.querySelectorAll("a[href]")) {
      const href = clean(anchor.getAttribute("href"));
      if (!href) continue;

      try {
        const url = new URL(href, baseUrl);
        if (url.origin !== location.origin) continue;

        const normalizedPath = url.pathname.replace(/\/+$/u, "");
        const isRelativePath = /\/relative$/u.test(normalizedPath);
        const isRelativeTab = normalize(anchor.textContent || "").includes("родичі");

        if (isRelativePath && isRelativeTab) {
          return `${url.pathname}${url.search}`;
        }
      } catch (_) {
        // Ігноруємо некоректні href і продовжуємо пошук.
      }
    }

    // Резерв: якщо вкладку перейменували/перемалювали, але картка має
    // стандартний шлях /register/missing/<id>/, будуємо relative/ від нього.
    const normalizedRecordPath = baseUrl.pathname.replace(/\/+$/u, "");
    if (/^\/register\/missing\/[^/]+$/u.test(normalizedRecordPath)) {
      return `${normalizedRecordPath}/relative/`;
    }

    return "";
  }

  function countMissingRegisterRelatives(doc) {
    const table = doc.querySelector("table.verify-list__table");
    if (!table) return 0;

    const rows = table.querySelectorAll(
      "tbody tr.verify-list__table-row, tbody tr[data-href]"
    );
    return rows.length;
  }

  async function inspectMissingRegisterDetail(doc, finalUrl, extra = {}) {
    const questionnaire = extractQuestionnaireFile(doc);
    const recordUrl = finalUrl || extra.recordUrl || "";

    // Крок 2: якщо файл АНКЕТА_ є — додатково вкладку «Родичі» не відкриваємо.
    if (questionnaire.found) {
      return {
        ...questionnaire,
        found: true,
        questionnaireFound: true,
        relativesFound: false,
        relativesCount: 0,
        recordFound: true,
        recordUrl,
        ...extra
      };
    }

    // Крок 3: АНКЕТА_ немає — переходимо на relative/ і перевіряємо,
    // чи є хоча б один реальний рядок родича.
    const relativePath = missingRegisterRelativePath(doc, recordUrl);
    if (!relativePath) {
      return {
        found: false,
        questionnaireFound: false,
        relativesFound: false,
        relativesCount: 0,
        fileName: "",
        recordFound: true,
        recordUrl,
        ...extra
      };
    }

    const relativeResponse = await fetchDocument(relativePath);
    if (relativeResponse.finalUrl.includes("/auth/")) {
      const error = new Error(
        "Сесія завершена. Авторизуйтеся на сайті реєстру повторно."
      );
      error.code = "LAYOUT_OR_AUTH";
      throw error;
    }

    const relativesCount = countMissingRegisterRelatives(relativeResponse.doc);
    const relativesFound = relativesCount > 0;

    return {
      found: relativesFound,
      questionnaireFound: false,
      relativesFound,
      relativesCount,
      fileName: "",
      recordFound: true,
      recordUrl,
      relativeUrl: relativePath,
      ...extra
    };
  }

  async function openMissingRegisterResult(doc, finalUrl, source, options = {}) {
    if (finalUrl.includes("/auth/")) {
      const error = new Error(
        "Сесія завершена. Авторизуйтеся на сайті реєстру повторно."
      );
      error.code = "LAYOUT_OR_AUTH";
      throw error;
    }

    if (isMissingRegisterDetailDocument(doc, finalUrl)) {
      return inspectMissingRegisterDetail(doc, finalUrl);
    }

    const recordLink = findMissingRegisterRecordLink(doc, source, options);
    if (!recordLink.found) {
      return {
        found: false,
        questionnaireFound: false,
        relativesFound: false,
        relativesCount: 0,
        fileName: "",
        recordFound: false,
        ambiguous: recordLink.ambiguous,
        candidateCount: recordLink.candidateCount
      };
    }

    const detailResponse = await fetchDocument(recordLink.path);
    if (detailResponse.finalUrl.includes("/auth/")) {
      const error = new Error(
        "Сесія завершена. Авторизуйтеся на сайті реєстру повторно."
      );
      error.code = "LAYOUT_OR_AUTH";
      throw error;
    }

    return inspectMissingRegisterDetail(
      detailResponse.doc,
      detailResponse.finalUrl || recordLink.path,
      { candidateCount: recordLink.candidateCount }
    );
  }

  async function searchMissingRegister(source) {
    const birthday = normalizeDate(source.birthday);
    const lastName = clean(source.lastName);

    // Перший запит лишається максимально точним.
    const strictQuery = buildQuery({
      birth_date: birthday,
      last_name: lastName,
      first_name_ukr__icontains: clean(source.firstName),
      middle_name_ukr__icontains: clean(source.middleName)
    });

    const strictResponse = await fetchDocument(`/register/missing/?${strictQuery}`);
    const strictResult = await openMissingRegisterResult(
      strictResponse.doc,
      strictResponse.finalUrl,
      source,
      { allowNameVariation: false }
    );

    // Якщо точний пошук уже дав картку — у ній шукаємо тільки «АНКЕТА_».
    if (strictResult.recordFound) return strictResult;

    // Резерв для розбіжностей у написанні імені/по батькові між Excel і
    // Реєстром. Наприклад: «Генадій» у Excel та «Геннадій» у Реєстрі.
    // Не передаємо ім'я і по батькові серверу, щоб така помилка не відсікла
    // правильний запис ще до розбору HTML.
    const fallbackQuery = buildQuery({
      birth_date: birthday,
      last_name: lastName
    });

    const fallbackResponse = await fetchDocument(`/register/missing/?${fallbackQuery}`);
    const fallbackResult = await openMissingRegisterResult(
      fallbackResponse.doc,
      fallbackResponse.finalUrl,
      source,
      { allowNameVariation: true }
    );

    return {
      ...fallbackResult,
      fallbackUsed: true
    };
  }

  function dndCandidateKey(candidate) {
    return clean(candidate.href) ||
      `${normalizeId(candidate.cardNumber)}|${normalizeId(candidate.erdr)}`;
  }

  function parseDndCandidates(table, expected) {
    const candidates = [];
    const rows = [
      ...table.querySelectorAll("tbody tr.verify-dndekc__table-row")
    ];

    for (const row of rows) {
      const cells = [...row.querySelectorAll(":scope > td")];
      if (cells.length < 8) continue;

      const lastName = clean(cells[3]?.textContent);
      const firstName = clean(cells[4]?.textContent);
      const middleName = clean(cells[5]?.textContent);

      if (
        normalize(lastName) !== expected.lastName ||
        normalize(firstName) !== expected.firstName ||
        normalize(middleName) !== expected.middleName
      ) {
        continue;
      }

      const href =
        row
          .querySelector('[data-href^="/dndekc/"]')
          ?.getAttribute("data-href") || "";

      candidates.push({
        href: clean(href),
        cardNumber: clean(
          cells[0]?.querySelector('[data-href^="/dndekc/"]')?.textContent ||
          cells[0]?.textContent
        ),
        erdr: clean(cells[2]?.textContent),
        lastName,
        firstName,
        middleName,
        hasMatch: normalize(cells[6]?.textContent) === "так",
        attachedRz: hasIcon(row, "icon-card"),
        attachedAck: hasIcon(row, "icon-card"),

        // Враховуємо лише значок усередині конкретного рядка.
        // Значки у верхній панелі фільтрів не належать до запису.
        rowArchived: hasIcon(row, "icon-ack"),

        matchType: clean(
          cells[8]?.querySelector(
            ".verify-dndekc__match-wrapper span"
          )?.textContent
        )
      });
    }

    return candidates;
  }

  function archiveCheckboxIsChecked(doc, archiveValue) {
    const selector = archiveValue
      ? "#archive-dndekc"
      : "#no-archive-dndekc";

    const input = doc.querySelector(selector);
    return Boolean(
      input &&
      (
        input.checked ||
        input.hasAttribute("checked") ||
        normalize(input.getAttribute("aria-checked")) === "true"
      )
    );
  }

  async function collectDndCandidates(source, archiveValue = null) {
    const expected = {
      lastName: normalize(source.lastName),
      firstName: normalize(source.firstName),
      middleName: normalize(source.middleName)
    };

    const baseParameters = {
      ownerLastName__icontains: normalizeForQuery(source.lastName),
      ownerFirstName__icontains: normalizeForQuery(source.firstName),
      ownerMiddleName__icontains: normalizeForQuery(source.middleName)
    };

    if (archiveValue !== null) {
      baseParameters.is_archive = archiveValue ? "True" : "False";
    }

    const allCandidates = [];
    const seenCandidates = new Set();
    let acknowledgedArchiveFilter = false;
    let firstDocumentTotal = null;

    // На сторінках реєстру використовується посторінкова видача.
    // Якщо параметр page не підтримується або повертає ту саму сторінку,
    // перевірка повторів зупинить цикл.
    for (let page = 1; page <= 100; page += 1) {
      const parameters = {
        ...baseParameters,
        ...(page > 1 ? { page: String(page) } : {})
      };

      const query = buildQuery(parameters);
      const { doc, finalUrl } = await fetchDocument(`/dndekc/?${query}`);
      const table = assertTable(
        doc,
        finalUrl,
        "table.verify-dndekc__table",
        "ДНДЕКЦ"
      );

      if (archiveValue !== null && archiveCheckboxIsChecked(doc, archiveValue)) {
        acknowledgedArchiveFilter = true;
      }

      if (firstDocumentTotal === null) {
        const totalText = clean(doc.querySelector("#total")?.textContent);
        const parsedTotal = Number.parseInt(totalText, 10);
        firstDocumentTotal = Number.isFinite(parsedTotal)
          ? parsedTotal
          : null;
      }

      const pageCandidates = parseDndCandidates(table, expected);
      let addedOnPage = 0;

      for (const candidate of pageCandidates) {
        const key = dndCandidateKey(candidate);
        if (!key || seenCandidates.has(key)) continue;

        seenCandidates.add(key);
        allCandidates.push(candidate);
        addedOnPage += 1;
      }

      const tableRows = table.querySelectorAll(
        "tbody tr.verify-dndekc__table-row"
      ).length;

      if (
        tableRows === 0 ||
        addedOnPage === 0 ||
        (
          firstDocumentTotal !== null &&
          seenCandidates.size >= firstDocumentTotal
        )
      ) {
        break;
      }
    }

    return {
      candidates: allCandidates,
      acknowledgedArchiveFilter
    };
  }

  async function applyArchiveStatus(source, baseCandidates) {
    const baseKeys = new Set(baseCandidates.map(dndCandidateKey));
    let archivedResult;
    let activeResult;

    try {
      archivedResult = await collectDndCandidates(source, true);
      activeResult = await collectDndCandidates(source, false);
    } catch (error) {
      console.warn(
        "[RMP Excel] Не вдалося окремо перевірити архівний статус:",
        error
      );

      return baseCandidates.map((candidate) => ({
        ...candidate,
        archived: Boolean(candidate.rowArchived)
      }));
    }

    const archivedKeys = new Set(
      archivedResult.candidates.map(dndCandidateKey)
    );
    const activeKeys = new Set(
      activeResult.candidates.map(dndCandidateKey)
    );

    const bothQueriesReturnedBase =
      setsEqual(archivedKeys, baseKeys) &&
      setsEqual(activeKeys, baseKeys);

    const allBaseCandidatesCovered =
      [...baseKeys].every(
        (key) => archivedKeys.has(key) || activeKeys.has(key)
      );

    const archiveFilteringLooksEffective =
      (
        archivedResult.acknowledgedArchiveFilter &&
        activeResult.acknowledgedArchiveFilter
      ) ||
      (
        allBaseCandidatesCovered &&
        !bothQueriesReturnedBase &&
        ![...archivedKeys].some((key) => activeKeys.has(key))
      );

    return baseCandidates.map((candidate) => {
      const key = dndCandidateKey(candidate);

      let archived = Boolean(candidate.rowArchived);

      if (archiveFilteringLooksEffective) {
        if (archivedKeys.has(key) && !activeKeys.has(key)) {
          archived = true;
        } else if (activeKeys.has(key) && !archivedKeys.has(key)) {
          archived = false;
        }
      }

      return {
        ...candidate,
        archived
      };
    });
  }

  async function searchDndekc(source) {
    const baseResult = await collectDndCandidates(source, null);
    if (!baseResult.candidates.length) {
      return { found: false };
    }

    let candidates = await applyArchiveStatus(
      source,
      baseResult.candidates
    );

    const expectedKp = normalizeId(source.kp);

    // Зберігаємо всі збіги, але запис із номером провадження зі стовпця B
    // розміщуємо першим.
    candidates = [...candidates].sort((left, right) => {
      const leftPriority =
        expectedKp &&
        normalizeId(left.erdr) === expectedKp
          ? 0
          : 1;

      const rightPriority =
        expectedKp &&
        normalizeId(right.erdr) === expectedKp
          ? 0
          : 1;

      return leftPriority - rightPriority;
    });

    const cardNumbers = uniqueClean(
      candidates.map((candidate) => candidate.cardNumber)
    );
    const erdrNumbers = uniqueClean(
      candidates.map((candidate) => candidate.erdr)
    );

    const hasMatch = candidates.some(
      (candidate) => candidate.hasMatch
    );
    const attachedAck = candidates.some(
      (candidate) => candidate.attachedAck
    );
    const archiveCount = candidates.filter(
      (candidate) => candidate.archived
    ).length;
    const archived = archiveCount > 0;

    return {
      found: true,
      cardNumber: cardNumbers.join(", "),
      erdr: erdrNumbers.join(", "),
      cardNumbers,
      erdrNumbers,
      hasMatch,
      attachedAck,
      archived,
      archiveCount,
      candidateCount: candidates.length,
      attachmentStatus: candidates.length > 1
        ? "Потребує перевірки"
        : (
          archived
            ? "Архівний"
            : (
              attachedAck
                ? "Так"
                : "Ні"
            )
        )
    };
  }

  chrome.runtime.onMessage.addListener(
    (message, sender, sendResponse) => {
      if (
        ![
          "RMP_BATCH_EVG",
          "RMP_BATCH_MISSING_REGISTER",
          "RMP_BATCH_DNDEKC",
          "RMP_BATCH_PING"
        ].includes(message?.type)
      ) {
        return false;
      }

      if (message.type === "RMP_BATCH_PING") {
        sendResponse({
          ok: true,
          version: "4.3.16"
        });
        return false;
      }

      (async () => {
        // --- Попередня валідація вхідних даних (перевіряємо RAW значення, до нормалізації) ---
        const source = message.source || {};
        const validationErrors = [];

        // Перевірка дати на оригінальному значенні (до normalizeDate).
        if (
          message.type === "RMP_BATCH_EVG" ||
          message.type === "RMP_BATCH_MISSING_REGISTER"
        ) {
          const rawBirthday = clean(source.birthday ?? "").replace(/^'+/, "");
          const normalizedBirthday = normalizeDate(source.birthday ?? "");
          // Якщо після нормалізації дата не стала валідною — фіксуємо помилку.
          if (!isValidDate(normalizedBirthday)) {
            validationErrors.push("Помилка в даті");
          } else if (rawBirthday !== normalizedBirthday) {
            // Дата була брудна (апостроф, пробіл тощо) — фіксуємо виправлення.
            validationErrors.push(`Дата виправлена: ${rawBirthday} → ${normalizedBirthday}`);
          }
        }

        // Перевірка ПІБ на наявність не-українських символів (на RAW значенні).
        const nameFields = [];
        if (
          message.type === "RMP_BATCH_EVG" ||
          message.type === "RMP_BATCH_MISSING_REGISTER" ||
          message.type === "RMP_BATCH_DNDEKC"
        ) {
          nameFields.push(source.lastName, source.firstName, source.middleName);
        }
        const fullNameRaw = nameFields
          .map((v) => clean(v ?? ""))
          .join(" ");
        if (fullNameRaw.trim() && hasNonUkrainianChars(fullNameRaw)) {
          validationErrors.push("Виявлено символи не українського алфавіту");
        }

        // Перевірка на нестандартний апостроф у ПІБ.
        // U+0027 (') — стандартний, решта варіантів можуть не збігатись з БД сервера.
        if (/[\u02BC\u02BB\u2018\u2019\u201A\u201B\u0060\u00B4\uFF07]/u.test(fullNameRaw)) {
          validationErrors.push("Знайдено апостроф — перевірте вірність даних");
        }

        try {
          const result =
            message.type === "RMP_BATCH_EVG"
              ? await searchEvg(source)
              : message.type === "RMP_BATCH_MISSING_REGISTER"
                ? await searchMissingRegister(source)
                : await searchDndekc(source);

          sendResponse({
            ok: true,
            result,
            validationErrors: validationErrors.length ? validationErrors : undefined
          });
        } catch (error) {
          console.error("[RMP Excel]", error);

          // HTTP 500 та інші HTTP-помилки не є фатальними:
          // повертаємо ok: true з порожнім результатом і кодом помилки в notes,
          // щоб sidepanel міг записати її в стовпець N і продовжити обробку.
          if (error?.code === "HTTP") {
            const httpNote = error.message; // наприклад «HTTP 500»
            const evgNote = message.type === "RMP_BATCH_EVG"
              ? `ЄВГ ${httpNote}`
              : message.type === "RMP_BATCH_MISSING_REGISTER"
                ? `Реєстр зниклих ${httpNote}`
                : `ДНДЕКЦ ${httpNote}`;

            sendResponse({
              ok: true,
              result: { found: false },
              validationErrors: validationErrors.length ? validationErrors : undefined,
              httpError: evgNote
            });
            return;
          }

          sendResponse({
            ok: false,
            validationErrors: validationErrors.length ? validationErrors : undefined,
            error: error?.message || String(error),
            code: error?.code || "UNKNOWN"
          });
        }
      })();

      return true;
    }
  );
})();
