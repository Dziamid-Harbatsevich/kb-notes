---
title: "Async/Await, Stackless Futures и Рантайм Tokio"
description: "В отличие от Go, где асинхронность встроена в рантайм через stackful горутины (каждая получает собственный стек от 2 КБ), в Rust асинхронность построена на zero"
tags: ["rust", "concurrency-async-tokio"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Async/Await, Stackless Futures и Рантайм `Tokio`

В отличие от Go, где асинхронность встроена в рантайм через **stackful горутины** (каждая получает собственный стек от 2 КБ), в Rust асинхронность построена на **zero-cost Stackless Futures** (конечных автоматах, генерируемых компилятором) и подключаемом рантайме **[`Tokio`](https://tokio.rs)**.

---

## Как устроены `Future` под капотом (Сравнение с горутинами Go)

```rust no-verify
pub trait Future {
    type Output;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;
}
```

1. **Компиляция в конечный автомат (State Machine):**
   * Когда вы пишете `async fn fetch_user() { let a = db().await; let b = cache().await; }`, компилятор Rust превращает эту функцию в компактный `enum` (конечный автомат), хранящий **только локальные переменные, переживающие `.await`**. Никаких отдельных стеков на задачу не выделяется — размер задачи составляет десятки байт!
2. **Ленивость (`Futures do nothing unless polled`):**
   * В отличие от JavaScript (`new Promise` стартует сразу) или Go (`go fn()` сразу ставит горутину в очередь), вызов `async fn` в Rust **ничего не делает**, пока вы не сделаете `.await` или не передадите задачу в `tokio::spawn(...)`.
3. **Кооперативная многозадачность и `Pin`:**
   * Рантайм Tokio вызывает `poll()` у задачи; если сетевой сокет ещё не готов (`epoll` / `kqueue` / `io_uring`), задача возвращает `Poll::Pending` и регистрирует `Waker`. Когда приходят данные по сети, драйвер I/O будит `Waker`, и воркер Tokio снова вызывает `poll()`.
   * **`Pin<&mut Self>`** запрещает перемещать конечный автомат в памяти после первого `poll()`, защищая внутренние самоссылочные указатели между состояниями `.await`.

---

## Архитектура Tokio: Work-Stealing и правило `spawn_blocking`

Рантайм `#[tokio::main]` запускает пул рабочих потоков ОС (по числу ядер CPU) с локальными очередями задач и алгоритмом **Work Stealing** (если поток освободился, он крадёт половину очереди задач у занятого соседа).

### Главная ловушка Tokio: блокировка рабочего потока
* Поскольку многозадачность в Rust **кооперативная** (нет асинхронного вытеснения через `SIGURG`, как в Go), долгий синхронный код без `.await` (сжатие архива, парсинг огромного JSON, синхронный вызов БД) **заморозит целый поток планировщика Tokio**, задерживая сотни соседних сетевых запросов.
* **Решение:** Любые тяжёлые CPU-операции или блокирующий I/O выносите в выделенный пул потоков через **`tokio::task::spawn_blocking(move || heavy_cpu_work())`**.

---

## Конкурентное ожидание (`tokio::join!`, `tokio::select!`) и Отмена задач

1. **`tokio::join!(fut1, fut2)` / `tokio::try_join!`:**
   * Конкурентно выполняет несколько асинхронных операций в рамках **одной задачи** (даже без `tokio::spawn` и без требования `Send`!). `try_join!` мгновенно отменяет остальные ветки, если одна из них вернула `Err`.
2. **`tokio::select!` (аналог `select` в Go для отмены и таймаутов):**
   * Ждёт завершения **первой** из нескольких веток и **автоматически отменяет (вызывает `drop`)** все остальные незавершённые ветки!

```rust no-verify
use std::time::Duration;
use tokio::time::{sleep, timeout};

async fn fetch_with_deadline() -> Result<String, &'static str> {
    // Встроенный таймаут: если операция не уложится в 500 мс, future будет уничтожена (dropped)
    match timeout(Duration::from_millis(500), slow_network_call()).await {
        Ok(data) => Ok(data),
        Err(_) => Err("request timed out"),
    }
}

async fn slow_network_call() -> String {
    sleep(Duration::from_secs(2)).await;
    String::from("done")
}
```

* **Отмена задач (Cancellation):** В Rust нет необходимости пробрасывать `ctx context.Context` в каждую функцию для отмены — отмена происходит естественным образом через **уничтожение (`drop`) объекта `Future`** в следующей точке `.await` (а для кооперативной отмены фоновых воркеров при Graceful Shutdown используют `tokio_util::sync::CancellationToken`).

---

## Ограничение конкурентности (`Semaphore` и `JoinSet` в Tokio)

* **`tokio::sync::Semaphore`:** Используется как ограничитель (Bounded Concurrency) при массовых сетевых запросах (например, не более 50 одновременных исходящих HTTP-запросов: `let _permit = semaphore.acquire().await?;`).
* **`tokio::task::JoinSet`:** Управляет динамическим набором порождённых задач (`set.spawn(...)`) и гарантирует **Structured Concurrency** — при уничтожении (`drop`) `JoinSet` все незавершённые задачи автоматически отменяются.
