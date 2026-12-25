---
title: "Building Blocks: Load Balancers, Storage Engines & Edge Routing"
description: "Mastering the underlying mechanics of traffic routing and disk storage engines allows you to justify why a specific database or proxy fits a workload rather tha"
tags: ["architecture", "system-design"]
tracked_components: ["postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Building Blocks: Load Balancers, Storage Engines & Edge Routing

Mastering the underlying mechanics of traffic routing and disk storage engines allows you to justify *why* a specific database or proxy fits a workload rather than guessing.

---

## Load Balancing: Layer 4 (Transport) vs. Layer 7 (Application)

| Dimension | Layer 4 Load Balancer (NLB / IPVS / HAProxy TCP) | Layer 7 Load Balancer (ALB / Envoy / Nginx HTTP) |
| :--- | :--- | :--- |
| **OSI Layer & Visibility** | Operates on TCP/UDP packets (`IP:Port`). **Cannot inspect** HTTP headers, URLs, cookies, or TLS payload. | Terminates TLS and parses full HTTP/1.1, HTTP/2, HTTP/3, or gRPC frames. |
| **Routing Intelligence** | Routes based on IP/Port hashes (Round Robin, Least Connections). | Routes by URL path (`/api/v1/orders`), `Host` header, cookies, JWT claims, or gRPC method. |
| **Performance & Overhead** | Ultra-high throughput (millions of packets/sec via kernel bypass/eBPF); maintains one end-to-end TCP connection. | Higher CPU/memory cost (TLS handshake + HTTP parsing); maintains separate client and upstream connection pools. |
| **Best Use Case** | Edge ingress in front of L7 proxies, WebSocket TCP passthrough, database/gRPC raw TCP balancing. | Microservice API gateways, canary deployments, sticky sessions, WAF/rate-limiting enforcement. |

### Common Load-Balancing Algorithms
* **Round Robin / Weighted Round Robin:** Cycles sequentially; weights account for heterogeneous server capacities.
* **Least Connections / Least Response Time:** Routes new requests to the node with the fewest active inflight requests or fastest EWMA latency (ideal when request durations vary widely).
* **Consistent Hashing (by `user_id` or `tenant_id`):** Maximizes local in-memory cache hit rates on stateful/semi-stateful nodes.

---

## Database Storage Engines: B+Tree vs. LSM-Tree

Understanding disk storage structures is one of the highest-signal topics in Senior/Staff database discussions:

```text
B+Tree (PostgreSQL, MySQL InnoDB):              LSM-Tree (Cassandra, RocksDB, ScyllaDB, ClickHouse):
  Random In-Place Page Updates (4KB–16KB)         Sequential Append-Only Writes
  [Root] -> [Branch] -> [Leaf Pages on Disk]      [Write] -> WAL + MemTable (RAM) -> Flush SSTables -> Compaction
```

| Characteristic | B+Tree Storage Engine | LSM-Tree (Log-Structured Merge-Tree) |
| :--- | :--- | :--- |
| **Write Path** | Locates target leaf page on disk and **overwrites data in place** (triggers random disk I/O and page splits). | Appends to sequential **WAL** + inserts into sorted in-memory **MemTable** (Red-Black/SkipList); flushes immutable **SSTables** sequentially. |
| **Read Path** | Fast predictable $O(\log_B N)$ tree traversal (3–4 page reads for billions of rows). | Must check MemTable + multiple SSTable levels (accelerated via **Bloom Filters** and sparse block indexes). |
| **Write Amplification** | Higher (rewriting full 16 KB pages + WAL/redo logs for small row updates). | Lower on initial ingestion, though background **Compaction** merges SSTables periodically. |
| **Best Workload** | **Read-heavy OLTP**, point lookups, range scans, strict ACID transactions (`PostgreSQL`, `MySQL`). | **Write-heavy ingestion** (`100k+ writes/sec`), time-series, event logs, IoT telemetry (`Cassandra`, `RocksDB`). |

---

## Global Edge Routing: GeoDNS, Anycast & Long-Lived Connections

1. **GeoDNS:**
   * Authoritative DNS resolves a domain (`https://example.com`) to different regional IP addresses based on the geographic location of the user's DNS resolver (e.g., routing Minsk/EU users to Frankfurt `eu-central-1` and US users to `us-east-1`).
   * *Limitation:* DNS TTL caching delays failover during regional outages.
2. **BGP Anycast (Cloudflare, AWS Global Accelerator):**
   * Multiple globally distributed edge PoPs announce the **exact same IP address** via Border Gateway Protocol (BGP). Internet routers automatically send packets to the topologically closest datacenter, providing instant sub-second failover and DDoS absorption.
3. **Long-Lived Real-Time Connections:**
   * **Short Polling:** Client polls every $N$ seconds (wasteful HTTP overhead, high latency).
   * **Long Polling:** Server holds request open until new data arrives or timeout occurs.
   * **Server-Sent Events (SSE):** Unidirectional server-to-client streaming over standard HTTP (`text/event-stream`), auto-reconnects natively—ideal for LLM token streaming and live feeds.
   * **WebSockets:** Full-duplex persistent TCP tunnel (`ws://` / `wss://`)—ideal for low-latency bidirectional chat, gaming, and collaborative editing.

---

## Modern Analytical Storage: Data Lakehouse & Apache Iceberg

Modern data architectures decouple **compute** from **storage** by combining cheap cloud Object Storage (S3 / GCS) with columnar file formats and transactional table metadata:

* **Columnar Storage (`Apache Parquet`):** Stores values by column rather than by row—enabling high compression ratios (Zstd/Snappy) and **column pruning** (an analytical `SELECT SUM(amount)` query reads *only* the `amount` column bytes from S3, skipping 50 other columns).
* **Open Table Formats (`Apache Iceberg` / `Delta Lake`):** Layer ACID transactions, snapshot isolation, schema evolution, and partition evolution directly on top of immutable Parquet files in S3 via versioned manifest metadata trees—allowing multiple compute engines (`ClickHouse`, `Trino`, `Spark`, `DuckDB`) to query the same petabyte-scale data concurrently without vendor lock-in.
