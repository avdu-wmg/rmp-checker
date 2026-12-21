## Що змінено / What changed

<!-- Коротко: що і навіщо. Посилання на задачу. -->
<!-- Short summary: what and why. Link the issue. -->

Closes #

## Тип змін / Type of change

- [ ] Виправлення / Bug fix
- [ ] Нова функція / Feature
- [ ] Рефакторинг / Refactoring
- [ ] Інфраструктура, CI, Helm / Infrastructure, CI, Helm
- [ ] Документація / Docs

## Компоненти / Components

- [ ] server (Symfony)
- [ ] agent (Chrome extension)
- [ ] deploy (Docker / Helm / CI)

## Як перевірити / How to test

<!-- Кроки для перевірки рев'юером. / Steps for the reviewer. -->

1.

## Персональні дані / Personal data

- [ ] Зміна не стосується персональних даних / Change does not touch personal data
- [ ] Нові поля / файли з персональними даними покриті політикою зберігання (retention) / New personal data is covered by the retention policy
- [ ] Персональні дані не потрапляють у логи, повідомлення Mercure чи помилки / No personal data in logs, Mercure updates or error messages
- [ ] Доступ перевіряється на сервері (voter / access control) / Access is enforced server-side

## Чекліст / Checklist

- [ ] Тести додано або оновлено / Tests added or updated
- [ ] `make lint` і `make test` проходять локально / `make lint` and `make test` pass locally
- [ ] Міграції БД сумісні з попередньою версією (rolling update) / DB migrations are backward compatible (rolling update)
- [ ] Нові змінні оточення додано в `compose.yaml` і `values.yaml` (секрети — лише через Secret) / New env vars added to `compose.yaml` and `values.yaml` (secrets only via Secret)
- [ ] Версію розширення в `manifest.json` оновлено (якщо змінено agent) / Extension version bumped in `manifest.json` (if agent changed)

## Скриншоти / Screenshots

<!-- За потреби. Без реальних персональних даних! / If relevant. No real personal data! -->
