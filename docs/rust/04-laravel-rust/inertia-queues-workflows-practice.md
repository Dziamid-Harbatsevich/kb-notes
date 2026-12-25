---
title: "Inertia.js, Queues, Durable Workflows, and Framework Comparison"
description: "Full-stack Laravel Rust development with Inertia.js (React/Vue/Svelte + SSR), background queues, deterministic Durable Workflows (run.do / run.sleep), cargo test, and architectural comparison across Laravel PHP, Laravel Go, Laravel Rust, and Axum."
tags: ["rust", "laravel-rust"]
tracked_components: ["rust", "laravel", "postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Inertia.js, Queues, Durable Workflows, and Framework Comparison

Beyond JSON APIs, **Laravel Rust** delivers a complete full-stack toolkit for modern web applications (Inertia.js + React/Vue/Svelte), background job processing, and fault-tolerant distributed workflows.

---

## Full-Stack Frontend via Inertia.js, Deferred Props, and WebSockets

1. **Unified Monolith Without API Boilerplate:**
   * A Rust handler returns a page component (`inertia::render("Orders/Show", props)`) alongside a strongly typed `props` struct (serialized via `Serde`). On the frontend (React, Vue, or Svelte with TypeScript, Tailwind CSS, and Vite), data lands directly in page props without writing REST or GraphQL client layers.
2. **Deferred & Lazy Props (`inertia::defer`):**
   * Renders the lightweight page shell instantaneously (critical for **LCP**), while streaming heavy analytical queries asynchronously in the background after initial page mount.
3. **Production Server-Side Rendering (SSR):**
   * By default, Laravel Rust compiles into a single standalone native binary (`cargo build --release`). Enabling **Inertia SSR** pairs the Rust server with a lightweight Node.js SSR sidecar container in Kubernetes over a local socket for initial HTML rendering.
4. **Real-Time Broadcasting (WebSockets / Reverb):**
   * Supports public, private, and presence channels with policy authorization and automatic client prop updates upon domain event publication.

---

## Background Queues (`Queues`) & Deterministic `Durable Workflows`

* **Background Queues (`jobs/`):**
  * Jobs are serializable Rust structs (`Serialize + Deserialize`) supporting **Database**, **Redis**, and **Amazon SQS** drivers with configurable retry limits (`tries`), exponential `backoff`, and timeouts.
* **Durable Workflows (Long-Running Processes):**
  * Multi-day business processes (user onboarding, payment sagas, document approvals) are authored as sequential `async` functions using checkpointed steps (`run.do("step_name", ...)`) and durable timers (`run.sleep(Duration::from_hours(72))`).
  * **Determinism Rule (Event Replay):** When waking after a timer or container restart, the workflow engine replays the workflow function from the beginning, substituting persisted checkpoint outputs for completed `run.do(...)` steps. Any non-deterministic operations (`SystemTime::now()`, random number generation, outbound HTTP calls, and database queries) must live **strictly inside idempotent `run.do(...)` blocks**.

---

## Integration Testing (`cargo test`) & AI Coding Agents

* **Zero-Port HTTP Integration Testing:** The built-in test client dispatches HTTP requests directly through the router, middleware, and authorization policies against an isolated test database (using transaction rollbacks or per-test schemas) at compiled Rust speed.
* **Agent-Ready Development (`.agents/skills/`):** Like Laravel Go, the repository ships with `AGENTS.md`, `CLAUDE.md`, and local Markdown specs covering every framework subsystem inside the dependency tree so AI coding agents generate idiomatic, up-to-date code.

---

## Architectural Matrix: Laravel PHP vs Laravel Go vs Laravel Rust vs Axum

| Dimension | Laravel (PHP 8.6) | Laravel Go (`laravel/go`) | Laravel Rust (`laravel/rust`) | Idiomatic Rust (`Axum` + `SQLx`) |
| :--- | :--- | :--- | :--- | :--- |
| **Garbage Collector (GC)** | Refcounting + Cycle GC. | Concurrent GC (`GOMEMLIMIT`, `< 0.5 ms` pauses). | **None** (Ownership + RAII, zero GC pauses). | **None** (Ownership + RAII). |
| **Compile Speed & DX** | Interpreted / OPcache (instant). | Very fast compilation (`1–3 s`), low learning curve. | Slower compilation (Borrow Checker & macro expansion), steeper learning curve. | Slower compilation, maximum control over every byte. |
| **Latency Predictability (`p99.9`)** | Good with Octane/FrankenPHP, occasional tail spikes. | High for most web workloads. | **Maximum** (zero GC, minimal RAM footprint). | **Maximum** (gold standard for HFT, proxies, and storage engines). |
| **Batteries Included** | Maximum (Eloquent, Horizon, Nova, rich package ecosystem). | High (Models, Inertia, Queues, Durable Workflows). | High (Models, Inertia, Queues, Durable Workflows). | Minimal (assembled manually from `tower`, `sqlx`, `serde`). |
| **Ideal Use Case** | Rapid product monoliths, CMS platforms, B2B apps. | Full-stack product services balancing Go speed with simplicity. | Full-stack services and workers with strict RAM and `p99.9` latency budgets plus Laravel DX. | High-throughput API Gateways, gRPC microservices, streaming, cryptography, and Wasm. |
