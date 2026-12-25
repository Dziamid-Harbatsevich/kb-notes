---
title: "API-дизайн, контракты и защита периметра"
description: "На собеседованиях Senior-уровня проверяют умение проектировать предсказуемые, обратно совместимые API, выбирать оптимальный транспорт для межсервисного взаимоде"
tags: ["php-arch-and-system-design", "api-security-quality"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# API-дизайн, контракты и защита периметра

На собеседованиях Senior-уровня проверяют умение проектировать предсказуемые, обратно совместимые API, выбирать оптимальный транспорт для межсервисного взаимодействия и защищать периметр приложения от перегрузок, брутфорса и подделки запросов.

---

## Проектирование REST API, HTTP-семантика и формат ошибок RFC 9457

### 1. Идемпотентность и безопасность HTTP-методов

| Метод | Безопасный (Safe) | Идемпотентный (Idempotent) | Назначение и семантика |
| :--- | :---: | :---: | :--- |
| **`GET` / `HEAD`** | Да | Да | Чтение ресурса без изменения состояния сервера. |
| **`POST`** | Нет | **Нет** | Создание нового ресурса или запуск неидемпотентного действия (требует заголовка `Idempotency-Key` для платежей/заказов). |
| **`PUT`** | Нет | **Да** | Полная замена ресурса по известному URI (повторный вызов с тем же телом даёт то же состояние). |
| **`PATCH`** | Нет | Нет* | Частичное обновление ресурса (может быть идемпотентным при передаче новых значений, но не при инкременте). |
| **`DELETE`** | Нет | **Да** | Удаление ресурса (повторный запрос возвращает `204` или `404`, состояние системы не меняется). |

### 2. Точный выбор HTTP статус-кодов
* **`201 Created`:** Ресурс создан (обязательно возвращать заголовок `Location: /api/v1/orders/{uuid}`).
* **`202 Accepted`:** Запрос принят в асинхронную обработку (очередь), результат будет готов позже.
* **`204 No Content`:** Успешное выполнение без тела ответа (для `DELETE` или `PUT`).
* **`400 Bad Request` vs `422 Unprocessable Entity`:** `400` — синтаксически битый JSON или неверный формат заголовка; `422` — синтаксис верный, но не пройдена бизнес-валидация полей (например, отрицательная сумма).
* **`409 Conflict`:** Конфликт состояния ресурса (нарушение уникальности, Optimistic Locking mismatch, попытка оплатить отменённый заказ).
* **`429 Too Many Requests`:** Превышен лимит запросов (Rate Limit).

### 3. Единый формат ошибок: RFC 9457 (Problem Details for HTTP APIs)
Вместо изобретения собственных форматов ошибок (`{"error": "..."}` в одном эндпоинте и `{"errors": [...]}` в другом) используйте стандарт **[RFC 9457](https://rfc-editor.org)** (`Content-Type: application/problem+json`):

```json
{
  "type": "https://example.com",
  "title": "Недостаточно средств на счёте",
  "status": 422,
  "detail": "Доступный баланс 150.00 BYN меньше суммы списания 200.00 BYN.",
  "instance": "/api/v1/transfers/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

---

## Межсервисные контракты: REST vs gRPC vs GraphQL

| Критерий | REST (OpenAPI 3.1 + JSON) | [gRPC](https://grpc.io) (Protobuf over HTTP/2) | [GraphQL](https://graphql.org) |
| :--- | :--- | :--- | :--- |
| **Формат и размер** | Текстовый JSON (легко читать в браузере и curl, но большой объём). | Бинарный **Protocol Buffers** (в 3–5 раз компактнее, быстрая сериализация). | JSON по схеме запроса (клиент запрашивает строго нужные поля). |
| **Строгость контракта** | Описывается декларативно в YAML/JSON (OpenAPI), валидируется в рантайме. | **Жёсткая `.proto` схема** с автогенерацией PHP-классов клиента и сервера. | Строгая типизированная схема SDL (Schema Definition Language). |
| **Стриминг** | Ограничен (SSE / WebSockets отдельно). | Нативный двунаправленный стриминг поверх HTTP/2. | Subscriptions (поверх WebSockets). |
| **Сценарий в PHP** | Публичные API, партнёрские интеграции, Webhook-запросы. | Внутреннее высоконагруженное взаимодействие между микросервисами (например, PHP <-> Go / RoadRunner). | BFF (Backend-for-Frontend) для мобильных приложений и сложных SPA. |

### Решение проблемы N+1 в GraphQL: паттерн DataLoader
В GraphQL каждый вложенный резолвер вызывается независимо для каждого элемента списка, порождая лавину N+1 запросов.
* **Паттерн DataLoader (Batching + Per-Request Cache):** Резолверы не выполняют SQL-запрос немедленно, а складывают нужные `ID` в общий буфер на текущий тик Event Loop / Promise (`webonyx/graphql-php` + `ReactPHP`/`AMPHP` или `Fibers`), после чего `DataLoader` делает **один пакетный запрос** `WHERE id IN (...)` и распределяет результаты по резолверам.

---

## Версионирование и эволюция API (Contract-First и Expand-Contract)

1. **Contract-First (Сначала контракт):** Сначала проектируется спецификация OpenAPI / `.proto`, согласуется с потребителями (фронтендом / смежными командами), генерируются моки и DTO, и только потом пишется реализация.
2. **Стратегии версионирования:**
   * **URI Versioning (`/api/v1/orders`, `/api/v2/orders`):** Самый прозрачный и удобный для кэширования на CDN/Nginx и отладки в логах.
   * **Header Versioning (`Accept: application/vnd.company.v2+json`):** Сохраняет «чистые» REST URI, но усложняет тестирование и настройку кэша (`Vary: Accept`).
3. **Эволюция без поломки клиентов (Expand — Migrate — Contract):**
   * *Обратно совместимые изменения (не требуют новой версии v2):* добавление новых опциональных полей в ответ, добавление новых эндпоинтов, добавление необязательных параметров запроса.
   * *Ломающие изменения (Breaking Changes):* удаление/переименование поля, изменение типа (`int` -> `string`), добавление нового обязательного поля в запрос. Проводятся через трёхфазный переход: **Expand** (добавляем новое поле рядом со старым `@deprecated`) -> **Migrate** (переводим всех клиентов) -> **Contract** (удаляем старое поле).

### Specification-Driven Development (SDD) и экосистема OpenAPI 3.0 / 3.1

1. **Ключевые отличия OpenAPI 3.0 от 3.1:**
   * **Полная совместимость с JSON Schema 2020-12:** В OpenAPI 3.1 удалено собственное подмножество схем — nullable-поля описываются стандартным массивом типов JSON Schema (`type: ["string", "null"]`) вместо `nullable: true`, а `examples` заменяет одиночный `example`.
   * **Корневой объект `webhooks`:** OpenAPI 3.1 позволяет описывать исходящие асинхронные webhooks (обратные HTTP-вызовы) наравне с синхронными `paths` в едином файле контракта.
2. **Инструменты SDD в CI/CD и Runtime:**
   * **Линтинг ([Spectral](https://stoplight.io)):** Проверяет соблюдение корпоративных правил оформления API в CI (`spectral lint openapi.yaml` — единый стиль `operationId`, формат ошибок RFC 9457, курсорная пагинация, схемы авторизации).
   * **Контроль обратной совместимости ([oasdiff](https://github.com)):** Сравнивает спецификацию в PR с веткой `main` (`oasdiff breaking base.yaml revision.yaml`) и блокирует сборку при удалении полей, изменении типов или добавлении обязательных параметров без новой версии API.
   * **Параллельная разработка и моки ([Stoplight Prism](https://stoplight.io)):** Поднимает мок-сервер (`prism mock openapi.yaml`) с генерацией валидных ответов по схеме ещё до готовности бэкенда или работает как валидирующий прокси (`prism proxy`) на staging-окружении.
   * **Кодогенерация клиентов и DTO ([openapi-generator](https://openapi-generator.tech)):** Генерирует строго типизированные TypeScript-клиенты для фронтенда и PHP SDK/DTO напрямую из `openapi.yaml`.
   * **Runtime-валидация в PHP ([league/openapi-psr7-validator](https://github.com)):** PSR-15 middleware, проверяющее входящие PSR-7 запросы (и ответы на staging/в тестах) по `openapi.yaml` до попадания в контроллер.

---

## Защита периметра: Алгоритмы Rate Limiting и Webhooks

::: info Архитектурная база
Алгоритмы Rate Limiting (Token Bucket, Leaky Bucket, Sliding Window Log/Counter), Bulkhead, Load Shedding и Retry Budgets разобраны в модулях [Resiliency, Bulkheads & Load Shedding](/architecture/theory/04-microservices-resiliency/resiliency-fault-tolerance) и [Case Study: Distributed Rate Limiter](/architecture/system-design/03-case-rate-limiter-api-gateway).
:::

### 1. Сравнение алгоритмов Rate Limiting
* **Fixed Window (Фиксированное окно):** Счётчик `INCR key:{minute}` с `EXPIRE 60`. *Минус:* на границе минут клиент может пробить двойной лимит (100 запросов в `00:59` + 100 запросов в `01:01`).
* **Sliding Window Log / Counter (Скользящее окно):** Хранит таймстемпы в `Redis ZSET` или взвешивает текущее и предыдущее окно. Полностью убирает всплески на границах.
* **Token Bucket (Ведро с токенами — стандарт индустрии):** В «ведре» объёмом `capacity` токены пополняются со скоростью `refill_rate` в секунду. Запрос тратит 1 токен. *Плюс:* разрешает контролируемые кратковременные всплески трафика (bursts), но жёстко ограничивает среднюю скорость.
* **Leaky Bucket (Дырявое ведро):** Запросы складываются в очередь FIFO и обрабатываются с строго постоянной скоростью (сглаживает любые всплески, подходит для проксирования во внешние медленные API).

### 2. Реализация Token Bucket Rate Limiter на PHP 8.2+ и Redis Lua
Обязательно возвращайте клиенту стандартные заголовки IETF: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` и `Retry-After` при ответе `429 Too Many Requests`.

```php no-verify
<?php

declare(strict_types=1);

final readonly class TokenBucketRateLimiter
{
    public function __construct(private \Redis $redis) {}

    /**
     * Атомарно проверяет и списывает токены по алгоритму Token Bucket.
     *
     * @return array{allowed: bool, remaining: int, retryAfterSec: int}
     */
    public function consume(string $clientKey, int $capacity, float $refillRatePerSec, int $cost = 1): array
    {
        $luaScript = <<<'LUA'
            local bucketKey = KEYS[1]
            local rate      = tonumber(ARGV[1])
            local capacity  = tonumber(ARGV[2])
            local nowMs     = tonumber(ARGV[3])
            local requested = tonumber(ARGV[4])

            local data = redis.call('HMGET', bucketKey, 'tokens', 'last_refill_ms')
            local tokens       = tonumber(data[1])
            local lastRefillMs = tonumber(data[2])

            if tokens == nil then
                tokens = capacity
                lastRefillMs = nowMs
            else
                local elapsedSec = math.max(0, (nowMs - lastRefillMs) / 1000.0)
                tokens = math.min(capacity, tokens + (elapsedSec * rate))
                lastRefillMs = nowMs
            end

            local allowed = 0
            local retryAfterSec = 0

            if tokens >= requested then
                tokens = tokens - requested
                allowed = 1
            else
                local deficit = requested - tokens
                retryAfterSec = math.ceil(deficit / rate)
            end

            local ttlSec = math.ceil((capacity / rate) * 2)
            redis.call('HMSET', bucketKey, 'tokens', tokens, 'last_refill_ms', lastRefillMs)
            redis.call('EXPIRE', bucketKey, ttlSec)

            return {allowed, math.floor(tokens), retryAfterSec}
        LUA;

        $nowMs = (int) (microtime(true) * 1000);

        /** @var array{0: int, 1: int, 2: int} $res */ $res = $this->redis->eval($luaScript,
            ["rate:tb:{$clientKey}", $refillRatePerSec, $capacity, $nowMs, $cost],
            1
        );

        [allowed, remaining, $retryAfter] = $res;

        return [
            'allowed'       => $allowed === 1, 'remaining'     => $remaining,
            'retryAfterSec' => $retryAfter,
        ];
    }
}
```

### 3. Защита входящих и исходящих Webhooks (HMAC + Anti-Replay)
При приёме Webhook-запросов от платёжных шлюзов или отправке их клиентам недостаточно проверить секретный ключ в заголовке — трафик могут перехватить и повторить (Replay Attack).
* **Правильная схема верификации:**
  1. Отправитель формирует подпись `HMAC-SHA256` от склейки `"{$timestamp}.{$rawBody}"`.
  2. Получатель проверяет, что `$timestamp` не старше **5 минут** (`abs(time() - $timestamp) <= 300`), отсекая старые перехваченные пакеты.
  3. Сравнивает подписи строго через константную по времени функцию **`hash_equals()`** (защита от Timing Attacks).

```php
<?php

declare(strict_types=1);

final readonly class WebhookSignatureVerifier
{
    public function __construct(
        private string $secretKey,
        private int $toleranceSeconds = 300,
    ) {}

    public function isValid(string $rawPayload, string $signatureHeader, int $timestamp): bool
    {
        if (abs(time() - $timestamp) > $this->toleranceSeconds) {
            return false; // Защита от Replay-атак
        }

        $signedData = "{$timestamp}.{$rawPayload}";
        $expectedSignature = hash_hmac('sha256', $signedData, $this->secretKey);

        return hash_equals($expectedSignature, $signatureHeader);
    }
}
```

---

## Каверзные вопросы интервьюера по API и защите периметра

* **Вопрос 1: В чём разница между Rate Limiting на уровне API Gateway (Nginx / Envoy / Cloudflare) и на уровне PHP-приложения?**
  * *Разбор:* **API Gateway** отсекает DDoS, ботов и превышение лимитов по IP ещё до входа в PHP-FPM/FrankenPHP (защищая пул воркеров от исчерпания памяти и CPU). **Бизнес Rate Limiter в PHP** нужен для сложных тарифных ограничений (например, *«тариф Pro: 1000 запросов в час на `tenant_id`, но создание отчётов — не более 5 в минуту»*), где требуется знание контекста пользователя и подписки.
* **Вопрос 2: Почему для сравнения HMAC-подписи Webhook-запроса или CSRF-токена нельзя использовать обычный оператор `===`, а нужна функция `hash_equals()`?**
  * *Разбор:* Оператор `===` сравнивает строки побайтово слева направо и возвращает `false` **при первом же несовпадающем символе**. Измеряя время ответа сервера с точностью до микросекунд (*Timing Attack*), злоумышленник может посимвольно подобрать валидную подпись. `hash_equals()` всегда проходит обе строки до конца за фиксированное время независимо от позиции расхождения.
