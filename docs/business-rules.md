# Business rules

Implemented in `server/src/Rules/ResultCalculator.php` and
`server/src/Input/RowPreparer.php`. Behaviour matches legacy extension 4.3.16
(`legacy/extension-v4.3.16/README.txt` keeps the history of every change).

## Input columns

| Column | Meaning                                          |
|--------|--------------------------------------------------|
| B      | Criminal proceedings number (КП)                 |
| C–E    | Missing person: surname, name, patronymic        |
| F      | Missing person: birth date                       |
| H–J    | DNA sample owner: surname, name, patronymic      |

Data starts at row 3 by default (configurable per job).

## Output columns

| Column | Header                           | Rule |
|--------|----------------------------------|------|
| Q      | Анкета ЄВГ                       | `Так` if ЄВГ has an exact match; otherwise if the Реєстр зниклих card has an `АНКЕТА_*` file; otherwise if the card's «Родичі» tab lists at least one relative. Else `Ні`. |
| K      | —                                | `Так` if ДНДЕКЦ returned at least one card with the exact owner name. |
| L      | —                                | `Так` if any found ДНДЕКЦ card has «Наявність збігу» = Так. |
| R      | Номер АЦК                        | All unique card numbers, comma separated; the card whose ЄРДР equals column B first. |
| S      | Номер кримінального провадження | All unique ЄРДР numbers, same order. |
| T      | Приєднання АЦК                   | several cards → `Потребує перевірки`; one archived → `Архівний`; one with `#icon-card` → `Так`; else `Ні`. |
| N      | —                                | Notes, `; ` separated (see below). Written only when non-empty. |

Headers Q1–T1 are written only when the cells are blank. New cells copy the
style of the neighbouring cell so the file keeps its look.

## Notes (column N), in order

1. Validation of C–F: `Помилка в даті`, `Дата виправлена: X → Y`,
   `Виявлено символи не українського алфавіту`,
   `Знайдено апостроф — перевірте вірність даних`.
2. `ЄВГ HTTP <code>`, `Реєстр зниклих HTTP <code>`.
3. `Анкета знайдена в РЗ` — only when Q became `Так` via the `АНКЕТА_` file
   (a positive result via relatives adds nothing).
4. `ЄВГ/Реєстр зниклих: відсутні дані у C–F` when C–F are incomplete.
5. Validation of H–J (same messages, de-duplicated).
6. `ДНДЕКЦ HTTP <code>` or `ДНДЕКЦ: відсутні дані у H–J`.
7. Rows that failed 3 times: `Не вдалося перевірити: <reason>`.

## Name normalization (agent side, query building)

* NFKC, zero-width characters removed, NBSP → space, whitespace collapsed.
* Latin look-alikes mapped to Cyrillic: `I i A a C c E e H h K k M m O o P p T t X x Y y`.
* Apostrophe variants (`ʼ ʻ ‘ ’ ‚ ‛ \` ´ ＇`) → `'`; for `icontains` queries
  the apostrophe is removed entirely and exact comparison happens on the HTML.
