---
title: "PHP, Highload, and System Architecture: Preparation Roadmap"
description: "Knowledge base for Senior and Team Lead technical interviews covering PHP 8.4–8.6, Laravel, Symfony, PostgreSQL/MySQL, Redis, Kafka/RabbitMQ, Kubernetes, and AI/RAG."
tags: ["php", "architecture", "system-design", "patterns"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# PHP, Highload, and System Architecture: Preparation Roadmap

Knowledge base for **Senior** and **Team Lead** technical interviews (covering PHP 8.4–8.6, Laravel, Symfony, PostgreSQL/MySQL, Redis, Kafka/RabbitMQ, Kubernetes, and AI/RAG).

---

## Study Tracks by Goal

Choose a study track based on how much time remains before your interview and where the role places emphasis:

| Study Scenario | Where to Start | Estimated Time |
| :--- | :--- | :--- |
| **Rapid Pre-Call Review** | [Blitz Cheatsheet (15 min)](./07-interview-practice/cheatsheet-behavioral.md) -> [Capacity Estimation & Timing](./07-interview-practice/capacity-estimation.md) -> [Decision Matrix](./07-interview-practice/system-design.md#system-design-decision-matrix) | 30–60 min |
| **Focus on Senior Laravel / Symfony** | [Laravel Deep Dive](./06-frameworks/laravel-deep-dive.md) -> [Symfony Deep Dive](./06-frameworks/symfony-deep-dive.md) -> [Highload Framework Patterns](./06-frameworks/laravel-symfony.md) -> [Live-Coding Refactoring](./07-interview-practice/live-coding.md) | 2–3 hours |
| **Focus on Highload & Databases** | [SQL, InnoDB & Caching](./03-databases-distributed/sql-innodb-cache.md) -> [PostgreSQL/MySQL Internals & HA](./03-databases-distributed/db-internals-ha.md) -> [Brokers, Outbox & Saga](./03-databases-distributed/brokers-distributed.md) -> [System Design Case Studies](./07-interview-practice/system-design.md) | 3–4 hours |
| **Deep PHP 8.6 & Zend Internals** | [Types, SPL & Money](./01-php-core/types-spl.md) -> [Memory (`zval`, CoW, GC)](./01-php-core/zval-refcount-cow-gc.md) -> [Arrays (`HashTable`) & Strings](./01-php-core/hashtable-and-packed-arrays.md) -> [OOP & Zend Engine](./01-php-core/oop-zend-internals.md) -> [Output Opcodes & Buffering](./01-php-core/output-buffering.md) -> [OPcache, Preloading & JIT](./01-php-core/opcache-preloading-jit.md) -> [SAPI Lifecycle & Worker Mode](./01-php-core/request-lifecycle-and-sapi.md) -> [PHP 8.6 Features & Hardening](./01-php-core/modern-php-hardening.md) | 3–4 hours |

---

## Complete Section Map

### 1. PHP Core & Standard Library
* [Type System, SPL, Functions, Streams, Money (`BcMath`), and Timezones](./01-php-core/types-spl.md)
* [Memory in PHP: `zval`, Reference Counting, CoW, and Cycle Collector (GC)](./01-php-core/zval-refcount-cow-gc.md)
* [Memory Management, Garbage Collector (GC), and Xdebug Profiling](./01-php-core/memory-gc-debug.md)
* [PHP Array Internals: `HashTable`, `Packed Array`, and Big O Complexity](./01-php-core/hashtable-and-packed-arrays.md)
* [Strings in PHP: `zend_string`, Interned Strings, CoW, and Encodings (`mbstring`)](./01-php-core/zend-string-and-encodings.md)
* [OOP Under the Hood in Zend Engine: `zend_class_entry`, `zend_object`, LSB, and `Traits`](./01-php-core/oop-zend-internals.md)
* [PHP Output Constructs: `echo` vs. `print`, Zend VM Opcodes, and Operator Precedence](./01-php-core/echo-vs-print.md)
* [Output Buffering in PHP: `zend_write` Pipeline, Buffer Stack, and SAPI](./01-php-core/output-buffering.md)
* [Error & Exception Handling (`Throwable`) and `Fiber` in PHP 8.x](./01-php-core/errors-exceptions-fibers.md)
* [OPcache, Preloading, and JIT Compiler in PHP 8.x](./01-php-core/opcache-preloading-jit.md)
* [Zend Engine, OPcache, JIT, and Generators](./01-php-core/internals-generators.md)
* [PHP Lifecycle (`MINIT`/`RINIT`/`RSHUTDOWN`/`MSHUTDOWN`) and SAPI Execution Models](./01-php-core/request-lifecycle-and-sapi.md)
* [Async PHP (`Fibers`, `Io\Poll`) and Application Servers (FrankenPHP, RoadRunner, Swoole)](./01-php-core/async-runners.md)
* [Advanced I/O: FFI, `flock` File Locks, and cURL/Guzzle Timeouts](./01-php-core/advanced-io.md)
* [What Is New in PHP 8.6](./01-php-core/php86-features.md)
* [PHP 8.4–8.6 Stack and Production Security Hardening](./01-php-core/modern-php-hardening.md)

### 2. Design Patterns & Architecture
* [Core GoF Patterns and Related Idioms (`Specification`, `Null Object`)](./02-architecture-patterns/gof-patterns.md)
* [Layered Architectures (Hexagonal, Clean), Tactical DDD, and Strangler Fig](./02-architecture-patterns/clean-arch-ddd.md)
* [CQRS, Event Sourcing, Upcasting, and Eventual Consistency](./02-architecture-patterns/cqrs-event-sourcing.md)

### 3. Databases & Distributed Systems
* [SQL, InnoDB, Locking, N+1, Caching, and Redis Lua](./03-databases-distributed/sql-innodb-cache.md)
* [PostgreSQL/MySQL Internals (MVCC, Bloat, Replication Lag) and HA (Patroni)](./03-databases-distributed/db-internals-ha.md)
* [Full-Text Search (Elasticsearch) and OLAP Analytics (ClickHouse)](./03-databases-distributed/search-olap.md)
* [Database Schema Patterns: SQL Trees, SCD Type 2, and `JSONB` vs EAV](./03-databases-distributed/schema-design-patterns.md)
* [Message Brokers (RabbitMQ, Kafka), Transactional Outbox, and Saga](./03-databases-distributed/brokers-distributed.md)
* [AI Integrations in PHP: LLM Streaming, RAG (`pgvector`), AI Agents, and MCP](./03-databases-distributed/ai-rag-llm.md)

### 4. APIs, Security & Code Quality
* [API Design (RFC 9457), gRPC/GraphQL, Rate Limiting, and Webhooks](./04-api-security-quality/api-design-perimeter.md)
* [Web Application Security (OWASP Top 10, Argon2id, JWT, Passkeys)](./04-api-security-quality/security-owasp.md)
* [Testing, Test Doubles, PHPStan, and Deptrac Architectural Tests](./04-api-security-quality/testing-quality.md)

### 5. Operations, Networking & Observability
* [Networking, HTTP/3, CORS, PHP-FPM, Docker (Multi-stage), Kubernetes, and CI/CD](./05-operations-observability/network-k8s-prod.md)
* [Observability: Structured Logs, Metrics (Prometheus RED/USE), and OpenTelemetry](./05-operations-observability/observability.md)
* [Incremental Upgrade Strategy for Large PHP Projects (Rector, Canary)](./05-operations-observability/upgrading-strategy.md)
* [Real-Time Architecture: SSE, WebSockets, Laravel Reverb, and Centrifugo](./05-operations-observability/realtime-websockets.md)
* [Git Workflow, `.git` Internals, Data Recovery, and CI Hooks](./05-operations-observability/git-workflow.md)

### 6. Frameworks Under Highload
* [Laravel Deep Dive: Lifecycle, Eloquent, Horizon, and Octane](./06-frameworks/laravel-deep-dive.md)
* [Symfony Deep Dive: HttpKernel, Doctrine ORM (Unit of Work), and Messenger](./06-frameworks/symfony-deep-dive.md)
* [Comparing Laravel and Symfony DI Containers](./06-frameworks/frameworks-internals.md)
* [Practical Highload Patterns in Laravel and Symfony](./06-frameworks/laravel-symfony.md)

### 7. Interview Practice
* [Capacity Estimation ("Back-of-the-Envelope") and Architecture Evolution](./07-interview-practice/capacity-estimation.md)
* [Algorithms, Data Structures, and Big O in PHP](./07-interview-practice/algorithms-big-o.md)
* [Live-Coding Refactoring Checklist (Code Smells -> Clean PHP 8.6)](./07-interview-practice/live-coding.md)
* ["What Will This Code Output?" Puzzles (PHP 8.x & Laravel Traps)](./07-interview-practice/php-code-puzzles.md)
* [System Design Case Studies (Booking, Billing, Scheduler, Notifications) and Decision Matrix](./07-interview-practice/system-design.md)
* [Blitz Cheatsheet, Tricky Questions Across All Sections, and Behavioral (STAR)](./07-interview-practice/cheatsheet-behavioral.md)
