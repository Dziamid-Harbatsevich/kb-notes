---
title: "System Design Case Studies and Decision Matrix"
description: "Applied Senior/Staff System Design case studies on PHP 8.6 / PostgreSQL / Redis (Ticket Booking & Flash Sales, Multi-Tenant Billing & Wallet, Distributed Delayed Job Scheduler, High-Volume Notification System) plus the System Design Decision Matrix."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# System Design Case Studies and Decision Matrix

::: info Architectural Foundation
The universal 45-minute interview framework, CPU/RAM/NVMe/Network latency table, and 9 classic System Design case studies (URL Shortener, Rate Limiter, News Feed, Chat, Crawler, Video Streaming, Geospatial H3, AI RAG Gateway, Cloud File Sync) live in [System Design: 45-Minute Playbook & Case Studies](/architecture/system-design/). Below are applied case studies tailored to the PHP 8.6 / PostgreSQL / Redis stack.
:::

## System Design Case Study: Highload Ticket Booking & Flash Sale System

A Senior-level architectural walkthrough (Ticket Booking / Flash Sale System) on the PHP stack combining race-condition protection (Zero Overselling), Redis Lua, Sorted Sets for TTL reservations, Transactional Outbox, idempotency, and compensating Saga transactions.

---

### Requirements & Constraints

* **Scenario:** Ticket sales launch for a major concert or limited flash sale (10,000 seats/items).
* **Traffic Profile:** Initial 60-second spike up to **15,000 RPS** reading seat maps/availability and **3,000 RPS** submitting reservation attempts.
* **Hard Business Constraints:**
  1. **Zero Overselling:** Never sell more inventory than available or assign the same seat to two users simultaneously.
  2. **10-Minute Reservation TTL:** Unpaid reservations expire automatically after 10 minutes, returning inventory to the available pool.
  3. **Fault Tolerance:** The external payment gateway may respond slowly (up to 15 seconds) or emit duplicate payment webhooks.

---

### Visual Diagram, Capacity Estimation & Evolution

* **Capacity Estimation (30 sec):**
  * **Traffic:** 15,000 RPS reading seat availability + 3,000 RPS reservation writes at peak.
  * **Memory (Redis):** 10,000 tickets + 50,000 reservations at \(\sim 500\text{ bytes} \approx \mathbf{30\text{ MB RAM}}\).
* **Architecture Evolution:**
  * *Up to 200 RPS:* A single PostgreSQL node with a short atomic `UPDATE seats SET status = 'RESERVED' ... WHERE status = 'FREE'` suffices.
  * *3,000+ RPS:* Single-node PostgreSQL hits row-lock contention -> offload hot inventory reservations to **Redis Lua** and smooth order creation via a message broker.

```text
[ Clients (15k Read / 3k Write RPS) ]
                 │
                 ▼
┌─────────────────────────────────────────┐
│ API Gateway / Nginx (Rate Limit + TLS)  │
│  ├─ GET /seats ──► CDN Microcache (1s)  │ ◄── Absorbs 95% of Read traffic
│  └─ POST /book ──► FrankenPHP Workers   │
└────────────────────────┬────────────────┘
                         │ 1. Lua script (atomic reserve + ZSET TTL 10 min)
                         ▼
          ┌─────────────────────────────┐
          │   Redis Cluster (In-Memory) │◄── 3. Background Poller every 1s
          └──────────────┬──────────────┘    (ZRANGEBYSCORE -> release tickets)
                         │ 2. HTTP 202 + event to broker
                         ▼
          ┌─────────────────────────────┐
          │    RabbitMQ / Kafka Bus     │
          └──────────────┬──────────────┘
                         │ 4. Async order persistence
                         ▼
          ┌─────────────────────────────┐
          │ PostgreSQL (ACID + Outbox)  │◄── 5. Payment webhook (Saga Refund
          └─────────────────────────────┘    if reservation expired in Redis)
```

---

### High-Level Architecture

Writing 3,000 RPS directly to MySQL/PostgreSQL with pessimistic locks (`SELECT ... FOR UPDATE`) degrades the database due to lock queues and connection pool saturation. We split the architecture into a **hot in-memory reservation tier** and a **durable ACID ledger tier**:

1. **Edge & API Gateway (Nginx / Caddy + FrankenPHP Worker Mode):**
   * TLS termination, IP / `user_id` rate limiting, and bot filtering.
   * Running PHP in Worker Mode (FrankenPHP or RoadRunner) eliminates per-request framework bootstrap overhead.
   * Edge microcaching on Nginx/CDN (`Cache-Control: public, max-age=1, stale-while-revalidate=2`) absorbs 15,000 read RPS without hitting PHP workers.
2. **Hot Inventory Tier (Redis Cluster):**
   * Stores live inventory counters (`event:{id}:stock`), reservation hashes (`booking:{uuid}`), and an expiration index (`ZSET booking_expirations`).
   * All stock checks, idempotency guards, and state transitions execute atomically via **Lua scripts**.
3. **Asynchronous Event Bus (RabbitMQ / Apache Kafka):**
   * Upon a successful Redis reservation, the API immediately returns `202 Accepted` (reservation valid for 10 minutes) and publishes an order-creation event.
4. **Transactional Core (PostgreSQL / MySQL InnoDB + PgBouncer):**
   * Persists `bookings`, `payments`, `processed_messages` (idempotency table), and `outbox_messages`.

---

### Critical Component Deep Dive

#### Step A. Atomic Reservation & Duplicate Protection (Redis Lua)
When clicking "Reserve," the client sends a frontend-generated `Idempotency-Key` (UUIDv7). PHP invokes a Redis Lua script (executing single-threaded in ~0.1 ms):
* Checks `EXISTS idemp:{key}` (if the user double-clicked, returns the existing reservation immediately).
* Checks remaining stock `GET event:{id}:stock >= qty`.
* Decrements stock (`DECRBY`), writes the reservation hash (`HSET booking:{uuid} status RESERVED ...`), and registers the UUID in a **Sorted Set** (`ZADD booking_expirations <expires_at_ts> <booking_uuid>`).

#### Step B. Async Order Persistence & Transactional Outbox
A queue worker consumes the broker event and within **one local ACID database transaction**:
1. Inserts `message_id` into `processed_messages` (`ON CONFLICT DO NOTHING`—deduplicating broker redeliveries).
2. Creates the `bookings` row in `PENDING_PAYMENT` state.
3. Appends a `BookingCreated` event to `outbox_messages` (for email/push notifications and analytics).

#### Step C. Payment Capture & TTL Expiration Race Guard
* **Critical Race Condition:** A user initiates payment at 9m 58s. The payment gateway delivers a capture webhook at 10m 05s—just after the expiration worker marked the reservation `EXPIRED` and returned the seat to inventory!
* **Resolution via Redis Lua State Machine:**
  1. Every second, a background poller queries expired entries (`ZRANGEBYSCORE booking_expirations 0 <now>`) and runs a cancellation Lua script that transitions status from `RESERVED` to `EXPIRED` and restores stock (`INCRBY`) **only if the current Redis status is still `RESERVED`**.
  2. When receiving a payment webhook, PHP first runs a payment-confirmation Lua script transitioning status from `RESERVED` to `PAID` **only if the reservation has not expired**. If the script returns `ALREADY_EXPIRED`, the system does not confirm the booking—instead, it triggers a **compensating transaction (Refund)** via the payment gateway (**Saga** pattern).

---

### PHP 8.2+ & Redis Lua Implementation (TTL Expiration & Payment Confirmation)

```php
<?php

declare(strict_types=1);

final readonly class BookingLifecycleService
{
    public function __construct(private \Redis $redis) {}

    /**
     * Atomically confirms reservation payment in Redis prior to DB persistence.
     * Prevents race conditions against the background TTL expiration worker.
     *
     * @return string 'PAID' | 'ALREADY_PAID' | 'EXPIRED_OR_NOT_FOUND'
     */
    public function confirmPaymentInRedis(string $bookingUuid): string
    {
        $luaScript = <<<'LUA'
            local bookingKey = KEYS[1]
            local expZsetKey = KEYS[2]
            local bookingId  = ARGV[1]

            local status = redis.call('HGET', bookingKey, 'status')
            if not status or status == 'EXPIRED' then
                return 'EXPIRED_OR_NOT_FOUND'
            end

            if status == 'PAID' then
                return 'ALREADY_PAID'
            end

            -- Atomically transition reservation to PAID and remove from TTL expiration queue
            redis.call('HSET', bookingKey, 'status', 'PAID')
            redis.call('ZREM', expZsetKey, bookingId)

            return 'PAID'
        LUA;

        return (string) $this->redis->eval(
            $luaScript,
            ["booking:{$bookingUuid}", 'booking_expirations', $bookingUuid],
            2
        );
    }

    /**
     * Atomically expires an unpaid reservation and returns tickets to inventory
     * strictly if the user has not completed payment.
     */
    public function expireBookingIfUnpaid(string $bookingUuid): bool
    {
        $luaScript = <<<'LUA'
            local bookingKey = KEYS[1]
            local expZsetKey = KEYS[2]
            local bookingId  = ARGV[1]

            local status = redis.call('HGET', bookingKey, 'status')
            if status ~= 'RESERVED' then
                -- Already PAID or canceled earlier — clean up ZSET entry only
                redis.call('ZREM', expZsetKey, bookingId)
                return 0
            end

            local eventId  = redis.call('HGET', bookingKey, 'event_id')
            local qty      = tonumber(redis.call('HGET', bookingKey, 'qty') or '0')
            local stockKey = 'event:' .. eventId .. ':stock'

            -- Transition to EXPIRED, restore stock, and remove from ZSET
            redis.call('HSET', bookingKey, 'status', 'EXPIRED')
            redis.call('INCRBY', stockKey, qty)
            redis.call('ZREM', expZsetKey, bookingId)

            return 1
        LUA;

        return (int) $this->redis->eval(
            $luaScript,
            ["booking:{$bookingUuid}", 'booking_expirations', $bookingUuid],
            2
        ) === 1;
    }
}
```

---

### Trade-Offs, Fault Tolerance & Interviewer Questions

* **What happens if the Redis primary node crashes?**
  * Enable **AOF (`appendfsync everysec`)** persistence plus Master-Replica replication with automated failover (Redis Sentinel / Cluster).
  * To recover any sub-second window lost on sudden power failure, run a **Reconciliation** warmup job on boot that recomputes live Redis stock from PostgreSQL (`total_tickets - COUNT(bookings WHERE status IN ('PENDING_PAYMENT', 'PAID'))`).
* **Why use `Redis ZSET` for reservation expirations instead of Redis `Keyspace Notifications`?**
  * Redis Pub/Sub for Keyspace Notifications delivers **At-most-once** ("fire and forget"): if PHP workers are restarting when a key expires, the expiration event is lost forever and inventory leaks permanently. Storing expiration timestamps in a `ZSET` guarantees the poller eventually processes every entry with `score < now()` under **At-least-once** semantics.

---

## System Design Case Study: Multi-Tenant Billing & Wallet System

A Senior/Staff architectural walkthrough on the PHP + PostgreSQL/MySQL stack testing strict ACID financial consistency, double-entry bookkeeping, and multi-tenant data isolation.

---

### Requirements & Constraints

* **Functional:**
  * Multi-tenant support (merchants/companies), each holding accounts in multiple currencies (`BYN`, `USD`, `EUR`).
  * Operations: Deposit, Charge, Account-to-Account Transfer, Hold/Authorization (`Hold -> Capture / Release`), and Refund.
  * Full auditability: every balance change must be provable from immutable transaction history.
* **Non-Functional:**
  * **Zero Lost Money / Strict Consistency:** No eventual consistency for balances—strict ACID only.
  * **Idempotency:** Retrying a request with the same `Idempotency-Key` must return the original outcome without double-charging.
  * **Multi-Tenant Isolation:** Zero cross-tenant data leakage across both application code and database layers.
  * **Throughput:** 1,000–2,000 financial transactions per second, with bursts on hot accounts (such as a platform fee collection account).

---

### Visual Diagram, Capacity Estimation & Evolution

* **Capacity Estimation (30 sec):**
  * **Traffic:** 2,000 TPS (writes) \(\implies 4\,000\text{ INSERT/s}\) into `ledger_entries` (2 entries per transfer: `DEBIT` and `CREDIT`).
  * **Storage (PostgreSQL):** \(2\,000\text{ tx/s} \times 10^5\text{ s/day} \approx 200\text{M tx/day} \approx \mathbf{60\text{ GB/day}} \implies\) mandatory monthly/daily partitioning on `ledger_entries`.
* **Architecture Evolution:**
  * *Up to 200 TPS:* Single PostgreSQL node + `SELECT ... FOR UPDATE` with ascending account ID sorting (`ORDER BY id ASC`).
  * *2,000+ TPS with Hot Accounts:* Add **Account Sharding** (splitting platform fee accounts into N sub-accounts) and declarative partitioning on ledger entries.

```text
[ Internal Services / Payment Gateways (Idempotency-Key) ]
                             │
                             ▼
            ┌─────────────────────────────────┐
            │    Billing API (FrankenPHP)     │
            └────────────────┬────────────────┘
                             │ ACID transaction (SET LOCAL tenant_id for RLS)
                             ▼
┌─────────────────────────────────────────────────────────┐
│ PostgreSQL Primary + PgBouncer (Transaction Pooling)    │
│  ├─ 1. INSERT ledger_transactions (ON CONFLICT DO NOTHING)│
│  ├─ 2. SELECT accounts ... ORDER BY id ASC FOR UPDATE   │ ◄── Deadlock prevention
│  ├─ 3. INSERT ledger_entries (DEBIT / CREDIT, append-only)│
│  ├─ 4. UPDATE accounts.balance (sub-accounts for Hot Acc)│
│  └─ 5. INSERT outbox_messages ──► Kafka (Webhooks/Reports)│
└─────────────────────────────────────────────────────────┘
```

---

### Data Model: Double-Entry Bookkeeping

The #1 rule of financial system design: **never store a mutable `balance` column updated via `UPDATE accounts SET balance = balance - 100` without an immutable ledger**.

Apply **Double-Entry Bookkeeping**:
* Every financial transaction has a **Debit** (source of funds) and a **Credit** (destination of funds). The sum of all entries inside a transaction always equals **0** (stored in minor currency units—cents/kopecks—as `BIGINT`, never `FLOAT`!).
* **Core Tables (with mandatory `tenant_id` on every table):**
  1. `accounts (id, tenant_id, owner_id, currency, balance, hold_balance, version)` — materialized current balance snapshot for fast reads and row locking.
  2. `ledger_transactions (id, tenant_id, idempotency_key, type, status, created_at)` — transaction header (`UNIQUE (tenant_id, idempotency_key)`).
  3. `ledger_entries (id, tenant_id, transaction_id, account_id, amount_minor, direction, created_at)` — immutable (`append-only`) journal entries (`DEBIT` / `CREDIT`).
  4. `outbox_messages` — Transactional Outbox table for webhooks, notifications, and analytics.

---

### Critical Component Deep Dive

#### Component A. Multi-Tenant Isolation
* **Application Layer (PHP):** Middleware extracts `tenant_id` from the JWT/API key and populates `TenantContext`. All repositories explicitly accept `TenantId` in method signatures (no hidden global state that could bleed across requests in Swoole/FrankenPHP).
* **Database Layer (PostgreSQL Row-Level Security — RLS):** Enforce a second defense layer via **RLS** policies (`CREATE POLICY tenant_isolation ON accounts USING (tenant_id = current_setting('app.current_tenant_id')::uuid)`), setting the session variable per transaction via `SET LOCAL app.current_tenant_id = '...'`. Even if an engineer forgets `WHERE tenant_id = ?`, PostgreSQL blocks cross-tenant row visibility.

#### Component B. Transfers & Deadlock Prevention (Lock Ordering)
When transferring funds from Account A to Account B, both rows must be locked (`SELECT ... FOR UPDATE`) to validate balances and prevent concurrent overdrafts:
1. **Deterministic Account ID Sorting:** Always sort `account_id`s in ascending lexicographical/numeric order (`sort($accountIds)`) before locking. If Account A transfers to B while B simultaneously transfers to A, both transactions lock the lower ID first—making **deadlocks mathematically impossible**.
2. **Two-Step Hold (`Hold -> Capture / Release`):** On order checkout, increment `hold_balance` (verifying `balance - hold_balance >= amount`); once the external gateway confirms capture, deduct both (`balance -= amount`, `hold_balance -= amount`).

#### Component C. Hot Account Contention
* **Problem:** If 1,000 purchases per second credit a 5% platform fee into a single shared platform account (`platform_revenue_account`), all 1,000 transactions serialize behind `FOR UPDATE` on that single row, capping throughput at ~50–100 TPS.
* **Solution — Account Sharding (Sub-Accounts):**
  * Partition the hot system account into $N$ sub-accounts (e.g., `platform_revenue_0` ... `platform_revenue_15`).
  * On each fee credit, PHP picks a random bucket `random_int(0, 15)`, spreading lock contention 16x.
  * Total platform balance is computed via `SUM(balance)` across all 16 sub-accounts (or consolidated periodically by a background worker).

---

### PHP 8.2+ & PDO Transfer Core Implementation

```php
<?php

declare(strict_types=1);

final readonly class WalletTransferService
{
    public function __construct(private \PDO $pdo) {}

    public function transfer(
        string $tenantId,
        string $idempotencyKey,
        string $fromAccountId,
        string $toAccountId,
        int $amountMinor,
    ): string {
        if ($amountMinor <= 0 || fromAccountId === toAccountId) {
            throw new \InvalidArgumentException('Invalid transfer parameters.');
        }

        $this->pdo->beginTransaction();
        try {
            // 1. Enable PostgreSQL RLS isolation for the active transaction
            $this->pdo->exec('SET LOCAL app.current_tenant_id = ' . this->pdo->quote(tenantId));

            // 2. Enforce idempotency via unique index (tenant_id, idempotency_key)
            $txId = $this->generateUuidV7(); $stmt = $this->pdo->prepare( 'INSERT INTO ledger_transactions (id, tenant_id, idempotency_key, type, status) VALUES (:id, :tenant, :key, :type, :status) ON CONFLICT (tenant_id, idempotency_key) DO NOTHING' ); $stmt->execute([
                'id'     => $txId,
                'tenant' => $tenantId,
                'key'    => $idempotencyKey,
                'type'   => 'TRANSFER',
                'status' => 'COMPLETED',
            ]);

            if ($stmt->rowCount() === 0) {
                // Duplicate request: return existing transaction ID
                existing = this->pdo->prepare(
                    'SELECT id FROM ledger_transactions WHERE tenant_id = :tenant AND idempotency_key = :key'
                );
                $existing->execute(['tenant' => $tenantId, 'key' => $idempotencyKey]); $this->pdo->commit();
                return (string) $existing->fetchColumn();
            }

            // 3. Deterministic row locking in ascending ID order (prevents deadlocks)
            $sortedIds = [fromAccountId, toAccountId];
            sort($sortedIds);

            $lockStmt = $this->pdo->prepare( 'SELECT id, currency, balance, hold_balance FROM accounts WHERE id IN (:id1, :id2) ORDER BY id ASC FOR UPDATE' ); $lockStmt->execute(['id1' => sortedIds, 'id2' => sortedIds]);
            accounts = lockStmt->fetchAll(\PDO::FETCH_UNIQUE | \PDO::FETCH_ASSOC);

            $from = $accounts[$fromAccountId] ?? throw new \DomainException('Source account not found.');
            $to   = $accounts[$toAccountId]   ?? throw new \DomainException('Destination account not found.');

            if ($from['currency'] !== $to['currency']) {
                throw new \DomainException('Account currency mismatch.');
            }
            if (($from['balance'] - $from['hold_balance']) < $amountMinor) {
                throw new \DomainException('Insufficient available funds.');
            }

            // 4. Write paired double-entry ledger rows and update materialized balances
            entryStmt = this->pdo->prepare(
                'INSERT INTO ledger_entries (id, tenant_id, transaction_id, account_id, amount_minor, direction)
                 VALUES (:id, :tenant, :tx, :acc, :amount, :dir)'
            );
            $entryStmt->execute(['id' => $this->generateUuidV7(), 'tenant' => tenantId, 'tx' => txId, 'acc' => fromAccountId, 'amount' => -amountMinor, 'dir' => 'DEBIT']);
            $entryStmt->execute(['id' => $this->generateUuidV7(), 'tenant' => tenantId, 'tx' => txId, 'acc' => toAccountId, 'amount' => amountMinor,  'dir' => 'CREDIT']);

            $this->pdo->prepare('UPDATE accounts SET balance = balance - :amt, version = version + 1 WHERE id = :id')
                ->execute(['amt' => $amountMinor, 'id' => $fromAccountId]); $this->pdo->prepare('UPDATE accounts SET balance = balance + :amt, version = version + 1 WHERE id = :id')
                ->execute(['amt' => amountMinor, 'id' => toAccountId]);

            $this->pdo->commit();
            return $txId;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) { $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    private function generateUuidV7(): string
    {
        return bin2hex(random_bytes(16)); // In production: symfony/uid Uuid::v7()->toRfc4122()
    }
}
```

---

### Scaling & Operations Trade-Offs

* **Partitioning `ledger_entries`:** Ledger tables grow indefinitely (hundreds of millions of rows). Partition declaratively by `RANGE (created_at)` (monthly) or `HASH (tenant_id)` to keep active B-Tree indexes resident in RAM and accelerate statement queries.
* **Tenant-Based Sharding:** When exceeding a single database cluster's write capacity, tenants shard cleanly across independent physical databases (keyed by `tenant_id` via Citus or application-level routing), since cross-tenant transfers are rarely needed.
* **Nightly Reconciliation Job:** A background audit worker verifies `accounts.balance` against `SELECT SUM(amount_minor) FROM ledger_entries WHERE account_id = ?`, guaranteeing zero ledger drift.

---

## System Design Case Study: Distributed Delayed Job Scheduler

A Senior-level architectural walkthrough on the PHP + PostgreSQL + Redis + Kafka/RabbitMQ stack testing fault-tolerant delayed job scheduling across tens of millions of tasks with 1–2 second firing accuracy, deduplication, and horizontally scaled workers.

---

### Requirements & Constraints

* **Functional:**
  * Schedule one-off tasks for an arbitrary timestamp (`run_at`: 5 seconds, 2 hours, or 30 days ahead).
  * Support recurring schedules (Cron expressions) and one-time triggers (reminders, unpaid order cancellations, webhook retries).
  * Allow canceling (`cancel`) or rescheduling (`reschedule`) pending tasks prior to execution.
  * Guarantee **At-least-once** delivery + **Idempotency** (never lose a job on worker crash, and never execute the same job concurrently on two workers).
* **Non-Functional:**
  * **Scale:** Up to **50 million** active pending jobs stored simultaneously; peak dispatch rate up to **5,000 jobs/sec**.
  * **Accuracy (Latency):** Drift between `run_at` and actual start time \(\le \mathbf{1\text{–}2\text{ seconds}}\).
  * **Horizontal Scaling:** Dozens of stateless scheduler nodes with No Single Point of Failure (No SPOF).

---

### Visual Diagram, Capacity Estimation & Evolution

* **Capacity Estimation (30 sec):**
  * **Database Storage:** \(50 \times 10^6\text{ jobs} \times 1\text{ KB} \approx \mathbf{50\text{ GB}}\) on PostgreSQL disk.
  * **Hot Window (Redis):** Load only the next 5 minutes of due jobs (~1.5M IDs at \(64\text{ bytes} \approx \mathbf{100\text{ MB RAM}}\)), sharded across 16 buckets (`~310 ops/sec` per bucket).
* **Architecture Evolution:**
  * *Up to 10,000 jobs:* Standard framework delayed queues (`Job::dispatch()->delay(...)` in Laravel Horizon / `DelayStamp` in Symfony Messenger) suffice.
  * *50M jobs & 5,000/sec:* Transition to two-tier storage (**PostgreSQL partitions + sharded Redis ZSET**).

```text
[ Job Scheduling API ]
     │
     ├─► (run_at > 5 min) ──► ┌─────────────────────────────────────┐
     │                        │ PostgreSQL (partitioned by run_at)  │
     │                        └──────────────────┬──────────────────┘
     │                                           │ Feeder (FOR UPDATE SKIP LOCKED
     │                                           │ pulls 5-min window every 10s)
     └─► (Fast-Path <= 5 min) ───────────────────▼
                              ┌─────────────────────────────────────┐
                              │ Redis ZSET (16 buckets: due + inflight)│
                              └──────────────────┬──────────────────┘
                                                 │ Poller (Lua ZRANGEBYSCORE + ZREM)
                                                 ▼
                              ┌─────────────────────────────────────┐
                              │  Kafka / RabbitMQ (Execution Bus)   │
                              └──────────────────┬──────────────────┘
                                                 │
                                                 ▼
                              ┌─────────────────────────────────────┐
                              │ PHP Workers (Atomic DB state claim) │
                              └─────────────────────────────────────┘
```

---

### Why Naive Approaches Fail

1. **Single `cron` + `SELECT * FROM jobs WHERE run_at <= NOW()`:**
   * Running multiple scheduler nodes causes race conditions (multiple workers claiming identical rows) or table-wide lock contention. Linux `cron` also has a 1-minute minimum granularity, violating the 1–2 second latency requirement.
2. **RabbitMQ Delayed Plugins (`x-delayed-message` / TTL + DLX) or Pure Redis `ZSET` for 50M Jobs:**
   * RabbitMQ's `x-delayed-message` stores all delayed messages in a single Mnesia table on one node—exhausting RAM at millions of messages.
   * Storing 50 million full JSON payloads in Redis RAM is expensive and risks data loss on hard restarts without synchronous AOF.

---

### Two-Tier Hybrid Architecture

The canonical Senior System Design solution separates **cold durable storage (PostgreSQL)** from the **hot execution window (Redis)**:

1. **Tier 1. Durable Storage (PostgreSQL, Time-Partitioned `scheduled_jobs` Table):**
   * Stores **all** scheduled jobs (days, weeks, or months out) alongside full JSON payloads.
   * Partitioned declaratively by `RANGE (run_at)` (daily or hourly). Past partitions drop instantaneously via `DROP TABLE` with zero `VACUUM` overhead.
2. **Tier 2. Hot Window (Sharded Redis `Sorted Sets`):**
   * Loads **only jobs due within the next 5–10 minutes** (`run_at <= NOW() + 5 min`), storing compact `job_id`s (16–36 bytes) scored by Unix timestamp (`score = run_at_ts`).
   * Shards across $N$ buckets (`scheduler:due:0` ... `scheduler:due:15` via `crc32(job_id) % 16`) to avoid single-key hot spots at 5,000 RPS.
3. **Tier 3. Three PHP Worker Roles (FrankenPHP / RoadRunner / CLI Daemons):**
   * **Feeder:** Runs every 10–30 seconds to promote jobs entering the upcoming 5-minute window from PostgreSQL into Redis `ZSET` (marking them `ENQUEUED` in DB).
   * **Poller / Dispatcher:** Continuously polls assigned Redis buckets via an **atomic Lua script**, claims due jobs (`score <= now`), and publishes them to the execution broker (**Apache Kafka** or **RabbitMQ**).
   * **Execution Workers:** Standard queue consumers executing business logic after an atomic DB status transition (idempotency guard).

---

### Critical Component Deep Dive

#### Component A. Lock-Free Batch Promotion from PostgreSQL (`FOR UPDATE SKIP LOCKED`)
Multiple **Feeder** instances run concurrently without blocking each other or duplicating Redis entries using `FOR UPDATE SKIP LOCKED`:

```sql no-verify
WITH batch AS (
    SELECT id
    FROM scheduled_jobs
    WHERE status = 'SCHEDULED'
      AND run_at <= NOW() + INTERVAL '5 minutes'
    ORDER BY run_at ASC
    LIMIT 1000
    FOR UPDATE SKIP LOCKED
)
UPDATE scheduled_jobs sj
SET status = 'ENQUEUED', updated_at = NOW()
FROM batch
WHERE sj.id = batch.id
RETURNING sj.id, EXTRACT(EPOCH FROM sj.run_at)::bigint AS run_at_ts;
```

#### Component B. Atomic Due-Job Claiming in Redis (Lua Script)
Separate `ZRANGEBYSCORE` + `ZREM` calls in PHP are non-atomic. Use a Lua script that reads due jobs, removes them from `due`, and places them into an `inflight` lease set (protecting against dispatcher crashes before broker publish):

```php
<?php

declare(strict_types=1);

final readonly class RedisSchedulerPoller
{
    public function __construct(private \Redis $redis) {}

    /**
     * Atomically claims due jobs from a Redis bucket and moves them
     * into an in-flight lease ZSET in case the dispatcher crashes mid-publish.
     *
     * @return string[] List of job UUIDs ready to publish to the broker
     */
    public function claimDueJobs(int bucketId, int nowTs, int batchSize = 200, int leaseSec = 30): array
    {
        $luaScript = <<<'LUA'
            local dueKey      = KEYS[1]
            local inFlightKey = KEYS[2]
            local now         = tonumber(ARGV[1])
            local limit       = tonumber(ARGV[2])
            local leaseUntil  = now + tonumber(ARGV[3])

            local jobs = redis.call('ZRANGEBYSCORE', dueKey, '-inf', now, 'LIMIT', 0, limit)
            if #jobs == 0 then
                return {}
            end

            for _, jobId in ipairs(jobs) do
                redis.call('ZREM', dueKey, jobId)
                redis.call('ZADD', inFlightKey, leaseUntil, jobId)
            end

            return jobs
        LUA;

        /** @var string[]|false $claimed */ $claimed = $this->redis->eval($luaScript,
            [
                "scheduler:due:{$bucketId}",
                "scheduler:inflight:{$bucketId}",
                $nowTs,
                $batchSize, $leaseSec,
            ],
            2
        );

        return is_array(claimed) ? claimed : [];
    }

    public function ackDispatched(int bucketId, string jobId): void
    {
        $this->redis->zRem("scheduler:inflight:{bucketId", jobId);
    }
}
```

#### Component C. Cancellation & Zombie-Job Protection
* **Canceling Before Execution:** Update `UPDATE scheduled_jobs SET status = 'CANCELLED' WHERE id = :id AND status = 'SCHEDULED'`, and if already `ENQUEUED`, also call `ZREM scheduler:due:{bucket} {job_id}`.
* **Final Idempotency Gate on Execution Workers:** Even if a job entered Kafka milliseconds before cancellation, the worker performs an atomic database claim before executing:
  ```sql
  UPDATE scheduled_jobs
  SET status = 'RUNNING', started_at = NOW(), attempts = attempts + 1
  WHERE id = :id AND status = 'ENQUEUED'
  RETURNING payload;
  ```
  If `0` rows match (canceled or already claimed by a peer worker), the worker ACKs the message and exits cleanly.
* **Reaper / Janitor Recovery:** A background reaper runs every 15 seconds to requeue expired leases from `scheduler:inflight:{bucket}` (`score < NOW()`) back to `scheduler:due:{bucket}` and resets DB jobs stuck in `RUNNING` past `timeout_at`.

---

### Scaling & Trade-Offs

* **What if Redis is wiped completely in an outage?**
  * PostgreSQL remains the Source of Truth: a recovery script resets `ENQUEUED` rows with `run_at <= NOW() + 5 min` back to `SCHEDULED`, and Feeders repopulate Redis within 10 seconds with zero lost jobs.
* **What about jobs scheduled "2 seconds from now" (faster than the 10-second Feeder interval)?**
  * **Fast-Path:** When scheduling via API, if `run_at <= NOW() + 5 minutes`, persist the row directly with `status = 'ENQUEUED'` and push `job_id` into Redis `ZSET` inside `afterCommit`, bypassing the Feeder polling delay.
* **Recurring Cron Jobs:**
  * Upon completing a Cron execution, the worker computes `next_run_at` inside the same transaction and inserts the next run with a deterministic idempotency key `cron:{task_name}:{next_run_timestamp}` to prevent duplicate schedules on retries.

---

## System Design Case Study: High-Volume Transactional & Bulk Notification System

A Senior-level architectural walkthrough on the PHP + Kafka/RabbitMQ + Redis + PostgreSQL/ClickHouse stack testing priority traffic isolation, provider protection via Rate Limiting and Circuit Breakers, idempotency, and user preference enforcement.

---

### Requirements & Constraints

* **Functional:**
  * Multi-channel delivery: **Push** (FCM / APNs), **Email** (SES / Mailgun / SMTP), **SMS** (Twilio / local gateways), and **Telegram / Webhooks**.
  * Two distinct traffic classes:
    1. **Transactional Notifications (High Priority):** 2FA/OTP codes, payment receipts, password resets.
    2. **Bulk Marketing Campaigns (Low Priority):** promotions and digests sent to 5–10 million users at once.
  * Localized templating (`ru`, `en`, `be`), User Preferences ("no marketing overnight," one-click unsubscribe), and delivery status tracking (`QUEUED`, `SENT`, `DELIVERED`, `FAILED`, `BOUNCED`).
* **Non-Functional:**
  * **Latency SLAs:** Transactional (OTP) — handed off to provider in **< 1–2 seconds**; bulk campaigns — complete within 15–30 minutes without degrading OTP latency.
  * **Throughput:** Spikes up to **10,000 notifications/sec** when launching major campaigns.
  * **Reliability:** Zero duplicate deliveries (a user must never receive 3 identical payment SMS alerts) and strict budget caps on paid SMS channels.

---

### Visual Diagram, Capacity Estimation & Evolution

* **Capacity Estimation (30 sec):**
  * **Peak Throughput:** 10,000 notifications/sec when launching a 5M-user campaign (finishes in ~8.5 minutes).
  * **Delivery Logs:** At 50M sends/day (~500 bytes/row) \(\approx 25\text{ GB/day} \implies\) keep recent 7 days in PostgreSQL (175 GB) and stream long-term history to **ClickHouse** (~2 GB/day compressed).
* **Architecture Evolution:**
  * *Up to 50 notifications/sec:* Standard Laravel/Symfony queues split into two queues (`high` and `default`).
  * *10,000+ notifications/sec:* Strict worker pool isolation (**Bulkhead**), batched campaign fan-out (Keyset Pagination), and **Token Bucket Rate Limiters** per external provider.

```text
[ Internal Services / Kafka Events ] ──► [ Notification API (Idempotency-Key) ]
                                                        │
                        ┌───────────────────────────────┴───────────────────────────────┐
                        ▼ (OTP, Payments: < 1s)                                         ▼ (Campaigns: 5M users)
         ┌─────────────────────────────┐                                 ┌─────────────────────────────┐
         │  High-Priority Queue (OTP)  │                                 │  Bulk Queue (Marketing)     │
         └──────────────┬──────────────┘                                 └──────────────┬──────────────┘
                        │ Fast workers (no Rate Limit)                                  │ Workers + Quiet Hours + Cap
                        └───────────────────────────────┬───────────────────────────────┘
                                                        ▼
                                     ┌─────────────────────────────────────┐
                                     │ Channel Adapters (Rate Limit + CB)  │
                                     │  ├─ Push (FCM/APNs) ──► Fallback SMS│
                                     │  ├─ SMS (Provider A ──► Provider B) │
                                     │  └─ Email / Telegram                │
                                     └──────────────────┬──────────────────┘
                                                        │ Delivery Receipts (Webhooks)
                                                        ▼
                                     ┌─────────────────────────────────────┐
                                     │ PostgreSQL (7 days) + ClickHouse    │
                                     └─────────────────────────────────────┘
```

---

### High-Level Architecture

The #1 architectural mistake in notification systems is routing 2FA OTP codes and bulk marketing blasts through **a single shared queue**. A 5-million-email campaign clogs the queue for 30 minutes, delaying login codes past expiration.

#### Core System Components
1. **Notification API & Ingestion Service (FrankenPHP / RoadRunner):**
   * Accepts direct service calls (`POST /v1/notifications/send` with mandatory `Idempotency-Key`) or consumes domain events from **Apache Kafka** (`OrderPaid`, `UserRegistered`).
   * Validates payloads, enriches recipient contacts and preferences (cached in Redis), and routes messages into isolated priority topics/queues.
2. **Priority- & Channel-Isolated Queues (Bulkhead Pattern):**
   * **High-Priority Topics (`notif.high.sms`, `notif.high.push`, `notif.high.email`):** Served by a dedicated pool of fast PHP workers with high `prefetch` and tight timeouts.
   * **Bulk Topics (`notif.bulk.email`, `notif.bulk.push`):** Dedicated worker pool throttled by a Rate Limiter so outbound sends respect SMTP/FCM quotas and avoid stampeding your own backend when users tap campaign links.
3. **Campaign Fan-Out Service:**
   * Never loads 5M recipients into RAM—streams target audience segments in batches via Keyset Pagination (`WHERE id > last_id LIMIT 5000`) and publishes tasks into `notif.bulk.*`.
4. **Channel Workers (Provider Adapters + Smart Fallback):**
   * Encapsulate third-party SDKs (**Strategy / Adapter** pattern), enforce Rate Limiters and Circuit Breakers, and fail over automatically from primary to backup SMS providers.
5. **Status & Analytics Storage:**
   * **Redis:** Deduplication (`Idempotency-Key`), Rate Limiter counters, and cached templates/preferences.
   * **PostgreSQL (daily partitions) & ClickHouse:** Delivery logs and provider Delivery Receipts (DLRs).

---

### Critical Component Deep Dive

#### Component A. User Frequency Capping & Quiet Hours
* **Quiet Hours:** If a marketing push lands in a worker at 03:00 in the user's local timezone (`Europe/Minsk`), reschedule it via the Delayed Job Scheduler (see previous case study) for 09:00 local time. Transactional alerts (2FA, payment charges) bypass Quiet Hours.
* **Frequency Capping (Anti-Spam):** Enforce "at most 3 promotional notifications per day per user" in Redis via an atomic counter `INCR cap:promo:{user_id}:{YYYY-MM-DD}` with `EXPIRE 86400`.

#### Component B. External Provider Quota Protection (Distributed Rate Limiter)
Paid SMS gateways and push APIs enforce strict throughput caps (e.g., 100 req/sec) and return `HTTP 429 Too Many Requests`.
* Place a **Sliding Window / Token Bucket Rate Limiter** (Redis Lua) right before the outbound HTTP client. When throttled, pause briefly or requeue with short backoff.

#### Component C. Provider Failover & Smart Omnichannel Fallback
* **Circuit Breaker + Fallback:** If Primary SMS Provider A exceeds 50% `5xx` or timeout errors over 15 seconds, the Circuit Breaker trips to `OPEN` and PHP workers fail over instantaneously to Backup Provider B.
* **Cascading Omnichannel Fallback for Critical OTPs:** If the mobile app does not acknowledge receipt of an OTP push within 15 seconds, automatically dispatch a fallback SMS—cutting SMS spend by up to 70% compared to blasting SMS unconditionally.

---

### PHP 8.2+ Channel Dispatcher with Idempotency & Fallback

```php
<?php

declare(strict_types=1);

enum NotificationPriority: string
{
    case High = 'high'; // OTP, payments, security alerts
    case Bulk = 'bulk'; // Marketing, digests
}

interface ChannelProviderInterface
{
    public function getName(): string;
    public function send(string recipient, string message): string; // Returns provider external_id
}

final readonly class SmsDispatcherService
{
    /**
     * @param ChannelProviderInterface[] $providers Ordered fallback chain: [PrimaryProvider, BackupProvider]
     */
    public function __construct(
        private \Redis $redis,
        private array $providers,
        private CircuitBreakerInterface $circuitBreaker,
        private RateLimiterInterface $rateLimiter,
    ) {}

    public function dispatch(
        string $idempotencyKey,
        string $phone,
        string $text,
        NotificationPriority $priority,
    ): string {
        // 1. Atomic idempotency check (prevents double-spending SMS budget)
        lockKey = "notif:sms:idemp:idempotencyKey}";
        if (!$this->redis->set($lockKey, 'PROCESSING', ['NX', 'EX' => 86400])) { $status = this->redis->get(lockKey);
            if ($status !== 'PROCESSING' && $status !== false) {
                return (string) $status; // Return already-recorded provider external_id
            }
            throw new \RuntimeException('Notification is currently being processed.');
        }

        try {
            // 2. Iterate through providers honoring Circuit Breaker and Rate Limiter
            foreach (this->providers as provider) {
                providerName = provider->getName();

                if (this->circuitBreaker->isOpen(providerName)) {
                    continue; // Provider degraded — fail over immediately to backup
                }

                // Enforce RPS quota on Bulk traffic; let High (OTP) bypass throttling
                if ($priority === NotificationPriority::Bulk && !this->rateLimiter->acquire("sms:providerName}", 100)) {
                    throw new RetryLaterException("RPS quota exceeded for {$providerName}");
                }

                try {
                    externalId = provider->send(phone, text);
                    this->circuitBreaker->recordSuccess(providerName);

                    // Persist provider external_id under the idempotency key
                    $this->redis->setex(lockKey, 86400, externalId);
                    return $externalId;
                } catch (\Throwable $e) {
                    this->circuitBreaker->recordFailure(providerName);
                    // Try next provider in the chain
                }
            }

            throw new \RuntimeException('All SMS providers are unavailable.');
        } catch (\Throwable $e) {
            // Release lock on failure so worker retries can re-attempt delivery
            this->redis->del(lockKey);
            throw $e;
        }
    }
}
```

---

### Trade-Offs, Scaling & Interviewer Questions

* **Where should billions of delivery log rows (`notification_logs`) be stored?**
  * Storing billions of historical log entries inside the primary transactional PostgreSQL database exhausts disk and slows backups.
  * **Solution:** Retain only the active 7–14 day operational window in PostgreSQL (partitioned daily via `RANGE (created_at)`) while streaming delivery status events to **ClickHouse** for sub-second campaign analytics (`Open Rate`, `Delivery Rate` by provider/country) and long-term archival search.
* **What if the same user enters a bulk campaign twice (e.g., if the Campaign Fan-Out worker restarts mid-run)?**
  * Construct deterministic idempotency keys as `campaign:{campaign_id}:user:{user_id}:channel:{channel}`. Even if the fan-out worker restarts and re-reads the audience segment, Redis / DB deduplicates entries in $O(1)$ so no user receives duplicate messages.
* **How are asynchronous provider delivery statuses (Webhooks) processed?**
  * Providers post delivery receipts (`DELIVERED`, `UNDELIVERED`, `SPAM_REPORT`) to a public webhook endpoint. The webhook handler verifies the provider's HMAC signature, publishes the event to Kafka (updating ClickHouse analytics), and on `HARD_BOUNCE` or `UNSUBSCRIBED` automatically updates `user_notification_preferences` so future campaigns skip invalid contacts.

---

## System Design Decision Matrix

A quick-reference cheat sheet for choosing architectural patterns, data structures, and infrastructure components during System Design rounds alongside explicit trade-offs.

| Problem / Bottleneck | Recommended Solution | When NOT to Use | Key Trade-Off |
| :--- | :--- | :--- | :--- |
| **Peak race-condition protection (Flash Sales, 3,000+ RPS)** | **Redis Lua script** for atomic in-memory reservation + async DB order persistence via message broker. | When strict transactional checks span multiple complex relational tables simultaneously. | Peak RPS (~0.1 ms per op), but requires AOF persistence and DB reconciliation on failures. |
| **Strict financial consistency (Billing / Wallet)** | **Double-Entry Ledger** (`append-only` journal entries) + `SELECT ... FOR UPDATE` with ascending ID sorting (`ORDER BY id ASC`). | Non-critical counters (likes, page views) where approximate counts are acceptable. | Guarantees *Zero Lost Money* and full auditability, at the cost of row-lock throughput limits. |
| **Contention on a single "hot" platform account** | **Account Sharding** (splitting one account into $N$ sub-accounts selected via `random_int()`). | Normal traffic ( Open -> Half-Open` in Redis) + **Retry with Exponential Backoff + Jitter**. | Non-idempotent requests lacking an idempotency key (retries would duplicate side effects). | *Fail Fast* protects PHP worker pools from exhaustion, requiring thoughtful fallback responses. |
| **Delayed tasks across millions of records (Delayed Jobs)** | **Two-Tier Storage:** PostgreSQL (time-partitioned) for durable storage + sharded **Redis ZSET** for the 5-minute hot window. | Small task volumes (< 10,000 jobs)—standard framework delayed queues suffice. | Saves RAM (storing only imminent job IDs in Redis) with ~1s accuracy, requiring a Feeder worker. |
| **Mixed notification traffic (OTP + Marketing blasts)** | **Bulkhead Pattern:** isolated queues and worker pools for `High` (2FA) and `Bulk` (campaigns) + provider Rate Limiters. | Systems without bulk campaign traffic. | Shields latency-sensitive OTPs from campaign backlogs, requiring separate worker pools and monitoring. |
| **Read-heavy workloads (95% reads, complex filtering)** | **CQRS:** write via domain model (ORM), read via denormalized Read Models, **Elasticsearch**, or **Redis**. | Simple CRUD where standard database indexes perform well. | Accelerates reads and offloads the Primary DB, requiring read-model synchronization. |
| **Pagination across 50M+ row tables** | **Keyset / Cursor Pagination** (`WHERE (created_at, id) < (:ts, :id) LIMIT 20`) over a composite index. | When users must jump arbitrarily to page #542 by page number. | Consistent $O(\log N)$ latency instead of `OFFSET` degradation, without random page-number jumps. |
| **Retiring a legacy monolith without freezing delivery** | **Strangler Fig:** API Gateway (Nginx/Caddy) + incremental domain extraction by Bounded Context. | Small codebases cheaper and faster to rewrite outright (*Big Bang*). | Minimal business risk during migration, temporarily requiring dual-system maintenance and data sync. |
| **Read replica lag (`404` right after a write)** | **Read-Your-Own-Writes:** sticky Primary routing for 3–5s post-write (via cookie/Redis) or WAL `LSN` checks. | Public catalogs and analytics where 1–2s lag is acceptable. | Guarantees immediate consistency for the author, temporarily increasing Primary read load. |
| **Downstream API stalls exhausting PHP-FPM workers** | Strict timeouts (`connect_timeout` 1s + `timeout` 3s) + **Circuit Breaker** (`symfony/lock` / Redis) + **Token Bucket Rate Limiter**. | Internal in-process synchronous calls. | Prevents `pm.max_children` exhaustion and cascading `502/504` errors, requiring fallback behavior. |
| **Diagnosing slow requests across microservices & queues** | **OpenTelemetry** (`traceparent` over HTTP and Kafka/RabbitMQ) + **Tail-Based Sampling** + **RED** metrics without `user_id` labels. | Recording 100% of healthy traces unsampled at 10,000+ RPS. | Pinpoints slow SQL or services in seconds without overwhelming TSDB or trace storage. |
| **Real-time delivery (chat, live status, LLM tokens)** | **SSE** (`X-Accel-Buffering: no`) for unidirectional streams; **Laravel Reverb / Centrifugo** + **Redis Pub/Sub** for bidirectional WebSockets. | Holding thousands of persistent sockets inside classic PHP-FPM workers. | Instant server-to-client push without polling, requiring stateful infrastructure and raised `ulimit -n`. |
| **Integrating LLMs & enterprise knowledge search (RAG)** | Queues / SSE streaming + **PostgreSQL `pgvector` (HNSW)** + Hybrid Search (BM25 + vectors) + Redis token budgets. | Synchronous LLM API calls inside standard PHP-FPM workers without timeouts. | Grounds responses in private data without fine-tuning, requiring latency and token spend controls. |
| **Category trees & dynamic product attributes** | **Adjacency List** (`WITH RECURSIVE`) or `ltree` for trees; **`JSONB` + GIN index** instead of EAV for dynamic attributes. | Classic EAV with 5+ `SELF JOIN`s per filter, or `Nested Sets` under frequent inserts. | Fast attribute filtering (`@>`) without table explosion, requiring PHP-side JSON schema validation. |
| **Defending accounts against phishing & credential stuffing** | **Passkeys / WebAuthn (FIDO2)** (`web-auth/webauthn-lib`) bound to relying party domain (`rpId`) or Argon2id + MFA. | Internal systems on legacy devices lacking biometric or hardware authenticator support. | Eliminates phishing and password leaks, requiring an account recovery flow for lost devices. |
