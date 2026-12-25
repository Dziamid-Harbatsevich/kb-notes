---
title: "Distributed Caching & CDN Topologies"
description: "Caching reduces read latency from tens of milliseconds (disk/network database round-trips) to sub-millisecond memory lookups while shielding primary databases f"
tags: ["architecture", "theory", "data-scalability"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Distributed Caching & CDN Topologies

Caching reduces read latency from tens of milliseconds (disk/network database round-trips) to sub-millisecond memory lookups while shielding primary databases from read saturation. Choosing the wrong caching topology, however, introduces stale data anomalies and cascading failure modes.

---

## Caching Read & Write Patterns

| Pattern | How Reads & Writes Flow | Consistency & Latency Profile | Best Use Case |
| :--- | :--- | :--- | :--- |
| **Cache-Aside (Lazy Loading)** | App checks cache; on **miss**, reads DB, writes to cache, and returns. On write, app updates DB and **invalidates (deletes)** cache key. | Cache holds only requested data; resilient to cache node failure (falls back to DB). First request incurs cache-miss penalty. | General-purpose read-heavy workloads (user profiles, product catalogs). |
| **Read-Through** | App reads *only* from cache provider; cache itself transparently loads from DB on miss. | Simplifies application code; identical cold-start behavior to Cache-Aside. | Standardized data-access layers (e.g., Redis Gears, NCache, CDN origin pull). |
| **Write-Through** | App writes to cache, and cache **synchronously** writes to DB before acknowledging. | Strong cache-DB consistency; higher write latency (two synchronous hops). | Financial/configuration data requiring immediate read-after-write freshness. |
| **Write-Behind (Write-Back)** | App writes to cache (returns immediately); cache flushes batched/coalesced writes to DB asynchronously. | Ultra-fast write throughput; **risk of data loss** if cache crashes before flushing. | High-frequency counters, analytics events, gaming leaderboards, IoT telemetry. |

> **Why Invalidating (`DEL`) Beats Updating (`SET`) on Writes in Cache-Aside:** If two concurrent writes update the DB in order W₁ → W₂, network delays could cause the cache updates to arrive in reverse order (W₂ → W₁), leaving stale data in Redis until TTL expires. Deleting the key (`DEL`) forces the next reader to fetch the true state from the database.

---

## Three Classic Cache Failure Modes & Defenses

### 1. Cache Stampede (Thundering Herd)
* **Failure:** A high-traffic cache key expires (e.g., homepage featured deals at 10,000 RPS), causing thousands of concurrent requests to miss the cache simultaneously and slam the database with identical expensive queries.
* **Defenses:**
  * **Distributed Mutex / Singleflight:** Only the first request acquires a short-lived lock (or uses in-process `singleflight` / `Cache::flexible()`) to recompute the value while others wait briefly or receive stale data.
  * **Probabilistic Early Expiration (XFetch):** Recomputes the cache asynchronously *before* its actual TTL expires using an exponential probability curve weighted by recomputation time.

### 2. Cache Penetration
* **Failure:** Malicious or buggy clients repeatedly query non-existent keys (e.g., `GET /products/-999`), bypassing the cache on every request and hitting the database directly.
* **Defenses:**
  * **Negative Caching:** Cache explicit `NULL` / `NOT_FOUND` sentinel values with a short TTL (e.g., 30–60 seconds).
  * **Bloom Filter:** Maintain a compact probabilistic bit-array in memory/Redis representing all valid keys; reject queries for keys guaranteed not to exist in O(1) before touching the database.

### 3. Cache Avalanche
* **Failure:** A massive batch of keys is populated at the exact same timestamp with identical TTLs (e.g., during cache warm-up), causing all of them to expire simultaneously and triggering a system-wide database meltdown.
* **Defense:** **TTL Jitter** — add a random offset to every key's expiration (`baseTTL + random(0, 300s)`) to spread expirations smoothly over time.

---

## Multi-Tier Caching & Edge CDN Invalidation

Modern high-scale architectures layer caches from the user's device down to the database:

```text
[ Browser Cache ] ──► [ Edge CDN (Cloudflare) ] ──► [ L1 In-Memory (Local RAM) ] ──► [ L2 Redis Cluster ] ──► [ Database ]
  (Cache-Control)       (Surrogate-Key / Tags)        (Zero network latency)          (Shared cluster state)
```

* **L1 (In-Process) + L2 (Distributed Redis) Hybrid:** Eliminates network serialization overhead for ultra-hot static dictionaries, invalidated across nodes via **Redis Pub/Sub**.
* **Tag-Based Edge Invalidation (`Surrogate-Key` / `Cache-Tags`):** Rather than purging entire CDN zones or guessing URL permutations, origin servers attach logical tags (`Cache-Tags: product-42, category-dairy`) to HTTP responses, allowing instant single-API-call purging across global edge PoPs whenever an entity updates.

---

## Atomic Cache Operations & Tag Invalidation Mechanics

* **Why Lua Scripts Beat `MULTI/EXEC` in Redis:** In Redis, `MULTI/EXEC` queues commands without branching logic—you cannot read a value, inspect its TTL or remaining tokens, and conditionally write back inside a single transaction without optimistic `WATCH` retries. Executing a Lua script (`EVAL` / `EVALSHA`) runs **atomically on Redis's single-threaded event loop**, eliminating race conditions in one network round-trip.
* **Tag-Based Invalidation in Redis (`SET` Reverse Index):** Unlike Memcached/Drupal or Cloudflare `Cache-Tags`, native Redis does not support invalidating keys by tag out of the box. Implement tag invalidation by maintaining a `tag:{name}` Redis `SET` storing all member cache keys (with a TTL slightly longer than the longest member key) and deleting both the member keys and the tag set via a Lua script on invalidation.
* **In-Process Coalescing (`singleflight`) vs. Distributed Lock:** Use in-process request coalescing (`singleflight` in Go) to deduplicate concurrent misses *within a single pod* with zero Redis overhead, and combine it with a short-lived Redis `SET NX PX` lease lock (or stale-while-revalidate `Cache::flexible`) to prevent cross-pod database stampedes.
