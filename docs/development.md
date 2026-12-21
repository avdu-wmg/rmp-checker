# Development

## Requirements

Docker with Compose v2, or locally: PHP 8.4 (pdo_pgsql, intl, zip),
Composer, Node 22+, pnpm.

## Run

```bash
make up                  # FrankenPHP, worker, PostgreSQL, SeaweedFS (S3), Mailpit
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

## End-to-end smoke test

With the stack running (`make up`), `make e2e` logs in through the real login
and TOTP forms, uploads a generated spreadsheet, plays the role of an agent
over the API, downloads the result and checks the live Mercure stream.
It creates a throwaway admin `e2e-admin@example.test`; never run it against
production.

If port 8080 is taken: `HTTP_PORT=18080 MERCURE_PUBLIC_URL=http://localhost:18080/.well-known/mercure MERCURE_JWT_ISSUER=http://localhost:18080 make up e2e`.

## Registry fixtures

`agent/tests/fixtures/registry/` contains synthetic pages built from the
selectors the parsers rely on. Real, anonymized pages can be dropped into
`agent/tests/fixtures/registry/real/`; tests pick them up automatically.
Never commit pages with real personal data.
