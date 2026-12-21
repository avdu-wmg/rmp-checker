# Реальні сторінки реєстру / Real registry pages

**UA.** Сюди можна покласти збережені сторінки rmp.mvs.gov.ua (Ctrl+S → «Лише HTML»),
щоб перевірити парсери на справжній верстці. Перед збереженням **обов'язково
знеособте** дані: замініть ПІБ, дати народження, номери АЦК/КП, телефони, адреси та
посилання на файли на вигадані значення. `*.html` у цій теці ігноруються git.

`tests/real-pages.test.ts` автоматично знаходить файли за префіксом назви і
запускає на них парсери. Якщо файлів немає, тест пропускається. Файл з
невідомим префіксом вважається помилкою.

**EN.** Drop saved, **anonymized** registry pages here to run the parsers against
real markup. Replace every name, birthday, card/proceeding number, phone, address
and file link with fake values before saving. `*.html` files in this folder are
git-ignored. `tests/real-pages.test.ts` discovers them by file name prefix and
is skipped when the folder has no pages; a file with an unknown prefix fails.

| Prefix | Page | Checks |
| --- | --- | --- |
| `evg-*.html` | ЄВГ search results (`/evg/?…`) | `table.evg__table` present; every «Точне» row is found by its own name + birthday |
| `missing-search-*.html` | Реєстр зниклих search results (`/register/missing/?…`) | not detected as a card; link picker returns a consistent result |
| `missing-card-*.html` | Record card (`/register/missing/<id>/`) | detected as a card by text alone («ID реєстрового запису»); questionnaire check; «Родичі» tab resolved |
| `missing-relative-*.html` | «Родичі» tab (`…/relative/`) | `table.verify-list__table` present; rows counted |
| `dndekc-*.html` | ДНДЕКЦ results (`/dndekc/?…`), any archive filter or page | every row parses when queried by its own owner name; `#total` parses |

Example: `evg-exact-match.html`, `missing-card-with-questionnaire.html`,
`dndekc-archive-true.html`.
