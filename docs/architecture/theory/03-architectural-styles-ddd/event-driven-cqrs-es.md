---
title: "Event-Driven Architecture, CQRS & Event Sourcing"
description: "Event-Driven Architecture (EDA) decouples producers from consumers in both time and space, enabling reactive workflows, auditability, and independent read/write"
tags: ["architecture", "theory", "architectural-styles-ddd"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Event-Driven Architecture, CQRS & Event Sourcing

Event-Driven Architecture (EDA) decouples producers from consumers in both time and space, enabling reactive workflows, auditability, and independent read/write scaling.

---

## Event Design Patterns: Notification vs. State Transfer

A critical architectural mistake in EDA is choosing the wrong event payload structure:

1. **Event Notification (Thin Events):**
   * Payload contains only identifiers and event type: `{"event": "OrderPlaced", "orderId": "ord_123"}`.
   * *Pros:* Minimal coupling; consumers always fetch the freshest state from the source API.
   * *Cons:* Creates a callback storm (*Query-Back Anti-Pattern*) if 10 consumers simultaneously hit the Order API upon receiving the event.
2. **Event-Carried State Transfer (ECST — Fat Events):**
   * Payload carries a full snapshot of the relevant entity state at the moment of the event (`orderId`, `items`, `totalAmount`, `shippingAddress`).
   * *Pros:* Consumers replicate needed data locally and operate completely autonomously even if the Order Service is offline.
   * *Cons:* Higher bandwidth/storage usage; requires strict schema governance and eventual consistency handling.
3. **Domain Events vs. Integration Events:**
   * **Domain Events** stay internal to a single Bounded Context (rich domain objects); **Integration Events** are slim, versioned, backward-compatible public contracts published to external brokers (Kafka/RabbitMQ).

---

## CQRS (Command Query Responsibility Segregation)

**CQRS** separates the model that **mutates state (Commands)** from the model that **reads state (Queries)**:

* **Command Side (Write Model):** Enforces domain invariants, validation, and transactional consistency (normalized 3NF schema in PostgreSQL/MySQL). Returns `void` or an acknowledgment ID.
* **Query Side (Read Model / Projections):** Denormalized views tailored specifically for UI screens or search queries (e.g., Elasticsearch index, Redis hash, or flat PostgreSQL materialized tables), updated asynchronously via event consumers.
* **When to Use:** Use CQRS when read and write workloads have drastically different throughput ratios (e.g., 100:1 read/write), complex reporting joins, or polyglot persistence needs. Avoid applying full async CQRS to simple CRUD screens.

---

## Event Sourcing (ES) & Snapshots

Instead of storing only the *current mutable state* of an entity (`UPDATE orders SET status = 'SHIPPED'`), **Event Sourcing** persists the **immutable, append-only sequence of every state-changing event** (`OrderCreated` $\rightarrow$ `OrderPaid` $\rightarrow$ `OrderShipped`) inside an **Event Store**.

### Mechanics & Production Safeguards
* **State Reconstruction (Replay):** Current state is derived by loading an aggregate's event stream (`WHERE aggregate_id = ? ORDER BY version ASC`) and folding events sequentially through `apply(Event)` methods.
* **Optimistic Concurrency Control:** Enforced via a unique database constraint on `(aggregate_id, version)`—concurrent writes on the same version fail immediately with a concurrency conflict.
* **Snapshotting:** For long-lived aggregates with thousands of events (e.g., bank accounts, loyalty ledgers), persist periodic state snapshots (e.g., every 100 events) so replay only loads the latest snapshot plus subsequent delta events.
* **Schema Evolution (Upcasting):** Because historical events are immutable and never modified in place, when an event schema changes (`v1` $\rightarrow$ `v2`), an **Upcaster** transforms raw `v1` JSON payloads into `v2` structures on the fly during deserialization.
