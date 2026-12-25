---
title: "Rust для Backend & Systems Engineering: Карта подготовки"
description: "База знаний по языку Rust для инженеров с бэкграундом в PHP / Laravel и Go: управление памятью без Garbage Collector (Ownership & Borrowing), алгебраические тип"
tags: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Rust для Backend & Systems Engineering: Карта подготовки

База знаний по языку **Rust** для инженеров с бэкграундом в **PHP / Laravel** и **Go**: управление памятью без Garbage Collector (**Ownership & Borrowing**), алгебраические типы данных (`Result` / `Option`), асинхронный рантайм **Tokio**, фреймворки **Axum** и **Laravel Rust**, типобезопасный SQL (**SQLx**) и **WebAssembly**.

---

## Сдвиг ментальной модели: PHP vs Go vs Rust

| Аспект | PHP 8.6 (Laravel) | Go (1.24–1.27+ / Laravel Go) | Rust (Tokio / Axum / Laravel Rust) |
| :--- | :--- | :--- | :--- |
| **Управление памятью** | Reference Counting + Cycle GC. | Конкурентный GC (`GOMEMLIMIT`, паузы `< 0.5 мс`). | **Compile-time Ownership & RAII** (ноль GC, детерминированное освобождение при выходе из scope). |
| **Многопоточность** | Синхронные процессы (PHP-FPM / Octane) или Fibers. | Стекфул **горутины** (стек от 2 КБ) + планировщик GMP. | **Stackless Futures** (конечные автоматы в Tokio) + OS-потоки с проверкой `Send`/`Sync`. |
| **Обработка ошибок** | Исключения (`try / catch`). | Значения `(T, error)` + `if err != nil`. | Алгебраические `Result<T, E>` и `Option<T>` + оператор `?` (нет `null` и исключений). |
| **Полиморфизм** | Классы, наследование и `interface`. | Неявные интерфейсы (утиная типизация). | **Traits** (статическая диспетчеризация через Generics или динамическая `dyn Trait`). |
| **Ниша в продакшене** | Продуктовые монолиты, CMS, быстрый Time-to-Market. | Облачные микросервисы, API-шлюзы, BFF, Kafka-воркеры. | Критичные к задержкам `p99.9` сервисы, прокси, движки поиска/БД, тулчейн и WebAssembly. |

---

## Полная карта разделов стека Rust

### 1. Память, Владение и Система типов
* [Ownership (Move/Copy), Borrowing (`&T` vs `&mut T`) и Lifetimes (`'a`)](./01-memory-ownership-types/ownership-borrowing-lifetimes.md)
* [Умные указатели и Interior Mutability: `Box`, `Rc`, `Arc`, `RefCell`, `Mutex`, `Cow`](./01-memory-ownership-types/smart-pointers-interior-mutability.md)
* [Алгебраические типы (`Enum`), `Option` / `Result` (`?`), Traits и Generics](./01-memory-ownership-types/structs-enums-traits-generics.md)

### 2. Конкурентность и Асинхронный рантайм Tokio
* [Потоки ОС, каналы (`mpsc`/`oneshot`), маркерные трейты `Send`/`Sync` и `Rayon`](./02-concurrency-async-tokio/threads-channels-send-sync.md)
* [Async/Await, Stackless Futures, рантайм `Tokio`, `tokio::select!` и отмена задач](./02-concurrency-async-tokio/async-futures-tokio-runtime.md)

### 3. Веб-фреймворк `Axum` и Базы данных
* [Микросервисы на `Axum`, `Tower` Middleware, `Serde` (Zero-Copy) и gRPC (`Tonic`)](./03-web-frameworks-data/axum-tower-microservices.md)
* [Работа с БД через `SQLx` (проверка SQL на этапе компиляции!), пулы, Redis и Kafka](./03-web-frameworks-data/sqlx-databases-transactions.md)

### 4. Официальный фреймворк `Laravel Rust`
* [Архитектура `Laravel Rust`, Request Lifecycle, DI/State, Роутинг, Валидация и Модели](./04-laravel-rust/architecture-routing-models.md)
* [Inertia.js (React/Vue + SSR), Queues, Durable Workflows, Тесты и сравнение с `Laravel Go`](./04-laravel-rust/inertia-queues-workflows-practice.md)

### 5. WebAssembly, Production и Практика интервью
* [WebAssembly (`wasm-bindgen`), FFI-расширения для PHP/Node.js, `Cargo` и `Clippy`](./05-wasm-production-practice/webassembly-ffi-tooling.md)
* [Docker (`distroless`/`scratch`), Observability (`tracing`/OTel), Graceful Shutdown и Тесты](./05-wasm-production-practice/docker-observability-testing.md)
* [Задачи «Скомпилируется ли этот код?» (Borrow Checker, Lifetimes) и Блиц-шпаргалка](./05-wasm-production-practice/interview-puzzles-cheatsheet.md)
