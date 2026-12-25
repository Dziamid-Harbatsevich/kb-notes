---
title: "Search (Elasticsearch), OLAP (ClickHouse), and Service APIs (gRPC, GraphQL, Rate Limiting)"
description: "Choosing specialized storage engines for full-text search (Elasticsearch/OpenSearch) and analytical OLAP workloads (ClickHouse), plus REST/gRPC/GraphQL DataLoader and Redis Lua rate limiting."
tags: ["php", "databases", "distributed-systems"]
tracked_components: ["postgres", "mysql", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Search (Elasticsearch), OLAP (ClickHouse), and Service APIs (gRPC, GraphQL, Rate Limiting)

Senior-level interviews test your ability to select specialized storage engines for workloads where relational databases fall short (full-text search, faceted filtering, billion-row analytics), as well as designing high-throughput inter-service contracts and perimeter rate limiting.

---

## Full-Text Search: Elasticsearch / OpenSearch

A standard `LIKE '%smartphone%'` in PostgreSQL/MySQL bypasses B-Tree indexes (triggering a `Seq Scan`), ignores morphology (typos, inflections, synonyms), and cannot rank results by relevance.

### 1. How an Inverted Index Works
* Unlike a forward row table (`Document -> Words`), an **inverted index** builds a dictionary of every unique term and stores a sorted list of matching document IDs (**Posting List**) along with term positions.
* **Text Analysis Pipeline (Analyzer):**
  1. *Character Filters:* strips HTML tags (`<b>`), normalizes characters.
  2. *Tokenizer:* splits text into discrete word tokens.
  3. *Token Filters:* lowercases tokens (`lowercase`), drops stop words ("the", "in", "on"), applies **stemming / lemmatization**, and expands synonyms (`iphone` = `apple phone`).
* **Relevance Scoring:** The **BM25** algorithm scores document relevance using term frequency within the document (TF), inverse document frequency across the corpus (IDF), and field length normalization.

### 2. Highload Elasticsearch Pitfalls & Mitigations
* **Deep Pagination Problem (`from` / `size`):** By default, Elasticsearch blocks pagination past `from + size > 10,000` because every shard must sort `from + size` hits, transmit them to the coordinator node, and let the coordinator re-sort $N_{\text{shards}} \times 10\,000$ records.
  * *Fix:* Use **`search_after`** (keyset pagination over the last hit's sort values paired with a `pit` Point-in-Time cursor).
* **Zero-Downtime Reindexing (Mapping Changes):** Elasticsearch forbids changing the field type of an existing mapping property (e.g., `text` -> `keyword`).
  * *Fix via Index Aliases:* Applications query an alias `products_current` rather than a concrete index `products_v1`. On schema changes, create `products_v2`, backfill via `_reindex` (or replay from DB/Kafka), atomically swap the `_aliases` pointer from `v1` to `v2`, and delete the old index.
* **Primary Database Synchronization:** Never update Elasticsearch synchronously inside the same HTTP request that writes to PostgreSQL/MySQL! Sync asynchronously via **Transactional Outbox + Kafka/RabbitMQ** or CDC (**Debezium**), batching writes via the `_bulk` API (500–1,000 documents per request).

---

## OLAP vs OLTP: Billion-Row Analytics in ClickHouse

When dashboards, conversion funnels, notification logs, or clickstreams span billions of rows across years, PostgreSQL hits disk and CPU ceilings because row-oriented engines read every column of a tuple from disk even when `SELECT` projects only two columns.

| Dimension | OLTP (PostgreSQL / MySQL) | OLAP ([ClickHouse](https://clickhouse.com)) |
| :--- | :--- | :--- |
| **Physical Storage** | **Row-oriented:** all columns of a single record sit contiguously on disk. | **Column-oriented:** each column's values reside in separate compressed files. |
| **Compression Ratio** | Low (1.5–3x) because heterogeneous column types (`int`, `varchar`, `timestamp`) sit side by side. | Extreme (**10–20x**) via LZ4 / ZSTD over homogeneous column arrays. |
| **Execution Engine** | Tuple-at-a-time row processing. | **Vectorized Query Execution:** processes column vectors in batches using CPU SIMD instructions. |
| **`UPDATE` / `DELETE`** | Fast point transactions by primary key. | **Anti-pattern!** Mutations (`ALTER TABLE ... UPDATE/DELETE`) rewrite entire data parts on disk asynchronously. |
| **Insert Pattern** | Frequent single-row `INSERT`s per second. | **Infrequent large batches** (1,000–50,000 rows per `INSERT` once per second). |

* **Handling Mutable Records in ClickHouse:** Instead of `UPDATE`, use the **`ReplacingMergeTree(version)`** table engine—append a new row with an incremented `version`, and background part merges deduplicate down to the latest version (query with `FINAL` or `argMax(col, version)`).

---

## Inter-Service APIs: REST vs gRPC vs GraphQL

| Dimension | REST (JSON over HTTP/1.1–2) | [gRPC](https://grpc.io) (Protobuf over HTTP/2) | [GraphQL](https://graphql.org) |
| :--- | :--- | :--- | :--- |
| **Wire Format** | Textual JSON (human-readable, verbose payload size). | Binary **Protocol Buffers** (3–5x smaller and faster to parse). | JSON tailored to client query (clients select exact fields). |
| **Contract & Typing** | Loose (documented externally via OpenAPI / Swagger). | **Strict `.proto` schema** with generated PHP client and server stubs. | Strict GraphQL SDL type schema. |
| **PHP Use Cases** | Public APIs, external partner integrations, standard CRUD services. | High-throughput internal service-to-service calls (e.g., PHP <-> Go / RoadRunner gRPC). | BFF (Backend-for-Frontend) for mobile apps and rich SPAs aggregating multiple backends. |

## Primary GraphQL Trap: The N+1 Problem & DataLoader Pattern
* In GraphQL, every nested field resolver (`Order.customer`, `OrderLine.product`) runs independently per list element, triggering an N+1 storm of database or microservice calls.
* **Solution — DataLoader (Per-Request Batching + Caching):** Resolvers do not issue SQL queries immediately; instead, they enqueue requested IDs into a `DataLoader` buffer (via deferred promises / `Fibers` in `webonyx/graphql-php`), which executes **one batched query** (`WHERE id IN (1, 2, 3, ...)`) and distributes results back to each resolver.

---

## Perimeter Protection: Rate Limiting Algorithms & Redis Lua

**Rate Limiting** protects APIs from DDoS traffic, credential brute-forcing, catalog scraping, and cascading backend overload.

### Comparing Popular Rate Limiting Algorithms
1. **Fixed Window Counter:** Counter `INCR rate:{user}:{minute}` with `EXPIRE 60`. *Flaw:* boundary burst spike—a client can send 100 requests at `00:59` and another 100 at `01:01` (200 requests in 2 seconds despite a 100/min cap).
2. **Sliding Window Log / Counter:** Eliminates boundary spikes by weighting the prior window or tracking exact request timestamps inside a `Redis ZSET`.
3. **Token Bucket (Industry Standard):** A bucket of capacity `capacity` refills at a constant `refill_rate` tokens/sec; each request consumes 1 token. *Advantage:* permits controlled short bursts while enforcing a strict average rate.

### Sliding Window Rate Limiter in PHP 8.2+ & Redis Lua

```php
<?php

declare(strict_types=1);

final readonly class SlidingWindowRateLimiter
{
    public function __construct(private \Redis $redis) {}

    /**
     * Atomically enforces a sliding-window request limit (Redis ZSET + Lua).
     *
     * @return bool true — request allowed, false — rate limit exceeded (HTTP 429)
     */
    public function allowRequest(string $clientKey, int maxRequests, int windowSeconds): bool
    {
        $luaScript = <<<'LUA'
            local key         = KEYS[1]
            local nowMs       = tonumber(ARGV[1])
            local windowMs    = tonumber(ARGV[2])
            local maxRequests = tonumber(ARGV[3])
            local memberId    = ARGV[4]

            local windowStart = nowMs - windowMs

            -- 1. Evict expired timestamps outside the sliding window
            redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)

            -- 2. Check current request count inside the window
            local currentCount = redis.call('ZCARD', key)
            if currentCount >= maxRequests then
                return 0
            end

            -- 3. Record current request and refresh key TTL
            redis.call('ZADD', key, nowMs, memberId)
            redis.call('PEXPIRE', key, windowMs)

            return 1
        LUA;

        $nowMs    = (int) (microtime(true) * 1000);
        memberId = nowMs . ':' . bin2hex(random_bytes(4));

        return (int) $this->redis->eval($luaScript,
            [
                "rate_limit:{$clientKey}",
                $nowMs, $windowSeconds * 1000,
                $maxRequests, $memberId,
            ],
            1
        ) === 1;
    }
}
```

---

## Evolving APIs Without Breaking Clients (Expand-Contract Pattern)

When updating REST or gRPC contracts, mobile clients may take months to upgrade. To preserve backward compatibility:
* **Never remove or rename response fields in a single deploy.**
* Follow the three-phase **Expand — Migrate — Contract** pattern:
  1. **Expand:** Add the new field alongside the old one (e.g., return both legacy `user_name` and new `full_name`), marking `user_name` as `@deprecated` in OpenAPI/Protobuf.
  2. **Migrate:** Update all web frontends and mobile clients to read `full_name`, verifying via telemetry/logs that traffic to the deprecated field drops to zero.
  3. **Contract:** Remove the deprecated `user_name` field from the contract and codebase.
