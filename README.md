# RMP Checker

Пакетна перевірка Excel-файлів у ЄВГ, Реєстрі зниклих безвісти та ДНДЕКЦ
(rmp.mvs.gov.ua). Серверна версія розширення «RMP — перевірка Excel» 4.3.16:
багато користувачів, історія перевірок, журнал аудиту, розгортання в Kubernetes.

Batch verification of spreadsheets against the registries on rmp.mvs.gov.ua.
Successor of the "RMP — перевірка Excel" Chrome extension.

## How it works

The server stores files, jobs, results and users. Registry lookups run in a
small Chrome extension (the *agent*) inside the operator's own logged-in
browser tab — the server never contacts the registry and never stores
registry credentials. See [docs/architecture.md](docs/architecture.md).

## Repository

| Path                      | Contents |
|---------------------------|----------|
| `server/`                 | Symfony 7.3 app: web UI, agent API, workers |
| `agent/`                  | Chrome MV3 extension (TypeScript) |
| `docker/`                 | FrankenPHP image |
| `deploy/helm/rmp-checker` | Helm chart |
| `docs/`                   | Architecture, API contract, business rules, security |
| `legacy/`                 | Original extension 4.3.16 for reference |

## Quick start

```bash
make up
make migrate
docker compose exec php bin/console app:user:create-admin admin@example.org "Адміністратор"
```

Details: [docs/development.md](docs/development.md).

## Documentation

* [Опис системи та архітектури](docs/uk/system-description.md)
* [Інструкція з розгортання](docs/uk/deployment-guide.md)
* [Architecture](docs/architecture.md)
* [Agent API](docs/agent-api.md)
* [Business rules](docs/business-rules.md)
* [Security and personal data](docs/security.md)
* [Helm chart](deploy/helm/rmp-checker/README.md)

## Status

Early development. Not ready for production data.
