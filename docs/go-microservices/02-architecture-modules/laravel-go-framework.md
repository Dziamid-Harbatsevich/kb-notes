---
title: "Official Laravel Go Framework (laravel/go): Architecture & Capabilities"
description: "Laravel Go (https://laravel.com, https://github.com, scaffolded via laravel new app --go, requires Go 1.27+) is the official full-stack Go web framework built directly on net/http."
tags: ["go", "microservices", "architecture-modules"]
tracked_components: ["go", "laravel", "postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Official Laravel Go Framework (`https://laravel.com`): Architecture & Capabilities

**[Laravel Go](https://laravel.com)** (`https://github.com`, import path `https://laravel.com...`, scaffolded via `laravel new app --go`, requires **Go 1.27+**) is the official full-stack web framework from the Laravel team. Unlike earlier third-party ports (such as Goravel), Laravel Go avoids magic PHP-style facades and runtime reflection, building **directly on top of the standard `net/http` library**, Go generics, and idiomatic concurrency patterns.

---

## Core Architecture & Project Layout (`laravel/go`)

Every Laravel Go application implements the standard `http.Handler` interface, and each incoming `*web.Request` embeds the standard `*http.Request`. This guarantees 100% compatibility with standard Go packages and middleware across the `net/http` ecosystem.

```text
example-app/
├── bootstrap/          # Application bootstrap (bootstrap/app.go), DB driver and route registration
├── commands/           # Console commands (invoked via `laravel <command>`)
├── database/           # Migration schemas, seeders, and model factories
├── events/ & listeners/# Typed domain events and subscribers
├── handlers/           # HTTP handlers (analogous to controllers, accepting `*web.Request`)
├── jobs/               # Background queue jobs (Database, Redis, Amazon SQS)
├── models/             # Plain Go structs (`struct`) with a generic-typed Query Builder
├── routes/             # Routing definitions (`routes/web.go`, `routes/api.go`, `routes/channels.go`)
├── services/           # Business logic and domain services
├── tests/              # Integration and feature tests built on standard `go test`
├── .agents/skills/     # Built-in instructions and docs for AI coding agents (AGENTS.md / CLAUDE.md)
├── .air.toml           # Development hot-reload configuration (`laravel dev`)
├── go.mod              # Module name is always `app` (imports like `app/models`, `app/services`)
└── main.go             # Entry point for the single compiled binary
```

---

## HTTP Request Lifecycle (`Request Lifecycle`)

Tracing an incoming request through **Laravel Go** highlights the architectural shift from classic PHP-FPM to a persistent Go runtime:

```text
[ HTTP Request ] ─► [ net/http Server (dedicated goroutine per request) ]
                           │
                           ▼
               [ Global & Route Middleware ] (Session, CSRF, Auth, or any stdlib net/http middleware)
                           │
                           ▼
               [ Router & Route Model Binding ] (model.FromRoute[T](r, "id"))
                           │
                           ▼
               [ Handler: func(r *web.Request) *web.Response ]
                 ├─ Input struct validation
                 ├─ DB queries / task.Both (r itself implements context.Context!)
                 └─ r.Background(...) — post-response background task with detached context & recover()
                           │
                           ▼
               [ *web.Response ] (JSON / Inertia SSR & Props / html/template)
```

### Key `*web.Request` Capabilities
1. **Unified `context.Context`:** `*web.Request` embeds `*http.Request` and implements `context.Context` directly. Passing `r` into `model.Query[T]().Get(r)` or `task.Both(r, ...)` automatically propagates client disconnect cancellation and OpenTelemetry traces.
2. **Standard Library Interoperability:** Because the app is a standard `http.Handler`, any third-party Go middleware plugs in without wrapper adapters.
3. **Safe Post-Response Background Work (`r.Background`):** Unlike a bare `go func()`—where an unrecovered panic crashes the entire process and `r.Context()` cancels the instant the HTTP response flushes—`r.Background` launches a goroutine with a detached context (`WithoutCancel`) and built-in panic recovery.
---

## Key Engineering Features of Laravel Go

### 1. Routing, Generic-Typed Models, and Validation
* **Routing & Route Model Binding:** Supports route groups, standard `net/http` middleware, and compile-time type-safe model resolution via generics (`model.FromRoute[models.Post](r, "post")`).
* **Fluent Query Builder Without Magic Facades:** Queries against PostgreSQL, MySQL, or SQLite use generics (`model.Query[models.Post]().Where("votes", ">", 100).Get(r)`) with explicit `error` returns.
* **Declarative Struct Validation:** Validation rules are declared directly on Go struct fields and automatically produce structured validation errors.

### 2. Built-In Structured Concurrency (`task` and `r.Background`)
Laravel Go encapsulates common concurrency patterns while automatically propagating `context.Context`, the authenticated user, OpenTelemetry spans, and `panic` recovery:
* **`task.Both` / `task.Run` (Fan-Out / Join):** Runs independent database queries or external API calls concurrently, waits safely for completion, and converts panics into standard `error` values:
  ```go
  users, orders, err := task.Both(r,
      db.Table("users").Count,
      db.Table("orders").Count,
  )
  ```
* **`r.Background(...)` (Post-Response Tasks):** Spawns lightweight background tasks *after* returning the HTTP response, backed by a cancellation-detached context and built-in `recover()`.

### 3. Queues and Durable Workflows (Long-Lived Fault-Tolerant Processes)
Alongside classic background queues (`jobs/`, backed by Database, Redis, or Amazon SQS) with retries and backoff, core includes a **Durable Workflows** engine (analogous to Temporal / Laravel Workflow):
* Multi-day business processes (such as user onboarding or multi-step payment sagas) are written as standard Go methods using `run.Do("step", fn)` and `run.Sleep(72 * time.Hour)`.
* Each step persists a checkpoint in storage: the worker frees memory during sleep intervals and automatically resumes from the exact checkpoint after a deployment or container restart.

### 4. Full-Stack Monolith Without API Boilerplate: Inertia.js + Live Props + Reverb
* **Built-In Inertia.js (React, Vue, Svelte + TypeScript + Tailwind + Vite Plus):** Go handlers return page components and typed props directly (`inertia.Render(...)`) without maintaining a separate REST/GraphQL API layer.
* **Deferred & Lazy Props (`inertia.Defer`):** Renders the initial page shell immediately while streaming heavy queries asynchronously.
* **Real-Time Live Props (`inertia.Live`) + WebSockets (Reverb):** Binds a broadcast event (`BroadcastOn`) directly to an Inertia prop—when the event fires on the backend, connected browsers automatically refresh that specific prop over WebSockets without manual client subscription code.

### 5. Authorization Policies, Testing, and Agent-Ready Architecture
* **Type-Safe Authorization Policies (`auth.Ability[User]`):** Verified at compile time (`auth.Authorize(r, policies.UpdatePost(post))`).
* **Integration Testing via `go test`:** The built-in `tests.New(t)` client dispatches requests through real routes, middleware, and policies against an isolated test database without binding a network port.
* **Built for Coding Agents (`.agents/skills/`):** Every project ships with `AGENTS.md`, `CLAUDE.md`, and version-pinned documentation inside the `https://laravel.com` module cache so AI coding agents read exact framework contracts directly from disk.

---

## Comparison: Laravel PHP vs Laravel Go vs Idiomatic Go (`chi` / `pgx` / `sqlc`)

| Dimension | Laravel (PHP 8.6) | Laravel Go (`laravel/go`) | Idiomatic Go (`net/http` + `chi` + `sqlc`) |
| :--- | :--- | :--- | :--- |
| **Execution Model** | PHP-FPM (Shared-Nothing) or Octane (FrankenPHP/RoadRunner). | Single compiled binary (`go build -o app .`), goroutine per request. | Single compiled binary, minimal runtime footprint. |
| **Frontend Integration** | Blade, Livewire, or Inertia.js. | **Inertia.js (React/Vue/Svelte)** with `Defer` and `Live` props out of the box, or `html/template`. | Typically a pure JSON REST / gRPC API serving a separate SPA/BFF. |
| **Database Layer** | Eloquent ORM (Active Record, runtime magic). | Generic-typed Query Builder and plain Go model structs. | Compile-time SQL code generation (`sqlc`) or `pgxpool`. |
| **Long-Running Processes** | Horizon (queues) + third-party Workflow packages. | Built-in **Queues** and **Durable Workflows** (`run.Sleep` for days). | External **Temporal** / **Cadence** + Kafka broker. |
| **When to Choose** | Rapid delivery of product monoliths leveraging PHP's mature package ecosystem. | Full-stack apps and product services needing Go performance + Laravel DX and Inertia. | High-throughput infrastructure microservices, gRPC gateways, and streaming pipelines with tight allocation control. |

---

## Critical Nuances & Pitfalls in Laravel Go (Senior Level)

1. **Determinism in Durable Workflows (`workflow.Run`):**
   * When waking up after `run.Sleep(...)` or a pod restart, the engine replays `Handle(run *workflow.Run)` from the beginning (**Event Replay**), substituting cached results for completed `run.Do(...)` steps.
   * Inside `Handle` (outside `run.Do`), non-deterministic operations (`time.Now()`, `rand`, direct network or DB calls) are **strictly forbidden**—they will break replay step ordering.
2. **Service Thread-Safety:**
   * Unlike PHP-FPM, services, wired at startup in `bootstrap/app.go`, stay resident in memory **permanently** and are shared across thousands of concurrent goroutines. Never store request-scoped state in service struct fields—pass it via arguments and `context.Context` (`*web.Request`).
3. **Inertia SSR Requires Node.js in Production:**
   * Without SSR, the app compiles into a single self-contained binary (`go build -o app .`). When enabling `INERTIA_SSR=true`, you must also run `node bootstrap/ssr/app.js` alongside the Go server (e.g., as a Kubernetes sidecar container).
4. **Status `0.x` and No Active Record Magic:**
   * Models in Laravel Go are plain Go structs without lazy relationship loading or hidden getters; relationships must be loaded explicitly (preventing hidden N+1 queries). Because the framework is in `0.x` (requiring Go 1.27+), breaking API changes may occur prior to `1.0`.

### Deterministic Durable Workflow Example (`workflows/onboard_user.go`)

```go no-verify
package workflows

import (
	"context"
	"fmt"
	"time"

	"app/models"
	"app/services"
	"https://laravel.com"
)

type OnboardUser struct {
	UserID int64
}

// Handle may be re-invoked during recovery after a restart or deployment (Replay).
// All side effects and external calls MUST be wrapped inside run.Do!
func (w OnboardUser) Handle(run *workflow.Run) error {
	// Step 1: Send welcome email (result is persisted in the workflow checkpoint)
	_, err := run.Do("send-welcome-email", func(ctx context.Context) (bool, error) {
		user, err := models.Find[models.User](ctx, w.UserID)
		if err != nil {
			return false, fmt.Errorf("find user %d: %w", w.UserID, err)
		}
		return true, services.Mailer.SendWelcome(ctx, user.Email)
	})
	if err != nil {
		return err
	}

	// Durable sleep: worker releases RAM and wakes up after 72 hours
	if err := run.Sleep(72 * time.Hour); err != nil {
		return err
	}

	// Step 2: Check user setup status and send reminder (executes strictly once)
	_, err = run.Do("send-followup-if-inactive", func(ctx context.Context) (bool, error) {
		user, err := models.Find[models.User](ctx, w.UserID)
		if err != nil {
			return false, err
		}
		if user.HasCompletedSetup() {
			return false, nil
		}
		return true, services.Mailer.SendSetupReminder(ctx, user.Email)
	})

	return err
}
```
