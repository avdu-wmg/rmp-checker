# Реальні сторінки реєстру / Real registry pages

**UA.** Сюди можна покласти збережені сторінки rmp.mvs.gov.ua (Ctrl+S → «Лише HTML»),
щоб перевірити парсери на справжній верстці. Перед збереженням **обов'язково
знеособте** дані: замініть ПІБ, дати народження, номери АЦК/КП, телефони, адреси та
посилання на файли на вигадані значення. `*.html` у цій теці ігноруються git.

Рекомендовані назви файлів (ті самі, що й у синтетичних фікстурах рівнем вище):

- `evg.html` — результати пошуку ЄВГ (`table.evg__table`);
- `missing-list.html` — результати пошуку `/register/missing/`;
- `missing-detail-questionnaire.html`, `missing-detail-no-questionnaire.html` — картка запису;
- `missing-relatives.html` — вкладка «Родичі» (`relative/`);
- `dndekc-page1.html`, `dndekc-archive-true.html`, `dndekc-archive-false.html` — ДНДЕКЦ.

**EN.** Drop saved, **anonymized** registry pages here to run the parsers against
real markup. Replace every name, birthday, card/proceeding number, phone, address
and file link with fake values before saving. `*.html` files in this folder are
git-ignored.

TODO: add `tests/real-pages.test.ts` that runs the same assertions as the
synthetic tests when files are present here (skip otherwise via `it.skipIf`).
