---
title: "Algebraic Types (Enum), Option/Result, Traits, and Generics"
description: "Domain modeling in Rust without classes or inheritance: structs, algebraic enums (tagged unions) with exhaustive match, Option/Result and the ? operator, Traits vs Interfaces, closures, and Rust 2024 Edition features."
tags: ["rust", "memory-ownership-types"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Algebraic Types (`Enum`), `Option`/`Result`, Traits, and Generics

Rust has no classes and no inheritance. Domain modeling is built on **structs (`struct`)**, **algebraic enumerations (`enum`)**, and **traits (`trait`)** backed by exhaustive **Pattern Matching**.

---

## Algebraic Data Types (`Enum`) & Pattern Matching

Unlike PHP 8.1+ enums or Go `iota` constants, every variant of a Rust `enum` can carry **its own typed payload** (Tagged Union):

```rust
enum PaymentEvent {
    Created { order_id: u64, amount_minor: i64 },
    Confirmed(String), // transaction_id
    Failed { reason: String, retryable: bool },
}

fn process_event(event: PaymentEvent) {
    // `match` must cover EVERY enum variant — adding a new variant without handling it
    // triggers a compile-time error across all call sites!
    match event {
        PaymentEvent::Created { order_id, amount_minor } => {
            println!("Order #{order_id}: {amount_minor}");
        }
        PaymentEvent::Confirmed(tx_id) => println!("Confirmed: {tx_id}"),
        PaymentEvent::Failed { reason, retryable: true } => println!("Retry: {reason}"),
        PaymentEvent::Failed { reason, retryable: false } => println!("Fatal: {reason}"),
    }
}
```

---

## Absence & Error Handling: `Option<T>` and `Result<T, E>`

Rust has **no `null` / `nil`** and **no exceptions (`try/catch`)**:
1. **`Option<T>` (`Some(T)` | `None`):** Forces explicit handling of missing values before use.
2. **`Result<T, E>` (`Ok(T)` | `Err(E)`):** Models operations that may fail with a typed error.
3. **The `?` Operator (Try Operator):** A concise replacement for Go's verbose `if err != nil { return err }`—when an expression evaluates to `Err(e)`, `?` automatically converts the error via the `From` trait and returns early from the enclosing function:

```rust
use std::fs;
use std::num::ParseIntError;

#[derive(Debug)]
enum ConfigError {
    Io(std::io::Error),
    Parse(ParseIntError),
}

impl From<std::io::Error> for ConfigError {
    fn from(err: std::io::Error) -> Self { Self::Io(err) }
}

impl From<ParseIntError> for ConfigError {
    fn from(err: ParseIntError) -> Self { Self::Parse(err) }
}

fn read_port(path: &str) -> Result<u16, ConfigError> {
    let content = fs::read_to_string(path)?; // Automatically converts io::Error -> ConfigError
    let port: u16 = content.trim().parse()?;   // Automatically converts ParseIntError -> ConfigError
    Ok(port)
}
```

* **Production Ecosystem:** Application binaries typically use **`anyhow`** (`anyhow::Result<T>` with `.context("...")`), whereas libraries and domain layers use **`thiserror`** (`#[derive(Error)]` macro eliminating manual `impl From` boilerplate).

---

## Traits vs Interfaces & Generic Monomorphization

* **Traits (`trait`):** Define shared behavior (similar to interfaces, but supporting default method implementations, associated types, and the *Orphan Rule*—you cannot implement an external trait for an external type).
* **Static Dispatch (`impl Trait` / `<T: Trait>`):**
  * The compiler performs **monomorphization** (generating a specialized machine-code function per concrete type `T`), enabling **inlining** with zero runtime overhead (at the cost of larger binary size and longer compile times).
* **Dynamic Dispatch (`&dyn Trait` / `Box<dyn Trait>`):**
  * Uses a virtual method table (**vtable**—analogous to Go interfaces) to store heterogeneous collections (such as `Vec<Box<dyn PaymentGateway>>`) with minimal pointer indirection.

---

## Closures (`Fn`, `FnMut`, `FnOnce`) & Lazy Iterators

The compiler automatically implements one or more closure traits depending on how the closure captures variables from its enclosing scope:
1. **`FnOnce`:** Consumes captured variables by value (moving ownership inside)—can be invoked **at most once**.
2. **`FnMut`:** Captures variables by mutable reference (`&mut T`)—can mutate captured state across calls.
3. **`Fn`:** Captures variables strictly by shared immutable reference (`&T`)—safe to invoke concurrently across threads.

* **Zero-Cost Iterators:** Chains like `.iter().filter(...).map(...).take(10).collect::<Vec<_>>()` are **lazy** (performing zero work until a terminal consumer such as `.collect()` or `.sum()` runs) and allocate no intermediate vectors, compiling down to a single tight machine loop with bounds-check elimination.

---

## Modern Rust (2024 Edition / 1.100.1): `let chains`, `AsyncFn`, and `LazyLock`

* **`let` Chains (`let chains`):** Combine multiple `if let` bindings and boolean predicates with `&&` without nested indentation ladders:
  ```rust
  if let Some(user) = find_user(id) && let Some(email) = &user.email && user.is_active {
      send_notification(email);
  }
  ```
* **Native `async` Closures (`AsyncFn`, `AsyncFnMut`, `AsyncFnOnce`):** Pass asynchronous callbacks (`async |req| { ... }`) capable of borrowing references across `.await` points without manual `Box::pin` boilerplate.
* **Precise Lifetime Capture (`+ use<...>`):** On `impl Trait` return types, `+ use<'a, T>` explicitly specifies which generic parameters and lifetimes are captured by the opaque return type.
* **`std::sync::LazyLock<T>`:** Standard-library thread-safe lazy initialization for global state and configuration, replacing external crates like `once_cell` or `lazy_static`.
