---
title: "PostgreSQL and MySQL Physics Under Highload (MVCC, Bloat, Replication Lag, HA)"
description: "Database internals under highload: PostgreSQL Heap vs MySQL InnoDB Undo Log MVCC, Autovacuum and XID wraparound, PostgreSQL 18 AIO/uuidv7/Skip Scan, Read-Your-Own-Writes, and Patroni HA."
tags: ["php", "databases", "distributed-systems"]
tracked_components: ["postgres", "mysql", "mariadb"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# PostgreSQL and MySQL Physics Under Highload (MVCC, Bloat, Replication Lag, HA)

Senior-level interviews on highload architectures test your understanding of database storage internals: how multi-version concurrency control works, how dead tuples are reclaimed, how replication lag affects consistency, and how automated failover prevents split-brain.

::: info Architectural Foundation
CAP and PACELC theorems, consistency models (Linearizability, Causal, Eventual), quorums ($R + W > N$), Raft consensus, and Consistent Hashing with virtual nodes are covered in [CAP, PACELC & Consistency Models](/architecture/theory/01-distributed-fundamentals/cap-pacelc-consistency), [Replication, Quorums & Consensus](/architecture/theory/01-distributed-fundamentals/consensus-replication), and [Partitioning, Sharding & Consistent Hashing](/architecture/theory/02-data-scalability/partitioning-sharding-routing).
:::

---

## How MVCC Works: PostgreSQL vs MySQL (InnoDB)

**MVCC (Multi-Version Concurrency Control)** ensures readers never block writers and writers never block readers. However, PostgreSQL and MySQL implement MVCC very differently on disk:

| Dimension | PostgreSQL | MySQL (InnoDB) |
| :--- | :--- | :--- |
| **Where Old Row Versions Live** | Directly inside the main table (**Heap**) alongside current row versions (append-only model on `UPDATE`). | Inside a dedicated **Undo Log** tablespace; the clustered table stores only the latest version plus a `DB_ROLL_PTR` pointer to the Undo Log version chain. |
| **System Version Metadata** | `xmin` (transaction ID that inserted the tuple) and `xmax` (transaction ID that deleted/updated it). | `DB_TRX_ID` (ID of last modifying transaction) and `DB_ROLL_PTR` (roll pointer to prior version). |
| **Behavior on `UPDATE`** | Writes a **new physical tuple copy** in the Heap and updates **all** secondary indexes on the table (unless HOT — Heap-Only Tuple — applies). | Updates the row in place if row size does not grow, copying the prior version to the Undo Log. Secondary indexes remain untouched if indexed columns did not change. |
| **Highload Side Effect** | **Table & Index Bloat** (disk file growth from dead tuples) requiring continuous background `VACUUM`. | **Undo Log growth** and slow long-running `SELECT` queries under `REPEATABLE READ` (must traverse long Undo Log version chains). |

---

## Autovacuum, Table Bloat, and Transaction ID Wraparound (PostgreSQL)

### 1. Why `VACUUM` Exists & How Bloat Happens
* On `UPDATE` or `DELETE` in PostgreSQL, old row versions (*dead tuples*) are not immediately removed from disk—they are marked with `xmax` and remain visible to older concurrent transactions.
* **The `autovacuum` Background Worker:**
  1. Marks dead tuple space as reusable for future writes in the Free Space Map (**FSM**). *Important: standard `VACUUM` does not shrink disk files or return space to the OS—that requires a table-locking `VACUUM FULL` or online **`pg_repack`**.*
  2. Updates the **Visibility Map**, enabling fast `Index-Only Scan` execution.
  3. Refreshes planner statistics (`ANALYZE`).
* **Autovacuum's #1 Enemy:** Long-lived open transactions (especially forgotten **`idle in transaction`** sessions leaked by a PHP script or a long `pg_dump` running against the primary). While an old transaction remains open, `autovacuum` cannot reclaim any row versions deleted after that transaction started—causing rapid **Bloat** and forcing queries to scan gigabytes of dead pages.
  * *Safeguard:* Always configure `idle_in_transaction_session_timeout = '30s'` in PostgreSQL.

### 2. Transaction ID Wraparound (XID Wraparound)
* PostgreSQL's transaction counter (`XID`) is a **32-bit circular integer** (~4.2 billion transactions: 2 billion in the past, 2 billion in the future).
* To prevent old rows from appearing "in the future" and vanishing from query snapshots, `autovacuum` periodically **freezes (`FREEZE`)** old rows (setting a header flag marking them visible to all transactions).
* If `autovacuum` falls behind under sustained write load and XID approaches exhaustion, PostgreSQL halts all writes with `ERROR: database is not accepting commands to avoid wraparound data loss`—one of the most severe operational outages in PostgreSQL.

---

## Modern PostgreSQL Core Features (18+): Asynchronous I/O, `uuidv7()`, and Skip Scan

Demonstrating familiarity with recent PostgreSQL core advances stands out in highload database interviews:

1. **Asynchronous I/O Subsystem (`io_method = io_uring`):**
   * Historically, PostgreSQL relied on synchronous `pread` syscalls and the OS page cache.
   * PostgreSQL 18 introduces a native **Asynchronous I/O (AIO)** subsystem supporting Linux **`io_uring`**, dispatching batches of non-blocking NVMe page reads—accelerating `Seq Scan`, `Bitmap Heap Scan`, and background `VACUUM` by 2–3x in cloud storage environments.
2. **Native `uuidv7()` in Core:**
   * `uuidv7()` is built directly into PostgreSQL without external extensions, generating time-ordered millisecond-precision UUIDs that eliminate B-Tree index fragmentation and *Page Splits* on high-rate inserts.
3. **B-Tree Index Skip Scan:**
   * Given a composite index `(tenant_id, status, created_at)`, when a query filters only on `status` (skipping a low-cardinality leading `tenant_id` column), the planner can execute an **Index Skip Scan**, jumping across distinct leading values rather than falling back to a full sequential scan.

---

## Replication, Replication Lag, and Read-Your-Own-Writes

In highload architectures, read traffic (`SELECT`) is offloaded onto **Read Replicas** (PostgreSQL Streaming Replication / MySQL Async or Semi-Sync Replication), while writes (`INSERT`/`UPDATE`/`DELETE`) go strictly to the **Primary (Master)**.

### 1. Synchronous vs Asynchronous Replication
* **Asynchronous (Default):** The Primary commits the transaction (`COMMIT`) and acknowledges the PHP app immediately without waiting for replicas. *Pro:* minimal write latency. *Con:* if the Primary crashes abruptly, recent milliseconds/seconds of transactions may be lost, and replicas experience **Replication Lag**.
* **Synchronous (or Quorum-Based):** The Primary waits for WAL flush confirmation from at least one synchronous replica before replying to the client. *Pro:* zero data loss (RPO = 0). *Con:* every write transaction incurs extra network RTT latency to the replica.

### 2. Solving Replication Lag in PHP (`Read-Your-Own-Writes`)
* **Scenario:** A user creates an order (`POST /orders` -> written to Primary), and the frontend immediately redirects (`GET /orders/123` -> routed to a Read Replica before WAL arrives). The user gets `404 Not Found`!
* **Four Proven Architectural & PHP Mitigations:**
  1. **Sticky Session to Primary After Writes (`Read-Your-Own-Writes`):** After any mutating request (`POST`/`PUT`/`DELETE`), set a `last_write_at = now()` flag in Redis or a cookie for 3–5 seconds. During that window, the connection router sends all `GET` queries for that user strictly to the **Primary**, reverting to replicas afterward.
  2. **WAL LSN (Log Sequence Number) / GTID Tracking:** After `COMMIT`, the Primary returns its WAL position (`pg_current_wal_lsn()`). Before reading from a replica, the app checks whether the replica has replayed up to that LSN (`pg_last_wal_replay_lsn() >= :lsn`); if not, it falls back to the Primary.
  3. **Pin Critical Reads to Primary:** Always read payment confirmations, wallet balances, and checkout state from the Primary; reserve replicas for catalogs, search, reviews, and reporting.
  4. **Optimistic UI:** Render newly submitted state directly from local client state instead of issuing an immediate follow-up `GET`.

---

## High Availability (HA) and Failover: Patroni

A single database node is a Single Point of Failure (SPOF). Automated failover to a healthy replica relies on cluster orchestrators:
* **PostgreSQL:** **[Patroni](https://readthedocs.io)** + a Raft-backed distributed KV store (**etcd** or **Consul**) + connection router/load balancer (**HAProxy** / **PgBouncer**).
* **MySQL:** **MySQL InnoDB Cluster (Group Replication)** or **Orchestrator** + **ProxySQL**.

### How Patroni Prevents Split-Brain
* **The Split-Brain Hazard:** If a network partition isolates a replica from the Primary while the Primary is still alive and accepting writes, and the replica promotes itself to Primary, two writable primaries diverge irreversibly.
* **Leader Lease in `etcd`:**
  * The active Primary must renew its leader key (TTL Lease) every few seconds against the **etcd** quorum (at least 3 nodes across Availability Zones).
  * If the Primary loses quorum connectivity with `etcd`, it **demotes itself to Read-Only immediately** (or reboots via watchdog), even if its hardware is healthy.
  * Only after the `etcd` TTL lease expires can the most up-to-date replica win leader election, promote to Primary, and trigger HAProxy to route write traffic to the new leader (typical end-to-end failover takes **5–15 seconds**).

---

## Tricky Database Physics Interview Questions

* **Question 1: A PostgreSQL table has 10 indexes. How badly does updating an unindexed `last_login_at` column degrade write throughput, and how do you optimize it?**
  * *Explanation:* A standard `UPDATE` writes a new tuple version on a different heap page, forcing PostgreSQL to insert new index entries across **all 10 indexes** (Write Amplification). However, if the new version fits onto the **exact same 8 KB Heap page** and no indexed column changed, PostgreSQL triggers **HOT (Heap-Only Tuple)**—skipping all index updates completely! To maximize HOT updates on write-heavy tables, configure `ALTER TABLE users SET (fillfactor = 80);`, reserving 20% free space per page.
* **Question 2: Why do PDO prepared statements (`PDO::ATTR_EMULATE_PREPARES = false`) and `SET LOCAL` break when using PgBouncer in `Transaction Pooling` mode?**
  * *Explanation:* Under `Transaction Pooling`, consecutive statements or transactions from one PHP worker may be assigned to **different** backend PostgreSQL connections. Server-side `PREPARE` statements are scoped to a single PostgreSQL backend session and fail on another backend with `prepared statement "..." does not exist`. *Fix:* **PgBouncer 1.21+** adds native protocol-level prepared statement support (`max_prepared_statements > 0`), and `SET LOCAL` must execute strictly inside an explicit `BEGIN ... COMMIT` block (where PgBouncer pins the same backend connection until transaction completion).
