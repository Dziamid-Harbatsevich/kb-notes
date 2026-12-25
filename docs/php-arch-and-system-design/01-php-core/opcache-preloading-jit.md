---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "OPcache, Preloading, and JIT Compiler in PHP 8.x"
description: "PHP compilation pipeline (AST, Opcodes, SHM), OPcache optimizer (SSA, DCE), Preloading mechanics, and JIT compiler internals (Tracing vs Function JIT)."
tags: [php, zend-engine, opcache, preloading, jit, performance, highload]
tracked_components: ["php"]
---

# OPcache, Preloading, and JIT Compiler in PHP 8.x

PHP is an interpreted language, yet raw `.php` files are never executed line by line. Before running, source code passes through multiple compilation stages, and in production most of that work is handled ahead of time by **OPcache**, **Preloading**, and **JIT**.

---

## 1. PHP Script Execution Pipeline

```text
  Source Code (.php)
         │
         ▼
  1. Lexing & Parsing   ──► Tokenization & building AST (Abstract Syntax Tree)
         │
         ▼
  2. Compilation        ──► Emitting opcode array (zend_op_array)
         │
         ▼
  3. OPcache Optimizer  ──► Static analysis: SSA, DCE, Constant Folding, Type Inference
         │
         ▼
  4. Shared Memory (SHM)──► Storing compiled zend_op_array in worker shared memory
         │
         ├──► [ Standard Path ] ──► Zend VM (C opcode dispatch loop)
         │
         └──► [ Hot Code Path ] ──► JIT (DynASM -> native x86_64 / ARM64 machine code)
```

### What OPcache Caches
OPcache stores compiled artifacts in **Shared Memory (SHM)** shared across all PHP-FPM workers:
* **Compiled `zend_op_array`** (function/method bytecode) and class tables (`zend_class_entry`).
* **Interned Strings** (`opcache.interned_strings_buffer`) — deduplicated class names, method names, array keys, and string literals.
* **Optimizer Output:** Before committing bytecode to SHM, OPcache runs a multi-pass optimizer (CFG — Control Flow Graph, SSA — Static Single Assignment, Dead Code Elimination DCE, and Constant Folding `2 + 2` $\rightarrow$ `4`).

::: warning Shared Memory (SHM) Nuance
Bytecode (`zend_op_array`) and immutable class metadata reside in SHM and are read-only (zero-copy) across all FPM workers. However, **static class properties (`self::$cache`) and static function variables** are copied into each worker's local RAM on first access and **are not shared** across concurrent requests.
:::

---

## 2. Essential Production OPcache Directives

| `php.ini` Directive | Production Recommendation | Why It Matters & What Breaks When Undersized |
| :--- | :--- | :--- |
| `opcache.enable` | `1` (`0` for CLI, except workers) | Enables bytecode caching |
| `opcache.memory_consumption` | `256`–`512` (MB) | SHM allocation for opcodes. Exhaustion triggers a full **cache restart** (stalls workers and flushes all cached scripts) |
| `opcache.interned_strings_buffer` | `64` (MB) | Buffer for interned strings. Default `8` MB is far too small for Laravel/Symfony |
| `opcache.max_accelerated_files` | `32531` or `65407` | Max cached file count (rounded up to the next prime). Once exceeded, new files stop being cached |
| `opcache.validate_timestamps` | `0` (in immutable Docker) | Eliminates `stat()` syscalls on every request. Code updates happen strictly via PHP-FPM restart/reload (`USR2`) |
| `opcache.save_comments` | `1` | Must stay `1` if frameworks/Doctrine/Symfony inspect PHP 8 Attributes or PHPDoc via Reflection |

---

## 3. Preloading (`opcache.preload`)

Standard OPcache still must **link classes** (wiring `extends` inheritance, `implements` interfaces, and `use` traits) from SHM into each request's class table (`EG(class_table)`) on every HTTP hit.

**Preloading** (introduced in PHP 7.4) eliminates per-request class linking during PHP-FPM master startup:
1. At startup, PHP-FPM executes a preload script (`opcache.preload=/var/www/preload.php` as `opcache.preload_user`).
2. All classes and functions loaded in that script (`opcache_compile_file()` or `require_once`) are **permanently baked into the master process's global class table**.
3. Forked PHP-FPM workers inherit those pre-linked classes immediately after `fork()` with zero Composer autoloading or inheritance linking overhead.

### Preloading Constraints & Trade-Offs
* **Requires Full Restart on Code Change:** Updating any preloaded file requires a full PHP-FPM master restart (`opcache_reset()` does not flush preloaded classes).
* **Dependency Ordering:** If class `A` extends class `B` and `B` was not loaded in `preload.php`, class `A` fails to preload (logging a startup warning). Use Composer classmaps or Symfony/Laravel's generated preload scripts to resolve dependency order automatically.

---

## 4. JIT Compiler in PHP 8.x (`opcache.jit`)

Even with OPcache, the standard Zend VM spends substantial CPU cycles in its **dispatch loop**: for every opcode, the CPU decodes `zend_op`, unpacks `zval` operands, checks runtime types, and performs an indirect jump to a C handler.

**JIT (Just-In-Time)** compiles hot bytecode sequences directly into native machine code (`x86_64` / `ARM64`) via **DynASM** (from LuaJIT), bypassing Zend VM interpreter dispatch entirely.

### Two JIT Compilation Modes in PHP 8

| Mode | `opcache.jit` Value | How It Works | When to Use |
| :--- | :--- | :--- | :--- |
| **Function JIT** | `function` (bitmask digit `4`, e.g. `1204`) | Compiles entire functions once call count exceeds `jit_hot_func`, without specializing on runtime argument types | Synthetic microbenchmarks, isolated numeric routines |
| **Tracing JIT** | `tracing` (digit `5`, default in PHP 8.1+: `1254` / `tracing`) | Traces actual hot execution paths (**traces**) across loops and function calls, specializing machine code for observed runtime types (with `guard` checks) | **Recommended default** — delivers 1.5–3x higher real-world speedups than Function JIT |

::: tip Enabling JIT in `php.ini` (PHP 8.1–8.6)
```ini
opcache.jit=tracing
opcache.jit_buffer_size=128M
```
If `opcache.jit_buffer_size=0` (default in some distros), JIT stays completely disabled even when `opcache.jit=tracing`.
:::

### Why JIT Barely Speeds Up Typical CRUD / Web Backends
* **I/O-Bound Bottleneck:** 80–95% of a typical Laravel/Symfony HTTP request is spent waiting on network I/O (PostgreSQL, Redis, downstream HTTP APIs) and serialization while worker CPU sits idle.
* **Where JIT Delivers 2x–10x Speedups:**
  * CPU-bound pure-PHP workloads (parsers, template compilers, math/simulation, cryptography, image/CSV/JSON processing without C extensions).
  * Long-running workers (RoadRunner, Swoole, FrankenPHP, Laravel Octane) executing heavy domain logic over large in-memory object graphs.
* **JIT Cost:** Consumes extra SHM (`jit_buffer_size`), complicates debugging (incompatible with Xdebug step debugging—enabling Xdebug automatically disables JIT), and requires monitoring buffer exhaustion.

---

## 5. Self-Check Mini-Blitz

::: details 1. What is the difference between `opcache_compile_file($file)` and `require_once $file` inside `preload.php`?
`opcache_compile_file()` compiles the file into opcodes and stores them in SHM **without executing** top-level code (loading self-contained classes faster with no side effects). `require_once` executes the file, which is required when class loading depends on `class_alias()`, conditional declarations, or runtime dependency resolution.
:::

::: details 2. Why do Dockerized PHP-FPM deployments recommend `opcache.validate_timestamps=0`?
With `validate_timestamps=1`, PHP invokes `stat()` syscalls on every autoloaded file (once `revalidate_freq` expires) to check filesystem `mtime`. Across hundreds of files per request on Docker overlayfs, `stat()` adds avoidable I/O and CPU overhead even though container code is immutable until the next deploy.
:::

::: tip Practice & Related Core Modules
* Worked "What will happen?" puzzles on OPcache SHM, static properties in FPM, Preloading, and Xdebug + JIT are in [OPcache, Preloading, and JIT Traps in PHP 8.x](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-opcache-preloading-и-jit-в-php-8-x).
* For PHP 8.6 Zend VM optimizations (VM stack free-page pool, stateless closure caching, ZTS) and Generators, see [PHP 8 Internals, Generators, and Concurrency](./internals-generators.md); for safe FFI loading via Preloading (`ffi.enable="preload"`), see [Advanced PHP: FFI, File Locks (`flock`), and Network Timeouts](./advanced-io.md).
:::
