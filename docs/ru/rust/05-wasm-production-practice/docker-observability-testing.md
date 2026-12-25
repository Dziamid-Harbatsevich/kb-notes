---
title: "Docker (cargo-chef), Observability (tracing) и Тестирование"
description: "Упаковка Rust-сервисов в продакшн требует правильного кэширования зависимостей при сборке в Docker (иначе пересборка всех крейтов займёт 5–10 минут на каждый ко"
tags: ["rust", "wasm-production-practice"]
tracked_components: ["docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Docker (`cargo-chef`), Observability (`tracing`) и Тестирование

Упаковка Rust-сервисов в продакшн требует правильного кэширования зависимостей при сборке в Docker (иначе пересборка всех крейтов займёт 5–10 минут на каждый коммит) и настройки структурированной телеметрии.

---

## Эталонный Multi-Stage `Dockerfile` с `cargo-chef` (< 15 МБ)

Инструмент **`cargo-chef`** выносит компиляцию всех внешних крейтов из `Cargo.toml` в отдельный кэшируемый слой Docker (аналог `go mod download` или `composer install` до копирования `src/`):

```dockerfile
# ==============================================================================
# STAGE 1: Вычисление рецепта зависимостей (cargo-chef)
# ==============================================================================
FROM lukemathwalker/cargo-chef:latest-rust-1.100-alpine AS chef
WORKDIR /app

FROM chef AS planner
COPY . .
RUN cargo chef prepare --recipe-path recipe.json

# ==============================================================================
# STAGE 2: Кэшированная сборка зависимостей + компиляция релизного бинарника
# ==============================================================================
FROM chef AS builder
RUN apk add --no-cache musl-dev pkgconfig openssl-dev

COPY --from=planner /app/recipe.json recipe.json
# Этот слой пересобирается ТОЛЬКО при изменении Cargo.toml / Cargo.lock!
RUN cargo chef cook --release --target x86_64-unknown-linux-musl --recipe-path recipe.json

COPY . .
RUN cargo build --release --target x86_64-unknown-linux-musl --bin api-server

# ==============================================================================
# STAGE 3: Минимальный runtime-образ (~10–15 МБ без shell и пакетного менеджера)
# ==============================================================================
FROM gcr.io/distroless/static-debian12:nonroot

COPY --from=builder /app/target/x86_64-unknown-linux-musl/release/api-server /api-server

USER nonroot:nonroot
EXPOSE 3000
ENTRYPOINT ["/api-server"]
```

* В `Cargo.toml` для продакшн-профиля включают оптимизацию размера и скорости:
  ```toml
  [profile.release]
  lto = "thin"        # Link-Time Optimization между крейтами
  codegen-units = 1   # Максимальная оптимизация инлайнинга
  strip = true        # Удаление отладочных символов из бинарника
  ```

---

## Observability (`tracing` + OpenTelemetry) и Graceful Shutdown

1. **Крейт `tracing` (Стандарт логирования и Tracing в Rust):**
   * В отличие от обычных текстовых логов, `tracing` построен вокруг **асинхронных спанов (Spans)** и структурированных событий. Через `tracing-opentelemetry` один и тот же макрос `#[tracing::instrument(skip(pool))]` автоматически пишет JSON-логи и экспортирует распределённые трейсы в **Jaeger / Tempo**.
2. **Graceful Shutdown в Tokio / Axum:**
   * Перехват `SIGTERM` (Kubernetes) и `SIGINT` (`Ctrl+C`) через `tokio::signal` с передачей сигнала завершения в `axum::serve(...).with_graceful_shutdown(shutdown_signal())` и закрытием пула БД `pool.close().await`.
3. **Диагностика Tokio и выбор аллокатора памяти в продакшене:**
   * **`tokio-console`:** Интерактивный профайлер в реальном времени для поиска заблокированных воркеров Tokio, зависших задач и долгих вызовов `.poll()`.
   * **Глобальный аллокатор (`jemalloc` / `mimalloc`):** На Linux в многопоточных микросервисах стандартный `glibc malloc` подвержен фрагментации памяти; замена глобального аллокатора (`#[global_allocator] static GLOBAL: tikv_jemallocator::Jemalloc = tikv_jemallocator::Jemalloc;`) снижает потребление RAM на 20–40%.

---

## Тестирование в Rust (`cargo test` и `sqlx::test`)

* **Unit-тесты живут рядом с кодом:** В конце любого `.rs` файла создаётся модуль `#[cfg(test)] mod tests { ... }`, который **полностью вырезается** при обычной компиляции, но имеет доступ к приватным функциям модуля.
* **Интеграционные тесты БД (`#[sqlx::test]`):** Макрос `#[sqlx::test(migrations = "./migrations")] async fn test_transfer(pool: PgPool)` автоматически создаёт изолированную временную базу данных для каждого теста, накатывает миграции и удаляет БД после завершения теста.
