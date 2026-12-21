# Development

## Requirements

Docker with Compose v2, or locally: PHP 8.4 (pdo_pgsql, intl, zip),
Composer, Node 22+, pnpm.

## Run

```bash
make up                  # FrankenPHP, worker, PostgreSQL, MinIO, Mailpit
make migrate
docker compose exec php bin/console app:user:create-admin admin@example.org "Адміністратор"
```

Open https://localhost, log in, enrol TOTP, create a pairing code under
«Агенти».

## Agent

```bash
cd agent
pnpm install
pnpm build               # dist/ → chrome://extensions → Load unpacked
pnpm test
```

## Tests and checks

```bash
make test                # phpunit + vitest
make lint                # php-cs-fixer, phpstan (level 8), eslint, tsc
```

## Registry fixtures

`agent/tests/fixtures/registry/` contains synthetic pages built from the
selectors the parsers rely on. Real, anonymized pages can be dropped into
`agent/tests/fixtures/registry/real/`; tests pick them up automatically.
Never commit pages with real personal data.
