---
title: "Memory Management, Garbage Collector (GC), and Xdebug Profiling"
description: "Overview of 16-byte zval structures, Copy-on-Write (CoW), cycle collection, Xdebug 3 DBGp architecture, Docker setup, and production Continuous Profiling alternatives."
tags: ["php", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Memory Management, Garbage Collector (GC), and Xdebug Profiling

## Memory Management and Garbage Collection in PHP

::: tip Deep Dive into Memory Internals
A detailed breakdown of the 16-byte `zval` layout, `immediate` vs `refcounted` value types, interned strings, Copy-on-Write degradation with references (`&`), and the C implementation of the Bacon-Rajan cycle collector is available in [Memory in PHP: `zval`, Reference Counting, CoW, and Cycle Collector (GC)](./zval-refcount-cow-gc.md). Below is a practical summary covering Xdebug 3 setup and production memory-leak debugging.
:::

Memory management internals in the Zend Engine are among the most frequent Mid-level and Senior interview topics, particularly when operating long-running workers or processing large datasets.

### `zval` Structure & Copy-on-Write (CoW)
Every variable in PHP is represented at the C layer by a `zval` (Zend Value) struct storing type metadata, the value itself, and a reference counter (`refcount`).

* **Copy-on-Write (CoW):** Assigning `$b = $a;` **does not copy** underlying memory. Both variables point to the same `zval` while incrementing `refcount` to `2`. Physical memory allocation and copying happen only when one variable is mutated (`$b[] = 4;`).
* **Reclaiming Memory via Reference Counting:** When a variable exits function scope or is destroyed via `unset()`, `refcount` decrements by `1`. The instant `refcount === 0`, Zend Memory Manager immediately frees the memory.

**Note:** In PHP 7+, simple scalar types (`int`, `float`, `bool`, `null`) are stored inline inside the `zval` by value and do not use `refcount` or Copy-on-Write—CoW and reference counting apply to strings, arrays, objects, and resources.

### The Cyclic Reference Problem
Reference counting alone cannot reclaim objects or arrays that reference each other (or themselves):

```php
class Node {
    public ?Node $next = null;
}

$a = new Node(); // refcount = 1 $b = new Node(); // refcount = 1
a->next = b;   // refcount $b = 2
b->next = a;   // refcount $a = 2

unset(a, b);   // External references removed, yet refcount remains 1 on both!
```
After `unset($a, $b)`, both instances are unreachable from userland code, yet their `refcount` never reaches zero—causing a **memory leak**.

### Three-Phase Cycle Collection Algorithm
Since PHP 5.3, cyclic garbage is collected using the concurrent cycle collection algorithm (*Bacon & Rajan*):

1. **Root Buffer:** Whenever `refcount` decrements while remaining `> 0`, the candidate root is placed into the root buffer (default capacity: **10,000** nodes) and marked **purple**.
2. **Trial Deletion (Phase 1 — Grey):** Once the buffer fills (or `gc_collect_cycles()` is called), the collector traverses the subgraph from each root, tentatively decrementing `refcount` by `1` for internal edges and marking visited nodes **grey**.
3. **Reachability Verification (Phase 2 — White & Black):** A second pass inspects resulting counts. Nodes with `refcount === 0` are marked **white** (confirmed garbage with no external references). Nodes with `refcount > 0` still have live external references—their counts are restored and they are marked **black** (live data).
4. **Sweep (Phase 3):** All **white** nodes are physically freed from memory.

### Controlling GC & Preventing Leaks in PHP
* **Control Functions:** `gc_enable()`, `gc_disable()`, `gc_enabled()`, `gc_collect_cycles()` (manual trigger), and `gc_status()` (run counts and reclaimed node metrics).
* **Common Leak Patterns GC Cannot Fix** (because references remain reachable from roots):
  * Unbounded static caches/arrays on classes (`self::$cache[$id] = ...`).
  * ORM Identity Maps (e.g., Doctrine's `EntityManager` retains every loaded entity until `$em->clear()` is called).
  * Closures implicitly capturing `$this`—prefer `static function () { ... }` whenever `$this` is unused.
  * Global event listeners and registries lacking unsubscribe cleanup.
* **WeakMap and WeakReference (PHP 7.4 / 8.0+):** Associate metadata with objects without incrementing `refcount`. Once the target object is destroyed elsewhere, its `WeakMap` entry is evicted automatically.

---

## Debugging and Profiling with Xdebug

**[Xdebug](https://xdebug.org)** is the industry standard for interactive step debugging, execution tracing, and profiling in PHP.

### Xdebug 3 Modes (`xdebug.mode`)
In Xdebug 3, features are organized into comma-separated modes (e.g., `xdebug.mode=debug,develop`):

| Mode | Purpose |
| :--- | :--- |
| `develop` | Enhanced colorized `var_dump()` output and detailed stack trace tables on errors and exceptions. |
| `debug` | Step debugging with breakpoints, variable inspection, and expression evaluation in your IDE. |
| `profile` | Performance profiling: records execution time and memory consumption per function into `cachegrind.out.*` files. |
| `coverage` | Collects code coverage metrics for PHPUnit / Pest test suites. |
| `trace` | Logs full function call traces with arguments and return values to text or machine-readable files. |
| `gcstats` | Records Garbage Collector execution statistics (cycle counts, memory reclaimed). |

### DBGp Protocol Architecture (Why PHP Connects to the IDE)
Unlike a typical client-to-server flow, Xdebug initiates an outbound TCP connection **from the PHP process to your IDE**:
1. An HTTP request (or CLI command) starts with a debug trigger (`XDEBUG_SESSION=PHPSTORM` cookie/GET/ENV or `xdebug.start_with_request=yes`).
2. The Xdebug extension inside PHP opens a TCP connection to `xdebug.client_host:xdebug.client_port` (port **9003** by default).
3. Your IDE (PhpStorm, VS Code) listens on port 9003, accepts the session, and controls execution via the **DBGp** protocol.

### Ready-to-Use Docker & CLI Configuration
Inside Docker, PHP runs inside a container while your IDE runs on the host machine. Point Xdebug to `host.docker.internal`:

```ini
zend_extension=xdebug.so

xdebug.mode=debug
; Trigger on demand (browser extension or env var) to avoid slowing down normal requests
xdebug.start_with_request=trigger
xdebug.client_host=host.docker.internal
xdebug.client_port=9003
xdebug.idekey=PHPSTORM
; Suppress connection warning logs when the IDE is not actively listening
xdebug.log_level=0
```

* **Debugging a CLI Script in Docker:**
  ```bash
  docker compose exec -e XDEBUG_TRIGGER=1 -e PHP_IDE_CONFIG="serverName=my-app" php php bin/console app:my-command
  ```
* **Troubleshooting:** Calling `xdebug_info()` outputs a diagnostic table detailing active modes, connection attempts, and socket errors. The most frequent configuration issue is an incorrect **Path Mapping** between container paths and host paths.

### Why Xdebug Is Forbidden in Production & Safe Alternatives
Even with `xdebug.mode=off`, a loaded Xdebug module hooks into Zend Engine execution (`zend_execute_ex`), slowing requests by 10–30%—and by **2–10x** in `debug`/`profile` mode—while exposing RCE or data-leak risks if `discover_client_host` is misconfigured.

**Production-Safe Alternatives (Continuous Profiling):**
* **[Excimer](https://mediawiki.org):** Low-overhead sampling profiler (used by Wikimedia and Sentry) with < 1% CPU overhead.
* **[Blackfire.io](https://blackfire.io) / [Tideways](https://tideways.com):** Commercial APM and continuous profilers with negligible production overhead.
* **[SPX](https://github.com):** Lightweight profiler featuring a built-in web UI and flamegraphs.
