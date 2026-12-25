---
title: "Ownership, Borrowing, and Lifetimes"
description: "Rust's Ownership model compared to PHP (Reference Counting + Cycle GC) and Go (Concurrent GC): Move vs Copy semantics, Borrowing rules (&T vs &mut T), slices, and Lifetimes ('a)."
tags: ["rust", "memory-ownership-types"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Ownership, Borrowing, and Lifetimes

**Ownership** is Rust's core foundation. Unlike PHP (Reference Counting + Cycle GC) and Go (concurrent Garbage Collector), Rust guarantees memory safety and data-race freedom **at compile time** with zero runtime overhead.

---

## Three Laws of Ownership

1. **Every value in Rust has a single owner variable.**
2. **There can only be one owner at a time.**
3. **When the owner goes out of scope, the value is automatically dropped** (the compiler inserts a destructor call `drop()`—deterministic **RAII**).

### Move vs Copy Semantics
* **Stack-allocated types (implementing the `Copy` trait):** Primitives (`i32`, `u64`, `f64`, `bool`, `char`), immutable references `&T`, and tuples of `Copy` types are copied bitwise on the stack upon assignment—the original variable remains valid.
* **Heap-backed types (`String`, `Vec<T>`, `HashMap`—do not implement `Copy`):** Assigning `let s2 = s1;` performs a **Move**—only the 24-byte stack header (`ptr`, `len`, `cap`) is copied, and `s1` is invalidated by the compiler (preventing *Double Free* on scope exit). Call `.clone()` explicitly for a deep heap copy.

```rust
fn main() {
    let s1 = String::from("order_42");
    let s2 = s1; // Ownership moved to s2
    // println!("{}", s1); // Compile error: borrow of moved value: `s1`

    let s3 = s2.clone(); // Explicit deep copy on the heap
    println!("{} and {}", s2, s3);
}
```

---

## Borrowing and Borrow Checker Rules

To avoid transferring ownership back and forth on every function call, Rust uses **references**:

1. **Immutable Reference (`&T` — Shared Reference):** Permits read-only access. You may hold **any number** of `&T` references simultaneously within a scope.
2. **Mutable Reference (`&mut T` — Exclusive Reference):** Permits read and write access. You may hold **strictly one** `&mut T` within a scope, and zero `&T` references may coexist with it.
3. **No Dangling References:** The compiler guarantees that a reference never outlives the data it points to.

> **Mental Model:** Rust's Borrow Checker rules act as a **Read-Write Lock (`RWMutex`) enforced by the compiler before the program runs**.

### String Slices (`String` vs `&str`) and Array Slices (`Vec<T>` vs `&[T]`)
* **`String` vs `&str`:** `String` is an owned, growable UTF-8 heap string; `&str` is an immutable string slice (a fat pointer storing address + UTF-8 byte length) that can point either into a `String` or to a static string literal baked into the binary.
* **Idiomatic Rust Rule:** Always accept slices **`&str`** and **`&[T]`** in function parameters rather than `&String` or `&Vec<T>` (via *Deref Coercion*, slice parameters accept both owned and borrowed forms with zero allocations).

---

## Lifetimes (`'a`)

A **Lifetime (`'a`)** does not extend how long a value lives (unlike `Arc`)—it is a **compile-time annotation** linking the scopes of input and output references so the compiler can verify that returned references remain valid:

```rust
// The compiler requires clarifying that the returned reference lives no longer
// than the shorter of x and y's lifetimes ('a).
fn longest<'a>(x: &'a str, y: &'a str) -> &'a str {
    if x.len() >= y.len() { x } else { y }
}
```

* **Lifetime Elision:** In 90% of code, you never write `'a` manually—the compiler infers lifetimes automatically via three elision rules (for example, when a method takes `&self`, the returned reference automatically inherits `self`'s lifetime).
* **`'static`:** A special lifetime indicating that a reference remains valid for the entire duration of the running program (e.g., string literals `let s: &'static str = "OK";`).
