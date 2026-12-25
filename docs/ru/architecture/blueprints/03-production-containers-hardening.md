---
title: "Production-контейнеры и Security Hardening"
description: "Сборка production-контейнеров требует минимизации поверхности атаки, удаления компиляторов и пакетных менеджеров, запуска от non-root и кэширования слоёв Docker."
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Production-контейнеры и Security Hardening

Сборка production-контейнеров требует минимизации поверхности атаки (attack surface), удаления сборочных компиляторов и пакетных менеджеров, принудительного запуска от non-root пользователя и максимального кэширования слоёв Docker для быстрых CI/CD-пайплайнов.

---

## 1. Production Multi-Stage `Dockerfile` для Laravel

Вынесение установки зависимостей Composer в промежуточный этап сборки позволяет не включать инструменты сборки в финальный runtime-образ и при этом кэшировать директорию `vendor/` между коммитами, затрагивающими только код приложения.

```dockerfile
# ==============================================================================
# STAGE 1: Composer Dependency Resolution
# ==============================================================================
FROM composer:2.8 AS vendor-builder

WORKDIR /app

# Copy only dependency manifests first to maximize Docker layer cache hits
COPY composer.json composer.lock ./

RUN composer install \
    --ignore-platform-reqs \
    --no-interaction \
    --no-plugins \
    --no-scripts \
    --prefer-dist \
    --no-dev

# ==============================================================================
# STAGE 2: Hardened PHP-FPM Production Runtime
# ==============================================================================
FROM php:8.4-fpm-alpine

WORKDIR /var/www/html

# Install runtime libraries and virtual build dependencies in a SINGLE RUN layer
# so build compilers (\$PHPIZE_DEPS) are physically purged from the image layer
RUN apk add --no-cache \
        curl \
        freetype \
        icu-libs \
        libjpeg-turbo \
        libpng \
        libzip \
    && apk add --no-cache --virtual .build-deps \
        \$PHPIZE_DEPS \
        freetype-dev \
        icu-dev \
        libjpeg-turbo-dev \
        libpng-dev \
        libzip-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg \
    && docker-php-ext-install -j\$(nproc) gd intl opcache pdo_mysql zip \
    && pecl install redis \
    && docker-php-ext-enable redis \
    && apk del .build-deps \
    && rm -rf /tmp/* /var/cache/apk/*

# Apply baseline PHP production settings and OPcache tuning
RUN mv "\(PHP_INI_DIR/php.ini-production" "\)PHP_INI_DIR/php.ini" && \
    { \
        echo 'expose_php=Off'; \
        echo 'opcache.memory_consumption=256'; \
        echo 'opcache.interned_strings_buffer=16'; \
        echo 'opcache.max_accelerated_files=20000'; \
        echo 'opcache.validate_timestamps=0'; \
        echo 'opcache.fast_shutdown=1'; \
        echo 'opcache.enable_cli=0'; \
        echo 'upload_max_filesize=64M'; \
        echo 'post_max_size=64M'; \
        echo 'memory_limit=512M'; \
    } > /usr/local/etc/php/conf.d/99-production-tuning.ini

# Copy application source and pre-built vendor directory with least-privilege ownership
COPY --chown=www-data:www-data . .
COPY --from=vendor-builder --chown=www-data:www-data /app/vendor/ ./vendor/

# Lock down writable runtime directories and switch to non-root user
RUN chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache && \
    chmod -R 775 /var/www/html/storage /var/www/html/bootstrap/cache

USER www-data

STOPSIGNAL SIGQUIT
EXPOSE 9000
CMD ["php-fpm", "-F"]
```

* **Зачем нужен `opcache.validate_timestamps=0` в Immutable-контейнерах:** поскольку файловая система контейнера в production неизменяема, отключение проверки временных меток убирает системные вызовы `stat()` для каждого PHP-файла при каждом HTTP-запросе.
* **Зачем нужен `STOPSIGNAL SIGQUIT`:** указывает Docker и Kubernetes инициировать плавное завершение работы PHP-FPM (завершить обработку активных запросов перед остановкой воркеров), вместо того чтобы мгновенно обрывать соединения по `SIGTERM`.

---

## 2. Production Multi-Stage `Dockerfile` для Next.js (`output: 'standalone'`)

Включение `output: 'standalone'` в `next.config.ts` заставляет Next.js отследить точные зависимости runtime-файлов с помощью `@vercel/nft`, уменьшая итоговый production-образ с **~1 GB до ~120 MB**.

```ts
// frontend-ui/next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
};

export default nextConfig;
```

```dockerfile
# ==============================================================================
# STAGE 1: Install Node Dependencies
# ==============================================================================
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

# ==============================================================================
# STAGE 2: Build Standalone Application Bundle
# ==============================================================================
FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

RUN npm run build

# ==============================================================================
# STAGE 3: Minimal Non-Root Production Runner (~120 MB)
# ==============================================================================
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000
CMD ["node", "server.js"]
```

---

## 3. Стратегия контейнеризации WordPress: официальный образ против кастомной Immutable-сборки

| Модель развёртывания | Рекомендуемый подход | Эксплуатационные компромиссы |
| :--- | :--- | :--- |
| **Локальная разработка и Stateful VPS (Laravel Forge / Single Node)** | **Официальный образ (`wordpress:6.9-php8.4-fpm-alpine`)** + смонтированный `php.ini` и volume `wp-content`. | Нулевые накладные расходы на сборку; плагинами (`WPGraphQL`, `ACF`) можно управлять прямо на диске или через WP-CLI. |
| **Stateless Cloud / Kubernetes / AWS ECS / Cloud Run** | **Кастомный Multi-Stage `Dockerfile`** (Composer Bedrock + вшитые плагины/темы + `DISALLOW_FILE_MODS=true`). | Необходим, когда локальные persistent volumes запрещены или горизонтальное автоскейлирование поднимает эфемерные поды. |

### Кастомизация официального WordPress без Dockerfile (`docker/wordpress/php.ini`)
Смонтируйте файл переопределения конфигурации в режиме read-only напрямую в `/usr/local/etc/php/conf.d/custom.ini`:
```ini
upload_max_filesize = 128M
post_max_size = 128M
memory_limit = 512M
```
