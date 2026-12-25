---
title: "Software Architecture & Distributed System Design Hub"
description: "This section bridges foundational distributed systems theory, strategic software design, and canonical System Design case studies with hands-on, production-read"
tags: ["architecture"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Software Architecture & Distributed System Design Hub

This section bridges foundational distributed systems theory, strategic software design, and canonical System Design case studies with hands-on, production-ready infrastructure blueprints.

---

## 1. Distributed Systems Theory
* [CAP, PACELC & Consistency Models](./theory/01-distributed-fundamentals/cap-pacelc-consistency.md) — Network partitions, latency vs. consistency trade-offs, Linearizability, Sequential, Causal, and Eventual consistency.
* [Time, Logical Clocks & Fencing Tokens](./theory/01-distributed-fundamentals/time-clocks-ordering.md) — NTP clock drift, Lamport Timestamps, Vector Clocks, Hybrid Logical Clocks (HLC), and distributed lock safety.
* [Replication, Quorums & Consensus (Raft)](./theory/01-distributed-fundamentals/consensus-replication.md) — Single-leader, multi-leader, Dynamo-style leaderless quorums ($R + W > N$), Split-Brain prevention, Raft consensus mechanics, and CRDTs.

## 2. Data Scalability & Distributed Transactions
* [Partitioning, Sharding & Consistent Hashing](./theory/02-data-scalability/partitioning-sharding-routing.md) — Range vs. hash sharding, Consistent Hashing with virtual nodes, scatter-gather queries, and hotspot mitigation.
* [Distributed Transactions (2PC vs Saga)](./theory/02-data-scalability/distributed-transactions-sagas.md) — Two-Phase Commit blocking pitfalls, Orchestrated vs. Choreographed Sagas, Semantic Locks, and Transactional Outbox.
* [Distributed Caching & CDN Topologies](./theory/02-data-scalability/caching-cdn-topologies.md) — Cache-Aside, Read/Write-Through, Write-Behind, stampede/penetration defenses, and multi-tier edge invalidation.

## 3. Architectural Styles, DDD & Event-Driven Architecture
* [Architectural Styles: Modular Monolith, Hexagonal & Clean](./theory/03-architectural-styles-ddd/architectural-styles-comparison.md) — Dependency Inversion, Ports & Adapters, Onion/Clean Architecture, and when to choose a Modular Monolith over Microservices.
* [Strategic Domain-Driven Design (DDD)](./theory/03-architectural-styles-ddd/domain-driven-design-strategic.md) — Core/Supporting/Generic subdomains, Ubiquitous Language, Bounded Contexts, and Context Mapping (ACL, OHS, Conformist).
* [Event-Driven Architecture, CQRS & Event Sourcing](./theory/03-architectural-styles-ddd/event-driven-cqrs-es.md) — Event Notification vs. Event-Carried State Transfer (ECST), Event Sourcing, Snapshots, and Schema Evolution.

## 4. Microservices Patterns & Resiliency
* [Decomposition, API Gateway & Service Mesh](./theory/04-microservices-resiliency/microservices-decomposition-communication.md) — Strangler Fig migration, Backend-for-Frontend (BFF), API Gateway routing, and Service Mesh (Sidecar vs. Ambient).
* [Resiliency, Bulkheads & Load Shedding](./theory/04-microservices-resiliency/resiliency-fault-tolerance.md) — Cascading failure prevention, Bulkhead isolation, Circuit Breakers, Adaptive Concurrency Limits, Retry budgets, Cell-Based Architecture, and Shuffle Sharding.
* [Evolutionary Architecture, ADRs & SLOs](./theory/04-microservices-resiliency/evolutionary-architecture-adr.md) — Architecture Decision Records (ADRs), automated Fitness Functions, and SLI/SLO/Error Budget governance.

## 5. System Design Case Studies & Playbook
* [System Design: 45-Minute Playbook & Case Studies](./system-design/index.md) — Structured interview framework, latency/capacity reference numbers, storage engine internals (**B+Tree vs. LSM-Tree**, **Apache Iceberg**), and 9 canonical architectures (**Snowflake IDs / URL Shortener**, **Distributed Rate Limiter**, **Hybrid Fan-Out News Feed**, **Real-Time Chat**, **Distributed Web Crawler**, **HLS Video Streaming**, **Geospatial Ride-Hailing**, **AI Inference Gateway & RAG**, and **Distributed Cloud File Storage & Sync**).

## 6. Practical Architecture Blueprints
* [End-to-End 3-Tier Ecosystem Blueprint](./blueprints/index.md) — Production blueprint integrating **Next.js (BFF)**, **Laravel (Core API)**, and **Headless WordPress (CMS)** across Docker, multi-tenant MySQL, and Cloudflare Edge.
