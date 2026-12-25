---
title: "Case Study: Distributed Unique IDs & URL Shortener"
description: "Designing a high-scale URL shortener (like Bitly or TinyURL) combined with a distributed unique ID generator tests Base62 encoding, distributed sequence generat"
tags: ["architecture", "system-design"]
tracked_components: ["postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Distributed Unique IDs & URL Shortener

Designing a high-scale URL shortener (like Bitly or TinyURL) combined with a distributed unique ID generator tests **Base62 encoding, distributed sequence generation without coordination bottlenecks, high-ratio read caching, and HTTP redirect semantics**.

---

## Requirements & Back-of-the-Envelope Estimation

### Functional & Non-Functional Requirements
* **Shorten URL:** Given a long URL (with optional custom alias and TTL), return a unique short URL (`https://sho.rt`).
* **Redirect:** Given a short URL, redirect to the original URL in **< 10 ms (`p99`)** with **99.99% availability**.
* **Scale:** `100M` new URLs created per month; **100:1 read-to-write ratio** (`10B` redirects/month).

### Capacity Math
* **Write QPS:** \(100 \times 10^6 / (30 \times 10^5) \approx \mathbf{33\text{ writes/sec}}\) (Peak: `~100 RPS`).
* **Read QPS:** \(33 \times 100 = \mathbf{3\,300\text{ reads/sec}}\) average (Peak: **10,000–50,000 RPS** during viral links).
* **5-Year Storage:** 100M/month × 60 months = 6B records. At `~500 bytes` per record (short key, long URL, user ID, timestamps) \(\approx \mathbf{3\text{ TB}}\).
* **Cache Memory (`80/20 Rule`):** Caching top 20% daily hot links (\(100\text{M daily redirects} \times 0.2 \times 500\text{ bytes} \approx \mathbf{10\text{ GB RAM}}\)) fits comfortably in a single Redis node.

---

## Distributed Unique ID Generation Strategies

| Approach | How It Works | Pros | Cons & Failure Modes |
| :--- | :--- | :--- | :--- |
| **UUIDv4 (128-bit)** | Cryptographically random 128-bit string (`36` chars). | Zero coordination; trivial generation. | Too long for short URLs; random insertion causes **B+Tree page splits** in SQL databases. |
| **UUIDv7 (128-bit, RFC 9562)** | 48-bit Unix millisecond timestamp + 74-bit random bits. | Time-ordered (k-sortable); eliminates B+Tree fragmentation. | Still 128 bits (~22 Base62 chars—great for DB PKs, too long for tiny URLs). |
| **Twitter Snowflake (64-bit)** | `1 bit (sign)` + `41 bits (ms timestamp, ~69 yrs)` + `10 bits (datacenter/worker ID)` + `12 bits (sequence, 4096/ms)`. | Generates **4.09M IDs/sec per node** with zero DB round-trips; fits in `BIGINT` and encodes to **11 Base62 chars**. | Sensitive to **NTP backward clock jumps** (requires monotonic clock guard or waiting out clock drift). |
| **Key Generation Service (KGS)** | Background service pre-generates random 7-char Base62 strings (`62^7 ≈ 3.5 trillion`), stores them in a `keys` DB, and hands out batches to API workers in RAM. | Guaranteed fixed-length non-predictable short codes; zero collision checks on write path. | Must handle KGS failover and avoid leaking unused in-memory batches on worker crash (acceptable at 3.5T keyspace). |

---

## High-Level Architecture & Data Flow

```text
[ Client ] ──► [ Edge CDN / L7 Load Balancer ]
                     │
                     ├── POST /api/v1/urls ──► [ Write Service ] ──► [ Snowflake / KGS ]
                     │                               │
                     │                               ▼
                     │                         [ Primary DB (Sharded by short_code) ]
                     │
                     └── GET /{short_code} ──► [ Redirect Service ]
                                                     │
                                                     ├─ 1. L1 Local LRU Cache (in-process)
                                                     ├─ 2. L2 Redis Cluster (TTL + Jitter)
                                                     └─ 3. DB Read Replica (on Cache Miss)
```

---

## Deep-Dive Architectural Decisions

1. **HTTP `301` vs. `302` / `307` Redirect Status Codes:**
   * **`301 Moved Permanently`:** Browser caches the redirect indefinitely and skips your servers on subsequent clicks—reduces server load, **but breaks click analytics** and makes updating/revoking the destination URL impossible.
   * **`302 Found` / `307 Temporary Redirect`:** Forces the browser to hit your redirect service (or Edge CDN) on every click, enabling real-time analytics (via async Kafka events), A/B routing, and instant link expiration.
2. **Base62 Encoding (`[0-9a-zA-Z]`):**
   * Avoids URL-unsafe characters (`+`, `/`, `=`) found in Base64. A 7-character Base62 string yields $62^7 \approx \mathbf{3.52 \times 10^{12}}$ unique combinations—enough for over 50 years at 2,000 URLs/sec.
3. **Database Partitioning & Cache Penetration Defense:**
   * **Sharding:** Hash-partition by `short_code` across PostgreSQL/MySQL shards or Cassandra/DynamoDB (point lookups by primary key require zero cross-shard joins).
   * **Cache Penetration:** Malicious bots scanning random `/{short_code}` strings bypass Redis and hammer the DB. Protect the database with a **Bloom Filter** in Redis/RAM or cache `NOT_FOUND` sentinels for 60 seconds.
