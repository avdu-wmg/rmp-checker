# Developer shortcuts for the rmp-checker monorepo.

COMPOSE   ?= docker compose
PHP       := $(COMPOSE) exec php
CONSOLE   := $(PHP) bin/console
PNPM      ?= pnpm
CHART     := deploy/helm/rmp-checker

.DEFAULT_GOAL := help
.PHONY: help up down sh test test-server test-agent lint lint-server lint-agent migrate agent-build helm-lint build logs e2e

help: ## Show this help
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "} {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

## --- Docker -----------------------------------------------------------------

build: ## Build the dev images
	$(COMPOSE) build --pull

up: ## Start the stack in the background (waits for health checks)
	$(COMPOSE) up -d --wait

down: ## Stop the stack (volumes are kept)
	$(COMPOSE) down --remove-orphans

logs: ## Follow logs of all services
	$(COMPOSE) logs -f --tail=100

sh: ## Shell in the php container
	$(PHP) bash

migrate: ## Run Doctrine migrations
	$(CONSOLE) doctrine:migrations:migrate --no-interaction --allow-no-migration

## --- Quality ----------------------------------------------------------------

test: test-server test-agent ## Run all tests

test-server: ## PHPUnit (inside the php container, test database)
	$(CONSOLE) doctrine:database:create --env=test --if-not-exists --no-interaction
	$(CONSOLE) doctrine:migrations:migrate --env=test --no-interaction --allow-no-migration
	$(PHP) bin/phpunit

test-agent: ## Vitest
	cd agent && $(PNPM) test

lint: lint-server lint-agent ## Run all linters and static analysis

lint-server: ## php-cs-fixer (dry run) + PHPStan
	$(PHP) vendor/bin/php-cs-fixer fix --dry-run --diff
	$(PHP) vendor/bin/phpstan analyse --memory-limit=1G

lint-agent: ## ESLint + Prettier + tsc
	cd agent && $(PNPM) lint && $(PNPM) format:check && $(PNPM) typecheck

## --- Agent / deploy ---------------------------------------------------------

agent-build: ## Build the Chrome extension into agent/dist and zip it
	cd agent && $(PNPM) install --frozen-lockfile && $(PNPM) build
	cd agent/dist && rm -f ../rmp-checker-agent.zip && zip -qr ../rmp-checker-agent.zip .
	@echo "agent/rmp-checker-agent.zip"

helm-lint: ## Lint and render the Helm chart
	helm lint $(CHART) --strict --set secrets.existingSecret=lint
	helm template lint $(CHART) --set secrets.existingSecret=lint > /dev/null

e2e: ## End-to-end smoke test against the running stack (B=http://localhost:8080)
	B=$${B:-http://localhost:$${HTTP_PORT:-8080}} scripts/e2e-smoke.sh
