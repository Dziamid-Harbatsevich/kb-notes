---
title: "Capacity Estimation and Architecture Evolution (Back-of-the-Envelope)"
description: "45-minute System Design interview timeline, 6 back-of-the-envelope capacity constants, step-by-step Notification System estimation example, and the 4-stage architecture evolution ladder."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Capacity Estimation and Architecture Evolution (Back-of-the-Envelope)

In a **System Design** interview, an experienced interviewer is not looking for someone who immediately draws Kafka, Cassandra, and 10 microservices on the whiteboard—they are testing **engineering pragmatism**: the ability to estimate real-world load in 2 minutes and choose the **minimum viable architecture** that solves the problem without over-engineering.

::: info Architectural Foundation
The universal 45-minute interview playbook, CPU/RAM/NVMe/Network latency numbers, and 9 classic System Design case studies (URL Shortener, Rate Limiter, News Feed, Chat, Crawler, Video Streaming, Geospatial H3, AI RAG Gateway, Cloud File Sync) live in [System Design: 45-Minute Playbook & Case Studies](/architecture/system-design/). Below are applied estimations and evolution tiers tailored to the PHP 8.6 / PostgreSQL / Redis stack.
:::

---

## 45-Minute System Design Interview Timeline

The #1 mistake strong candidates make is spending 30 minutes designing database schemas and running out of time before discussing fault tolerance and bottlenecks. Pace yourself across 5 stages:

1. **Requirements & Scope Clarification (5 min):** Clarify functional MVP scope, DAU/MAU, Read/Write ratio, consistency requirements (Strict ACID vs Eventual Consistency), and latency SLAs.
2. **Capacity Estimation — Back-of-the-Envelope (5 min):** Estimate average and peak RPS, 1–3 year storage growth, and hot working-set cache size in RAM.
3. **High-Level Architecture (10 min):** Sketch the end-to-end data flow from client to storage (API Gateway -> PHP runtime -> Cache/Queue -> Database), starting from the **simplest sufficient design** without over-engineering.
4. **Deep Dive into 2–3 Core Bottlenecks (15 min):** Analyze critical paths (race-condition protection via Redis Lua or `FOR UPDATE`, idempotency, Transactional Outbox, partitioning/indexing).
5. **Fault Tolerance, Observability, and Trade-Offs (10 min):** Walk through failure modes (primary DB failover, downstream API outage, replica lag), metrics/alerts, and explicit trade-offs of your design.

---

## Reference Numbers & Formulas for Mental Math

Memorize 6 baseline constants to estimate system load rapidly in your head:

| Metric / Constant | Mental Math Approximation | Why It Matters |
| :--- | :--- | :--- |
| **Seconds per Day** | $86\,400 \approx 10^5$ ($100\,000$ sec) | Converting daily volume to average RPS: $\text{RPS}_{\text{avg}} \approx \frac{\text{Daily Requests}}{10^5}$. |
| **Peak Factor** | $\times 3 \dots \times 5$ over average RPS ($\times 20$ for Flash Sales) | Sizing web worker pools, database connection pools, and Redis capacity. |
| **1 Million Records at 1 KB** | $\approx 1\text{ GB}$ | Estimating database table size or Redis cache footprint. |
| **1 Billion Records at 1 KB** | $\approx 1\text{ TB}$ | Identifying when to introduce partitioning, ClickHouse, or object storage (S3). |
| **Single PostgreSQL Node Throughput** | ~5,000–10,000 simple `SELECT/s`, ~1,500–3,000 `INSERT/UPDATE/s` | Judging whether one Primary database handles write volume without sharding. |
| **Single Redis Node Throughput** | ~80,000–100,000 ops/sec (simple commands) | Sizing RAM and CPU headroom for caching, rate limiting, and queues. |

---

## Step-by-Step Estimation Walkthrough (Example: Notification System)

**Prompt:** 10 million daily active users (DAU). Each user receives an average of 5 notifications per day (50 million notifications/day total). Each delivery log entry is ~500 bytes, retained for 3 years.

1. **Average & Peak RPS:**
   * $\text{RPS}_{\text{avg}} = \frac{50\,000\,000}{100\,000} = \mathbf{500\text{ RPS}}$.
   * $\text{RPS}_{\text{peak}} = 500 \times 4 = \mathbf{2\,000\text{ RPS}}$ (during peak hours or scheduled campaigns).
   * *Takeaway for Interviewer:* 2,000 RPS is comfortably handled by 2–4 FrankenPHP/PHP-FPM pods + a single Redis cluster + 1 PostgreSQL instance. Spinning up a 10-shard database cluster is completely unnecessary.
2. **Storage Footprint Over 3 Years:**
   * Per day: $50 \times 10^6 \times 500\text{ bytes} = 25\text{ GB/day}$.
   * Per year: $25\text{ GB} \times 365 \approx \mathbf{9\text{ TB/year}}$.
   * Over 3 years: **~27 TB** (excluding database indexes, which add another 30–50%).
   * *Takeaway for Interviewer:* Keeping 35 TB of hot logs in a single PostgreSQL database is expensive and slows down backups. Retain only 7 days ($175\text{ GB}$ in daily partitions) in PostgreSQL, and stream older logs to **ClickHouse** (10–15x compression -> ~2–3 TB on disk) or cold **S3** storage.
3. **Cache RAM Footprint (80/20 Rule):**
   * Cache the hottest 20% of active users (2 million user preference profiles at 500 bytes each):
     $$2 \times 10^6 \times 500\text{ bytes} = \mathbf{1\text{ GB RAM}}$$
   * *Takeaway:* Accounting for Redis data-structure overhead (~2x), a **4 GB RAM** Redis instance easily holds the entire hot working set.

---

## Architecture Evolution Ladder: Preventing Over-Engineering

In interviews, always start with the **simplest working architecture** and evolve it step by step, tying every addition to a concrete bottleneck:

| Stage & Scale | Architecture | Trigger to Advance to Next Stage |
| :--- | :--- | :--- |
| **Stage 1. Launch**<br>*(up to 100–300 RPS)* | **Modular Monolith** (Laravel / Symfony + FrankenPHP) + **1 PostgreSQL** + **1 Redis** (cache & Horizon/Messenger queues). | Database CPU/IOPS sustained > 70%, or long-running tasks (reports, AI, campaigns) starve HTTP workers. |
| **Stage 2. Read Scaling**<br>*(300–2,000 RPS)* | Multiple stateless PHP pods behind a load balancer + **PgBouncer** + **PostgreSQL Read Replicas** + aggressive HTTP/Redis caching. | Single Primary **write throughput** saturates, complex full-text search is needed, or event routing becomes complex. |
| **Stage 3. Async & Specialization**<br>*(2,000–10,000 RPS)* | Introduce **Transactional Outbox** + message broker (**RabbitMQ / Kafka**), offload search to **Elasticsearch** and analytics to **ClickHouse**, isolate heavy domains. | Single database exceeds disk/RAM capacity or hot-table row locks block throughput growth. |
| **Stage 4. Horizontal Partitioning**<br>*(10,000+ RPS, TBs of data)* | **Database Sharding** by partition key (`tenant_id` / `user_id`), CQRS with dedicated read projections, distributed Sagas, multi-region deployment. | Justified only once vertical scaling limits of a single database cluster are genuinely reached. |
