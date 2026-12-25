---
title: "Microservices with Axum, Tower Middleware, Serde, and gRPC (Tonic)"
description: "Building high-throughput Rust microservices with Axum, type-safe Extractors, IntoResponse error mapping, Tower middleware layers, zero-copy Serde deserialization, and Tonic gRPC."
tags: ["rust", "web-frameworks-data"]
tracked_components: ["rust", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Microservices with `Axum`, `Tower` Middleware, `Serde`, and gRPC (`Tonic`)

In the modern Rust backend ecosystem, **[`Axum`](https://docs.rs)** (maintained by the Tokio team) has become the de facto standard for HTTP APIs and microservices, built directly on top of **`Hyper`** and the **`Tower`** service abstraction.

---

## `Axum` Architecture: Extractors, Shared State, and `IntoResponse`

* **Extractors (`FromRequestParts` / `FromRequest`):** Handler function parameters automatically parse incoming request components (`State<Arc<AppState>>`, `Path<Uuid>`, `Query<Pagination>`, `Json<CreateOrderDto>`, custom `AuthUser` extractors). If extraction fails, Axum rejects the request before invoking the handler.
* **`IntoResponse` Trait:** Any type implementing `IntoResponse` can be returned from a handler—standardizing domain error mapping into **RFC 9457** (`application/problem+json`) responses without boilerplate.

```rust
use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Serialize;
use std::sync::Arc;

struct AppState {
    db_name: String,
}

#[derive(Serialize)]
struct UserDto {
    id: u64,
    source: String,
}

enum ApiError {
    NotFound,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            ApiError::NotFound => (StatusCode::NOT_FOUND, "User not found").into_response(),
        }
    }
}

async fn get_user(
    State(state): State<Arc<AppState>>,
    Path(id): Path<u64>,
) -> Result<Json<UserDto>, ApiError> {
    if id == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(UserDto { id, source: state.db_name.clone() }))
}

fn app() -> Router {
    let state = Arc::new(AppState { db_name: String::from("postgres_primary") });
    Router::new()
        .route("/users/{id}", get(get_user))
        .with_state(state)
}
```

---

## `Tower` Middleware Ecosystem (`tower-http`)

Axum has no bespoke middleware system—it reuses **`Tower`** (`Service<Request>`), sharing middleware across HTTP and gRPC (**Tonic**):
* **`TraceLayer`:** Structured HTTP span tracing via `tracing`.
* **`TimeoutLayer`:** Enforces per-request deadlines, returning `408 Request Timeout`.
* **`ConcurrencyLimitLayer` / `BufferLayer`:** Backpressure and load-shedding protection.
* **`CompressionLayer` / `CorsLayer` / `PropagateHeaderLayer`:** Gzip/Brotli compression, CORS policies, and `X-Request-Id` propagation.

---

## Serialization with `Serde` & Zero-Copy Deserialization

**[`Serde`](https://serde.rs)** generates serialization/deserialization state machines at compile time via procedural macros (`#[derive(Serialize, Deserialize)]`), eliminating runtime reflection overhead:

* **Zero-Copy Deserialization (`&'a str` / `Cow<'a, str>`):** Instead of allocating a new `String` on the heap for every JSON string field, Serde borrows slices (`&'a str`) directly from the incoming request buffer whenever no escape sequences (`\"`, `\n`) require unescaping!
* **Schema & Validation:** Pair `serde` attributes (`#[serde(rename_all = "camelCase", deny_unknown_fields)]`) with the **`validator`** crate (`#[validate(email)]`, `#[validate(range(min = 1))]`) for strict contract enforcement.

---

## High-Throughput gRPC with `Tonic`

For internal service-to-service communication over HTTP/2 + Protocol Buffers, **[`Tonic`](https://docs.rs)** compiles `.proto` definitions at build time (`build.rs` via `prost`) into strongly typed async Rust traits and clients with native streaming and Tower interceptor support.
