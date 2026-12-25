---
title: "Distributed Transactions (2PC vs. Saga)"
description: "In a monolithic architecture with a single relational database, ACID transactions guarantee atomicity across multiple tables effortlessly. Once data is partitio"
tags: ["architecture", "theory", "data-scalability"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Distributed Transactions (2PC vs. Saga)

In a monolithic architecture with a single relational database, **ACID** transactions guarantee atomicity across multiple tables effortlessly. Once data is partitioned across separate microservices or database instances, maintaining cross-service consistency requires choosing between synchronous atomic commit protocols (**2PC**) and asynchronous eventual consistency patterns (**Saga + Transactional Outbox**).

---

## Two-Phase Commit (2PC) & Why It Fails at Scale

**Two-Phase Commit (2PC)** is an atomic commitment protocol coordinated by a central **Transaction Manager (Coordinator)** across multiple **Participants** (databases or message brokers):

1. **Phase 1 (Prepare / Voting):** The Coordinator asks all participants if they can commit. Each participant writes undo/redo logs to disk, acquires row/table locks, and replies `YES` (or `NO`).
2. **Phase 2 (Commit / Abort):** If *all* participants voted `YES`, the Coordinator writes the decision to its own log and sends `COMMIT` to all participants, which then release locks. If *any* voted `NO`, the Coordinator sends `ABORT`.

### Why 2PC is Avoided in Modern Microservices
* **Blocking Protocol (Coordinator Single Point of Failure):** If the Coordinator crashes after participants vote `YES` in Phase 1, participants remain stuck in an **in-doubt state**, holding exclusive database locks indefinitely until the Coordinator recovers.
* **Latency Amplification & Throughput Collapse:** Requires multiple synchronous network round-trips and disk `fsync` calls; total availability is the product of all participants' availabilities ($A_{total} = A_1 \times A_2 \times \dots \times A_n$).
* **Heterogeneous Storage Incompatibility:** Modern polyglot systems (e.g., PostgreSQL + Redis + Kafka + Stripe API) do not share a common XA transaction protocol.

---

## The Saga Pattern: Orchestration vs. Choreography

A **Saga** breaks a distributed business transaction into a sequence of **local ACID transactions** ($T_1, T_2, \dots, T_n$). If transaction $T_k$ fails, the Saga executes a sequence of **Compensating Transactions** ($C_{k-1}, \dots, C_1$) to semantically undo the preceding steps.

### 1. Choreography (Event-Driven, Decentralized)
* Each service executes its local transaction and publishes a domain event (`OrderCreated`, `InventoryReserved`, `PaymentFailed`). Downstream services subscribe and react autonomously.
* **Pros:** Zero single point of failure; loose coupling for simple 2–3 step workflows.
* **Cons:** Hard to trace end-to-end business flows; risk of cyclic event dependencies; business logic becomes scattered across multiple services.

### 2. Orchestration (Centralized Coordinator)
* A dedicated **Saga Orchestrator** (state machine) sends explicit commands (`ReserveInventory`, `ChargePayment`, `ReleaseInventory`) to participants and tracks the global workflow state.
* **Pros:** Centralized visibility, explicit state transitions, clean error/timeout handling, and avoidance of cyclic dependencies.
* **Cons:** Risk of creating an anemic "God Service" if business logic leaks into the orchestrator instead of staying inside domain services.

---

## Saga Isolation Anomalies & Semantic Countermeasures

Because Sagas commit each local transaction immediately, they lack **Isolation (`I` in ACID)**—exposing intermediate uncommitted states to concurrent requests (*Dirty Reads*, *Lost Updates*). Engineers mitigate this using **ACD** countermeasures:

1. **Pivot Transaction:** The single point-of-no-return step in a Saga (e.g., charging a credit card). Steps before the pivot are *Compensatable*; steps after the pivot are *Retriable* until completion.
2. **Semantic Lock:** An application-level status flag (e.g., `status = 'PENDING_APPROVAL'` or `'RESERVED'`) written during a compensatable transaction to signal other concurrent operations that the record is in flight.
3. **Commutative Updates:** Designing state mutations so order does not matter (e.g., `balance += delta` instead of `balance = new_value`), preventing lost updates when compensations run out of order.
4. **Reread Value:** Before overwriting a record in a later step, re-read it to verify it was not modified concurrently since the Saga began.

---

## Guaranteeing Atomic Event Publishing: Transactional Outbox & CDC

Updating a database and publishing an event to Kafka/RabbitMQ are two separate network operations—if the process crashes between them, data becomes inconsistent (**Dual-Write Problem**).

* **Transactional Outbox:** Within the **exact same local database transaction**, the service writes the domain entity update *and* inserts the event payload into an `outbox` table.
* **Relay Mechanism:**
  * **Polling Publisher:** A background worker queries `SELECT * FROM outbox WHERE published = false ORDER BY id ASC FOR UPDATE SKIP LOCKED`, publishes to the broker, and marks rows published.
  * **Change Data Capture (CDC — e.g., Debezium):** Tails the database's native transaction log (PostgreSQL WAL / MySQL Binlog) and streams new `outbox` inserts directly into Kafka with near-zero latency and no polling load on the database.

---

## Practical Implementation Nuances (XA, Outbox Relay & Idempotency)

* **Why XA Transactions Fail in PHP / Go Web Workers:** Under XA/2PC, each database connection holds locks across multiple network round-trips. In connection-pooled or per-request runtimes (PHP-FPM / PgBouncer), a single slow coordinator stalls worker pools and triggers connection exhaustion (`Too many connections`).
* **Outbox Relay Tuning (`FOR UPDATE SKIP LOCKED`):** When using polling publishers instead of CDC (Debezium), always select batches with `SELECT * FROM outbox WHERE published_at IS NULL ORDER BY id ASC LIMIT 100 FOR UPDATE SKIP LOCKED` so multiple relay workers process disjoint rows concurrently without lock contention.
* **Consumer Idempotency Table:** Because Sagas and Outbox relays guarantee **at-least-once** delivery, every consumer must record processed `event_id`s inside a `processed_events` table within the **same local transaction** as the domain mutation (ignoring unique constraint violations `23505` / `1062`).
