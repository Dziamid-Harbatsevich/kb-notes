---
title: "Docker (cargo-chef), Observability (tracing), and Testing"
description: "Packaging Rust services for production with multi-stage cargo-chef Docker builds (< 15 MB distroless images), LTO release profiles, tracing + OpenTelemetry, Tokio Graceful Shutdown, jemalloc, and #[sqlx::test] integration tests."
tags: ["rust", "wasm-production-practice"]
tracked_components: ["docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Docker (`cargo-chef`), Observability (`tracing`), and Testing

Packaging Rust services for production requires caching dependency crate compilation inside Docker builds (otherwise recompiling every dependency takes 5–10 minutes per commit) alongside structured telemetry and graceful shutdown.

---

## Canonical Multi-Stage `Dockerfile` with `cargo-chef` (< 15 MB)

**[`cargo-chef`](https://github.com)** isolates compilation of all external crates from `Cargo.toml` into a dedicated cacheable Docker layer (equivalent to `go mod download` or `composer install` prior to copying `src/`):

```dockerfile
# ==============================================================================
# STAGE 1: Compute dependency recipe (cargo-chef)
# ==============================================================================
FROM lukemathwalker/cargo-chef:latest-rust-1.100-alpine AS chef
WORKDIR /app

FROM chef AS planner
COPY . .
RUN cargo chef prepare --recipe-path recipe.json

# ==============================================================================
# STAGE 2: Cached dependency build + release binary compilation
# ==============================================================================
FROM chef AS builder
RUN apk add --no-cache musl-dev pkgconfig openssl-dev

COPY --from=planner /app/recipe.json recipe.json
# Rebuilds ONLY when Cargo.toml or Cargo.lock changes!
RUN cargo chef cook --release --target x86_64-unknown-linux-musl --recipe-path recipe.json

COPY . .
RUN cargo build --release --target x86_64-unknown-linux-musl --bin api-server

# ==============================================================================
# STAGE 3: Minimal runtime image (~10–15 MB with no shell or package manager)
# ==============================================================================
FROM gcr.io/distroless/static-debian12:nonroot

COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/api-server /api-server

USER nonroot:nonroot
EXPOSE 3000
ENTRYPOINT ["/api-server"]
```

* Optimize binary size and runtime performance in `Cargo.toml`:
  ```toml
  [profile.release]
  lto = "thin"        # Link-Time Optimization across crates
  codegen-units = 1   # Maximum cross-module inlining
  strip = true        # Strip debug symbols from the final binary
  ```

---

## Observability (`tracing` + OpenTelemetry) & Graceful Shutdown

1. **`tracing` Crate (Logging & Distributed Tracing Standard in Rust):**
   * Unlike unstructured text loggers, `tracing` models **async spans** and structured events. Paired with `tracing-opentelemetry`, a single `#[tracing::instrument(skip(pool))]` macro emits JSON logs and exports distributed traces to **Jaeger / Tempo**.
2. **Graceful Shutdown in Tokio / Axum:**
   * Listen for `SIGTERM` (Kubernetes) and `SIGINT` (`Ctrl+C`) via `tokio::signal`, feed the shutdown future into `axum::serve(...).with_graceful_shutdown(shutdown_signal())`, and close database pools cleanly via `pool.close().await`.
3. **Tokio Diagnostics & Production Memory Allocators:**
   * **`tokio-console`:** Real-time interactive profiler for diagnosing blocked Tokio worker threads, stalled tasks, and slow `.poll()` calls.
   * **Global Allocator (`jemalloc` / `mimalloc`):** On Linux, multi-threaded microservices often experience allocator fragmentation under default `glibc malloc`; swapping the global allocator (`#[global_allocator] static GLOBAL: tikv_jemallocator::Jemalloc = tikv_jemallocator::Jemalloc;`) cuts resident RAM usage by 20–40%.

---

## Testing in Rust (`cargo test` and `sqlx::test`)

* **Co-Located Unit Tests:** Place a `#[cfg(test)] mod tests { ... }` submodule at the bottom of any `.rs` file—it is **completely stripped** from release builds while retaining full access to private module items.
* **Database Integration Tests (`#[sqlx::test]`):** Annotating `#[sqlx::test(migrations = "./migrations")] async fn test_transfer(pool: PgPool)` automatically provisions an isolated temporary database per test, runs migrations, and drops the database when the test finishes.
