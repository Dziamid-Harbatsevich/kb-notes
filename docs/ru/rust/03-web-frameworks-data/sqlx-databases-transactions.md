---
title: "Работа с БД через SQLx, Пулы, Транзакции, Redis и Kafka"
description: "В экосистеме Rust (как и в Go с sqlc) предпочитают избегать тяжёлых Active Record ORM с рантайм-магией. Индустриальный стандарт для PostgreSQL и MySQL — асинхро"
tags: ["rust", "web-frameworks-data"]
tracked_components: ["postgres", "mysql"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Работа с БД через `SQLx`, Пулы, Транзакции, Redis и Kafka

В экосистеме Rust (как и в Go с `sqlc`) предпочитают избегать тяжёлых Active Record ORM с рантайм-магией. Индустриальный стандарт для PostgreSQL и MySQL — асинхронный драйвер **[`SQLx`](https://github.com)**, проверяющий синтаксис SQL и типы колонок **на этапе компиляции**.

---

## Киллер-фича `SQLx`: Compile-Time проверка SQL (`sqlx::query!`)

Макрос `sqlx::query_as!` подключается к БД (или читает offline-кэш `.sqlx/` в CI без живой БД) **во время `cargo build`**:
1. Проверяет синтаксис SQL-запроса и существование таблиц/колонок.
2. Проверяет типы переданных параметров (`$1`, `$2`).
3. Проверяет nullability колонок БД: если колонка в PostgreSQL объявлена как `NULL`, а в Go/Rust-структуре поле имеет тип `String` вместо `Option<String>`, **код просто не скомпилируется**!

```rust no-verify
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

#[derive(Debug, sqlx::FromRow)]
struct Account {
    id: Uuid,
    balance_minor: i64,
    note: Option<String>, // Nullable колонка в БД обязана быть Option<T>
}

async fn transfer_funds(
    pool: &PgPool,
    from_id: Uuid,
    to_id: Uuid,
    amount: i64,
) -> Result<(), sqlx::Error> {
    // Начинаем ACID-транзакцию. Если `tx` выйдет из scope без вызова `tx.commit().await`,
    // деструктор Drop автоматически поставит ROLLBACK в очередь!
    let mut tx: Transaction<'_, Postgres> = pool.begin().await?;

    let sender = sqlx::query_as!(
        Account,
        r#"
        SELECT id, balance_minor, note
        FROM accounts
        WHERE id = $1
        FOR UPDATE
        "#,
        from_id
    )
    .fetch_one(&mut *tx)
    .await?;

    if sender.balance_minor < amount {
        return Err(sqlx::Error::RowNotFound);
    }

    sqlx::query!(
        "UPDATE accounts SET balance_minor = balance_minor - $1 WHERE id = $2",
        amount,
        from_id
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        "UPDATE accounts SET balance_minor = balance_minor + $1 WHERE id = $2",
        amount,
        to_id
    )
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(())
}
```

---

## Настройка пула соединений (`PgPoolOptions`) и Миграции

* **Настройка пула:**
  ```rust
  let pool = PgPoolOptions::new()
      .max_connections(25)
      .min_connections(5)
      .acquire_timeout(std::time::Duration::from_secs(3))
      .idle_timeout(std::time::Duration::from_secs(600))
      .connect(&database_url)
      .await?;
  ```
* **Встроенные миграции (`sqlx::migrate!`):** Макрос `sqlx::migrate!("./migrations").run(&pool).await?` вшивает SQL-файлы миграций прямо внутрь финального скомпилированного бинарника — при старте контейнера в Kubernetes приложение может само накатывать миграции (с автоматической блокировкой `pg_advisory_lock` против гонок между репликами подов).

---

## Работа с Redis и Apache Kafka в Rust

* **Redis (`fred` или `redis-rs` с `ConnectionManager`):**
  * Поддерживают мультиплексирование команд поверх одного асинхронного TCP-соединения (`ConnectionManager`), выполнение атомарных Lua-скриптов (`Script::new(...)`) и автоматическое переподключение при обрыве сети.
* **Apache Kafka (`rdkafka`):**
  * Обёртка над нативной высокопроизводительной C-библиотекой `librdkafka` с асинхронным API для Tokio (`FutureProducer` и `StreamConsumer`), обеспечивающая пропускную способность в сотни тысяч сообщений в секунду с минимальным потреблением RAM.
