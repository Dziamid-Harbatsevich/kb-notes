---
title: "Partitioning, Sharding & Consistent Hashing"
description: "When a dataset exceeds the storage, memory, or write IOPS capacity of a single database node, data must be split across multiple machines (Horizontal Partitioni"
tags: ["architecture", "theory", "data-scalability"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Partitioning, Sharding & Consistent Hashing

When a dataset exceeds the storage, memory, or write IOPS capacity of a single database node, data must be split across multiple machines (**Horizontal Partitioning / Sharding**). Effective sharding maximizes data locality while preventing uneven load distribution (**Hotspots**).

---

## Partitioning Strategies: Range vs. Hash

| Strategy | How It Maps Keys | Advantages | Disadvantages & Risks |
| :--- | :--- | :--- | :--- |
| **Key-Range Partitioning** | Continuous ranges of keys (e.g., `user_id` `1..1M` -> Shard 1, `1M..2M` -> Shard 2, or time ranges). | Fast **range scans** (`WHERE created_at BETWEEN ...`) and ordered queries within a shard. | **Temporal hotspots:** If keys are sequential (timestamps, `UUIDv7`), 100% of new writes hit the single newest shard. |
| **Hash Partitioning** | Applies a deterministic hash function (`murmur3`, `xxhash`) to the shard key (`hash(tenant_id) % N`). | Distributes writes **uniformly** across all shards, eliminating sequential write hotspots. | **Destroys sort order:** Range queries must query every shard in parallel (**Scatter-Gather**). |

---

## Consistent Hashing & Virtual Nodes (vnodes)

Naive modulo hashing (`hash(key) % N`) causes a catastrophic problem during scaling: adding or removing a single node (N → N + 1) changes the modulo divisor for almost every key, forcing **~80–90% of all cached/stored data to migrate across the network** simultaneously.

### How Consistent Hashing Solves Resharding
1. Both **nodes** and **keys** are hashed onto the same circular ring (0 to 2³² - 1).
2. To locate a key, move **clockwise** around the ring until hitting the first node.
3. **Minimal Data Movement:** Adding or removing a node only affects keys in the single arc between the new node and its counter-clockwise neighbor—moving only **1/N of the total keys** on average.
4. **Virtual Nodes (vnodes):**
   * With few physical servers, random placement on the ring creates uneven arcs (some servers get 3x more data than others).
   * Instead of 1 point per server, each physical node is assigned **100–256 virtual positions** scattered around the ring. This guarantees uniform load balance and allows heterogeneous hardware (a 64-core server can be assigned twice as many vnodes as a 32-core server).

```text
                0 / 2^32
             [Node A (v1)]
           /               \
   [Node C (v2)]       [Node B (v1)]   <── Key hashes here -> walks clockwise to Node B

          |                 |
   [Node B (v2)]       [Node A (v2)]
           \               /
             [Node C (v1)]
```

---

## Secondary Indexes & Cross-Shard Queries

Partitioning by primary key (`user_id`) makes single-user lookups $O(1)$ routing, but querying by secondary attributes (`WHERE email = ?` or `WHERE status = 'PENDING'`) introduces two architectural patterns:

1. **Local Secondary Index (Document-Partitioned):**
   * Each shard maintains its own index covering *only* the rows stored on that shard.
   * **Trade-Off:** Writes are fast (single-shard), but reads by secondary attribute require **Scatter-Gather** (fanning out the query to all $N$ shards and merging results—tail latency is bounded by the slowest shard).
2. **Global Secondary Index (Term-Partitioned):**
   * A separate index table partitioned by the secondary attribute itself (e.g., `email` -> `user_id` + `shard_id`).
   * **Trade-Off:** Reads are fast (single lookup), but writes must update multiple shards—typically updated **asynchronously** via event streams/CDC to avoid slow cross-shard distributed transactions.

---

## Mitigating Hotspots (Celebrity / Hot-Key Problem)

Even with uniform hash partitioning, a single viral entity (e.g., a flash-sale product ID or a celebrity profile with millions of followers) routes 100% of traffic for that key to **one physical shard**.

* **Key Salting (Write Splitting):** Append a random suffix `0..K-1` to hot keys (e.g., `product:42_0`, `product:42_1`, ..., `product:42_9`), spreading writes across $K$ shards. Reads for that key must query all $K$ salted keys and aggregate the result, trading read amplification for write scalability.
