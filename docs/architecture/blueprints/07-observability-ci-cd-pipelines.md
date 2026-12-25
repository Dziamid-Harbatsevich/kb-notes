---
title: "CI/CD Pipelines & End-to-End Distributed Tracing"
description: "Operating three decoupled repositories (frontend-ui, backend-api, cms-content) in production requires automated quality gates, zero-downtime deployment hooks, a"
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "redis", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# CI/CD Pipelines & End-to-End Distributed Tracing

Operating three decoupled repositories (`frontend-ui`, `backend-api`, `cms-content`) in production requires automated quality gates, zero-downtime deployment hooks, and unified observability across service boundaries.

---

## Automated CI/CD Pipeline Strategy (GitHub Actions)

Each repository maintains an independent CI/CD workflow that validates code quality before building immutable artifacts or triggering platform deployments:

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

### Essential Healthcheck Endpoints
* **Laravel (`GET /api/health`):** Verifies database connectivity (`DB::select('SELECT 1')`) and Redis availability, returning `HTTP 200` (used by Kubernetes Readiness Probes, load balancers, and UptimeRobot keep-alive monitors).
* **Next.js (`GET /api/health`):** Lightweight route handler returning `{ "status": "ok", "timestamp": ... }` without hitting upstream CMS/API dependencies (prevents cascading pod restarts if WordPress is temporarily unreachable).

---

## End-to-End Distributed Tracing (`W3C traceparent`)

When a user action in Next.js triggers a Laravel API mutation and a WordPress GraphQL query, debugging latency bottlenecks requires propagating a single **Trace ID** across all three tiers using **OpenTelemetry**:

1. **Ingress (`Next.js Instrumentation`):** `@vercel/otel` or `@opentelemetry/sdk-node` generates a root span and attaches the standard W3C header `traceparent: 00-<trace-id>-<span-id>-01` to every outgoing `fetch()` request toward `https://app.com` and `https://app.com`.
2. **Core API (`Laravel OpenTelemetry`):** Middleware extracts `traceparent`, creates child spans for Eloquent SQL queries, Redis operations, and queued jobs, and returns `X-Trace-Id` in response headers for client-side error correlation.
3. **Structured JSON Logging:** Both Next.js (`pino`) and Laravel (`Monolog` JSON formatter) inject `trace_id` into every log line, allowing instant cross-service filtering in Grafana Loki, Datadog, or Sentry.
