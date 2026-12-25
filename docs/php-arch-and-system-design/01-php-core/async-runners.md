---
title: "Async PHP and Application Servers (RoadRunner, FrankenPHP, Swoole, Fibers, Io\\Poll)"
description: "Comparing Nginx + PHP-FPM Shared-Nothing vs long-running PHP application servers (RoadRunner, FrankenPHP, Swoole), cooperative Fibers, and the native PHP 8.6 Io\\Poll API."
tags: ["php", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Async PHP and Application Servers (RoadRunner, FrankenPHP, Swoole, Fibers, `Io\Poll`)

The classic **Nginx + PHP-FPM** stack operates on a *Shared-Nothing* model: on every incoming HTTP request, PHP bootstraps the framework from scratch, wires the DI container, opens database connections, and tears down all state once the response finishes. Modern application servers break this paradigm by running PHP in **Long-Running** worker processes.

### Modern PHP Runner Comparison

::: tip Related Zend Engine Core Modules
* Four lifecycle phases (`MINIT`, `RINIT`, `RSHUTDOWN`, `MSHUTDOWN`), `ZendMM`, and `pemalloc` in Worker Mode $\rightarrow$ [PHP Lifecycle and SAPI Execution Models](./request-lifecycle-and-sapi.md)
* `Fiber` stack internals (`zend_fiber_stack`), `Fiber::suspend()`, and `$fiber->throw()` $\rightarrow$ [Error & Exception Handling and `Fiber` in PHP 8.x](./errors-exceptions-fibers.md)
:::

| Dimension | PHP-FPM (Classic) | [RoadRunner](https://roadrunner.dev) | [FrankenPHP](https://frankenphp.dev) | [Swoole / OpenSwoole](https://openswoole.com) |
| :--- | :--- | :--- | :--- | :--- |
| **Architecture** | Dedicated process manager behind Nginx | Go application server + pool of long-lived PHP workers (IPC/Goridge) | Caddy-based server (Go) embedding the PHP interpreter directly via Cgo (ZTS) | C extension for PHP with a built-in Event Loop and coroutines |
| **Concurrency Model** | 1 process = 1 concurrent request | 1 PHP worker = 1 request (concurrency scales via worker count) | 1 thread = 1 request in Worker Mode (high density via ZTS) | Asynchronous non-blocking I/O + coroutines inside each worker |
| **Code Compatibility** | 100% (baseline standard) | High (PSR-7, official integrations for Symfony / Laravel Octane) | High (supports both classic mode and Worker Mode for Symfony / Laravel) | Requires async-aware drivers/hooks (blocking calls stall the entire Event Loop) |
| **Built-In Features** | FastCGI only | HTTP/2, HTTP/3, gRPC, queues (AMQP, Kafka, SQS), Temporal, KV storage | HTTP/2, HTTP/3, automatic HTTPS (Let's Encrypt), Early Hints (103), Mercure | HTTP/WebSocket server, timers, connection pools, coroutines |

#### Cloud-Native Deployment: FrankenPHP in The PHP Foundation & Static Binaries

* **FrankenPHP as the Modern Standard:** Supported under **The PHP Foundation**, FrankenPHP has become the default choice for new highload PHP services thanks to native HTTP/2, HTTP/3 (QUIC), automatic TLS, Early Hints (`103`), Mercure (SSE), and multi-threaded Worker Mode (ZTS)—eliminating the need to manage a separate `Nginx + PHP-FPM` pair.
* **Single Static Binary Builds (`static-php-cli`):**
  * Modern build tooling compiles the PHP runtime, required extensions (`pdo_pgsql`, `redis`, `pcntl`), FrankenPHP, and your Laravel/Symfony codebase into **a single self-contained executable binary**.
  * This lets you deploy production services inside minimal container images (`FROM scratch` or `alpine` at **30–50 MB**), cuts Kubernetes / Serverless cold-start times to milliseconds, and simplifies artifact distribution.

### Cooperative Multitasking: `Fibers` (PHP 8.1+) and Event Loops

**Fibers** are lightweight virtual execution threads with their own call stack implemented in C inside the Zend Engine.

* **How They Work:** A fiber suspends execution at any point (`Fiber::suspend()`) and yields control back to a scheduler (**Event Loop**); once network or database I/O completes, the scheduler resumes execution from the exact suspension point (`$fiber->resume($data)`).
* **Why They Matter:** Fibers eliminate the *Function Coloring* problem (having to sprinkle `async`/`await` everywhere and wrap return types in `Promise`, as in JS or legacy ReactPHP). Code inside a fiber is written in clean, linear synchronous style.
* **Key Interview Nuance:** On their own, `Fibers` **do not make I/O non-blocking** and do not provide multi-threading. They provide the low-level context-switching primitive used by frameworks such as **[AMPHP v3](https://amphp.org)** and **[ReactPHP](https://reactphp.org)** on top of an Event Loop.

### Native Polling API `Io\Poll` in PHP 8.6

Prior to PHP 8.6, the only built-in way to monitor readiness across multiple sockets without third-party extensions (`ext-uv` or `ext-ev`) was `stream_select()`, which suffers from two critical limitations:
1. A hard OS ceiling of `FD_SETSIZE = 1024` file descriptors per process.
2. $O(N)$ overhead on every invocation due to copying descriptor arrays between user space and the OS kernel.

**PHP 8.6** introduces an object-oriented **[Polling API (`Io\Poll`)](https://php.net)**:
* **Architecture:** `Io\Poll\Context` automatically selects the optimal OS kernel backend: `epoll` (Linux), `kqueue` (macOS/FreeBSD), or `WSAPoll` (Windows).
* **Core Primitives:**
  * `Io\Poll\Context` — event polling manager (`add()`, `wait()`, `getBackend()`).
  * `Io\Poll\StreamPollHandle` — wrapper around a PHP stream (`new StreamPollHandle($socket)`; implements `Io\Poll\Handle`).
  * `Io\Poll\Watcher` — subscription to specific socket events (`Io\Poll\Event::Read`, `Io\Poll\Event::Write`).
* This enables high-performance Event Loops and network servers in pure PHP without third-party C extensions or the 1,024-descriptor ceiling.

### Pitfalls of Long-Running / Stateful Environments

When migrating from PHP-FPM to RoadRunner, FrankenPHP Worker Mode, or Swoole, worker processes stay resident in RAM for hours. Common failure modes include:
1. **State Pollution & Cross-User Data Leaks:** Storing the authenticated user or token in a static class property or singleton without resetting it after each request leaks private data to subsequent requests.
2. **Unclosed Transactions & Stale DB Connections:** If an exception interrupts a request before `ROLLBACK`, the next request handled by that worker may inherit an open transaction. Idle MySQL/PostgreSQL connections also time out (`MySQL server has gone away`), requiring automatic ping/reconnect logic or connection pooling.
3. **Memory Leaks:** Always implement state-reset contracts (e.g., `Symfony\Contracts\Service\ResetInterface`) and enforce a maximum request cap per worker (`MAX_REQUESTS = 500–1000`), after which the runner gracefully recycles the process.
