---
title: "System Design: 45-Minute Playbook & Estimation Guide"
description: "This track provides a repeatable, language-agnostic framework for tackling open-ended System Design interviews at the Senior, Staff, and Tech Lead levels, along"
tags: ["architecture", "system-design"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# System Design: 45-Minute Playbook & Estimation Guide

This track provides a repeatable, language-agnostic framework for tackling open-ended System Design interviews at the **Senior, Staff, and Tech Lead** levels, along with canonical case studies covering high-throughput storage, caching, real-time messaging, and geospatial systems.

---

## The 45-Minute System Design Interview Playbook

| Time Window | Phase | Concrete Actions & Deliverables |
| :--- | :--- | :--- |
| **0–5 min** | **Clarify Requirements & Scope** | Define **Functional Requirements** (top 3–4 core user flows) and **Non-Functional Requirements** (DAU/MAU, read-to-write ratio, availability SLA `99.9%` vs. `99.99%`, latency `p99`, consistency vs. availability preference). |
| **5–10 min** | **Back-of-the-Envelope Estimation** | Calculate average & peak **QPS / RPS** (`Peak = 2x–3x Avg`), **Storage growth** over 5 years, **Bandwidth** (ingress/egress), and **Cache RAM** (`80/20 rule` — cache top 20% hot working set). |
| **10–20 min** | **High-Level Design (HLD) & APIs** | Sketch the end-to-end architecture diagram (`Client -> Edge/LB -> Stateless Services -> Cache/Queue -> Storage`). Define core REST/gRPC/WebSocket contracts and primary database schemas. |
| **20–38 min** | **Deep Dive & Bottleneck Resolution** | Proactively address the hardest 2–3 bottlenecks: sharding keys, hot-key mitigation, async fan-out, idempotency, distributed locks, or storage engine selection (**LSM-Tree vs. B+Tree**). |
| **38–45 min** | **Failure Modes, Observability & Wrap-Up** | Walk through single points of failure (SPOFs), multi-region failover, circuit breakers, load shedding, and key RED/USE metrics. |

---

## Latency & Capacity Numbers Every Architect Should Know

### Latency Reference Numbers
* **L1 / L2 CPU Cache Reference:** `~1–5 ns`
* **Main Memory (RAM) Reference:** `~100 ns`
* **Redis / Memcached In-Memory Network Lookup (Same AZ):** `~0.5–1 ms`
* **NVMe SSD Random Read (4 KB):** `~50–150 µs` (`0.1 ms`)
* **Same-Datacenter Network Round-Trip:** `~0.5 ms`
* **PostgreSQL / MySQL Indexed Point Query:** `~1–5 ms`
* **Cross-Continent Network Round-Trip (US-East $\leftrightarrow$ Europe):** `~70–100 ms`

### Throughput & Sizing Rules of Thumb
* **Seconds in a Day:** $86\,400 \approx \mathbf{10^5\text{ sec/day}}$ (e.g., $100\text{M}$ requests/day $\approx 1\,000\text{ RPS}$ average, $\approx 3\,000\text{ RPS}$ peak).
* **Seconds in a Month / Year:** $\approx 2.5 \times 10^6\text{ sec/month}$; $\approx 3 \times 10^7\text{ sec/year}$.
* **Single Node Throughput Benchmarks:**
  * **Stateless API Server (Go / FrankenPHP):** `5,000–25,000+ RPS` (CPU/network bound).
  * **Redis Single Shard:** `~80,000–100,000 ops/sec` (`sub-millisecond` latency).
  * **PostgreSQL / MySQL Primary (NVMe):** `~5,000–15,000 write TPS`, `~30,000+ read QPS`.
  * **Apache Kafka Single Partition:** `~10–50 MB/s` sequential disk throughput.

---

## Case Study Roadmap

* **[Core Building Blocks: Load Balancers, Storage Engines & Edge Routing](./01-building-blocks-storage-network.md)** — L4 vs. L7 Load Balancers, B+Tree vs. LSM-Tree internals, GeoDNS, Anycast, and Long-Lived Connections.
* **[Distributed Unique IDs & URL Shortener](./02-case-url-shortener-id-generator.md)** — Snowflake 64-bit IDs, UUIDv7, Key Generation Service (KGS), Base62 encoding, and 100k RPS redirect caching.
* **[Distributed Rate Limiter & API Gateway](./03-case-rate-limiter-api-gateway.md)** — Token Bucket, Leaky Bucket, Sliding Window Log/Counter, atomic Redis Lua scripts, and failure modes.
* **[Social News Feed & Timeline](./04-case-news-feed-social-graph.md)** — Fan-out on Write (Push) vs. Fan-out on Read (Pull), Hybrid Celebrity Model, and cursor pagination.
* **[Real-Time Chat & Presence System](./05-case-chat-realtime-messaging.md)** — Stateful WebSocket gateways, service discovery, causal message ordering, group fan-out, and offline push sync.
* **[Distributed Web Crawler & Search Indexing](./06-case-distributed-web-crawler.md)** — Politeness & per-host queues, URL Frontier, Bloom Filters, SimHash near-duplicate detection, and DNS caching.
* **[Video Streaming & Media Pipeline](./07-case-video-streaming-media.md)** — Presigned S3 multipart uploads, DAG transcoding workers, Adaptive Bitrate Streaming (HLS/DASH), and multi-CDN edge delivery.
* **[Geospatial Systems & Ride-Hailing](./08-case-geolocation-ride-hailing.md)** — Geohash, QuadTree, Google S2, Uber H3 hexagons, high-frequency driver location ingestion, and real-time matching.
* **[AI Inference Gateway & Distributed RAG Platform](./09-case-ai-inference-rag-platform.md)** — Token-based rate limiting (TPM/RPM), semantic caching, KV-cache prefix-aware GPU routing, and hybrid HNSW + BM25 retrieval.
* **[Distributed Cloud File Storage & Sync](./10-case-cloud-file-storage-sync.md)** — Content-defined chunking (FastCDC), SHA-256 content-addressable deduplication, delta sync, and cross-device WebSocket notifications.

---

## Quick Capacity Estimation Formulas & Storage Decision Matrix

### Back-of-the-Envelope Formulas
* **Average RPS:** $\text{RPS}_{\text{avg}} = \frac{\text{DAU} \times \text{Requests per User per Day}}{86\,400\text{ (\approx 10^5)}}$
* **Peak RPS:** $\text{RPS}_{\text{peak}} = \text{RPS}_{\text{avg}} \times (2\text{ to }3)$ (use $5\times$–$10\times$ for flash-sale / ticket-drop workloads).
* **5-Year Storage:** $\text{Daily New Records} \times \text{Avg Record Size (Bytes)} \times 365 \times 5 \times \text{Replication Factor (3)}$.
* **Bandwidth (Ingress/Egress):** $\text{RPS}_{\text{peak}} \times \text{Avg Payload Size (Bytes)} \times 8\text{ bits}$.

### Storage & Broker Selection Matrix

| Workload Requirement | Primary Choice | Why Not Alternatives |
| :--- | :--- | :--- |
| **ACID transactions, complex joins, relational integrity** | **PostgreSQL / MySQL (InnoDB)** | NoSQL lacks multi-table ACID joins and strict relational constraints. |
| **High-throughput writes (`100k+ TPS`), time-series, chat history** | **Cassandra / ScyllaDB (LSM-Tree)** | B+Tree primary nodes suffer random page-split I/O saturation under massive write volume. |
| **Sub-millisecond cache, leaderboards, rate limiting, locks** | **Redis / Valkey** | Disk-backed databases cannot sustain `100k+ ops/sec` at `< 1 ms` latency per node. |
| **Full-text search, faceted filtering, log aggregation** | **Elasticsearch / OpenSearch** | SQL `LIKE '%term%'` triggers full table scans; inverted indexes resolve faceted search in milliseconds. |
| **Columnar OLAP analytics over billions of rows** | **ClickHouse / Apache Iceberg** | Row-oriented OLTP engines read entire rows from disk instead of scanning compressed single columns. |
| **Durable event streaming, replayability, high throughput** | **Apache Kafka** | Traditional message brokers (RabbitMQ) delete messages upon ACK and lack partitioned log replay. |
