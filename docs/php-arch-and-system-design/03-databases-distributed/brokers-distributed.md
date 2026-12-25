---
title: "Distributed Systems, Message Brokers, and Integrations"
description: "Designing reliable inter-service communication in PHP: delivery guarantees (At-least-once + Idempotency), Redis Lua atomic scripts, Transactional Outbox/Inbox, Saga, Circuit Breaker, and RabbitMQ vs Kafka vs Redis Streams."
tags: ["php", "databases", "distributed-systems"]
tracked_components: ["postgres", "mysql", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Distributed Systems, Message Brokers, and Integrations

## Distributed Systems, Message Brokers, and Integrations

Mid-level+ and Senior interviews test your ability to design resilient inter-service communication where networks drop packets, brokers redeliver duplicate messages, and external APIs experience latency spikes or outages.

---

### Message Delivery Guarantees & Idempotency

When transmitting messages across a network between Producer, Broker, and Consumer, three delivery guarantees exist:

1. **At-Most-Once ("Fire and Forget"):**
   * The producer does not wait for broker acknowledgment (`ACK`), or the consumer acknowledges (`ack`) the message *before* executing business logic.
   * *Pro:* Maximum throughput and lowest latency.
   * *Con:* Messages are permanently lost on network drops or worker crashes. Suitable for metrics, logs, and clickstream analytics.
2. **At-Least-Once (Industry Standard):**
   * The producer retries publishing until receiving a broker `ACK`, and the consumer sends `ACK` **only after durably committing** the result to its database.
   * *Pro:* Zero message loss across network blips and worker restarts.
   * *Con:* **Duplicates** occur whenever a consumer commits to the database and crashes before sending `ACK` (the broker redelivers the message).
3. **Exactly-Once:**
   * **Crucial Interview Point:** True distributed `exactly-once` over a network between two independent systems (e.g., PostgreSQL + HTTP API or RabbitMQ + MySQL) **does not exist** (a direct consequence of the Two Generals' Problem). When systems advertise `exactly-once` (such as Kafka Streams), they mean **`At-least-once` + Idempotency**, or transactional writes confined inside a single cluster.

#### Implementing an Idempotent Consumer in PHP
**Idempotency** ensures that executing an operation multiple times with identical inputs produces the exact same outcome without duplicate side effects (no double-charging cards or sending duplicate emails).

* **Implementation Mechanism (`Idempotency Key` / Inbox Pattern):**
  1. Every message carries a globally unique `message_id` (UUIDv4 / UUIDv7).
  2. The consumer database maintains a `processed_messages (message_id UUID PRIMARY KEY, processed_at TIMESTAMPTZ)` table.
  3. Inserting `message_id` and executing the domain mutation run inside **one local ACID database transaction**.

```php
<?php

final readonly class PaymentWebhookHandler
{
    public function __construct(private \PDO $pdo) {}

    public function handle(string $messageId, int orderId, int amountMinor): void
    {
        $this->pdo->beginTransaction();
        try {
            // Attempt to record processing by primary key
            stmt = this->pdo->prepare(
                'INSERT INTO processed_messages (message_id, processed_at) VALUES (:id, NOW()) ON CONFLICT (message_id) DO NOTHING'
            );
            $stmt->execute(['id' => $messageId]);

            // 0 inserted rows means duplicate delivery — safely ACK and exit
            if ($stmt->rowCount() === 0) { $this->pdo->commit();
                return;
            }

            // Execute domain mutation atomically inside the same transaction
            update = this->pdo->prepare('UPDATE orders SET status = :status WHERE id = :id');
            $update->execute(['status' => 'paid', 'id' => $orderId]);

            $this->pdo->commit();
        } catch (\Throwable $e) { $this->pdo->rollBack();
            throw $e; // Message returns to queue for retry (NACK / Requeue)
        }
    }
}
```

#### Atomic Idempotency Check & Inventory Deduction in Redis (Lua Script)
Under flash-sale traffic spikes (10,000+ RPS), separate `GET` -> `if > 0` -> `DECR` calls in PHP create a race condition. Redis Lua scripts execute **atomically** as an indivisible operation in a single network round-trip:

```php
<?php

declare(strict_types=1);

final readonly class FlashSaleStockService
{
    public function __construct(private \Redis $redis) {}

    /**
     * @return int 1 = reserved successfully, 0 = duplicate request, -1 = out of stock
     */
    public function reserveItem(int $productId, int quantity, string idempotencyKey): int
    {
        $luaScript = <<<'LUA'
            local stockKey = KEYS[1]
            local idempKey = KEYS[2]
            local qty = tonumber(ARGV[1])
            local ttl = tonumber(ARGV[2])

            if redis.call('EXISTS', idempKey) == 1 then
                return 0
            end

            local currentStock = tonumber(redis.call('GET', stockKey) or '0')
            if currentStock < qty then
                return -1
            end

            redis.call('DECRBY', stockKey, qty)
            redis.call('SET', idempKey, 'reserved', 'EX', ttl)

            return 1
        LUA;

        return (int) $this->redis->eval($luaScript,
            [
                "flash_sale:product:{$productId}:stock",
                "idempotency:reserve:{$idempotencyKey}",
                $quantity,
                86400,
            ],
            2
        );
    }
}
```

---

### Distributed Systems Resiliency Patterns

::: info Architectural Foundation
Detailed coverage of 2PC, Orchestration vs. Choreography, semantic locks, and Transactional Outbox / CDC patterns lives in [Distributed Transactions (2PC vs. Saga)](/architecture/theory/02-data-scalability/distributed-transactions-sagas). Below is the PHP stack implementation (Laravel / Symfony Messenger).
:::

#### Transactional Outbox & Transactional Inbox
* **The Dual Write Problem:** If a service commits to PostgreSQL and then publishes an event to RabbitMQ/Kafka on the next line, a network failure or process crash between those two steps leaves the database updated while the event is lost. Distributed 2PC/XA transactions are slow and fragile.
* **Solution — Transactional Outbox:**
  1. Within **a single local database transaction**, persist the domain entity (e.g., `orders`) and insert a serialized event into `outbox_messages (id, aggregate_id, event_type, payload, created_at, published_at)`.
  2. A separate background worker (**Relay / Publisher**—a PHP daemon or CDC tool like **Debezium** tailing PostgreSQL WAL) polls unpublished rows, publishes them to the broker, and marks them published.
* **Transactional Inbox:** The mirror pattern on the consumer side—incoming broker messages are first persisted into `inbox_messages` and then processed by workers with guaranteed deduplication.

#### Saga Pattern (Managing Distributed Transactions)
In microservices, each service owns its own database, making cross-service ACID transactions impossible. **Saga** decomposes a multi-step business workflow (e.g., *Place Order*: *Create Order -> Reserve Inventory -> Capture Payment -> Schedule Shipping*) into local transactions. If any step fails, the Saga executes **compensating transactions** in reverse order (*Refund Payment -> Release Stock Reservation -> Cancel Order*).

| Approach | Choreography | Orchestration |
| :--- | :--- | :--- |
| **How It Works** | Decentralized event exchange: each service listens to broker events, executes its step, and publishes a new event (`OrderCreated` -> `StockReserved` -> `PaymentSucceeded`). | A central coordinator (**Orchestrator**, e.g., **Temporal** or a database state machine) sends explicit commands to participants and tracks step state. |
| **Pros** | No central coordinator SPOF, loose coupling, simple for 2–3 steps. | Entire workflow state is visible in one place; easy to add steps and debug stalled workflows. |
| **Cons** | Hard to trace end-to-end flows across logs; cyclic dependency risk beyond 4 steps. | Orchestrator can turn into a "God Service" if overloaded with domain rules. |

#### Retry with Exponential Backoff + Jitter
When an external dependency suffers transient degradation (HTTP 502/503/429, network timeout), immediate tight retries can knock over a recovering service (*Thundering Herd*).
* **Exponential Backoff:** Delay doubles on each attempt: $1\text{s} \rightarrow 2\text{s} \rightarrow 4\text{s} \rightarrow 8\text{s} \rightarrow 16\text{s}$.
* **Jitter:** Adds randomized variance (e.g., $\pm 20\%$ or `random_int(0, $delayMs)`) so thousands of workers failing in the same second do not hit the recovering service simultaneously.

```php
<?php

function calculateBackoffWithJitterMs(int $attempt, int baseDelayMs = 200, int maxDelayMs = 10_000): int
{
    // Exponential growth: 200ms, 400ms, 800ms, 1600ms...
    exponential = min(maxDelayMs, $baseDelayMs * (2 ** ($attempt - 1)));

    // Full Jitter: uniform random delay between 0 and $exponential
    return random_int(0, $exponential);
}
```

#### Circuit Breaker
Protects worker pools from cascading failures when a downstream API is down or stalling for 30 seconds per request.
* **Three State-Machine States:**
  1. **Closed (Normal Operation):** Requests flow through to the external service while tracking error rate/count over a sliding window.
  2. **Open (Tripped / Outage):** Once errors cross the threshold (e.g., > 50% over 10 seconds), the circuit trips open. Subsequent calls **fail fast** immediately (or return fallback values) without making network calls for `reset_timeout` (e.g., 30 seconds).
  3. **Half-Open (Probe):** After `reset_timeout` elapses, 1–3 trial requests are allowed through. If they succeed, the circuit transitions back to `Closed`; if they fail, it trips back to `Open`.
* *PHP Implementation Note:* Store circuit counters in **Redis** or **APCu** because PHP-FPM workers do not share heap memory across processes.

#### Dead Letter Queue (DLQ)
When a message carries malformed data (*Poison Pill*, such as corrupt JSON or a missing user ID), infinite retries block queue throughput.
* After exhausting retry attempts (e.g., 3–5 retries), the broker or framework (Symfony Messenger `failure_transport`, Laravel `failed_jobs`) routes the message into a dedicated **DLQ** with error metadata and stack trace.
* Healthy messages continue processing unblocked while engineers inspect and replay DLQ messages after deploying a fix.

---

### Message Broker Comparison: RabbitMQ vs Apache Kafka vs Redis Streams

| Dimension | [RabbitMQ](https://rabbitmq.com) | [Apache Kafka](https://apache.org) | [Redis Streams](https://redis.io) |
| :--- | :--- | :--- | :--- |
| **Architecture & Model** | Classic message broker (**AMQP 0-9-1**): `Producer -> Exchange -> Binding -> Queue -> Consumer`. | Distributed fault-tolerant **commit log** partitioned across topics and **partitions**. | In-memory append-only log inside Redis (timestamp-based entry IDs) supporting **Consumer Groups**. |
| **Delivery Model** | **Push model** (broker pushes messages to consumers bounded by `prefetch_count`). | **Pull model** (consumers poll message batches from an explicit `offset`). | **Pull model** (`XREADGROUP`) with blocking wait (`BLOCK`). |
| **Message Retention** | **Deleted** from the queue immediately upon receiving consumer `ACK`. | **Retained** after consumption according to retention policy (days, weeks, or indefinitely). | Retained in the stream until explicitly trimmed (`XTRIM MAXLEN` / `MINID`). |
| **Message Replay** | Impossible once `ACK`ed. | Trivial: reset a Consumer Group's `offset` to replay historical events (ideal for Event Sourcing projections). | Supported by entry ID as long as entries haven't been evicted by `XTRIM`. |
| **Ordering Guarantee** | Guaranteed only within a single queue with a single consumer (retries break ordering). | Strictly guaranteed **within a partition** (via partition key, e.g., `order_id`). | Guaranteed within a single stream. |
| **Throughput** | Tens of thousands of msgs/sec (bounded by per-message acknowledgments and routing). | Hundreds of thousands to **millions** of msgs/sec (zero-copy, sequential disk I/O). | Tens/hundreds of thousands of msgs/sec (in-memory RAM with AOF/RDB persistence). |
| **When to Choose in PHP** | Background jobs (emails, PDF generation), flexible routing (`topic`, `headers`), priority queues, RPC. | High-volume event streaming, analytics, audit logs, Event Sourcing, inter-service event bus. | Lightweight queues and streams when Redis is already in the stack and heavy broker ops are unnecessary. |

#### Architectural Internals: Smart Broker (RabbitMQ) vs. Dumb Broker (Kafka)
* **RabbitMQ ("Smart Broker / Dumb Consumer"):**
  * Routing intelligence lives inside the broker via **Exchanges** (`direct`, `topic`, `fanout`, `headers`, `x-consistent-hash`) bound to queues by routing keys.
  * Tracks per-message delivery state (`unacked` -> `ACK` / `NACK`), supports per-message TTL and priority queues, and deletes messages immediately on `ACK`.
  * *PHP Caveat:* Standard PHP-FPM cannot hold persistent AMQP channels across requests—publish via a lightweight proxy or persistent worker, and always configure `prefetch_count` (QoS) on long-running CLI consumers (`php-amqplib` / Symfony Messenger).
* **Apache Kafka ("Dumb Broker / Smart Consumer"):**
  * Append-only segmented log partitioned across brokers (`Topic -> Partition -> Offset`). Brokers store no per-consumer acknowledgment state; each **Consumer Group** tracks its own committed `offset` in `__consumer_offsets`.
  * Enables **zero-copy (`sendfile`)** sequential disk throughput and multiple independent consumer groups reading the same event stream at different speeds (e.g., Billing, Analytics, Search Indexer) without duplicating storage.
  * *PHP Caveat:* Requires `ext-rdkafka` (C `librdkafka` bindings) in long-running CLI workers (`pcntl_signal` graceful shutdown + tuning `max.poll.interval.ms` so heavy batches do not trigger Consumer Group rebalance storms).

---

### Common Interview Questions for This Chapter

1. **"How do you enforce strict per-order event ordering in Kafka or RabbitMQ?"**
   * *Answer:* In **Kafka**, pass `order_id` as the **Partition Key** so all events for a given order land in the exact same partition, which is read by a single consumer within a Consumer Group. In **RabbitMQ**, use a *Consistent Hash Exchange* or *Single Active Consumer*, though retries can still reorder messages—so consumers must also validate event sequence/version numbers.
2. **"What is Kafka Rebalancing and why is it hazardous for PHP workers?"**
   * *Answer:* Whenever a consumer joins or crashes in a Consumer Group, Kafka reassigns partitions across live consumers, pausing reads during rebalance (*Stop-the-World* in classic protocols). If a PHP worker takes longer than `max.poll.interval.ms` to process a heavy batch, Kafka assumes it died, revokes its partition, and assigns it to another worker—causing duplicate processing and rebalance storms.
3. **"Why is running a PHP RabbitMQ worker without `prefetch_count` (QoS) dangerous?"**
   * *Answer:* Without `prefetch_count`, RabbitMQ pushes thousands of queued messages into a single PHP worker's RAM simultaneously, triggering `memory_limit` OOM crashes and starving peer workers of work.
