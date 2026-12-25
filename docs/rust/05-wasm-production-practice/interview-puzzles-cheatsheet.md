---
title: "'Will This Code Compile?' Puzzles and Rust Blitz Cheatsheet"
description: "Classic 'Will this code compile? If not, why and how do you fix it?' Rust interview puzzles (Move, Non-Lexical Lifetimes, Dangling References, MutexGuard across .await, Arc mutation, into_iter) plus a 15-minute Rust pre-interview blitz cheatsheet."
tags: ["rust", "wasm-production-practice"]
tracked_components: ["rust", "postgres", "docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# "Will This Code Compile?" Puzzles and Rust Blitz Cheatsheet

In Rust interviews, core language mastery is primarily tested via short code snippets paired with the question: **"Will this code compile? If not, why—and how do you fix it?"**.

---

## "Will This Code Compile?" Puzzles (Borrow Checker, Lifetimes, `Send`/`Sync`)

### 1. `Move` Trap When Passing `String` into a Function
```rust no-verify
fn print_len(s: String) {
    println!("{}", s.len());
}

fn main() {
    let name = String::from("Rust");
    print_len(name);
    println!("{}", name);
}
```
* **Verdict:** **Compile error** (`borrow of moved value: name`).
* **Why:** `String` does not implement `Copy`. Calling `print_len(name)` transfers ownership into the function, where `name` is dropped (`drop()`) upon return.
* **Fix:** Change the parameter signature to `fn print_len(s: &str)` and call `print_len(&name)`.

### 2. Simultaneous Immutable & Mutable Borrowing (Non-Lexical Lifetimes)
```rust no-verify
fn main() {
    let mut v = vec!;
    let first = &v;
    v.push(4);
    println!("{}", first);
}
```
* **Verdict:** **Compile error** (`cannot borrow v as mutable because it is also borrowed as immutable`).
* **Why:** Calling `v.push(4)` may reallocate the heap buffer at a new memory address, turning `first` into a dangling pointer. *(If `println!("{}", first)` were removed after `push`, it would compile thanks to Non-Lexical Lifetimes—`first`'s borrow ends before `push`.)*

### 3. Returning a Reference to a Local Variable (Dangling Reference)
```rust no-verify
fn create_greeting() -> &str {
    let s = String::from("Hello");
    &s
}
```
* **Verdict:** **Compile error** (`missing lifetime specifier` / returns a reference to data owned by the current function).
* **Why:** `s` is dropped at the end of `create_greeting()`, so returning `&s` would create a dangling reference.
* **Fix:** Return an owned `String` (or a `'static` string literal `&'static str`).

### 4. Holding `std::sync::MutexGuard` Across an `.await` Point
```rust no-verify
use std::sync::{Arc, Mutex};

async fn update(counter: Arc<Mutex<i32>>) {
    let mut guard = counter.lock().unwrap();
    *guard += 1;
    tokio::time::sleep(std::time::Duration::from_millis(10)).await;
}
```
* **Verdict:** When passed to `tokio::spawn(...)` — **compile error** (`future cannot be sent between threads safely`, because `MutexGuard` does not implement `Send`!).
* **Why:** An OS mutex must be unlocked on the same OS thread that locked it, whereas Tokio's work-stealing runtime can resume the task on a different worker thread after `.await`.
* **Fix:** Scope the lock block `{ let mut guard = ...; *guard += 1; }` so it drops before `.await`, or use `tokio::sync::Mutex`.

### 5. Mutating a Struct Field Inside `Arc<T>` Without Interior Mutability
```rust no-verify
use std::sync::Arc;

struct Config { debug: bool }

fn main() {
    let cfg = Arc::new(Config { debug: false });
    cfg.debug = true;
}
```
* **Verdict:** **Compile error** (`cannot assign to data in an Arc`).
* **Why:** `Arc<T>` provides only shared immutable access (`&T`). To mutate shared state, wrap the field or struct in `Mutex`, `RwLock`, or `AtomicBool`.

### 6. Iterating `for item in vec` and Reusing the Vector
```rust no-verify
fn main() {
    let items = vec![String::from("a"), String::from("b")];
    for item in items {
        println!("{}", item);
    }
    println!("Count: {}", items.len());
}
```
* **Verdict:** **Compile error** (`borrow of moved value: items`).
* **Why:** `for item in items` implicitly calls `items.into_iter()`, consuming the vector by value.
* **Fix:** Iterate by reference: `for item in &items`.

---

## 15-Minute Rust Pre-Interview Blitz Cheatsheet

* **Ownership & Borrowing:** Every value has **one owner**; leaving scope runs `drop()` deterministically (**RAII**, zero GC). Within a scope, allow either unlimited `&T` references or **strictly one** `&mut T` (enforced at compile time). Accept slices `&str` and `&[T]` in function parameters.
* **Smart Pointers:** `Box<T>` (heap allocation, recursive types), `Rc<T>`/`RefCell<T>` (single-threaded), `Arc<T>` + `Mutex<T>`/`RwLock<T>` (multi-threaded; protected data lives *inside* the lock), `Cow<'a, T>` (zero-copy clone-on-write).
* **Types & Errors:** No `null` and no exceptions—use `Option<T>` and `Result<T, E>` with `?`. `match` enforces exhaustive coverage over all `enum` variants. Use `anyhow` in binaries and `thiserror` in libraries. Static dispatch (`impl Trait` / monomorphization) vs dynamic dispatch (`&dyn Trait` / vtable).
* **Concurrency & Tokio:** `T: Send` (safe to move across threads), `T: Sync` (`&T` safe to share across threads). `async fn` compiles into a **stackless state machine** (`Future`), lazy until `.await` or `tokio::spawn`. Offload heavy CPU work to `tokio::task::spawn_blocking` or `Rayon` (`par_iter`).
* **Web & Databases (`Axum`, `Laravel Rust`, `SQLx`):** In `Axum`, use Extractors (`State<Arc<AppState>>`, `Path`, `Json`), `Tower` middleware, and zero-copy `Serde` deserialization. **`SQLx`** verifies SQL syntax and column types at compile time (`cargo build`). **`Laravel Rust`** pairs Laravel DX (Inertia.js, Queues, deterministic Durable Workflows with `run.do`/`run.sleep`) with Rust's GC-free memory safety.
* **Production & Wasm:** Rust compiles cleanly to ultra-compact **WebAssembly** (`wasm-bindgen` for browsers/Edge) and native Node.js/PHP addons (`napi-rs`, `ext-php-rs`, `FFI`). Docker builds cache crate compilation with **`cargo-chef`** and ship in `distroless/static` (< 15 MB).
