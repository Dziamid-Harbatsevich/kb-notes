---
title: "Rust for Backend & Systems Engineering: Preparation Roadmap"
description: "Rust knowledge base for engineers with PHP/Laravel and Go backgrounds: Ownership & Borrowing without GC, algebraic types (Result/Option), Tokio async runtime, Axum, Laravel Rust, SQLx, and WebAssembly."
tags: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Rust for Backend & Systems Engineering: Preparation Roadmap

A **Rust** knowledge base for engineers coming from **PHP / Laravel** and **Go**: memory management without a Garbage Collector (**Ownership & Borrowing**), algebraic data types (`Result` / `Option`), the **Tokio** async runtime, **Axum** and **Laravel Rust**, compile-time checked SQL (**SQLx**), and **WebAssembly**.

---

## Mental Model Shift: PHP vs Go vs Rust

| Dimension | PHP 8.6 (Laravel) | Go (1.24–1.27+ / Laravel Go) | Rust (Tokio / Axum / Laravel Rust) |
| :--- | :--- | :--- | :--- |
| **Memory Management** | Reference Counting + Cycle GC. | Concurrent GC (`GOMEMLIMIT`, `< 0.5 ms` pauses). | **Compile-time Ownership & RAII** (zero GC, deterministic `drop()` at scope exit). |
| **Concurrency** | Synchronous processes (PHP-FPM / Octane) or Fibers. | Stackful **goroutines** (2 KB initial stack) + GMP scheduler. | **Stackless Futures** (state machines in Tokio) + OS threads checked via `Send`/`Sync`. |
| **Error Handling** | Exceptions (`try / catch`). | Return values `(T, error)` + `if err != nil`. | Algebraic `Result<T, E>` & `Option<T>` + `?` operator (no `null` and no exceptions). |
| **Polymorphism** | Classes, inheritance, and `interface`. | Implicit interfaces (structural typing). | **Traits** (static dispatch via Generics or dynamic dispatch via `dyn Trait`). |
| **Production Sweet Spot** | Product monoliths, CMS platforms, rapid Time-to-Market. | Cloud microservices, API Gateways, BFFs, Kafka workers. | Ultra-low `p99.9` latency services, proxies, search/DB engines, CLI toolchains, and WebAssembly. |

---

## Complete Section Map

### 1. Memory, Ownership, and the Type System
* [Ownership (Move/Copy), Borrowing (`&T` vs `&mut T`), and Lifetimes (`'a`)](./01-memory-ownership-types/ownership-borrowing-lifetimes.md)
* [Smart Pointers & Interior Mutability: `Box`, `Rc`, `Arc`, `RefCell`, `Mutex`, `Cow`](./01-memory-ownership-types/smart-pointers-interior-mutability.md)
* [Algebraic Types (`Enum`), `Option` / `Result` (`?`), Traits, and Generics](./01-memory-ownership-types/structs-enums-traits-generics.md)

### 2. Concurrency and the Tokio Async Runtime
* [OS Threads, Channels (`mpsc`/`oneshot`), `Send`/`Sync` Marker Traits, and `Rayon`](./02-concurrency-async-tokio/threads-channels-send-sync.md)
* [Async/Await, Stackless Futures, `Tokio` Runtime, `tokio::select!`, and Task Cancellation](./02-concurrency-async-tokio/async-futures-tokio-runtime.md)

### 3. `Axum` Web Framework and Databases
* [Microservices with `Axum`, `Tower` Middleware, `Serde` (Zero-Copy), and gRPC (`Tonic`)](./03-web-frameworks-data/axum-tower-microservices.md)
* [Databases with `SQLx` (Compile-Time SQL Verification!), Pools, Redis, and Kafka](./03-web-frameworks-data/sqlx-databases-transactions.md)

### 4. Official `Laravel Rust` Framework
* [`Laravel Rust` Architecture, Request Lifecycle, DI/State, Routing, Validation, and Models](./04-laravel-rust/architecture-routing-models.md)
* [Inertia.js (React/Vue + SSR), Queues, Durable Workflows, Testing, and Comparison with `Laravel Go`](./04-laravel-rust/inertia-queues-workflows-practice.md)

### 5. WebAssembly, Production, and Interview Practice
* [WebAssembly (`wasm-bindgen`), FFI Extensions for PHP/Node.js, `Cargo`, and `Clippy`](./05-wasm-production-practice/webassembly-ffi-tooling.md)
* [Docker (`distroless`/`scratch`), Observability (`tracing`/OTel), Graceful Shutdown, and Testing](./05-wasm-production-practice/docker-observability-testing.md)
* ["Will This Code Compile?" Puzzles (Borrow Checker, Lifetimes) and Blitz Cheatsheet](./05-wasm-production-practice/interview-puzzles-cheatsheet.md)
