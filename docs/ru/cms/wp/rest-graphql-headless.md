---
title: "WP REST API, WPGraphQL и Headless-архитектура"
description: "В современных Enterprise-проектах WordPress часто используется в роли Headless CMS (источника контента и админ-панели для фронтенда на Next.js / Astro / мобильн"
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# WP REST API, WPGraphQL и Headless-архитектура

В современных Enterprise-проектах WordPress часто используется в роли **Headless CMS** (источника контента и админ-панели для фронтенда на Next.js / Astro / мобильных приложений Expo), отдавая данные через встроенный REST API или GraphQL.

---

## Проектирование кастомных эндпоинтов в WP REST API

При регистрации собственного маршрута на хуке `rest_api_init` критически важно соблюдать три правила безопасности и производительности:

```php
add_action('rest_api_init', static function (): void {
    register_rest_route('shop/v1', '/orders/(?P<id>\d+)', [
        'methods'             => \WP_REST_Server::READABLE,
        'callback'            => 'shop_get_order_handler',
        // 1. Обязательная проверка прав! Для публичных эндпоинтов: '__return_true'
        'permission_callback' => static function (\WP_REST_Request $request): bool {
            return current_user_can('read_post', (int) $request['id']);
        },
        // 2. Декларативная валидация и санитизация параметров до входа в callback
        'args' => [
            'id' => [
                'required'          => true,
                'validate_callback' => static fn($param): bool => is_numeric($param) && (int) $param > 0,
                'sanitize_callback' => 'absint',
            ],
        ],
        // 3. JSON Schema ответа (ускоряет сериализацию и генерирует документацию /options)
        'schema' => static fn(): array => [
            '$schema'    => 'http://json-schema.org',
            'title'      => 'order',
            'type'       => 'object',
            'properties' => [
                'id'     => ['type' => 'integer'],
                'status' => ['type' => 'string'],
            ],
        ],
    ]);
});
```

* **Оптимизация скорости WP REST API:** При стандартном REST-запросе WordPress всё равно загружает все плагины и активную тему (`functions.php`). Для высоконагруженных эндпоинтов используют `SHORTINIT` или фильтр-муплагин (`mu-plugins`), отключающий ненужные плагины и рендер-хуки темы при обращении к `/wp-json/...`.

---

## WPGraphQL и Сравнение с WP REST API

| Критерий | WP REST API (в ядре) | WPGraphQL (плагин) |
| :--- | :--- | :--- |
| **Загрузка данных** | Фиксированный набор полей (`_embed` решает проблему связей частично, но тянет лишнее). | Клиент запрашивает строго нужные поля за **один сетевой запрос** (нет Over-fetching / Under-fetching). |
| **HTTP-кэширование на CDN** | Отлично кэшируется по URL на уровне Nginx / Cloudflare (`GET` + `Cache-Control`). | По умолчанию использует `POST` (нужны **Persisted Queries** и `GET` для кэширования на CDN). |
| **Типизация фронтенда** | Требует ручного описания типов или OpenAPI-генератора. | Строгая схема из коробки -> автоматическая генерация TypeScript-типов и хуков (`GraphQL Codegen`). |
| **Проблема N+1** | Решается вызовом `update_meta_cache()` / `_prime_post_caches()`. | Решается встроенным паттерном **DataLoader** (батчинг загрузки связанных сущностей). |

---

## Headless WordPress (Next.js / Astro) и Аутентификация

1. **Инвалидация кэша (On-Demand Revalidation):**
   * При сохранении или обновлении записи в WordPress (`save_post` / `transition_post_status`) плагин отправляет подписанный HMAC Webhook-запрос в Next.js (`/api/revalidate?tag=posts`), который вызывает `revalidateTag('posts')` и мгновенно обновляет статический кэш без пересборки всего сайта.
2. **Аутентификация в Headless-режиме:**
   * **Cookie + Nonce (`wp_rest`):** Работает только для SPA, размещённого на том же домене, что и WordPress.
   * **Application Passwords (в ядре с WP 5.6+):** Встроенный механизм генерации паролей приложений для Basic Auth по HTTPS (идеально для интеграций сервис-сервис и CLI-скриптов).
   * **JWT / OAuth 2.0 (через BFF):** Для внешних мобильных приложений (Expo/Capacitor) и фронтенда на отдельном домене, где Refresh-токен хранится в `HttpOnly` куке на стороне Next.js BFF.
