---
title: "WebAssembly (wasm-bindgen), FFI for PHP/Node.js, and Cargo"
description: "Using Rust as a high-performance accelerator inside JavaScript/TypeScript (WebAssembly wasm-bindgen, Edge workers, napi-rs) and PHP 8.6 (FFI, ext-php-rs), plus Cargo workspaces, Clippy, LLD linking, and Rust 2024 Edition unsafe rules."
tags: ["rust", "wasm-production-practice"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# WebAssembly (`wasm-bindgen`), FFI for PHP/Node.js, and Cargo

One of the highest-leverage practical uses of Rust for a Full-Stack engineer is accelerating CPU-bound bottlenecks inside existing **JavaScript/TypeScript** applications (via WebAssembly or NAPI-RS) and **PHP** backends (via native `ext-php-rs` extensions or `FFI`).

---

## Rust $\rightarrow$ WebAssembly (`wasm32-unknown-unknown`) for JS/TS and Edge

Unlike Go (whose Wasm binaries embed a garbage collector and runtime weighing ~2–10 MB), Rust has **no runtime and no GC**, compiling down to ultra-compact `.wasm` modules (**20–150 KB**) running at near-native speed.

* **Tooling:** `wasm-pack` + the **`wasm-bindgen`** crate (automatically generates TypeScript `.d.ts` definitions and glue code marshaling strings/structs between linear Wasm memory and the V8 heap).
* **Production Use Cases:**
  * Client-side image/video processing, large CSV/Excel parsing, cryptography, and compression in the browser without UI thread jank.
  * **Cloudflare Workers / Fastly Compute:** Running Rust at Edge PoPs with **< 1 ms** cold starts.

```rust no-verify
use wasm_bindgen::prelude::*;

// Export a function to JavaScript with auto-generated TypeScript type definitions
#[wasm_bindgen]
pub fn calculate_discount_hash(payload: &str, discount_bps: u32) -> String {
    let checksum: u64 = payload.bytes().map(|b| b as u64).sum();
    format!("v1:{}:{}", discount_bps, checksum)
}
```

---

## Native Extensions (FFI) for Node.js and PHP

1. **Node.js (`napi-rs`):**
   * Build native Node.js `.node` addons in memory-safe Rust without writing raw C++ V8 API bindings (`SWC`, `Oxc`, `Rolldown`, and `Prisma` engines are built on `napi-rs`).
2. **PHP (`ext-php-rs` and `FFI`):**
   * Compile a Rust library into a shared dynamic library `libmy_engine.so` (annotated with `#[unsafe(no_mangle)] pub extern "C" fn ...`) and call it from PHP 8.6 via built-in **`FFI::cdef()`**, or build a full native Zend Engine extension using **`ext-php-rs`**.

---

## `Cargo` Ecosystem and the `Clippy` Linter

* **`Cargo.toml` and `Cargo.lock`:** Unified package manager, build system, and test runner. For application binaries, always commit `Cargo.lock` to Git for deterministic builds.
* **Workspaces (`[workspace]`):** Built-in monorepo support sharing a single `Cargo.lock` and unified `target/` build cache across multiple crates.
* **`cargo clippy`:** Rust's canonical static linter (700+ lints) that catches subtle bugs and guides engineers toward idiomatic Rust (e.g., suggesting `&str` over `&String` or flagging redundant `.clone()` calls).
* **Faster Compilation & Linking (Rust 1.85–1.100.1):** Defaulting to the fast **LLD** system linker on Linux `x86_64-unknown-linux-gnu` alongside parallel compiler frontends cuts incremental rebuild times in CI and local development.
* **Stricter `unsafe` Rules (2024 Edition):** External C blocks must be declared as `unsafe extern "C"`, and symbol-export attributes require explicit `#[unsafe(no_mangle)]` and `#[unsafe(export_name = "...")]`.
