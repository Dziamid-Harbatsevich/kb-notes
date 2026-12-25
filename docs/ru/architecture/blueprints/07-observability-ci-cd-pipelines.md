---
title: "CI/CD-пайплайны и сквозной распределённый Tracing"
description: "Эксплуатация трёх независимых репозиториев (frontend-ui, backend-api, cms-content) в production требует автоматизированных quality gates и сквозного Tracing."
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "redis", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# CI/CD-пайплайны и сквозной распределённый Tracing

Эксплуатация трёх независимых репозиториев (`frontend-ui`, `backend-api`, `cms-content`) в production требует автоматизированных проверок качества (quality gates), хуков zero-downtime развёртывания и единой наблюдаемости (observability) на границах сервисов.

---

## Автоматизированная стратегия CI/CD-пайплайнов (GitHub Actions)

Каждый репозиторий поддерживает независимый рабочий процесс (workflow) CI/CD, который валидирует качество кода перед сборкой immutable-артефактов или запуском деплоя на платформе:

```text
[ Git Push / PR ]
       │
       ├──► 1. Static Analysis & Tests
       │       ├─ Next.js: tsc --noEmit -> ESLint -> Vitest -> Playwright E2E
       │       └─ Laravel: Pint (style) -> PHPStan (lvl 8+) -> Pest/PHPUnit
       │
       ├──► 2. Container Build & Security Scan
       │       └─ Multi-stage Docker Build -> Trivy vulnerability scan -> Push to GHCR
       │
       └──► 3. Zero-Downtime Rollout
               ├─ Laravel: php artisan migrate --force -> config:cache -> reload PHP-FPM
               └─ Next.js: Rolling deploy -> warm up critical ISR routes
```

### Обязательные Healthcheck-эндпоинты
* **Laravel (`GET /api/health`):** проверяет доступность базы данных (`DB::select('SELECT 1')`) и соединение с Redis, возвращая `HTTP 200` (используется в Kubernetes Readiness Probes, балансировщиках нагрузки и мониторах поддержания активности UptimeRobot).
* **Next.js (`GET /api/health`):** легковесный route handler, возвращающий `{ "status": "ok", "timestamp": ... }` без обращения к upstream-зависимостям CMS или API (предотвращает каскадные перезапуски подов при временной недоступности WordPress).

---

## Сквозной распределённый Tracing (`W3C traceparent`)

Когда действие пользователя в Next.js инициирует мутацию в Laravel API и GraphQL-запрос в WordPress, отладка узких мест по задержкам (latency bottlenecks) требует проброса единого **Trace ID** через все три уровня с помощью **OpenTelemetry**:

1. **Ingress (`Next.js Instrumentation`):** `@vercel/otel` или `@opentelemetry/sdk-node` генерирует корневой спан (root span) и добавляет стандартный W3C-заголовок `traceparent: 00-<trace-id>-<span-id>-01` к каждому исходящему запросу `fetch()` в сторону `https://app.com` и `https://app.com`.
2. **Core API (`Laravel OpenTelemetry`):** middleware извлекает `traceparent`, создаёт дочерние спаны для SQL-запросов Eloquent, операций Redis и фоновых задач в очередях, а также возвращает заголовок `X-Trace-Id` в ответе для корреляции ошибок на клиенте.
3. **Структурированное JSON-логирование:** и Next.js (`pino`), и Laravel (JSON-форматтер `Monolog`) добавляют `trace_id` в каждую строку лога, позволяя мгновенно фильтровать события по всем сервисам в Grafana Loki, Datadog или Sentry.
