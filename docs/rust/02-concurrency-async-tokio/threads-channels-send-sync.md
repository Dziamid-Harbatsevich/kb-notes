---
title: "OS Threads, Channels, Send/Sync Marker Traits, and Rayon"
description: "Thread-safety guarantees enforced at compile time in Rust via Send and Sync marker traits, std::thread::scope, message passing channels (mpsc, oneshot, broadcast), and data parallelism with Rayon."
tags: ["rust", "concurrency-async-tokio"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# OS Threads, Channels, `Send`/`Sync` Marker Traits, and `Rayon`

Rust's flagship slogan is **Fearless Concurrency**—data races are eliminated at compile time through two auto-implemented marker traits: **`Send`** and **`Sync`**.

---

## `Send` and `Sync` Marker Traits

1. **`Send`:** A type `T` is `Send` if ownership of `T` can be safely transferred across thread boundaries (`thread::spawn(move || ...)`).
   * *Examples:* `String`, `Vec<i32>`, `Arc<T>` (when `T: Send + Sync`), `Mutex<T>`.
   * *Not `Send`:* `Rc<T>` (non-atomic reference counter—incrementing across threads causes a data race), raw pointers `*const T`.
2. **`Sync`:** A type `T` is `Sync` if it is safe for multiple threads to hold shared immutable references `&T` simultaneously (`T` is `Sync` $\iff$ `&T` is `Send`).
   * *Not `Sync`:* `RefCell<T>`, `Cell<T>` (unsynchronized interior mutability).

> **Interview Question:** *What happens if you try to pass `Rc<String>` into `tokio::spawn(async move { ... })`?*
> **Answer:** Compilation fails with `` `Rc<String>` cannot be sent between threads safely `` because Tokio's multi-threaded work-stealing runtime can migrate tasks across OS worker threads at any `.await` point, requiring spawned futures to satisfy `Send + 'static`.

---

## OS Threads (`std::thread`) & Scoped Threads (`thread::scope`)

* **`std::thread::spawn(move || { ... })`:** Spawns a native OS thread; requires `'static` lifetimes because the child thread may outlive the spawning stack frame.
* **`std::thread::scope`:** Guarantees that all spawned threads are joined before `scope()` returns, allowing child threads to borrow local stack variables (`&data`) directly **without `Arc` or `'static`**.

---

## Channels: Message Passing in Rust & Tokio

* **`std::sync::mpsc` / `tokio::sync::mpsc`:** Multi-Producer, Single-Consumer bounded channels for streaming task pipelines (backpressure via bounded capacity `mpsc::channel(100)`).
* **`tokio::sync::oneshot`:** Single-use channel for returning a result from a worker task back to a caller (Actor request-reply pattern).
* **`tokio::sync::broadcast` / `watch`:** Multi-consumer channels for pub/sub notifications (`broadcast`) or propagating live configuration updates (`watch`).

```rust
use tokio::sync::{mpsc, oneshot};

struct Command {
    payload: String,
    reply_to: oneshot::Sender<usize>,
}

#[tokio::main]
async fn main() {
    let (tx, mut rx) = mpsc::channel::<Command>(32);

    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            let len = cmd.payload.len();
            let _ = cmd.reply_to.send(len);
        }
    });

    let (reply_tx, reply_rx) = oneshot::channel();
    tx.send(Command { payload: String::from("invoice"), reply_to: reply_tx }).await.unwrap();

    let result = reply_rx.await.unwrap();
    println!("Processed length: {result}");
}
```

---

## Data Parallelism with `Rayon`

For CPU-bound batch computations (parallel image processing, large collection transformations, cryptographic hashing), the **[`rayon`](https://docs.rs)** crate turns sequential iterators into work-stealing parallel pipelines by changing `.iter()` to `.par_iter()`:

```rust
use rayon::prelude::*;

fn sum_of_squares(input: &[i64]) -> i64 {
    input.par_iter().map(|&x| x * x).sum()
}
```
