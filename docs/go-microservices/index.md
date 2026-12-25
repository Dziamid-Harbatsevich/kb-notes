---
title: "Go and Microservices Architecture: Preparation Roadmap"
description: "Knowledge base on Go (Golang 1.24–1.26) and highload microservices engineering for PHP / Laravel / Symfony engineers preparing for Middle+ / Senior Go Backend interviews."
tags: ["go", "microservices"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Go and Microservices Architecture: Preparation Roadmap

Knowledge base on **Go (Golang 1.24–1.26)** and highload microservices design for engineers transitioning from **PHP / Laravel / Symfony** to **Middle+ / Senior Go Backend Engineer** roles.

---

## Mental Model Shift: From PHP-FPM to Go

| Dimension | PHP World (Laravel / Symfony) | Go World (Golang) |
| :--- | :--- | :--- |
| **Process Lifecycle** | *Shared-Nothing*: every HTTP request initializes and tears down context, autoloading, and connections. | Single compiled binary: `main()` boots once; configuration and connection pools stay resident in RAM. |
| **Concurrency** | Synchronous processes or external queue workers (Horizon / Messenger). | Lightweight user-space **goroutines** (**2 KB** initial stack), **GMP** ($M:N$) scheduler, and channels (**CSP**). |
| **Memory & Pointers** | Implicit management (`zval`, CoW, GC); objects are always passed by handle/reference. | Explicit value vs pointer semantics (`&` and `*`), compile-time **Escape Analysis** (Stack vs Heap), `GOMEMLIMIT`. |
| **OOP & Encapsulation** | Classes, inheritance (`extends`), `public`/`private`, `implements`. | **Struct Embedding** (composition), identifier visibility via first-letter capitalization, **implicit interfaces** (Duck Typing). |
| **Error Handling** | Exceptions (`try / catch (\Throwable)`) with stack unwinding. | Errors as explicit return values (`(T, error)`), immediate `if err != nil` checks, `%w` wrapping, `errors.Is` / `errors.As`. |
| **Dependencies & Build** | Local `vendor/` directory, `composer.lock`. | Global immutable module cache (`$GOPATH/pkg/mod`), cryptographic `go.sum` ledger, **MVS**, and `go.work` workspaces. |

---

## Study Tracks by Goal

| Study Scenario | Where to Start | Estimated Time |
| :--- | :--- | :--- |
| **Rapid Review & Code Traps** | ["What will happen in this code?" Puzzles & Blitz](./06-production-practice/interview-puzzles-cheatsheet.md) -> [Concurrency Live-Coding Practice](./06-production-practice/live-coding-concurrency.md) | 45–60 min |
| **Intensive Transition from PHP / Laravel** | [Lifecycle & Memory](./01-go-internals/runtime-memory-pointers.md) -> [Composition & Interfaces](./01-go-internals/composition-interfaces.md) -> [Errors & Validation](./01-go-internals/errors-validation.md) -> [DB Pools & Transactions](./05-databases-messaging/sql-pools-transactions.md) | 2–3 hours |
| **Deep Runtime & Concurrency** | [GC, `weak` & `unsafe`](./01-go-internals/gc-weak-unsafe.md) -> [GMP Scheduler](./03-concurrency/goroutines-scheduler.md) -> [Channels & `sync` Primitives](./03-concurrency/channels-sync-primitives.md) -> [`testing/synctest` & `pprof`](./06-production-practice/testing-synctest-pprof.md) | 2–3 hours |

---

## Complete Go Stack Section Map

### 1. Go Core, Memory, Types & Runtime
* [Lifecycle, Stack vs Heap, Escape Analysis, and Pointers (`&` / `*`)](./01-go-internals/runtime-memory-pointers.md)
* [Garbage Collector (`GOGC`, `GOMEMLIMIT`), `weak`, and `unsafe` Packages](./01-go-internals/gc-weak-unsafe.md)
* [Core Types, Slices (`len`/`cap`), Maps (Swiss Tables, `nil` Traps), Runes, and Generics](./01-go-internals/types-slices-maps.md)
* [Iterators (`iter.Seq`), Modern Standard Library, and Safe I/O (`os.Root`)](./01-go-internals/iterators-stdlib.md)
* [Composition (Struct Embedding), Value vs Pointer Receivers, Interfaces, and `typed nil`](./01-go-internals/composition-interfaces.md)
* [Error Architecture (`errors.Is`/`As`), DB Error Mapping, and Reflection-Free REST Validation](./01-go-internals/errors-validation.md)

### 2. Modules, Architecture & Project Layout
* [Go Modules (`go.mod`, `go.sum`, `tool`), Minimal Version Selection (MVS), and Workspaces (`go.work`)](./02-architecture-modules/modules-workspaces.md)
* [Standard Project Layout (`/cmd`, `/internal`, `/pkg`), Clean Architecture, and DI](./02-architecture-modules/project-layout-di.md)
* [Official Laravel Go Framework (`laravel/go`): Request Lifecycle, Workflows, Inertia, and Idiomatic Go Comparison](./02-architecture-modules/laravel-go-framework.md)

### 3. Concurrency & Multithreading
* [Goroutines, 2 KB Stack, and Go Scheduler (GMP Model, Work Stealing, cgroups `GOMAXPROCS`)](./03-concurrency/goroutines-scheduler.md)
* [Channels (Buffered/Unbuffered, Axioms), `select`, `sync.Mutex`/`RWMutex`, `Once`, `Pool`, and `atomic`](./03-concurrency/channels-sync-primitives.md)
* [`context.Context`, Bounded Worker Pool with Graceful Shutdown, Fan-In/Out, and `errgroup`](./03-concurrency/context-worker-pools.md)

### 4. Networking, REST/gRPC & Resiliency
* [`net/http`, Middleware Chain (Panic Recovery, `X-Request-ID`, `slog`), Streaming `json.NewDecoder`, and `json/v2`](./04-net-microservices/http-middleware-json.md)
* [gRPC, Protobuf, Resiliency (Retry, Circuit Breaker), Security (mTLS/SSRF), and PHP Integration](./04-net-microservices/grpc-resilience.md)

### 5. Databases, Caching & Message Brokers
* [`*sql.DB` / `pgxpool` Pools, `rows.Close()` Leaks, ACID Transactions (`BeginTx`), `golang-migrate`, and `sqlc`](./05-databases-messaging/sql-pools-transactions.md)
* [Redis, `singleflight` (Cache Stampede), NoSQL, Kafka, Transactional Outbox, and Saga](./05-databases-messaging/nosql-cache-messaging.md)

### 6. Productionization, Testing & Interview Practice
* [Docker (`CGO_ENABLED=0`, `scratch` < 25 MB), Graceful Shutdown, `log/slog`, OTel, Makefile, and Compose](./06-production-practice/docker-observability-ci.md)
* [Table-Driven Tests, `testing/synctest`, `testcontainers-go`, `-race`, `pprof`, and Code Review](./06-production-practice/testing-synctest-pprof.md)
* [Concurrency Live-Coding Challenges (Worker Pool, Merge Channels, Rate Limiter, 1000 HTTP Requests)](./06-production-practice/live-coding-concurrency.md)
* ["What will happen in this code?" Puzzles (130+ Traps) and Blitz Cheatsheet](./06-production-practice/interview-puzzles-cheatsheet.md)
