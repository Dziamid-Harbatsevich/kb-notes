---
title: "Async/Await, Stackless Futures, and the Tokio Runtime"
description: "How Rust's zero-cost Stackless Futures (compiler-generated state machines, Pin, Waker) compare to Go's stackful goroutines, plus Tokio work-stealing, spawn_blocking, tokio::select!, Semaphore, and JoinSet."
tags: ["rust", "concurrency-async-tokio"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Async/Await, Stackless Futures, and the `Tokio` Runtime

Unlike Go—where concurrency is built into the runtime via **stackful goroutines** (each starting with a dedicated 2 KB stack)—Rust builds async execution on **zero-cost Stackless Futures** (compiler-generated state machines) paired with an external async runtime such as **[`Tokio`](https://tokio.rs)**.

---

## How `Future` Works Under the Hood (Compared to Go Goroutines)

```rust no-verify
pub trait Future {
    type Output;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;
}
```

1. **Compiled into a State Machine:**
   * When you write `async fn fetch_user() { let a = db().await; let b = cache().await; }`, the Rust compiler transforms the function into a compact `enum` state machine storing **only the local variables that live across `.await` points**. No per-task call stack is allocated—a task's memory footprint is just tens of bytes!
2. **Laziness (`Futures do nothing unless polled`):**
   * Unlike JavaScript (`new Promise` starts executing immediately) or Go (`go fn()` schedules a goroutine immediately), calling an `async fn` in Rust **does nothing** until you `.await` it or spawn it onto an executor via `tokio::spawn(...)`.
3. **Cooperative Multitasking & `Pin`:**
   * The Tokio runtime calls `poll()` on a task; if a network socket is not ready yet (`epoll` / `kqueue` / `io_uring`), the task returns `Poll::Pending` and registers a `Waker`. When network bytes arrive, the I/O driver notifies the `Waker` so a Tokio worker calls `poll()` again.
   * **`Pin<&mut Self>`** prevents moving the state machine in memory after its first `poll()`, keeping self-referential pointers across `.await` states valid.

---

## Tokio Architecture: Work-Stealing & the `spawn_blocking` Rule

`#[tokio::main]` spawns a pool of OS worker threads (one per CPU core) with per-thread task queues and a **Work-Stealing** scheduler (when a worker thread runs out of tasks, it steals half of a busy neighbor's queue).

### Primary Tokio Trap: Blocking a Worker Thread
* Because async multitasking in Rust is **cooperative** (there is no asynchronous signal preemption via `SIGURG` as in Go), running long synchronous code without `.await` (archive compression, large JSON parsing, blocking database drivers) **freezes an entire Tokio scheduler thread**, stalling hundreds of unrelated network requests.
* **Fix:** Offload CPU-heavy computations or blocking I/O onto a dedicated blocking thread pool via **`tokio::task::spawn_blocking(move || heavy_cpu_work())`**.

---

## Concurrent Waiting (`tokio::join!`, `tokio::select!`) & Task Cancellation

1. **`tokio::join!(fut1, fut2)` / `tokio::try_join!`:**
   * Runs multiple async operations concurrently within a **single task** (without `tokio::spawn` and without requiring `Send`). `try_join!` cancels remaining branches immediately if any branch returns `Err`.
2. **`tokio::select!` (Equivalent to Go's `select` for Cancellation & Timeouts):**
   * Awaits the **first** branch to complete and **automatically cancels (calls `drop`)** all remaining in-flight branches!

```rust no-verify
use std::time::Duration;
use tokio::time::{sleep, timeout};

async fn fetch_with_deadline() -> Result<String, &'static str> {
    // Built-in timeout: if the operation exceeds 500 ms, its Future is dropped (canceled)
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

* **Task Cancellation:** Rust does not need a `ctx context.Context` parameter threaded through every function—cancellation happens naturally by **dropping (`drop`) the `Future`** at its next `.await` point (for cooperative shutdown of background workers, use `tokio_util::sync::CancellationToken`).

---

## Bounded Concurrency (`Semaphore` & `JoinSet` in Tokio)

* **`tokio::sync::Semaphore`:** Enforces bounded concurrency across outbound network fan-out (e.g., at most 50 concurrent outbound HTTP calls: `let _permit = semaphore.acquire().await?;`).
* **`tokio::task::JoinSet`:** Manages a dynamic group of spawned tasks (`set.spawn(...)`) with **Structured Concurrency**—dropping the `JoinSet` automatically aborts all remaining in-flight tasks.
