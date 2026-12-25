---
title: "SQL, InnoDB, and Database Optimization"
description: "PostgreSQL and MySQL/InnoDB optimization with PHP: B-Tree/GIN/Clustered indexes, UUIDv7, ACID, PgBouncer pooling, EXPLAIN ANALYZE, isolation levels, zero-downtime migrations, caching, N+1, deadlocks, and keyset pagination."
tags: ["php", "databases", "distributed-systems"]
tracked_components: ["mysql", "mariadb", "postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# SQL, InnoDB, and Database Optimization

## SQL and Database Optimization with PHP

Database expertise (primarily **PostgreSQL** and **MySQL / InnoDB**) is tested just as heavily as PHP itself in Mid-level and Senior interviews.

### Indexing
An index is a separate data structure that accelerates row lookups at the cost of slower writes (`INSERT`, `UPDATE`, `DELETE`) and additional disk space.

* **Index Types & Use Cases:**
  * **B-Tree (Balanced Tree):** Default index type. Optimal for equality (`=`), range scans (`<`, `>`, `BETWEEN`), prefix searches (`LIKE 'abc%'`), and sorting (`ORDER BY`).
  * **Hash Index:** Supports **only** exact equality (`=`). Cannot serve range queries or sorting.
  * **GIN / GiST (PostgreSQL):** GIN accelerates full-text search, arrays, and `JSONB`; GiST handles spatial data and range overlap constraints.
* **Composite Indexes & Leftmost Prefix Rule:**
  * Column order in a composite index is critical: `(status, created_at)` serves both `WHERE status = 'paid'` AND `WHERE status = 'paid' AND created_at > '2026-01-01'`.
  * Conversely, `(created_at, status)` **cannot** efficiently serve a query filtering solely on `status` because `status` is not the leading column.
  * *Rule of Thumb:* Place equality columns (`=`) first and range columns (`>`, `<`, `BETWEEN`) at the end of the index.
* **Covering Index (`Index-Only Scan`):** When every column in `SELECT` and `WHERE` resides inside the index itself (e.g., via `INCLUDE (amount)` in PostgreSQL), the engine never touches the main table Heap.
* **Clustered Index in MySQL InnoDB & `UUIDv4` vs `UUIDv7`:**
  * InnoDB organizes tables physically as a B+Tree sorted by `PRIMARY KEY` (leaf nodes hold the full row data).
  * **Why `UUIDv4` Degrades Inserts:** Random `UUIDv4` values insert into arbitrary B+Tree locations, causing frequent **Page Splits**, disk fragmentation, and `InnoDB Buffer Pool` cache churn.
  * **Fix:** Use auto-increment `BIGINT` or time-ordered **`UUIDv7`** (timestamp in leading bits—inserts append strictly to the right end of the tree).
* **Why `SELECT *` Breaks Covering Indexes:** If an index stores `(category_id, price)` and a query executes `SELECT *`, InnoDB must perform an extra lookup into the clustered index for remaining columns (**Bookmark Lookup**).
* **Why `COUNT(*)` Is Slow in InnoDB:** Due to MVCC versioning, InnoDB does not store an exact global row count in table metadata (concurrent transactions see different snapshots) and must scan the smallest secondary index. Mitigate with counter tables or Redis.

### ACID Principles
* **A — Atomicity:** Transactions execute as "all or nothing." Debiting a card and recording a double-entry ledger row commit together; any failure rolls back both operations—no half-paid charges.
* **C — Consistency:** Transitions the database from one valid state to another while honoring all constraints (`FOREIGN KEY`, `UNIQUE`, `CHECK`, `NOT NULL`).
* **I — Isolation:** Concurrent transactions do not interfere with each other or observe uncommitted intermediate state.
* **D — Durability:** Once `COMMIT` succeeds, data survives power loss (guaranteed by writing to the Write-Ahead Log — **WAL** in PostgreSQL or **Redo Log** in MySQL — before flushing data pages).

### Connection Pooling
* **Problem:** In PostgreSQL, every client connection forks a separate OS process (~5–10 MB RAM plus fork and TLS handshake overhead), and default `max_connections` is **100**. If 200 PHP-FPM workers open direct connections simultaneously, the database crashes with `too many clients already`.
* **Solution:** Deploy an external connection pooler—**[PgBouncer](https://pgbouncer.org)** or **[Odyssey](https://github.com)**—in **Transaction Pooling** mode (assigning a backend DB connection to a PHP worker strictly for the duration of a single transaction rather than the entire HTTP request).
* **Pool Sizing Rules:** Keep the real backend connection pool small (typically `(CPU cores × 2) + disk spindles`), configure short checkout timeouts, and fail fast when saturated instead of queuing stalled PHP workers.

### Execution Plan Analysis (`EXPLAIN ANALYZE`)
* `EXPLAIN` displays only the planner's *estimated* plan based on table statistics.
* `EXPLAIN (ANALYZE, BUFFERS)` **executes the query** and reports actual wall-clock time, actual row counts, and buffer hits/disk reads.
* **Safety Rule:** When profiling `UPDATE` or `DELETE` with `EXPLAIN ANALYZE`, always wrap it inside `BEGIN; EXPLAIN ANALYZE ...; ROLLBACK;` so production data is never modified!
* **Key Red Flags in Plans:**
  * `Seq Scan` on a 10M-row table when fetching a handful of rows—indicates a missing or non-sargable index (e.g., wrapping a column in a function `WHERE LOWER(email) = ...` without a functional expression index).
  * Wide divergence between `rows` (planner estimate) and `actual rows`—stale statistics (run `ANALYZE table_name`).
  * `Sort Method: external merge Disk`—sort spilled to disk because `work_mem` was exceeded.

### Normalization vs Denormalization
* **Normalize for Writes:** Third Normal Form (3NF) eliminates data duplication and update/delete anomalies across the transactional core.
* **Denormalize for Reads:** Clean 3NF works until a dashboard or catalog runs 7-table `JOIN`s on every request. Introduce targeted denormalization (`comments_count` counters, cached summary fields, `MATERIALIZED VIEW`s, or CQRS Read Models) with an explicit consistency strategy.

### Transactions, Isolation Levels, and Race Condition Protection
The SQL standard defines four isolation levels (weakest to strongest): `Read Uncommitted` -> `Read Committed` (PostgreSQL default) -> `Repeatable Read` (MySQL InnoDB default) -> `Serializable`.

* **Classic Bug (`Lost Update`):** Reading a card balance in PHP (`$balance = 100`), subtracting `50`, and writing back `UPDATE cards SET balance = 50`. Under `READ COMMITTED`, two concurrent requests both read `100` and both write `50`—the customer spends 100 while paying only 50.
* **Three Proper Mitigations in PHP:**
  1. **Atomic `UPDATE` with Predicate Guard (`WHERE`):** Best for counters and balances:
     ```sql
     UPDATE cards SET balance = balance - 50 WHERE id = :id AND balance >= 50;
     ```
     Check `$stmt->rowCount()` in PHP: `0` means insufficient funds. No application-level locks needed.
  2. **Pessimistic Locking (`SELECT ... FOR UPDATE`):** Locks the row until transaction commit. Keep transactions ultra-short—**never perform outbound HTTP calls (e.g., to a payment gateway) inside an open database transaction!**
  3. **Optimistic Locking:** Track a `version` column: `UPDATE orders SET status = 'paid', version = version + 1 WHERE id = :id AND version = :oldVersion`.

### Zero-Downtime Schema Migrations
Never alter production schemas manually—use version-controlled migrations (Doctrine Migrations, Laravel Migrations). During rolling deployments, old and new PHP versions run concurrently for several minutes, so schema changes must remain backward-compatible.

**Safe Steps to Add a Non-Nullable Column (`NOT NULL`) Without Table Locks:**
1. **Migration 1:** Add the column as nullable (`NULL`—an instant metadata-only operation in PostgreSQL and modern MySQL).
2. **Code Deploy 1:** Deploy PHP code that dual-writes to both old and new columns.
3. **Backfill:** Run a background script updating historical rows in **small batches** (1,000–5,000 rows with brief pauses) to avoid disk saturation and replication lag.
4. **Migration 2 (Finalize):** Enforce `NOT NULL` without a long `ACCESS EXCLUSIVE` lock (in PostgreSQL, add `CHECK (col IS NOT NULL) NOT VALID` followed by `VALIDATE CONSTRAINT`, or on PostgreSQL 18+ use `ALTER TABLE ... ALTER COLUMN ... SET NOT NULL NOT VALID` + `VALIDATE`).

### Caching Layers

::: info Architectural Foundation
Cache-Aside, Read/Write-Through, Write-Behind, and theoretical defenses against Cache Stampede / Penetration / Avalanche are covered in [Distributed Caching & CDN Topologies](/architecture/theory/02-data-scalability/caching-cdn-topologies). Below are concrete PHP, Laravel, and Redis Lua implementations.
:::

* **Cache-Aside (Lazy Loading):** Application checks Redis/Memcached first; on Cache Miss, queries the database, writes to cache with a **TTL**, and returns the payload.
* **What to Cache:** Only reads that are **both frequent and expensive**. Caching a primary-key lookup `SELECT * FROM users WHERE id = 1` rarely helps because the DB already serves it from RAM in ~0.1 ms.
* **Three Primary Cache Anomalies & Mitigations:**
  1. **Cache Stampede (Thundering Herd):** Mass cache misses when a hot key expires. *Mitigation:* distributed lock (`SET lock_key $uuid NX PX 5000` released atomically by token via Lua) or **XFetch probabilistic early expiration** (`currentTime - delta * beta * log(rand(0, 1)) >= expiry`).
  2. **Cache Penetration:** Queries for non-existent IDs (`id = -1`) bypassing cache straight to DB. *Mitigation:* cache empty/null sentinels with a short TTL or place a **Bloom Filter** in front of cache.
  3. **Cache Avalanche:** Thousands of keys expiring simultaneously (e.g., after a nightly batch import). *Mitigation:* add random **Jitter** to TTLs (`3600 + random_int(0, 300)`).
* **Memcached vs Redis:**
  * **Memcached:** Multi-threaded out of the box with a fixed-chunk **Slab Allocator** (zero external fragmentation)—ideal for simple `GET/SET` caching.
  * **Redis:** Single-threaded command loop with `jemalloc`, rich data structures (`Hashes`, `Sorted Sets`, `Streams`), atomic Lua scripts, and RDB/AOF persistence.

#### High Availability & Horizontal Scaling: Redis Sentinel vs. Redis Cluster

| Dimension | Redis Sentinel | Redis Cluster |
| :--- | :--- | :--- |
| **Primary Goal** | **High Availability (HA)** & automatic failover for a single dataset. | **Horizontal Sharding** + HA across multiple primary shards. |
| **Data Distribution** | Full dataset fits on **one Primary** (replicated asynchronously to Replicas). | Dataset partitioned across **16,384 CRC16 hash slots** (`CRC16(key) mod 16384`) distributed over multiple Primary nodes. |
| **Failover Mechanism** | Quorum of Sentinel processes promotes a Replica and updates clients (`min-replicas-to-write 1` prevents split-brain writes). | Gossip protocol among cluster nodes promotes a failed shard's Replica automatically. |
| **Multi-Key Operations** | Fully supported (`MGET`, `SUNION`, Lua scripts, transactions across any keys). | Allowed **only when all keys map to the exact same hash slot**; otherwise fails with `CROSSSLOT Keys in request don't hash to the same slot`. |

* **Pinning Related Keys with Hash Tags (`{...}`):**
  * When a key contains `{...}`, Redis computes the CRC16 slot **strictly over the substring inside the first `{}` braces**.
  * Example: `user:{42}:profile`, `user:{42}:cart`, and `user:{42}:rate_limit` all hash `{42}` and land on the exact same shard—enabling atomic Lua scripts, `MGET`, and pipelines in Redis Cluster.
  * *Caveat:* Never wrap a low-cardinality or global value in hash tags (e.g., `orders:{global}:2026` or `tenant:{enterprise_1}:*`), as it concentrates all traffic and RAM onto a single shard (*Hot Shard / Key Skew*).

### Backup & Recovery
* **Lesson from the 2017 GitLab Incident:** Five backup/replication pipelines were configured, yet during an actual outage none worked properly—resulting in 6 hours of lost production data.
* **Golden Rules:**
  * A backup does not exist until you have tested restoring it (automated restore drills in isolated environments).
  * Define two SLAs with stakeholders upfront:
    * **RPO (Recovery Point Objective):** Maximum tolerable data loss window (e.g., $\le 5$ minutes -> configure continuous WAL archiving / Point-in-Time Recovery).
    * **RTO (Recovery Time Objective):** Maximum tolerable downtime to restore service availability.

### Solving the N+1 Query Problem in Doctrine ORM and Laravel Eloquent
The **N+1 problem** occurs when code issues 1 query to load a list of $N$ parent entities and then executes $N$ additional queries inside a loop to load related records.

* **In Laravel Eloquent:**
  * *Problem:* `$posts = Post::all(); foreach ($posts as $post) { echo $post->author->name; }` (1 + N queries).
  * *Fix (Eager Loading):* Use `with()` or `load()`:
    ```php
    $posts = Post::with(['author:id,name', 'tags'])->get();
    ```
  * *Application-Level Guard:* Enable `Model::preventLazyLoading(!app()->isProduction());` inside `AppServiceProvider` so Eloquent throws an exception on any accidental lazy load in dev/test environments.
* **In Doctrine ORM:**
  * *Problem:* Accessing a relation proxy `$order->getCustomer()->getEmail()` inside a loop.
  * *Fix:* Explicit `JOIN` + `addSelect()` in DQL / QueryBuilder (Fetch Join) to hydrate both entities in one SQL round-trip:
    ```php
    $orders = $em->createQueryBuilder()
        ->select('o', 'c')
        ->from(Order::class, 'o')
        ->leftJoin('o.customer', 'c')
        ->getQuery()
        ->getResult();
    ```
  * *Critical Doctrine Nuance:* Never combine `FETCH JOIN` with `LIMIT`/`OFFSET` pagination on `OneToMany` associations—Cartesian row multiplication causes `LIMIT` to truncate parent entities! Paginate collections using `Doctrine\ORM\Tools\Pagination\Paginator` or load child relations in a second query by parent ID list (`WHERE order_id IN (...)`).

### Deadlocks
A **Deadlock** happens when two or more transactions wait indefinitely for locks held by one another.

* **Classic Scenario:**
  1. Transaction A updates row `id = 1` (acquiring an exclusive `X-lock` on `1`).
  2. Transaction B updates row `id = 2` (acquiring an `X-lock` on `2`).
  3. Transaction A tries to update `id = 2` and blocks.
  4. Transaction B tries to update `id = 1`—closing the wait cycle.
* **Database Reaction:** The background deadlock detector identifies the cycle (within ~1s in PostgreSQL or instantaneously in InnoDB) and aborts one transaction ("victim") with an error (`SQLSTATE 40P01` in PostgreSQL / `1213 Deadlock found` in MySQL) so the other commits.
* **Prevention & Handling in PHP:**
  1. **Consistent Lock Ordering:** Always lock and update rows in a deterministic order—e.g., sorting IDs ascending (`ORDER BY id ASC`) prior to `SELECT ... FOR UPDATE` or batch `UPDATE`.
  2. **Ultra-Short Transactions:** Keep data prep, validation, and external network calls strictly outside `BEGIN ... COMMIT`.
  3. **Retry Mechanism:** Catch deadlock exceptions at the Application/Command Bus boundary and retry the entire transaction 2–3 times with randomized backoff (Jitter).
* **InnoDB Index Lock Types (Under `REPEATABLE READ`):**
  * **Record Lock:** Locks a specific index record.
  * **Gap Lock:** Locks the gap *between* index records (prevents phantom reads by blocking inserts into that range).
  * **Next-Key Lock:** `Record Lock + Gap Lock` combined—the primary cause of deadlocks during concurrent inserts/updates on non-unique indexes. Switching to **`READ COMMITTED`** disables Gap Locks.
* **Diagnostics in MySQL:** Inspect `SHOW ENGINE INNODB STATUS\G` (`LATEST DETECTED DEADLOCK` section) or enable `innodb_print_all_deadlocks = ON`.

**PHP Retry Implementation**
```php
<?php

declare(strict_types=1);

final class OrderStockRepository
{
    private const MAX_RETRIES = 3;
    private const DEADLOCK_SQLSTATE = '40001';

    public function __construct(private \PDO $pdo) {}

    /**
     * @param array<int, int> $items Map of [productId => quantity]
     */
    public function deductStockWithRetry(array $items): void
    {
        // Sort IDs ascending to enforce consistent lock acquisition order (Lock Ordering)
        ksort($items);
        $attempt = 0;

        while (true) {
            try {
                $this->pdo->beginTransaction();

                $placeholders = implode(',', array_fill(0, count($items), '?'));
                $stmt = $this->pdo->prepare(
                    "SELECT id, stock FROM product_stocks WHERE id IN ({$placeholders}) ORDER BY id ASC FOR UPDATE" ); $stmt->execute(array_keys($items));
                $stocks = $stmt->fetchAll(\PDO::FETCH_KEY_PAIR);

                $updateStmt = $this->pdo->prepare('UPDATE product_stocks SET stock = stock - :qty WHERE id = :id');

                foreach ($items as $productId => $qty) {
                    if (!isset($stocks[$productId]) || $stocks[$productId] < $qty) {
                        throw new \RuntimeException("Insufficient stock for product ID: {$productId}");
                    }
                    $updateStmt->execute(['qty' => $qty, 'id' => $productId]);
                }

                $this->pdo->commit();
                return;
            } catch (\PDOException $e) {
                if ($this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }

                if ($e->getCode() === self::DEADLOCK_SQLSTATE && ++$attempt < self::MAX_RETRIES) {
                    usleep(random_int(10_000, 50_000) * $attempt); // Backoff + Jitter
                    continue;
                }
                throw $e;
            } catch (\Throwable $e) {
                if ($this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }
                throw $e;
            }
        }
    }
}
```

---

### Partitioning vs Sharding
Once a table reaches tens or hundreds of millions of rows, B-Tree indexes exceed RAM (`Buffer Pool`) and `VACUUM`, `ANALYZE`, and backups degrade.

| Dimension | Partitioning | Sharding |
| :--- | :--- | :--- |
| **Data Placement** | Inside a **single database instance** (one logical table split into physical sub-tables/partitions). | Across **multiple independent database servers** (separate PostgreSQL/MySQL instances). |
| **Transparency to PHP** | Full: application queries the parent table, and the database routes to partitions transparently. | Low: requires application-level or proxy routing (Citus, Vitess, ProxySQL) by shard key (`tenant_id`, `user_id`). |
| **Split Strategies** | `RANGE` (by date: `orders_2026_01`), `LIST` (by country/status), `HASH` (modulo ID). | `HASH` (consistent hashing on `user_id`), `RANGE` (customer ranges), Directory-based. |
| **Key Advantages** | **Partition Pruning** (scans only matching partitions) and instant retention drops (`DROP TABLE orders_2023_01` vs heavy `DELETE`). | Linear scaling of write throughput and disk capacity beyond a single node's ceiling. |
| **Primary Trade-Offs** | Unique indexes must include the partition key. | No cross-shard `JOIN`s or local ACID transactions; complex resharding when adding nodes. |

---

### Large-Dataset Pagination: `OFFSET/LIMIT` vs Keyset (Cursor) Pagination

* **Why `OFFSET` Degrades on Deep Pages:**
  `SELECT * FROM events ORDER BY created_at DESC LIMIT 20 OFFSET 1000000` forces the database to read **1,000,020 rows**, sort them, discard the first million, and return 20. Complexity grows linearly—$O(\text{OFFSET} + \text{LIMIT})$—and concurrent inserts shift offsets, causing duplicate or skipped items for users.
* **Solution — Keyset / Cursor Pagination (Seek Method):**
  Instead of a page number, the client passes a cursor encoding the sort column values of the last received row (e.g., `last_created_at` and `last_id` as a deterministic tie-breaker):

```sql no-verify
-- Requires composite index: CREATE INDEX idx_events_cursor ON events (created_at DESC, id DESC);
SELECT id, title, created_at
FROM events
WHERE (created_at, id) < (:last_created_at, :last_id)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

* **Advantages of Keyset Pagination:**
  * Consistent logarithmic $O(\log N)$ latency even millions of rows deep (Index Seek instead of scanning discarded rows).
  * No drifting duplicates when new rows are inserted at the top of the feed.
  * *Only Limitation:* Cannot jump directly to an arbitrary page #542—ideal for infinite scroll, mobile feeds, REST/GraphQL cursors, and batch exports.
