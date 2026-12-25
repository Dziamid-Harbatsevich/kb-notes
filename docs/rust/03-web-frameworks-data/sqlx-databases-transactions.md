---
title: "Databases with SQLx (Compile-Time SQL Verification!), Pools, Redis, and Kafka"
description: "Async database access in Rust without heavy ORMs using SQLx: compile-time SQL query verification via query! macros, PgPool sizing, ACID transactions, SeaORM/Diesel comparison, Redis, and rdkafka."
tags: ["rust", "web-frameworks-data"]
tracked_components: ["postgres", "mysql"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Databases with `SQLx` (Compile-Time SQL Verification!), Pools, Redis, and Kafka

In the Rust ecosystem, developers typically avoid heavy Active Record ORMs in favor of explicit SQL paired with **[`SQLx`](https://github.com)**—an async SQL toolkit that **verifies query syntax, column names, and types at compile time**.

---

## Compile-Time SQL Verification (`sqlx::query!` and `query_as!`)

When building a project (`cargo build` or `cargo check`), the `sqlx::query_as!` procedural macro connects to your database (or reads a cached `.sqlx/` offline metadata snapshot in CI via `cargo sqlx prepare`), asks PostgreSQL/MySQL to `PREPARE` the query, and verifies:
1. SQL syntax validity.
2. Existence of referenced tables and columns.
3. Exact mapping of column types and nullability onto your Rust `struct` fields (`Option<T>` for nullable columns).

```rust
use sqlx::{PgPool, FromRow};
use uuid::Uuid;

#[derive(Debug, FromRow)]
struct OrderRow {
    id: Uuid,
    status: String,
    total_minor: i64,
}

async fn find_paid_order(pool: &PgPool, order_id: Uuid) -> Result<Option<OrderRow>, sqlx::Error> {
    // Verified at compile time against PostgreSQL!
    // Renaming `total_minor` in a DB migration breaks `cargo build` immediately.
    sqlx::query_as!(
        OrderRow,
        r#"
        SELECT id, status, total_minor
        FROM orders
        WHERE id = \$1 AND status = 'paid'
        "#,
        order_id
    )
    .fetch_optional(pool)
    .await
}
```

---

## Connection Pools (`PgPool`) & ACID Transactions

* **Connection Pool Sizing (`PgPoolOptions`):** Unlike PHP-FPM (where each worker opens separate database connections), a single Axum binary shares one `PgPool` (`Arc` internally) across tens of thousands of concurrent Tokio tasks—keeping database connection counts compact (`max_connections = 20–50`) without external pooler bottlenecks.
* **RAII Transactions (`pool.begin().await?`):**
  * Calling `let mut tx = pool.begin().await?;` opens a transaction.
  * If `tx` goes out of scope (via early `?` error return or panic) before `tx.commit().await?` is called, its `Drop` implementation **automatically rolls back** the transaction!

```rust
async fn transfer_funds(pool: &PgPool, from_id: i64, to_id: i64, amount: i64) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    sqlx::query!("UPDATE accounts SET balance = balance - \$1 WHERE id = \$2", amount, from_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query!("UPDATE accounts SET balance = balance + \$1 WHERE id = \$2", amount, to_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(())
}
```

---

## Comparing `SQLx`, `SeaORM`, and `Diesel`

| Crate | Execution Model & Style | When to Choose |
| :--- | :--- | :--- |
| **`SQLx`** | Pure async SQL with compile-time macro verification (`query!`), built-in migrations (`sqlx::migrate!`). | **Primary recommendation for microservices:** full SQL control, zero ORM hydration overhead, compile-time safety. |
| **`SeaORM`** | Async Active Record / Entity ORM built on top of `SQLx` with dynamic query builders. | Teams coming from Laravel Eloquent or TypeORM needing dynamic filtering and relational model abstractions. |
| **`Diesel`** | Strongly typed synchronous Query Builder + ORM (compile-time DSL). | Synchronous CLI tools or CPU-bound apps (async requires `diesel-async`). |

---

## Redis (`deadpool-redis` / `fred`) & Apache Kafka (`rdkafka`)

* **Redis:** Use `redis` paired with **`deadpool-redis`** (or the pipelined **`fred`** crate) to run atomic Lua scripts (`redis::Script::new(...)`) for distributed locks, rate limiters, and flash-sale inventory reservations.
* **Apache Kafka:** Use **`rdkafka`** (safe async Rust bindings over high-performance `librdkafka`) for `StreamConsumer` groups with manual offset commits (`commit_message`) after durable PostgreSQL transactions.
