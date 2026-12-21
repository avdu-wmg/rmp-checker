# syntax=docker/dockerfile:1.7
#
# Build context is the repository root:
#   docker build -f docker/frankenphp/Dockerfile --target prod .
#
# Targets:
#   base - FrankenPHP + PHP extensions, shared by dev and prod
#   dev  - xdebug, sources bind-mounted from ./server, file watching
#   prod - immutable image, vendor without dev deps, compiled assets, non-root

ARG FRANKENPHP_VERSION=1
ARG PHP_VERSION=8.4

############################################################
FROM dunglas/frankenphp:${FRANKENPHP_VERSION}-php${PHP_VERSION}-bookworm AS base

ARG APP_UID=10001
ARG APP_GID=10001

WORKDIR /app

VOLUME /app/var/

# hadolint ignore=DL3008
RUN set -eux; \
	apt-get update; \
	apt-get install -y --no-install-recommends \
		acl \
		curl \
		file \
		gettext \
		git \
		unzip \
		postgresql-client \
	; \
	rm -rf /var/lib/apt/lists/*

RUN set -eux; \
	install-php-extensions \
		@composer \
		apcu \
		intl \
		opcache \
		pdo_pgsql \
		zip \
	;

# https://getcomposer.org/doc/03-cli.md#composer-allow-superuser
ENV COMPOSER_ALLOW_SUPERUSER=1 \
	COMPOSER_HOME=/tmp/composer \
	PHP_INI_SCAN_DIR=":$PHP_INI_DIR/app.conf.d" \
	SERVER_NAME=":8080" \
	XDG_CONFIG_HOME=/config \
	XDG_DATA_HOME=/data

# Unprivileged user. We listen on 8080, so the binary does not need
# CAP_NET_BIND_SERVICE; dropping the file capability also lets the container
# start with allowPrivilegeEscalation=false and all capabilities dropped.
RUN set -eux; \
	groupadd --system --gid "${APP_GID}" app; \
	useradd --system --uid "${APP_UID}" --gid app --home-dir /app --no-create-home --shell /usr/sbin/nologin app; \
	setcap -r /usr/local/bin/frankenphp || true; \
	mkdir -p /data/caddy /config/caddy /app/var; \
	chown -R app:app /data /config /app/var

COPY --link docker/frankenphp/conf.d/app.ini $PHP_INI_DIR/app.conf.d/10-app.ini
COPY --link --chmod=755 docker/frankenphp/docker-entrypoint.sh /usr/local/bin/docker-entrypoint
COPY --link docker/frankenphp/Caddyfile /etc/frankenphp/Caddyfile

EXPOSE 8080

ENTRYPOINT ["docker-entrypoint"]

HEALTHCHECK --start-period=60s --interval=30s --timeout=3s --retries=3 \
	CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1

CMD ["frankenphp", "run", "--config", "/etc/frankenphp/Caddyfile"]

############################################################
FROM base AS dev

ENV APP_ENV=dev \
	XDEBUG_MODE=off \
	FRANKENPHP_WORKER_CONFIG=watch

RUN set -eux; \
	mv "$PHP_INI_DIR/php.ini-development" "$PHP_INI_DIR/php.ini"; \
	install-php-extensions xdebug

# Sources come from the bind mount in compose.override.yaml.
CMD ["frankenphp", "run", "--config", "/etc/frankenphp/Caddyfile", "--watch"]

############################################################
FROM base AS prod

ENV APP_ENV=prod \
	APP_DEBUG=0

RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY --link docker/frankenphp/conf.d/app.prod.ini $PHP_INI_DIR/app.conf.d/20-app.prod.ini

# Install dependencies first so this layer is cached between source changes.
COPY --link server/composer.json server/composer.lock server/symfony.lock ./
RUN set -eux; \
	composer install --no-cache --prefer-dist --no-dev --no-autoloader --no-scripts --no-progress --no-interaction

COPY --link server/ ./

RUN set -eux; \
	mkdir -p var/cache var/log var/storage; \
	composer dump-autoload --classmap-authoritative --no-dev; \
	composer dump-env prod; \
	composer run-script --no-dev post-install-cmd; \
	php bin/console asset-map:compile; \
	chmod +x bin/console; \
	rm -rf var/cache/* /tmp/composer; \
	chown -R app:app var; \
	sync

USER app:app
