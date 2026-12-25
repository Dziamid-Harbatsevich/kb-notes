---
title: "Blitz Cheatsheet, Tricky Questions, and Behavioral Interviews"
description: "15-minute pre-interview PHP and Highload blitz digest, tricky Senior/Tech Lead interview questions across all 7 sections, and STAR behavioral interview frameworks."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Blitz Cheatsheet, Tricky Questions, and Behavioral Interviews

## PHP & Highload Architecture Pre-Interview Blitz Cheatsheet (15-Minute Digest)

### GoF Patterns, Architecture, and DDD
* **Pattern Distinctions:**
  * *Factory Method* creates a **single** product via inheritance; *Abstract Factory* creates a **family** of cohesive products via composition.
  * *Adapter* **changes** a third-party class interface to match your contract; *Decorator* **preserves** the interface while layering behavior; *Proxy* controls access or lazy loading.
  * *Strategy* swaps algorithms interchangeably; *State* alters behavior on internal status transitions; *Specification* encapsulates business filtering rules (`AND`/`OR`/`NOT`); *Null Object* replaces `null` with a safe no-op stub.
* **SOLID & Architecture:** Dependency Rule in Hexagonal / Clean Architecture—dependencies point **strictly inward** (repository interface in `Domain`, ORM implementation in `Infrastructure`). Decompose monoliths along **Bounded Contexts** via the **Strangler Fig** pattern.
* **Tactical DDD Building Blocks:** `Entity` (identity by `ID`, mutable) vs `Value Object` (`final readonly`, no `ID`, attribute equality) vs `Aggregate Root` (transactional consistency boundary; external references target the root only).

### CQRS, Event Sourcing, and Distributed Systems
* **CQRS & ES:** CQRS separates write (`Command` — void) and read (`Query` — DTO) models; works cleanly without ES. ES persists an append-only event stream, reconstituting aggregate state via Replay + Snapshots; complex queries require CQRS read projections.
* **Delivery Guarantees:** True network `Exactly-once` does not exist—build **`At-least-once` + `Idempotent Consumer`** (`processed_messages` table keyed by `message_id`).
* **Resiliency Patterns:**
  * **Transactional Outbox:** Persist business entity and event in one local DB transaction, then publish via relay worker / CDC.
  * **Saga:** Orchestration (central coordinator for $\ge 4$ steps) vs Choreography (event exchange for 2–3 steps) with compensating transactions on failure.
  * **Retry + Exponential Backoff + Jitter** (thundering herd guard) + **Circuit Breaker** (`Closed -> Open -> Half-Open`) + **DLQ**.
* **Message Brokers:** **RabbitMQ** (Push, complex routing, deletes after `ACK`) vs **Apache Kafka** (Pull, partitions, per-partition ordering, log retention & `offset` replay) vs **Redis Streams** (in-memory, ultra-low latency).

### PHP 8 / 8.6 Internals & Memory
* **Memory & GC:** `zval` + **Copy-on-Write** (copies only on mutation; scalars live inline without `refcount`). Normal variables free at `refcount === 0`. Cyclic references are reclaimed by the three-phase Bacon-Rajan collector (Root Buffer of **10,000** nodes: purple -> grey -> white/black -> sweep). Use `WeakMap` for object-keyed caches.
* **OPcache & JIT:** OPcache caches compiled `zend_op_array` in Shared Memory; Preloading links classes at FPM startup. JIT (`tracing` default) accelerates **CPU-bound** workloads, with minimal impact on **I/O-bound** CRUD.
* **Arrays (`HashTable`):** Preserve insertion order (`arData` + `arHash`). Sequential integer lists `0..N` use **Packed Array** optimization (no `arHash`, saving up to 50% RAM). Key lookup `isset($map[$id])` is **$O(1)$**, `in_array()` is **$O(N)$**.
* **Streaming Large Tables:** In MySQL PDO, disable query buffering (`PDO::MYSQL_ATTR_USE_BUFFERED_QUERY = false`, remembering no other query can run on that connection until the cursor finishes); in Eloquent use `lazyById()` + `DB::disableQueryLog()`; in Doctrine use `$query->toIterable()` + `$em->clear()`.
* **PHP 8.6 Highlights:**
  * **Partial Function Application:** `json_encode(?, JSON_PRETTY_PRINT)` and `fn('BYN', ...)` (stateless closures cached in VM).
  * **`\Time\Duration`:** Immutable nanosecond-precision time intervals (`Duration::fromMilliseconds(250)`).
  * **`Io\Poll`:** Native `epoll`/`kqueue` I/O multiplexing without `stream_select()`'s `FD_SETSIZE = 1024` limit.
  * **`clamp($val, $min, $max)`**, built-in **`\SortDirection`** enum (`Ascending`/`Descending`), and **Readonly Property Defaults**.
* **Long-Running Runners (RoadRunner, FrankenPHP, Swoole):** Eliminate per-request framework bootstrap, but require state cleanup (`ResetInterface`), `EntityManager` clearing, and worker recycling via `MAX_REQUESTS`.

### SQL, InnoDB, Caching, Security, Operations & Frameworks
* **Indexes & InnoDB:** **B-Tree** (ranges, sorting, prefix `LIKE 'abc%'`), **Hash** (`=` only), **GIN** (JSONB, full-text). **Leftmost Prefix Rule:** `(status, created_at)` serves `status` alone; `(created_at, status)` does not. `SELECT *` breaks Covering Indexes (*Bookmark Lookup*). Use `BIGINT` or **`UUIDv7`** for InnoDB clustered `PRIMARY KEY` (never random `UUIDv4`).
* **Plans, Races & Pagination:** Profile mutations via `BEGIN; EXPLAIN (ANALYZE, BUFFERS) ...; ROLLBACK;`. Prevent **Lost Update** via atomic `UPDATE ... WHERE balance >= 50` or short `SELECT ... FOR UPDATE` with zero outbound HTTP calls inside transactions. Prevent deadlocks via `ORDER BY id ASC` + Retry (`SQLSTATE 40001`). Replace deep `OFFSET` with **Keyset Pagination** `(created_at, id) < (...)` in $O(\log N)$. Zero-Downtime migrations: add nullable column -> dual-write -> batch backfill -> `NOT NULL` via `NOT VALID` + `VALIDATE`.
* **N+1 & Caching:** `with()` + `Model::preventLazyLoading()` in Eloquent; `FETCH JOIN` / `Paginator` for `OneToMany` in Doctrine. *Cache Stampede* -> distributed lock (Lua token release) or **XFetch**; *Cache Penetration* -> cache `NULL` or **Bloom Filter**; *Cache Avalanche* -> **TTL + Jitter**. Atomic flash-sale stock deduction -> **Redis Lua**.
* **Security, Testing & K8s:** Native Prepared Statements (`PDO::ATTR_EMULATE_PREPARES = false`), allowlisted `ORDER BY`, context-aware escaping + `CSP` (XSS), `SameSite=Lax/Strict` + `hash_equals()` (CSRF), object/SQL ownership checks (IDOR), **Argon2id**, short Access JWT + **Refresh Token Rotation**. Test Doubles: **Dummy, Stub, Spy, Mock, Fake**; PHPStan lvl 9 + **Deptrac**. K8s: `pm = static`, `CMD ["php-fpm"]`, `preStop` sleep + `SIGQUIT` (FPM) / `SIGTERM` (CLI workers), keep external DBs out of `Liveness Probe`.
* **Laravel, Symfony & 2026 Stack:** Laravel: `DB::transaction(..., attempts: 3)`, `afterCommit()`, `ShouldBeUnique` + `WithoutOverlapping`, `scoped()` in Octane, `Cache::flexible()`, `defer()`, attributes `#[Table]`/`#[Tries]`. Symfony: compiled DI (`autowire` + `autoconfigure` + `CompilerPass`), Doctrine Unit of Work (`persist` vs `flush`), `#[MapRequestPayload]` + RFC 9457, Messenger `doctrine://` Outbox, `ResetInterface`. PHP 8.4–8.6: `public private(set)`, Property Hooks, `clone($obj, [...])`, Pipe `|>`, `php_admin_value` hardening. PostgreSQL 18+: `io_uring` AIO, native `uuidv7()`, B-Tree Skip Scan. AI/RAG: SSE (`X-Accel-Buffering: no`), `pgvector` HNSW + RRF, ReAct + MCP + guardrails, Prompt Caching, OTel GenAI / Langfuse.

---

## Tricky Interview Questions and Answers (Across All Sections)

Below is a curated set of **Mid-level+, Senior, and Tech Lead tricky questions** organized across all 7 roadmap sections with concise explanations.

---

### Section 1. PHP Core & Standard Library

#### Type System, SPL, and Built-In Functions
* **Question:** You filtered a list of IDs via `$ids = array_filter([10, 20, 30], fn($x) => $x > 15);` and passed it to `json_encode($ids)`. Why did the frontend receive a JSON object `{"1":20,"2":30}` instead of an array `[20, 30]`?
  * **Answer:** `array_filter()` preserves original array keys. Once index `0` is removed, keys are no longer sequential `0..N-1` (no longer a Packed Array), so `json_encode()` serializes it as an associative JSON object. Fix: wrap in `array_values($ids)` or check `array_is_list()`.
* **Question:** Why can `catch (\Exception $e)` inside a queue worker still allow the process to crash uncontrollably when an invalid argument type is passed to a function?
  * **Answer:** Since PHP 7.0, internal engine errors (`TypeError`, `ValueError`, `DivisionByZeroError`, `UnhandledMatchError`) extend `\Error` rather than `\Exception`. Both implement the root `\Throwable` interface—always catch `catch (\Throwable $e)` in infrastructure boundaries.

#### Memory Management, GC, and Xdebug
* **Question:** You stored objects in a `WeakMap` to cache metadata, yet memory still leaks. Why?
  * **Answer:** `WeakMap` holds a weak reference to the **key** object, but if the **value** stored in the `WeakMap` holds a strong reference back to that same key object (e.g., via a non-`static` closure or object property), its `refcount` never drops to zero.
* **Question:** `xdebug.mode=off` was set in production, yet RPS dropped by 20%. Why?
  * **Answer:** Whenever `xdebug.so` is loaded via `zend_extension`, it hooks Zend Engine execution pointers (`zend_execute_ex`) and adds per-call overhead. Unload the extension completely in production `php.ini`.

#### Zend Engine, Generators, and Memory Leaks
* **Question:** Why does `['a' => 1, 'b' => 2]` or `[0 => 'a', 2 => 'b']` consume noticeably more RAM than `[0 => 'a', 1 => 'b']`?
  * **Answer:** Contiguous `0..N` integer lists use **Packed Array** storage (a compact C array without a hash translation table `arHash`). Any string key or index gap converts the array into a full `HashTable`, allocating `arHash` and per-bucket hash metadata.
* **Question:** You placed an argument validation guard at the top of a generator function (`if ($limit < 1) throw new \InvalidArgumentException(...)`) and called `$gen = fetchItems(0);`, yet no exception was thrown. Why?
  * **Answer:** A generator function body executes zero lines when called—it immediately returns a `\Generator` object and runs code before the first `yield` only upon the first iterator operation (`foreach`, `$gen->current()`, `$gen->send()`). To validate eagerly at call time, expose a public wrapper function that validates arguments and returns a private generator method.
* **Question:** What happens if you execute a second SQL query on the same `$pdo` instance inside a `while ($row = $stmt->fetch())` loop when `PDO::MYSQL_ATTR_USE_BUFFERED_QUERY = false`?
  * **Answer:** The driver throws `Cannot execute queries while other unbuffered queries are active` because the MySQL wire connection is occupied streaming the first result set until all rows are consumed or `$stmt->closeCursor()` is called.

#### Async PHP, Advanced I/O, and PHP 8.4–8.6
* **Question:** PHP 8.1+ has `Fibers` and PHP 8.6 adds native `Io\Poll`. If you call standard `PDO::query()` or `file_get_contents()` inside a fiber, does execution switch to another request?
  * **Answer:** No—the entire worker blocks. Standard blocking C functions block the OS thread; cooperative context switching requires non-blocking drivers (such as AMPHP or Swoole) integrated with an Event Loop over `Io\Poll`.
* **Question:** Why can't you safely implement atomic read-modify-write file updates using `file_get_contents()` + `file_put_contents($file, $data, LOCK_EX)`?
  * **Answer:** `LOCK_EX` in `file_put_contents()` locks the file **only during the write phase**, leaving the window between reading and writing unprotected (*Lost Update*). Open the file once with `fopen($path, 'c+')`, acquire `flock($fp, LOCK_EX)`, read, `rewind()`, `ftruncate()`, write, `fflush()`, and unlock.
* **Question:** Why can't you take a reference (`&$user->email`) to a property with a `set` hook in PHP 8.4+, and what is a virtual property?
  * **Answer:** A direct memory reference would let callers mutate the backing value while bypassing `set`-hook validation, so the engine forbids it (`Error`). A virtual property defines `get`/`set` hooks without referencing `$this->propName` inside them, causing Zend Engine to allocate zero backing storage slot on the object.
* **Question:** What is the difference between `$fn = foo(?, 10)` and `$fn = foo(?, 10, ...)` in PHP 8.6, and why must `session.upload_progress.enabled` be disabled via `php_admin_flag`?
  * **Answer:** `?` binds **exactly one** positional parameter, whereas `...` forwards any remaining variadic arguments. Setting `php_admin_flag` in the PHP-FPM pool config prevents runtime `ini_set()` overrides and disables upload progress tracking before multipart request parsing begins (mitigating session serialization RCE vectors).

---

### Section 2. Design Patterns & Architecture

#### GoF Patterns and Related Idioms
* **Question:** How does **Decorator** differ from **Proxy** when both wrap an underlying object and implement its interface?
  * **Answer:** They differ in *intent* and lifecycle ownership. **Decorator** layers additional behavior dynamically and is composed externally (`new LoggingRepo(new CachingRepo(new DbRepo()))`) without instantiating the target itself. **Proxy** controls access to the target (permissions, caching, remote RPC) and frequently manages lazy instantiation of the target (e.g., Doctrine Lazy Loading proxies).
* **Question:** Why use the **Specification** pattern in PHP when SQL query builders already exist?
  * **Answer:** To avoid duplicating domain rules across in-memory checks (`isSatisfiedBy(User $u)`) and repository queries while preventing method explosion (`findActiveVerifiedUsersWithBalance()`).

#### Layered Architectures, DDD, and PHP Specifics
* **Question:** In Hexagonal / Clean Architecture, `Domain` must not depend on databases, yet a repository needs `save(Order $order)`. How do you preserve the Dependency Rule?
  * **Answer:** Apply Dependency Inversion (DIP): define `OrderRepositoryInterface` inside `Domain`, and implement `DoctrineOrderRepository` inside `Infrastructure` depending inward on the domain interface.
* **Question:** Why does a classic `Singleton` in PHP-FPM fail to share a database connection pool across requests, while becoming a dangerous bug under RoadRunner or FrankenPHP?
  * **Answer:** PHP-FPM follows *Shared-Nothing*: process heap state is wiped after every HTTP response, so singletons re-instantiate per request. In long-running worker runtimes, processes stay alive for hours—a singleton holding user or request state leaks data between clients.

#### CQRS and Event Sourcing
* **Question:** How do you prevent two concurrent requests from withdrawing the last 500 BYN in Event Sourcing when there is no `UPDATE ... WHERE balance >= 500`?
  * **Answer:** Enforce **Optimistic Locking** via a composite unique index `(aggregate_id, version)` in the Event Store. Both workers load the aggregate at `v5` and attempt to insert `v6`; the database commits the first `INSERT` and rejects the second with a `UNIQUE` violation, prompting the second worker to reload the aggregate (now at zero balance) and reject the withdrawal.
* **Question:** `UserRegistered` evolved by splitting `name` into `firstName` and `lastName`. How do you handle historical events in the Event Store without mutating them?
  * **Answer:** Add an **Upcaster** in the deserialization pipeline that intercepts raw `v1` JSON payloads and transforms them on the fly into `v2` structures before hydrating the PHP event object.

---

### Section 3. Databases & Distributed Systems

#### SQL, InnoDB, and Caching
* **Question:** Why does using `UUIDv4` as `PRIMARY KEY` in MySQL InnoDB slow down inserts and bloat disk usage, and what should replace it?
  * **Answer:** InnoDB stores rows physically inside a clustered B+Tree ordered by `PRIMARY KEY`. Random `UUIDv4` values insert into arbitrary tree positions, triggering **Page Splits**, disk fragmentation, and Buffer Pool churn. Replace with auto-increment `BIGINT` or time-ordered **`UUIDv7`**.
* **Question:** Why does `SELECT *` defeat a Covering Index in InnoDB?
  * **Answer:** A covering index (`Using index`) satisfies all requested columns directly from the secondary B+Tree without touching the main table. `SELECT *` forces InnoDB to perform a secondary lookup into the clustered index per row (**Bookmark Lookup**) to fetch unindexed columns.
* **Question:** How do you safely release a Redis distributed lock (`SET lock_key $uuid NX PX 5000`) without accidentally deleting another worker's lock?
  * **Answer:** Execute an atomic **Lua script** that checks `GET lock_key == $uuid` and invokes `DEL` only on match. If a worker stalls past TTL and another worker acquires the lock, an unconditional `DEL` would delete the new owner's lock.

#### PostgreSQL/MySQL Internals, Search, and Brokers
* **Question:** A PostgreSQL table has 10 indexes. How badly does updating an unindexed `last_login_at` column hurt write performance, and how do you optimize it?
  * **Answer:** A standard `UPDATE` places the new row version on another page, updating **all 10 indexes** (Write Amplification). If the new tuple fits on the **same 8 KB Heap page** and no indexed column changed, **HOT (Heap-Only Tuple)** skips index updates completely. Tune `ALTER TABLE users SET (fillfactor = 80);` to leave 20% headroom per page.
* **Question:** Why do server-side PDO prepared statements and `SET LOCAL` outside transactions fail under PgBouncer `Transaction Pooling`?
  * **Answer:** Under `Transaction Pooling`, consecutive statements may route to different backend PostgreSQL connections. `SET LOCAL` applies only inside an explicit `BEGIN ... COMMIT` block (where PgBouncer pins one backend until commit), and protocol-level prepared statements require PgBouncer 1.21+ with `max_prepared_statements > 0`.
* **Question:** With **Transactional Outbox**, why is immediately `DELETE`-ing each row after publishing to Kafka suboptimal when strict ordering or high throughput matters?
  * **Answer:** Concurrent transactions commit at slightly different times, so unordered polling without monotonic sequence ordering (or WAL-based CDC like Debezium) can reorder events; furthermore, high-rate `DELETE`s cause table fragmentation and `VACUUM` overhead (partitioning `outbox` by time and dropping old partitions avoids this).

---

### Section 4. APIs, Security & Code Quality

#### API Design, Contracts, and Perimeter Protection
* **Question:** What is the difference between Rate Limiting at the API Gateway (Nginx / Envoy) vs inside the PHP application?
  * **Answer:** **API Gateway** rate limiting drops DDoS floods, bots, and IP-level abuse before requests ever enter PHP-FPM/FrankenPHP (protecting worker pools). **Application-level Rate Limiting in PHP** enforces complex subscription quotas (e.g., *"Pro plan: 1,000 requests/hour per `tenant_id`"*), requiring authenticated user and plan context.
* **Question:** Why must you compare webhook HMAC signatures or CSRF tokens with `hash_equals()` instead of `===`?
  * **Answer:** `===` returns `false` **at the very first mismatched byte**. By measuring microsecond response-time variance (*Timing Attack*), an attacker can deduce a valid signature byte by byte. `hash_equals()` always scans both strings to the end in constant time.

#### Security (OWASP) and Testing
* **Question:** A session cookie has `HttpOnly` and `Secure` flags enabled, but lacks `SameSite` (or sets `SameSite=None`). Which attack becomes possible?
  * **Answer:** **CSRF (Cross-Site Request Forgery)**—submitting a form or request from a third-party site causes the browser to attach the session cookie automatically. Stealing the cookie via JavaScript (XSS) remains blocked by `HttpOnly`.
* **Question:** An integration test suite wraps each test in a database transaction rollback (`BEGIN ... ROLLBACK`). Which critical production bug will such tests never catch?
  * **Answer:** Bugs tied to **transaction commits and lock boundaries**: e.g., dispatching a queue job *before* `COMMIT` (the worker fails to find the uncommitted row in DB), leaving a transaction unclosed, or throwing inside a Doctrine `AFTER COMMIT` listener.

---

### Section 5. Operations, Networking & Observability

#### Kubernetes, HTTP, and Production Operations
* **Question:** Why do Nginx logs report `502 Bad Gateway` or `upstream prematurely closed connection` during Kubernetes deployments even when PHP-FPM sets `process_control_timeout`?
  * **Answer:** Removing a pod from `Endpoints` (`iptables`/`IPVS` rules on nodes and Ingress controllers) propagates **asynchronously** relative to delivering `SIGTERM` to the container. During the first 1–2 seconds after `SIGTERM`, load balancers can still route new requests to a terminating pod.
  * **Fix:** Add a `lifecycle.preStop` hook with a short delay (`sleep 5`) in the Deployment spec so networking drains before Nginx/PHP-FPM stops.
* **Question:** A Kubernetes `Liveness Probe` executes `SELECT 1` against PostgreSQL. The database blips for 3 seconds—what happens to the cluster?
  * **Answer:** Cascading failure: kubelet assumes every PHP pod is deadlocked and restarts all pods simultaneously. When PostgreSQL recovers, dozens of booting pods trigger a cold-connection and cache-warmup storm that knocks the database down again.
  * **Fix:** Check external dependencies (DB, Redis) strictly in **Readiness Probes**; keep `Liveness Probes` scoped solely to local process health.
* **Question:** How do `SIGTERM` and `SIGQUIT` differ for the PHP-FPM master process during Docker container shutdown?
  * **Answer:** For PHP-FPM, `SIGTERM` triggers **immediate** hard shutdown (aborting active requests with `502`), whereas **`SIGQUIT`** triggers **graceful shutdown** (finishing active scripts while rejecting new connections).
  * **Fix:** Declare `STOPSIGNAL SIGQUIT` in the Dockerfile and run PHP-FPM in exec form `CMD ["php-fpm", "-F"]` as `PID 1`.
* **Question:** Why do browsers block CORS responses returning `Access-Control-Allow-Origin: *` with `Access-Control-Allow-Credentials: true`, and how do you cut `OPTIONS` overhead on PHP?
  * **Answer:** The Fetch/CORS spec forbids wildcard `*` when credentials (Cookies / HTTP Auth) are included to prevent cross-origin session theft. Every request with custom headers (`Authorization`, `Content-Type: application/json`) triggers a preflight `OPTIONS` request.
  * **Fix:** Echo the validated request `Origin` from an allowlist, set `Access-Control-Max-Age: 86400` so browsers cache preflight approval, and terminate `OPTIONS` directly in Nginx without invoking PHP.
* **Question:** An engineer configured `trusted_proxies: ['*']` in Laravel/Symfony so HTTPS resolves behind a load balancer. What critical vulnerability did that open?
  * **Answer:** Any external client can spoof `X-Forwarded-For` and `X-Forwarded-Host` directly, bypassing IP-based rate limiters or poisoning password-reset links with phishing domains (*Host Header Injection*).
  * **Fix:** Restrict `trusted_proxies` strictly to the IP addresses or CIDR ranges of your Reverse Proxy / Ingress controller.
* **Question:** In a `Dockerfile`, `RUN apk add gcc make` installs compilers to build the Redis extension, and a second `RUN apk del gcc make` deletes them. Why is the final image still 250 MB larger than expected?
  * **Answer:** In Docker OverlayFS, every `RUN` creates an **immutable layer**. Deleting files in a subsequent layer merely records *whiteout* markers while the files remain physically stored in the lower layer.
  * **Fix:** Use **Multi-stage builds** or install and purge temporary build dependencies (`--virtual .build-deps`) **within a single `RUN` instruction** using `&&`.

#### Git Workflow, CI/CD, and Project Upgrades
* **Question:** In PHP 8.4, implicitly nullable parameters (`function bar(User $user = null)`) became `E_DEPRECATED` and become a `Fatal error` in PHP 9.0. How do you fix hundreds of occurrences across a 300,000-line codebase safely?
  * **Answer:** Manual edits across hundreds of files waste weeks and risk regressions. Run Rector's `ExplicitNullableParamTypeRector` rule to rewrite `User $user = null` to `?User $user = null` across the entire AST in seconds with guaranteed syntax safety.
* **Question:** Why is pinning a floating Docker tag like `php:8.6-fpm` dangerous in production?
  * **Answer:** A floating tag can pull a newer patch image during Kubernetes autoscaling events, resulting in mixed PHP and extension (`ext-redis`, `ext-pdo_pgsql`) builds across pods in the same cluster. Always pin exact versions (`php:8.6.0-fpm-alpine`) and deploy immutable CI-built images.
* **Question:** **Blue-Green Deployment** switches traffic to the new release instantaneously. Does that mean you can run breaking database migrations (dropping or renaming columns immediately)?
  * **Answer:** No—not when **Blue** and **Green** share the same database. While Green warms up and for several minutes after cutover (while old queue workers drain or instant rollback to Blue remains possible), legacy code still queries the database. Always follow **Expand — Migrate — Contract**.
* **Question:** How do you upgrade a 500,000-line codebase from PHP 8.1 to PHP 8.6 without freezing product feature delivery?
  * **Answer:** Long-lived upgrade branches cause merge hell and high-risk big-bang releases. Upgrade incrementally on `main`: lock existing static analysis debt via `phpstan-baseline.neon` (*Ratchet Rule*), apply **Rector** (`LevelSetList::UP_TO_PHP_86`) in small PRs, collect production `E_DEPRECATED` telemetry in Sentry, and roll out the PHP 8.6 container image via **Canary deployment** (5% traffic) monitoring `p99` latency and worker RSS.
* **Question:** After running `git rebase main` on a feature branch, why is `git push --force` risky even on a personal branch, and what replaces it?
  * **Answer:** Plain `--force` blindly overwrites the remote branch and can wipe out commits pushed by a teammate or CI auto-formatter since your last `git fetch`. Always use **`git push --force-with-lease`**, which rejects the push if the remote ref moved unexpectedly.
* **Question:** A bulk formatting commit (PHP-CS-Fixer across 2,000 files) hijacked `git blame` attribution across the repo. How do you restore clean blame history without rewriting `main`?
  * **Answer:** Add the formatting commit SHA to **`.git-blame-ignore-revs`** in the repository root and configure `git config blame.ignoreRevsFile .git-blame-ignore-revs` (natively supported by GitHub and GitLab).

#### Observability (Logs, Metrics, Traces)
* **Question:** An engineer added `user_id` as a Prometheus metric `label` on `http_requests_total{user_id="12345"}`. An hour later, monitoring crashed with OOM. Why?
  * **Answer:** **High Cardinality:** every unique combination of metric name and label values creates a separate **Time Series** in Prometheus TSDB memory. One million users = one million time series. Keep metric labels low-cardinality (`method`, `route_name`, `status_code`), and place `user_id` strictly in logs and traces.
* **Question:** Why can't you rely on average latency (`avg`) for endpoint SLAs, and why can't you average `p99` values across pods?
  * **Answer:** Mean latency hides tail outliers (99 requests at 10 ms + 1 request at 10 s = ~109 ms `avg`, yet 1% of users wait 10 seconds). Percentiles cannot be averaged mathematically across pods—aggregate raw **histogram buckets** in Prometheus and evaluate `histogram_quantile(0.99, ...)`.

---

### Section 6. Frameworks Under Highload (Laravel & Symfony)

#### Laravel (Octane, Horizon, Eloquent)
* **Question:** What is the difference between `$model->isDirty()`, `$model->isClean()`, and `$model->wasChanged()` in Eloquent, and why don't Observers fire on bulk `Model::where(...)->update(...)`?
  * **Answer:** `isDirty()` and `isClean()` check attribute changes **before** `save()` (comparing `$attributes` vs `$original`). Once `save()` completes, Eloquent syncs `$original` with `$attributes` and `isDirty()` resets to `false`; use `wasChanged()` to inspect changes **after** `save()`. Bulk `update()` runs directly via Query Builder without hydrating models, bypassing model lifecycle events and Observers.
* **Question:** Why is `Cache::flexible()` (Stale-While-Revalidate) safer than `Cache::remember()` under high load, and why must stateful services in Octane use `scoped()`?
  * **Answer:** `Cache::remember()` triggers a *Cache Stampede* the instant TTL expires, whereas `Cache::flexible()` serves slightly stale Redis data instantaneously during its *stale* window while refreshing in the background via `defer()` under an atomic lock. In Octane, workers persist across thousands of requests, so `singleton()` leaks state across clients while `scoped()` resets per HTTP request.
* **Question:** What happens in Laravel Octane if you open a raw PDO connection or manual transaction outside `DB::transaction()` inside a `singleton` service and an uncaught exception occurs mid-request?
  * **Answer:** While Octane resets core framework components between requests, an unclosed manual transaction on a custom singleton connection can bleed into the next HTTP request on that worker. Always wrap transactions inside `DB::transaction()` closures and register stateful services via `$this->app->scoped()`.
* **Question:** Why call `->afterCommit()` when dispatching jobs inside a Laravel transaction, and how do `ShouldBeUnique` and `WithoutOverlapping` differ?
  * **Answer:** Without `afterCommit()`, a fast worker can pull the job from Redis before MySQL/PostgreSQL commits, failing to find the row. `ShouldBeUnique` deduplicates jobs **at dispatch time**, whereas `WithoutOverlapping` acquires a distributed Redis lock **at execution time (`handle`)** to prevent concurrent runs of the same job.
* **Question:** When processing 500,000 records in Eloquent, why is `lazyById()` superior to `chunk()`, and why is `DB::disableQueryLog()` mandatory?
  * **Answer:** `chunk()` uses `LIMIT ... OFFSET ...`, which degrades on deep pages and skips/duplicates rows under concurrent writes. `lazyById()` uses keyset pagination (`WHERE id > :last_id ORDER BY id ASC LIMIT ...`) in $O(\log N)$ returning a `LazyCollection`. `DB::disableQueryLog()` stops accumulating executed SQL queries in RAM, preventing OOM leaks.
* **Question:** When would you choose `Model::hydrate()` over `$model->forceFill()`, and what happens to `$original` in each?
  * **Answer:** `Model::hydrate($rows)` creates a `Collection` of models treated as **already persisted** (`$exists = true`, `$wasRecentlyCreated = false`) with `$original` synced to the raw input array—so `$model->isDirty()` starts as `false` and `save()` issues an `UPDATE`. By contrast, `$model->forceFill($attrs)` mutates an existing in-memory instance through mutators/casts without syncing `$original`, marking all filled fields as dirty (`isDirty() === true`).

#### Symfony (DI, Doctrine ORM, Messenger)
* **Question:** How do `autowire` and `autoconfigure` differ in Symfony's `services.yaml`, and why does calling `$em->flush()` inside a loop over 10,000 Doctrine entities destroy performance?
  * **Answer:** `autowire` resolves constructor dependencies via PHP type hints, while `autoconfigure` automatically attaches system service tags based on implemented interfaces or attributes (`VoterInterface`, `EventSubscriberInterface`). Calling `$em->flush()` inside a loop forces Unit of Work to re-scan the entire growing `Identity Map` on every iteration ($O(N^2)$) and open 10,000 separate transactions—call `persist()` inside the loop and `flush()` + `clear()` once every 500 entities.
* **Question:** How does Symfony Messenger's `doctrine` transport differ from publishing directly to RabbitMQ inside a domain service?
  * **Answer:** The `doctrine` transport inserts messages into `messenger_messages` within the **exact same local ACID transaction** as your business entities (native *Transactional Outbox*), preventing lost events if the message broker fails.

---

### Section 7. AI Integrations, Real-Time, Algorithms, and Schemas

#### AI Integrations (LLM & `pgvector`)
* **Question:** You implemented OpenAI streaming in Laravel via `response()->stream()`. It streams smoothly locally, yet in production behind Nginx users wait 15 seconds and receive the entire text at once. Why?
  * **Answer:** By default, Nginx buffers FastCGI/upstream responses (`fastcgi_buffering on` / `proxy_buffering on`) until buffer thresholds are met or the connection closes. Emit `X-Accel-Buffering: no` (plus `Content-Type: text/event-stream`) and flush PHP buffers via `ob_flush(); flush();`.
* **Question:** How do `IVFFlat` and `HNSW` vector indexes differ in PostgreSQL `pgvector`, and why does `IVFFlat` perform poorly when created on an empty table?
  * **Answer:** `IVFFlat` clusters existing vectors via k-means; building it on an empty table yields poor centroids and degraded recall until rebuilt. `HNSW` builds a multi-layer navigable proximity graph incrementally from zero rows, delivering higher recall at higher RAM cost.
* **Question:** What is **Indirect Prompt Injection** in PHP AI agents, and how do you prevent unauthorized tool execution via Tool Calling?
  * **Answer:** Malicious instructions hidden inside external data ingested by the agent (e.g., support tickets, resumes, web pages) hijack model behavior. Defend across three layers: 1) isolate untrusted payloads in XML tags (`<context>`), 2) enforce current-user authorization inside every Tool via Symfony Voter / Laravel Policy, and 3) require **Human-in-the-Loop** confirmation for mutating or financial actions.
* **Question:** Why does placing `date('Y-m-d H:i:s')` at the top of a `system` prompt inflate OpenAI/Anthropic bills by 3–5x and slow down Time-To-First-Token (TTFT)?
  * **Answer:** Providers use **Prompt Caching (KV-Cache)** keyed on identical prompt **prefixes** (50–90% token discount). A dynamic timestamp at the start invalidates prefix caching on every request—place timestamps and dynamic user context at the end of the prompt.
* **Question:** In PostgreSQL 18+, how do you accelerate heavy `Seq Scan` / `VACUUM` I/O on cloud NVMe disks and eliminate userland UUIDv7 generation in PHP?
  * **Answer:** Enable **`io_method = io_uring`** for native asynchronous parallel page reads, and use the built-in **`uuidv7()`** SQL function for time-ordered primary keys without B-Tree fragmentation.

#### Real-Time (SSE, WebSockets, Laravel Reverb)
* **Question:** You run 4 **Laravel Reverb** containers behind a load balancer. User A connects to container 1 and User B connects to container 2. Why won't User B receive messages sent to User A without extra config?
  * **Answer:** Each Reverb process holds active WebSocket connections in its own RAM and knows nothing about peer containers. Enable `REVERB_SCALING_ENABLED=true` so all Reverb nodes publish and subscribe via a shared **Redis Pub/Sub** backplane.

#### Applied Algorithms & Big O in PHP
* **Question:** Why is calling `array_shift($queue)` in a loop over 100,000 items slow ($O(N^2)$), whereas `array_pop()` is fast ($O(N)$)?
  * **Answer:** Removing from the front of a PHP `HashTable` (`array_shift()`) shifts memory and reindexes every remaining integer key in $O(N)$ per step. `array_pop()` decrements the tail counter in $O(1)$. Use `SplQueue` or a moving head index `$head++` for FIFO queues.

#### Complex Database Schemas (Trees, SCD Type 2, JSONB)
* **Question:** How can PostgreSQL enforce at the database level that a product never has two overlapping promotional or pricing intervals (e.g., Nov 1–10 and Nov 5–15)?
  * **Answer:** Use `tstzrange` paired with **`EXCLUDE USING gist (product_id WITH =, valid_range WITH &&)`** (with `btree_gist`). PostgreSQL atomically rejects any insert or update whose range overlaps an existing interval for that `product_id`.

---

## Behavioral & Leadership Questions (Senior / Tech Lead)

In **Senior** and **Tech Lead** interviews, up to 30–40% of the session assesses engineering maturity, decision-making under uncertainty, stakeholder alignment, and production ownership.

---

### The STAR Answer Framework & Delivery Rules

Structure every real-world story around **STAR** (targeting **2–3 minutes** per answer) so you stay crisp and impact-driven:

1. **S — Situation:** Project context, traffic/data scale, business constraints, and the core problem (1–2 sentences).
2. **T — Task:** Your specific ownership area and target metrics (what needed to be fixed, scaled, or delivered).
3. **A — Action:** Concrete steps **you personally took** (alternatives evaluated, trade-offs chosen, how you aligned the team or business). *Say "I proposed / designed / implemented," not only "we did."*
4. **R — Result:** Measurable outcomes (lower `p99` latency, higher conversion, faster TTM, zero repeat incidents) plus lessons learned.

---

### Top 8 Engineering Maturity Questions & Answer Blueprints

#### Production Incident & Post-Mortem
* **Question:** *"Tell me about the most severe production outage caused by your change or within your area of ownership. How did you handle it?"*
* **What It Tests:** Composure under pressure, prioritizing recovery over blame (*Blameless Post-Mortem*), and systemic prevention.
* **Strong Answer Structure:**
  1. **Triage & Mitigation (Stop the Bleeding First):** Immediate rollback or toggling a Feature Flag to restore service within minutes rather than hot-patching live in production.
  2. **Root Cause Analysis:** Inspecting structured logs, Prometheus/Grafana metrics, distributed traces, and query execution plans.
  3. **Action Items (Systemic Guardrails):** Not "be more careful," but automated safeguards—regression tests, SLO burn alerts, and CI gates (PHPStan / Deptrac / migration linters).

#### Pitching Technical Debt & Refactoring to Business Stakeholders
* **Question:** *"How do you convince a Product Manager or executive team to allocate capacity for refactoring or paying down technical debt when product deadlines are tight?"*
* **What It Tests:** Translating technical friction into revenue risk, reliability, and Time-to-Market (TTM).
* **Strong Answer Structure:**
  * Never ask for "two sprints of refactoring for clean code."
  * Translate debt into business impact: *"The current checkout module doubles feature estimates and causes 3 outages per month with direct revenue loss."*
  * Propose incremental execution (**Boy Scout Rule** or **Strangler Fig**) paired with a predictable sprint capacity allocation (e.g., 15–20% for stability and tech debt).

#### Rejecting Over-Engineering (Pragmatism vs Hype)
* **Question:** *"Give an example of an architectural approach you intentionally rejected in favor of a simpler design, even if it was less trendy."*
* **What It Tests:** Engineering pragmatism (KISS, YAGNI) and Total Cost of Ownership (TCO) awareness.
* **Example Answer:** Declining to split a monolith into microservices or introduce Event Sourcing + Kafka for a 4-engineer team at an early product stage. Choosing a well-bounded **Modular Monolith** on PHP 8.x + PostgreSQL with Deptrac layer checks and a Transactional Outbox preserved rapid delivery while keeping future service extraction straightforward.

#### Architectural Disagreements & Team Conflict Resolution
* **Question:** *"Describe a situation where you and another senior engineer or tech lead disagreed on an architectural decision. How did you resolve it?"*
* **What It Tests:** Empathy, data-driven decision-making over ego, and *Disagree and Commit*.
* **Strong Answer Structure:**
  * Move the debate from opinions into an objective comparison matrix (latency, operational complexity, team ramp-up cost, delivery timeline).
  * Run a time-boxed **Spike / PoC** benchmarking both approaches against realistic data volumes.
  * Document the chosen decision and trade-offs in an **ADR (Architecture Decision Record)** so the team commits cleanly without revisiting settled debates months later.

#### Owning a Mistake & Course Correction
* **Question:** *"Tell me about a technical or architectural decision you made yourself that you realized six months later was flawed."*
* **What It Tests:** Intellectual honesty, accountability, and adaptability.
* **Example Answer:** Introducing premature optimization (complex denormalization or multi-key cache invalidation) that increased maintenance burden and caused stale-read bugs. Acknowledged the trade-off openly, simplified the write path, and kept caching strictly on profiler-verified hotspots.

#### Raising Code Quality & Growing Engineers (Mentorship & Code Review)
* **Question:** *"How do you run Code Reviews and mentor Junior/Mid-level engineers without becoming a review bottleneck?"*
* **What It Tests:** Technical leadership, delegation, and scaling engineering standards.
* **Key Points:**
  * Automate mechanical checks in CI: **PHP-CS-Fixer / Pint**, **PHPStan (lvl 8–9)**, **Deptrac**, and automated tests—reserving human review for domain logic, edge cases, architecture, and readability.
  * Label feedback clearly (`[blocker]` vs `[nit]`) so minor style preferences never block delivery.
  * Pair on complex designs, run internal tech talks, and write clear ADR/RFC docs.

#### Navigating Ambiguous Business Requirements
* **Question:** *"Business stakeholders ask for an urgent feature ('we need a discount/notification engine by Friday') with no detailed specification. What do you do?"*
* **What It Tests:** Product sense, discovery questioning, and expectation management.
* **Key Points:**
  * Clarify the underlying business goal and hard constraints (expected RPS, budget, SLA, deadline).
  * Slice scope into an **MVP** deliverable safely by Friday without compromising core invariants, followed by phased iterations.
  * State trade-offs explicitly upfront: *"By Friday we can ship fixed and percentage discounts safely; a dynamic rule builder will take two additional weeks."*

#### Prioritizing During a Production Crisis & Tight Deadline
* **Question:** *"Production is down, a VIP customer has a critical bug, and a major release deadline is hours away. How do you prioritize?"*
* **Key Points:**
  1. **P0 — Stop the Bleeding:** Restore production availability for all users first.
  2. **P1 — Contain & Communicate:** Apply a targeted workaround/fix for the VIP customer and update account/product stakeholders proactively.
  3. **P2 — Protect Release Quality:** Negotiate a scope cut or deadline shift transparently rather than shipping untested code into an unstable environment.

---

### Senior / Tech Lead Engineering Practices Checklist

* **ADR (Architecture Decision Records):** Concise Markdown records in the repo (`docs/adr/001-use-transactional-outbox.md`) capturing context, alternatives considered, decision, and consequences.
* **SLA / SLO / SLI & Error Budget:**
  * **SLI** (Indicator) — measured metric (e.g., percentage of requests `< 200 ms`).
  * **SLO** (Objective) — internal reliability target (e.g., `99.9%` over 30 days).
  * **SLA** (Agreement) — contractual commitment with penalties.
  * **Error Budget** — allowable failure margin (`0.1%`); exhausting it freezes feature releases in favor of reliability work.
* **DORA Metrics (Software Delivery Performance):**
  1. *Deployment Frequency*
  2. *Lead Time for Changes*
  3. *Change Failure Rate*
  4. *Mean Time to Recovery (MTTR)* — primary measure of operational resilience.
