---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "PHP Lifecycle (MINIT/RINIT/RSHUTDOWN/MSHUTDOWN) and SAPI Models"
description: "Four lifecycle phases of Zend Engine, contrasting Shared-Nothing PHP-FPM with long-running worker runtimes (RoadRunner, FrankenPHP, Swoole), memory leaks, and consistency risks."
tags: [php, zend-engine, sapi, php-fpm, roadrunner, frankenphp, swoole, highload]
tracked_components: ["php"]
---

# PHP Lifecycle and SAPI Execution Models

The classic PHP execution model was designed around **Shared-Nothing** (complete isolation between requests). Modern PHP runtimes (`RoadRunner`, `FrankenPHP`, `Swoole`) break this model by keeping PHP resident in **Worker Mode** (long-lived processes in RAM). Understanding the boundaries between engine lifecycle hooks determines whether an application remains stable under load or suffers from OOM crashes and cross-user data leaks.

---

## 1. Four Lifecycle Phases of Zend Engine

Regardless of SAPI (CLI, FPM, Apache, Embed), the PHP core manages modules and requests through four C-level lifecycle hooks:

```text
  [ PHP-FPM Master / CLI Process Startup ]
                    │
                    ▼
           1. MINIT (Module Init)      ◄── Runs ONCE at process boot: loads .so/.dll extensions,
                    │                      registers constants, extension classes, and php.ini
                    ▼
    ┌──────► 2. RINIT (Request Init)   ◄── Before EACH request: initializes \(_GET/\)_POST,
    │               │                      symbol table EG(symbol_table), max_execution_time timer
    │               ▼
    │        [ PHP Userland Code Execution ]
    │               │
    │               ▼
    └─────── 3. RSHUTDOWN (Req Shutdown) ◄── After EACH request: runs register_shutdown_function(),
                    │                        __destruct() destructors, ob_* buffer flushes,
                    │                        bulk-frees request memory via ZendMM (emalloc pool)
                    ▼
           4. MSHUTDOWN (Module Shutdown) ◄── Runs ONCE at process exit: closes persistent
                                              resources (PDO::ATTR_PERSISTENT), unloads extensions
```

### What Happens to Memory at the `RSHUTDOWN` Boundary
* **Zend Memory Manager (`ZendMM`):** All memory allocated during a request via `emalloc()` (variables, arrays, objects, strings) is reclaimed **in one bulk sweep** during `RSHUTDOWN`, even if cyclic reference leaks occurred in userland code.
* **Persistent Memory (`pemalloc`):** Memory allocated at the `MINIT` tier (class metadata from `opcache.preload`, persistent connections via `PDO::ATTR_PERSISTENT` or `phpredis` `pconnect`) persists from `MINIT` until `MSHUTDOWN` via OS `malloc`.

---

## 2. Execution Model Comparison: PHP-FPM vs. Worker Runtimes

| Dimension | PHP-FPM (FastCGI) | RoadRunner (Go + PHP CLI) | FrankenPHP (Caddy + Go + PHP Embed) | Swoole / OpenSwoole (C++ Extension) |
| :--- | :--- | :--- | :--- | :--- |
| **Architecture** | Master process forks a pool of C workers (`1 request = 1 RINIT..RSHUTDOWN cycle`) | Go HTTP server communicates with a pool of PHP CLI workers over Goridge (Pipes / TCP / Unix Socket) | Caddy server in Go embeds `libphp` (`ZTS`) directly, communicating via CGo with zero socket serialization | Async Event Loop and coroutines (Fibers / C stack) running inside the PHP process itself |
| **Framework Bootstrap** | On **every** HTTP request (autoloading, DI container, configs, router) | **Once** at worker startup (`while ($req = $worker->waitRequest())`) | **Once** at worker startup (`frankenphp_handle_request()`) | **Once** at worker startup (`$server->on('Request', ...)`) |
| **Concurrency Model** | **1 process = 1 request** (synchronous blocking I/O) | **1 PHP worker = 1 request** (Go holds thousands of keep-alive sockets and dispatches ready requests to the pool) | **1 PHP thread = 1 request** (Caddy handles HTTP/2, HTTP/3, Early Hints, and TLS) | **1 worker = thousands of concurrent coroutines** (non-blocking I/O via epoll/kqueue) |
| **Memory Isolation** | Complete (wiped in `RSHUTDOWN` after every response) | Shared across requests (requires `max_requests` recycling) | Shared across requests (requires `max_requests` recycling) | Shared across requests **and** across concurrent coroutines |
| **Latency (P99)** | Higher (5–30 ms per-request bootstrap overhead) | Minimal (0.2–2 ms, warm OPcache + JIT) | Minimal (0.1–1.5 ms, zero IPC serialization between Go and PHP) | Minimal; peak RPS on I/O-bound workloads |

---

## 3. Primary Engineering Risks in Worker Mode (Octane / RoadRunner / FrankenPHP)

When an application moves from PHP-FPM to long-running workers, `RSHUTDOWN` **does not run after every HTTP response**—it is deferred until the entire worker exits. This introduces four classes of critical production bugs:

### 1. Cross-Request State Leaks (Data Bleed Between Users)
Any state stored inside:
* static class properties (`UserContext::$currentUser`),
* singleton services inside the DI container, or
* global arrays (`$GLOBALS`),

**remains resident in memory for the next HTTP request** from another user.
* **Fix:** Use framework container scopes (Laravel Octane `scoped()` / Symfony `ResetInterface`) to reset stateful services after every response.

### 2. Gradual Memory Leaks & `max_requests`
Because `ZendMM` does not wipe the request heap after each response, any unbounded array (such as an in-memory local cache on a service, SQL query logs, or Doctrine Identity Map without `$em->clear()`) eventually crashes the worker with `memory_limit` OOM.
* **Fix:** Configure graceful worker recycling by request count (e.g., `max_requests: 500`–`1000` in RoadRunner/Octane) and periodically call `gc_collect_cycles()`.

### 3. Stale Database & Broker Connections
Connections to PostgreSQL/MySQL or Redis opened on the first request remain open for hours. If the database restarts or drops idle sockets after `wait_timeout`, the next request fails with `SQLSTATE[HY000]: General error: 2006 MySQL server has gone away` / `server closed the connection unexpectedly`.
* **Fix:** Ping/reconnect prior to handling requests or wrap connection exceptions with transparent reconnect-and-retry logic.

### 4. Coroutine Concurrency Races (Swoole / Fibers Only)
In RoadRunner and FrankenPHP, each PHP thread/process handles **strictly one request at a time** (no intra-worker data races). In **Swoole**, a single worker multiplexes hundreds of concurrent coroutines: writing to `self::$requestId` across an `await` / network I/O yield gets overwritten by a sibling coroutine.
* **Fix:** In coroutine runtimes, store request-scoped state strictly in `Swoole\Coroutine::getContext()` (coroutine-local storage) rather than static properties.

---

## 4. Self-Check Mini-Blitz

::: details 1. Why can persistent connections (`PDO::ATTR_PERSISTENT => true`) in PHP-FPM exhaust PostgreSQL `max_connections`?
A persistent connection binds to an individual PHP-FPM worker process at the `MINIT..MSHUTDOWN` layer and stays open across `RSHUTDOWN`. With 4 microservices/cron pools of 50 FPM workers each connecting to 3 databases, workers hold `200 * 3 = 600` permanent idle connections even at zero traffic. Under highload, replace `ATTR_PERSISTENT` with an external connection pooler (**PgBouncer** / **Odyssey**).
:::

::: details 2. What is FrankenPHP's architectural advantage over RoadRunner?
RoadRunner spawns separate PHP CLI processes and exchanges HTTP requests/responses between Go and PHP over IPC (pipes / Unix sockets using the Goridge wire protocol). FrankenPHP embeds the PHP interpreter (`libphp` compiled with ZTS thread safety) directly inside the Caddy Go binary, passing request structures via memory pointers (CGo) with zero IPC serialization and native HTTP/3 (QUIC) + 103 Early Hints support.
:::

::: tip Practice & Related Core Modules
* Worked "What will happen?" puzzles on the PHP lifecycle (`register_shutdown_function` + `exit`, Worker Mode state leaks, and Swoole coroutine context) are in [PHP Lifecycle and Worker Mode Traps](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-жизненного-цикла-php-и-worker-mode).
* For cloud-native single-binary FrankenPHP builds (`static-php-cli`) and the native `Io\Poll` API in PHP 8.6, see [Async PHP and Application Servers](./async-runners.md); for hardening PHP-FPM pools (`php_admin_value` and stale global state protection), see [Modern PHP 8.4–8.6 Stack and Production Security Hardening](./modern-php-hardening.md).
:::
