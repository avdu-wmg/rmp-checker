# Project notes

Monorepo: `server/` (Symfony 7.3, PHP 8.4, FrankenPHP), `agent/` (TS Chrome MV3
extension), `deploy/helm/rmp-checker`, `docker/frankenphp`. Docs in `docs/`.

## Hard rules

- Never add AI/assistant attribution anywhere: no Co-Authored-By or session
  trailers in commits, no "Generated with" lines in PRs, no mentions in code,
  comments, docs or metadata. Commits use the repository owner's git identity.
  This file is the only exception.
- Never commit real registry pages or spreadsheets with personal data.
- The server must never call rmp.mvs.gov.ua; registry access lives in `agent/`.
- Business rules (column values) live in `server/src/Rules`, not in the agent.
  Keep `docs/business-rules.md` and `docs/agent-api.md` in sync with code.

## Checks before pushing

```bash
cd server && vendor/bin/php-cs-fixer fix --dry-run && vendor/bin/phpstan analyse && bin/phpunit
cd agent && pnpm lint && pnpm typecheck && pnpm test
helm lint deploy/helm/rmp-checker
```

## Git flow

Branch + PR per change into `main`. UI text in Ukrainian, code and comments
in English.
