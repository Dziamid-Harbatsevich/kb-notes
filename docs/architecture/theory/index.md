---
title: "Distributed Systems & Software Architecture Theory"
description: "Core theoretical foundations of distributed systems, data scalability, strategic Domain-Driven Design (DDD), event-driven patterns, and fault-tolerant microservices."
tags: ["architecture", "theory"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-22"
---

# Distributed Systems & Software Architecture Theory

This track covers the mathematical, algorithmic, and structural foundations behind reliable distributed systems and maintainable software architectures—bridging low-level consensus and storage mechanics with strategic domain modeling and organizational scalability.

---

## Curriculum Roadmap

### 1. Distributed Systems Fundamentals
* **[CAP, PACELC & Consistency Models](./01-distributed-fundamentals/cap-pacelc-consistency.md)** — Network partitions, latency vs. consistency trade-offs, Linearizability, Sequential, Causal, and Eventual consistency with client-centric session guarantees.
* **[Time, Logical Clocks & Fencing Tokens](./01-distributed-fundamentals/time-clocks-ordering.md)** — Quartz clock drift, NTP backward jumps, Lamport Timestamps, Vector Clocks, Hybrid Logical Clocks (HLC), Google TrueTime, and distributed lock fencing.
* **[Replication, Quorums & Consensus (Raft)](./01-distributed-fundamentals/consensus-replication.md)** — Single-leader, multi-leader, Dynamo-style leaderless quorums ($R + W > N$), Split-Brain prevention, Raft leader election/log replication, CRDTs, and Patroni failover.

### 2. Data Scalability & Distributed Transactions
* **[Partitioning, Sharding & Consistent Hashing](./02-data-scalability/partitioning-sharding-routing.md)** — Key-range vs. hash sharding, Consistent Hashing with virtual nodes (`vnodes`), Local vs. Global secondary indexes, scatter-gather queries, and key salting for hotspots.
* **[Distributed Transactions (2PC vs. Saga)](./02-data-scalability/distributed-transactions-sagas.md)** — Two-Phase Commit blocking pitfalls, Orchestrated vs. Choreographed Sagas, Semantic Locks, Commutative Updates, Transactional Outbox, and CDC (Debezium).
* **[Distributed Caching & CDN Topologies](./02-data-scalability/caching-cdn-topologies.md)** — Cache-Aside, Read/Write-Through, Write-Behind, defenses against Cache Stampede, Penetration, and Avalanche, multi-tier L1/L2 caching, and tag-based CDN invalidation.

### 3. Architectural Styles, DDD & Event-Driven Architecture
* **[Architectural Styles: Modular Monolith, Hexagonal & Clean](./03-architectural-styles-ddd/architectural-styles-comparison.md)** — Layered N-Tier flaws, Dependency Inversion, Ports & Adapters, Onion/Clean Architecture, and choosing a Modular Monolith over Microservices.
* **[Strategic Domain-Driven Design (DDD) & Bounded Contexts](./03-architectural-styles-ddd/domain-driven-design-strategic.md)** — Core/Supporting/Generic subdomains, Ubiquitous Language, Bounded Context boundaries, and Context Mapping (ACL, OHS, Customer-Supplier, Conformist, Shared Kernel).
* **[Event-Driven Architecture, CQRS & Event Sourcing](./03-architectural-styles-ddd/event-driven-cqrs-es.md)** — Event Notification vs. Event-Carried State Transfer (ECST), Domain vs. Integration Events, CQRS read/write separation, Event Sourcing, Snapshots, and Upcasting.

### 4. Microservices Patterns, Resiliency & Evolutionary Governance
* **[Decomposition, API Gateway & Service Mesh](./04-microservices-resiliency/microservices-decomposition-communication.md)** — Incremental migration via Strangler Fig, North-South (API Gateway / BFF) vs. East-West (Sidecar vs. Ambient Service Mesh) traffic, and sync vs. async trade-offs.
* **[Resiliency, Bulkheads & Load Shedding](./04-microservices-resiliency/resiliency-fault-tolerance.md)** — Cascading failure prevention, Deadline Propagation, Circuit Breakers, Bulkhead isolation, Retry Budgets with jitter, Adaptive Concurrency Limits, Cell-Based Architecture, and Shuffle Sharding.
* **[Evolutionary Architecture, ADRs & SLO Governance](./04-microservices-resiliency/evolutionary-architecture-adr.md)** — Architecture Decision Records (ADRs), automated CI/CD Fitness Functions, and SLI/SLO/SLA/Error Budget governance.

---

## Core Mental Models at a Glance

| Architectural Dilemma | Governing Principle | Practical Engineering Rule |
| :--- | :--- | :--- |
| **Network Partition vs. Latency** | **PACELC Theorem** | Decide explicitly whether an operation requires strict Linearizability (`PC/EC`, e.g., ledger balances) or favors low-latency availability (`PA/EL`, e.g., activity feeds). |
| **Ordering Across Nodes** | **Causality over Wall-Clock Time** | Never rely on `time.Now()` across servers for conflict resolution; use HLC, sequence IDs, or Fencing Tokens. |
| **Cross-Service Atomicity** | **Local ACID + Eventual Consistency** | Avoid distributed 2PC/XA locks; pair local database transactions with the **Transactional Outbox** pattern and idempotent consumers. |
| **Service Boundaries** | **Domain Capabilities over Technical Layers** | Start with a **Modular Monolith** aligned to **Bounded Contexts**; extract microservices only when team autonomy or independent scaling demands it. |
| **Cascading Overload** | **Fail Fast & Contain Blast Radius** | Bound every network call with timeouts, isolate resource pools via **Bulkheads**, and shed excess load before queues saturate. |
