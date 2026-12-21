#!/bin/sh
set -e

# Only do the bootstrap work when starting the server or a console command.
if [ "$1" = 'frankenphp' ] || [ "$1" = 'php' ] || [ "$1" = 'bin/console' ]; then
	APP_ENV="${APP_ENV:-prod}"

	# Dev: the source tree is bind-mounted, vendor may not exist yet.
	if [ "$APP_ENV" != 'prod' ] && [ -z "$(ls -A vendor 2>/dev/null)" ]; then
		composer install --prefer-dist --no-progress --no-interaction
	fi

	# In k8s var/ is an emptyDir (read-only root filesystem), so the cache has
	# to be built on start.
	mkdir -p var/cache var/log
	if [ ! -d "var/cache/$APP_ENV" ]; then
		php bin/console cache:warmup --no-interaction
	fi

	if [ "${WAIT_FOR_DB:-1}" = '1' ] && [ -n "$DATABASE_URL" ]; then
		echo 'Waiting for the database...'
		timeout="${DB_WAIT_TIMEOUT:-60}"
		elapsed=0
		until php bin/console dbal:run-sql -q 'SELECT 1' >/dev/null 2>&1; do
			elapsed=$((elapsed + 2))
			if [ "$elapsed" -ge "$timeout" ]; then
				echo "Database is not reachable after ${timeout}s:" >&2
				php bin/console dbal:run-sql 'SELECT 1' >&2 || true
				exit 1
			fi
			sleep 2
		done
		echo 'Database is up.'
	fi

	if [ "${RUN_MIGRATIONS:-0}" = '1' ]; then
		php bin/console doctrine:migrations:migrate --no-interaction --all-or-nothing --allow-no-migration
	fi

	# Dev only: make var/ writable both for the container user and the host user.
	if [ "$APP_ENV" != 'prod' ] && [ "$(id -u)" = '0' ]; then
		setfacl -R -m u:app:rwX -m u:"$(stat -c %u .)":rwX var || true
		setfacl -dR -m u:app:rwX -m u:"$(stat -c %u .)":rwX var || true
	fi
fi

exec docker-php-entrypoint "$@"
