---
title: "Теория распределённых систем и архитектуры ПО"
description: "Фундаментальные основы распределённых систем, масштабирования данных, стратегического Domain-Driven Design (DDD), событийных паттернов и отказоустойчивых микросервисов."
tags: ["architecture", "theory"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-22"
---

# Теория распределённых систем и архитектуры ПО

Этот трек охватывает математические, алгоритмические и структурные основы построения надёжных распределённых систем и поддерживаемой архитектуры ПО — связывая низкоуровневую механику консенсуса и движков хранения со стратегическим доменным моделированием и организационным масштабированием.

---

## Дорожная карта курса

### 1. Основы распределённых систем
* **[CAP, PACELC и модели согласованности](./01-distributed-fundamentals/cap-pacelc-consistency.md)** — сетевые разделения (network partitions), компромиссы между latency и consistency, Linearizability, Sequential, Causal и Eventual consistency с клиентскими сессионными гарантиями.
* **[Время, логические часы и Fencing Tokens](./01-distributed-fundamentals/time-clocks-ordering.md)** — дрейф кварцевых часов, скачки NTP назад, Lamport Timestamps, Vector Clocks, Hybrid Logical Clocks (HLC), Google TrueTime и защита распределённых блокировок.
* **[Репликация, кворумы и консенсус (Raft)](./01-distributed-fundamentals/consensus-replication.md)** — Single-leader, multi-leader, Dynamo-style leaderless кворумы ($R + W > N$), предотвращение Split-Brain, выборы лидера и репликация лога в Raft, CRDT и failover через Patroni.

### 2. Масштабирование данных и распределённые транзакции
* **[Партиционирование, шардирование и Consistent Hashing](./02-data-scalability/partitioning-sharding-routing.md)** — Key-range vs. hash шардирование, Consistent Hashing с виртуальными нодами (`vnodes`), локальные и глобальные вторичные индексы, запросы scatter-gather и key salting для устранения hotspots.
* **[Распределённые транзакции (2PC против Saga)](./02-data-scalability/distributed-transactions-sagas.md)** — проблемы блокировок в Two-Phase Commit, Orchestrated vs. Choreographed Sagas, Semantic Locks, Commutative Updates, Transactional Outbox и CDC (Debezium).
* **[Распределённое кэширование и топологии CDN](./02-data-scalability/caching-cdn-topologies.md)** — Cache-Aside, Read/Write-Through, Write-Behind, защита от Cache Stampede, Penetration и Avalanche, многоуровневое кэширование L1/L2 и инвалидация CDN по тегам.

### 3. Архитектурные стили, DDD и Event-Driven Architecture
* **[Архитектурные стили: Modular Monolith, Hexagonal и Clean](./03-architectural-styles-ddd/architectural-styles-comparison.md)** — недостатки слоистой архитектуры N-Tier, Dependency Inversion, Ports & Adapters, Onion/Clean Architecture и выбор Modular Monolith вместо Microservices.
* **[Стратегический Domain-Driven Design (DDD) и Bounded Contexts](./03-architectural-styles-ddd/domain-driven-design-strategic.md)** — поддомены Core, Supporting и Generic, Ubiquitous Language, границы Bounded Context и паттерны Context Mapping (ACL, OHS, Customer-Supplier, Conformist, Shared Kernel).
* **[Event-Driven Architecture, CQRS и Event Sourcing](./03-architectural-styles-ddd/event-driven-cqrs-es.md)** — Event Notification vs. Event-Carried State Transfer (ECST), Domain vs. Integration Events, разделение чтения и записи в CQRS, Event Sourcing, Snapshots и Upcasting.

### 4. Паттерны микросервисов, отказоустойчивость и эволюционное управление
* **[Декомпозиция, API Gateway и Service Mesh](./04-microservices-resiliency/microservices-decomposition-communication.md)** — инкрементальная миграция через Strangler Fig, трафик North-South (API Gateway / BFF) против East-West (Sidecar vs. Ambient Service Mesh) и компромиссы sync vs. async взаимодействия.
* **[Отказоустойчивость, Bulkheads и Load Shedding](./04-microservices-resiliency/resiliency-fault-tolerance.md)** — предотвращение каскадных сбоев, Deadline Propagation, Circuit Breakers, изоляция Bulkhead, Retry Budgets с jitter, Adaptive Concurrency Limits, Cell-Based Architecture и Shuffle Sharding.
* **[Эволюционная архитектура, ADRs и управление через SLO](./04-microservices-resiliency/evolutionary-architecture-adr.md)** — Architecture Decision Records (ADRs), автоматизированные Fitness Functions в CI/CD и управление надёжностью через SLI/SLO/SLA/Error Budget.

---

## Ключевые ментальные модели

| Архитектурная дилемма | Определяющий принцип | Практическое инженерное правило |
| :--- | :--- | :--- |
| **Сетевое разделение против задержки** | **Теорема PACELC** | Явно решайте, требует ли операция строгой Linearizability (`PC/EC`, например балансы счетов) или приоритетна доступность с низкой задержкой (`PA/EL`, например ленты активности). |
| **Упорядочивание между узлами** | **Причинность важнее настенного времени** | Никогда не полагайтесь на `time.Now()` с разных серверов для разрешения конфликтов; используйте HLC, порядковые ID или Fencing Tokens. |
| **Межсервисная атомарность** | **Локальный ACID + Eventual Consistency** | Избегайте распределённых блокировок 2PC/XA; сочетайте локальные транзакции БД с паттерном **Transactional Outbox** и идемпотентными консьюмерами. |
| **Границы сервисов** | **Бизнес-возможности важнее технических слоёв** | Начинайте с **Modular Monolith**, выровненного по **Bounded Contexts**; выделяйте микросервисы только когда этого требуют автономия команд или независимое масштабирование. |
| **Каскадные перегрузки** | **Fail Fast и ограничение радиуса поражения** | Ограничивайте каждый сетевой вызов таймаутами, изолируйте пулы ресурсов через **Bulkheads** и сбрасывайте лишнюю нагрузку до насыщения очередей. |
