---
title: "Хаб по архитектуре ПО и проектированию распределённых систем"
description: "Раздел объединяет фундаментальную теорию распределённых систем, стратегическое проектирование ПО и канонические кейсы System Design с готовыми production-инфраструктурными блюпринтами."
tags: ["architecture"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Хаб по архитектуре ПО и проектированию распределённых систем

Этот раздел объединяет фундаментальную теорию распределённых систем, стратегическое проектирование ПО и канонические кейсы System Design с практическими production-ready инфраструктурными блюпринтами.

---

## 1. Теория распределённых систем
Подробнее общую программу трека смотрите в [карте теории распределённых систем и архитектуры ПО](./theory/index.md).

* [CAP, PACELC и модели согласованности](./theory/01-distributed-fundamentals/cap-pacelc-consistency.md) — сетевые разделения (network partitions), компромиссы между latency и consistency, Linearizability, Sequential, Causal и Eventual consistency.
* [Время, логические часы и Fencing Tokens](./theory/01-distributed-fundamentals/time-clocks-ordering.md) — рассинхронизация NTP-часов, Lamport Timestamps, Vector Clocks, Hybrid Logical Clocks (HLC) и безопасность распределённых блокировок.
* [Репликация, кворумы и консенсус (Raft)](./theory/01-distributed-fundamentals/consensus-replication.md) — Single-leader, multi-leader, Dynamo-style leaderless кворумы ($R + W > N$), защита от Split-Brain, механика консенсуса Raft и CRDT.

## 2. Масштабирование данных и распределённые транзакции
* [Партиционирование, шардирование и Consistent Hashing](./theory/02-data-scalability/partitioning-sharding-routing.md) — Range vs. hash шардирование, Consistent Hashing с виртуальными нодами, scatter-gather запросы и устранение hotspots.
* [Распределённые транзакции (2PC vs Saga)](./theory/02-data-scalability/distributed-transactions-sagas.md) — проблемы блокировок в Two-Phase Commit, Orchestrated vs. Choreographed Sagas, Semantic Locks и Transactional Outbox.
* [Распределённое кэширование и топологии CDN](./theory/02-data-scalability/caching-cdn-topologies.md) — Cache-Aside, Read/Write-Through, Write-Behind, защита от cache stampede и cache penetration, многоуровневая инвалидация на edge.

## 3. Архитектурные стили, DDD и Event-Driven Architecture
* [Архитектурные стили: Modular Monolith, Hexagonal и Clean](./theory/03-architectural-styles-ddd/architectural-styles-comparison.md) — Dependency Inversion, Ports & Adapters, Onion/Clean Architecture и критерии выбора Modular Monolith вместо Microservices.
* [Стратегический Domain-Driven Design (DDD)](./theory/03-architectural-styles-ddd/domain-driven-design-strategic.md) — Core, Supporting и Generic поддомены, Ubiquitous Language, Bounded Contexts и Context Mapping (ACL, OHS, Conformist).
* [Event-Driven Architecture, CQRS и Event Sourcing](./theory/03-architectural-styles-ddd/event-driven-cqrs-es.md) — Event Notification vs. Event-Carried State Transfer (ECST), Event Sourcing, Snapshots и эволюция схем (Schema Evolution).

## 4. Паттерны микросервисов и отказоустойчивость
* [Декомпозиция, API Gateway и Service Mesh](./theory/04-microservices-resiliency/microservices-decomposition-communication.md) — миграция по паттерну Strangler Fig, Backend-for-Frontend (BFF), маршрутизация в API Gateway и Service Mesh (Sidecar vs. Ambient).
* [Отказоустойчивость, Bulkheads и Load Shedding](./theory/04-microservices-resiliency/resiliency-fault-tolerance.md) — предотвращение каскадных сбоев, изоляция Bulkhead, Circuit Breakers, Adaptive Concurrency Limits, Retry budgets, Cell-Based Architecture и Shuffle Sharding.
* [Эволюционная архитектура, ADRs и SLO](./theory/04-microservices-resiliency/evolutionary-architecture-adr.md) — Architecture Decision Records (ADRs), автоматизированные Fitness Functions и управление через SLI/SLO/Error Budget.

## 5. Кейсы System Design и Playbook
* [System Design: 45-минутный Playbook и кейсы](./system-design/index.md) — структурированный фреймворк для интервью, справочные цифры latency/capacity, внутреннее устройство storage-движков (**B+Tree vs. LSM-Tree**, **Apache Iceberg**) и 9 канонических архитектур (**Snowflake IDs / URL Shortener**, **Distributed Rate Limiter**, **Hybrid Fan-Out News Feed**, **Real-Time Chat**, **Distributed Web Crawler**, **HLS Video Streaming**, **Geospatial Ride-Hailing**, **AI Inference Gateway & RAG**, и **Distributed Cloud File Storage & Sync**).

## 6. Практические архитектурные блюпринты
* [End-to-End блюпринт 3-уровневой экосистемы](./blueprints/index.md) — production-блюпринт, объединяющий **Next.js (BFF)**, **Laravel (Core API)** и **Headless WordPress (CMS)** поверх Docker, multi-tenant MySQL и Cloudflare Edge.
