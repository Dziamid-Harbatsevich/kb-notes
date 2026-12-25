---
title: "Laravel Rust Architecture: Request Lifecycle, Routing, Models, and Databases"
description: "Official full-stack Laravel Rust framework (laravel new example-app --rust): project layout, Tokio/Hyper request lifecycle without GC, Send + Sync thread safety, type-safe routing/validation, and Query Builder without hidden N+1 lazy loading."
tags: ["rust", "laravel-rust"]
tracked_components: ["rust", "laravel", "postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Laravel Rust Architecture: Request Lifecycle, Routing, Models, and Databases

**[Laravel Rust](https://laravel.com)** (`laravel new example-app --rust`) is the official full-stack web framework from the Laravel team for Rust, combining familiar Laravel architecture (routing, migrations, models, validation, queues, Inertia.js, and built-in AI coding agent skills in `.agents/skills/`) with Rust's performance, GC-free memory safety, and strict type system on top of **Tokio** and **Hyper**.

---

## Project Layout & Architectural Foundation

Unlike PHP (which re-initializes the framework per request) and Laravel Go (where each request runs inside a stackful goroutine managed by a GC), **Laravel Rust** compiles into a single native binary where every HTTP request executes as a lightweight state machine (`Future`) scheduled across Tokio worker threads:

```text
example-app/
├── bootstrap/          # Application Composition Root, wiring drivers and services
├── commands/           # CLI console commands (`laravel <command>`)
├── database/           # Migrations, seeders, and model factories (PostgreSQL, MySQL, SQLite)
├── events/ & listeners/# Strongly typed domain events and async subscribers
├── handlers/           # HTTP handlers (controller equivalents receiving request context & extractors)
├── jobs/               # Background queue jobs (Database, Redis, Amazon SQS)
├── models/             # Model structs (`struct`) with typed Query Builder and relationships
├── routes/             # Declarative routing (`routes/web.rs`, `routes/api.rs`, `routes/channels.rs`)
├── services/           # Thread-safe domain services (`Send + Sync`)
├── tests/              # Integration tests powered by standard `cargo test`
├── .agents/skills/     # Versioned documentation and instructions for coding agents (AGENTS.md / CLAUDE.md)
├── Cargo.toml          # Rust dependency manifest
└── src/main.rs         # HTTP server and queue worker entrypoint
```

---

## HTTP Request Lifecycle (`Request Lifecycle`)

```text
[ HTTP Request ] ─► [ Hyper / Tokio Server (GC-free async task) ]
                           │
                           ▼
               [ Tower / Framework Middleware ] (Session, Encrypted Cookies, CSRF, Auth)
                           │
                           ▼
               [ Router & Type-Safe Route Model Binding ] (resolves model from route param)
                           │
                           ▼
               [ Handler: async fn(...) -> Result<Response, AppError> ]
                 ├─ Automatic deserialization and validation of input structs
                 ├─ Access to shared thread-safe State (`Arc<AppState>`)
                 ├─ Database queries and concurrent tasks (`tokio::join!`)
                 └─ Background Tasks — post-response work with detached lifetime
                           │
                           ▼
               [ HTTP Response ] (JSON / Inertia SSR & Props / HTML Templates)
```

### Key Architectural Differences from Laravel PHP
1. **Thread Safety (`Send + Sync`) Instead of Request Isolation:**
   * All services, database connection pools, and cache clients initialize **once at startup** in `bootstrap/` and are wrapped in atomic reference counters `Arc<T>`. The Rust compiler rejects storing unsynchronized mutable state (`Mutex`/`RwLock`) inside shared services at build time.
2. **Errors as Values (`Result<Response, AppError>`) Instead of Exceptions:**
   * Instead of throwing `ValidationException` or `ModelNotFoundException`, handlers return `Result`, and the `?` operator converts domain and SQL errors automatically into standardized HTTP responses (`404`, `422`, `500`) via response conversion traits.
3. **Deterministic Resource Cleanup (RAII):**
   * If a client disconnects mid-request, Tokio cancels the handler's `Future` at its next `.await` point, invoking `drop()` on all local variables, open database transactions (automatic `ROLLBACK`), and locks.

---

## Routing, Struct Validation, and Typed Models

* **Routing & Middleware Groups:** Declarative route definitions supporting prefixes, middleware groups, `TrustedProxies`, CORS, and a built-in `/up` healthcheck endpoint.
* **Type-Level Input Validation:** Validation rules are declared via attributes/rules directly on input DTO structs—before business logic runs, incoming payloads are already parsed into strict Rust types (eliminating untyped `$request->all()` arrays).
* **Models & Query Builder Without Active Record Magic:**
  * Models are plain Rust structs (`#[derive(Model)]`).
  * Unlike PHP's Eloquent, Rust has **no hidden lazy loading** on struct field access—all relationships (`with(...)` / explicit queries) must be loaded explicitly, preventing **N+1 query** regressions by design.
  * A unified migration and query builder API supports **PostgreSQL**, **MySQL/MariaDB**, and **SQLite**.
