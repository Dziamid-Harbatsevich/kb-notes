---
title: "Микросервисы на Axum, Tower Middleware, Serde и gRPC (Tonic)"
description: "Axum(https://github.com) (разрабатывается командой Tokio поверх HTTP-движка hyper) — индустриальный стандарт для создания REST/HTTP микросервисов на Rust. В отл"
tags: ["rust", "web-frameworks-data"]
tracked_components: ["rust", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Микросервисы на `Axum`, `Tower` Middleware, `Serde` и gRPC (`Tonic`)

**[Axum](https://github.com)** (разрабатывается командой Tokio поверх HTTP-движка **`hyper`**) — индустриальный стандарт для создания REST/HTTP микросервисов на Rust. В отличие от старых фреймворков с собственной системой плагинов, Axum не имеет собственной прослойки middleware и полностью опирается на универсальную экосистему **`tower::Service`**.

---

## Extractors (Экстракторы) и Разделяемое состояние (`State`)

В Axum обработчик запроса — это обычная `async fn`, параметры которой декларативно извлекаются из HTTP-запроса с помощью **Extractors** (реализующих `FromRequestParts` или `FromRequest`):

* **`Path<T>`:** Параметры пути (`/orders/{id}`).
* **`Query<T>`:** Query-параметры (`?page=2&limit=20`).
* **`Json<T>`:** Десериализация тела запроса через `serde_json` (потребляет тело запроса, поэтому в списке аргументов хендлера должен стоять **последним**!).
* **`State<Arc<AppState>>`:** Потокобезопасный доступ к пулам БД, Redis и конфигам (клонируется только указатель `Arc` — `8 байт`, без выделения памяти).

```rust no-verify
use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

struct AppState {
    // Здесь живут PgPool, Redis-клиент, конфиги и метрики
    service_name: String,
}

#[derive(Deserialize)]
struct CreateOrderReq {
    product_id: u64,
    quantity: u32,
}

#[derive(Serialize)]
struct OrderResp {
    id: u64,
    status: String,
}

// Централизованная обработка ошибок через трейт IntoResponse
enum ApiError {
    NotFound,
    Validation(String),
    Internal(anyhow::Error),
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            ApiError::NotFound => (StatusCode::NOT_FOUND, "order not found".to_string()),
            ApiError::Validation(m) => (StatusCode::UNPROCESSABLE_ENTITY, m),
            ApiError::Internal(_) => (StatusCode::INTERNAL_SERVER_ERROR, "internal error".to_string()),
        };
        (status, Json(serde_json::json!({ "error": msg }))).into_response()
    }
}

// Позволяет использовать оператор `?` для любых anyhow::Error прямо в хендлере!
impl<E: Into<anyhow::Error>> From<E> for ApiError {
    fn from(err: E) -> Self {
        Self::Internal(err.into())
    }
}

async fn get_order(
    State(state): State<Arc<AppState>>,
    Path(id): Path<u64>,
) -> Result<Json<OrderResp>, ApiError> {
    if id == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(OrderResp {
        id,
        status: state.service_name.clone(),
    }))
}

async fn create_order(
    Json(payload): Json<CreateOrderReq>,
) -> Result<(StatusCode, Json<OrderResp>), ApiError> {
    if payload.quantity == 0 {
        return Err(ApiError::Validation("quantity must be > 0".into()));
    }
    Ok((
        StatusCode::CREATED,
        Json(OrderResp {
            id: 101,
            status: "created".to_string(),
        }),
    ))
}

#[tokio::main]
async fn main() {
    let state = Arc::new(AppState {
        service_name: "orders-service".to_string(),
    });

    let app = Router::new()
        .route("/api/v1/orders/{id}", get(get_order))
        .route("/api/v1/orders", post(create_order))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
```

---

## Экосистема `Tower` Middleware

Поскольку Axum совместим со стандартом `tower::Layer`, один и тот же middleware работает одновременно и в HTTP-сервере (`Axum`), и в gRPC-сервере (`Tonic`):
* **`tower_http::trace::TraceLayer`:** Автоматическое создание спанов `tracing` / OpenTelemetry для каждого HTTP-запроса.
* **`tower_http::timeout::TimeoutLayer`:** Жёсткий дедлайн на обработку запроса (возвращает `408 Request Timeout`).
* **`tower_http::limit::RequestBodyLimitLayer`:** Защита от OOM при отправке гигантского JSON-тела.
* **`tower::limit::ConcurrencyLimitLayer`:** Встроенный Bulkhead / семафор ограничения одновременных запросов на уровне роута или всего сервиса.

---

## Сериализация `Serde` (Zero-Copy) и gRPC через `Tonic`

* **`Serde` (`#[derive(Serialize, Deserialize)]`):** В отличие от `encoding/json` в Go (который использует медленную рантайм-рефлексию), `Serde` через процедурные макросы генерирует специализированный парсер на этапе компиляции и поддерживает **Zero-Copy десериализацию** (`#[serde(borrow)] data: &'a str` — заимствует строки прямо из входного буфера запроса без аллокации `String`).
* **`Tonic` (gRPC):** Стандартный высокопроизводительный gRPC-фреймворк поверх Tokio и HTTP/2 (`prost` компилирует `.proto` файлы в типобезопасные структуры Rust на этапе `cargo build`).
