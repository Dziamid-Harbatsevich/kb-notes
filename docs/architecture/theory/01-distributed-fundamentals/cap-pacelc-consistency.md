---
title: "CAP, PACELC & Consistency Models"
description: "In distributed systems, data is replicated across multiple nodes to achieve high availability, fault tolerance, and low read latency. Understanding the fundamen"
tags: ["architecture", "theory", "distributed-fundamentals"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# CAP, PACELC & Consistency Models

In distributed systems, data is replicated across multiple nodes to achieve high availability, fault tolerance, and low read latency. Understanding the fundamental theorems and consistency guarantees governing replicated state is essential for defending architectural trade-offs.

---

## The CAP Theorem & Common Misconceptions

Formulated by Eric Brewer and proven by Gilbert and Lynch, the **CAP Theorem** states that in the presence of a **Network Partition (`P`)**, a distributed data store can provide at most one of two guarantees:

* **Consistency (`C` — specifically *Linearizability*):** Every read receives the most recent write or an error. All nodes observe the exact same data at the exact same instant.
* **Availability (`A`):** Every non-failing node returns a non-error response for every request, without guaranteeing that it contains the most recent write.
* **Partition Tolerance (`P`):** The system continues to operate despite arbitrary message loss or network delays between nodes.

### Why "2 out of 3 (CA vs. CP vs. AP)" is a Misleading Simplification
1. **Network partitions (`P`) are unavoidable in real networks:** Cables get cut, switches fail, and GC pauses drop packets. Therefore, you cannot "opt out" of `P`—a distributed system must choose between **CP** (reject writes/reads on the minority side of a partition to preserve linearizability) or **AP** (accept writes on both sides and reconcile conflicts later).
2. **CAP says nothing about normal operation:** When the network is healthy (no partition), a system can provide both Consistency and Availability—yet still face a critical trade-off between **Latency** and **Consistency**.

---

## The PACELC Theorem (Complete Trade-Off Model)

Proposed by Daniel Abadi, **PACELC** extends CAP to cover both partitioned and healthy network states:

> **If** there is a **P**artition, how does the system trade off **A**vailability and **C**onsistency; **E**lse (when the system is running normally without partitions), how does it trade off **L**atency and **C**onsistency?

| System / Database | Partition Behavior (`PAC`) | Normal Operation (`ELC`) | Architectural Reasoning |
| :--- | :---: | :---: | :--- |
| **PostgreSQL / MySQL (Sync Replication), etcd, ZooKeeper** | **PC** | **EC** | Uses consensus or synchronous replication; refuses minority writes on partition and pays network round-trip latency during normal writes to guarantee strong consistency. |
| **Amazon DynamoDB (Default), Cassandra, Riak** | **PA** | **EL** | Prioritizes low-latency local writes and high availability (`W=1`), propagating updates asynchronously in the background (tunable to `PC/EC` via quorums). |
| **MongoDB (Default Primary-Secondary)** | **PC** | **EL** | Rejects writes if primary loses majority quorum (`PC`), but allows fast single-node primary writes without waiting for all secondaries (`EL`). |
| **Cosmos DB (Bounded Staleness / Session)** | **PA / PC** | **EL / EC** | Exposes explicit consistency levels per request so engineers can tune latency vs. freshness dynamically. |

---

## Spectrum of Consistency Models (Strongest to Weakest)

```text
Strongest ◄──────────────────────────────────────────────────────────► Weakest
Linearizability ──► Sequential Consistency ──► Causal Consistency ──► Eventual Consistency
```

### 1. Linearizability (Strong / External Consistency)
* **Definition:** Behaves as if there is only a **single copy** of the data, and every operation takes effect atomically at a single point in real time between its invocation and completion. Once one client reads a new value, *all* subsequent reads by *any* client must return that value (or a newer one).
* **Use Cases:** Distributed locks, leader election (`etcd`, `ZooKeeper`), financial account balances, unique username/seat reservation.
* **Cost:** High latency (requires cross-node coordination/quorum on reads and writes) and reduced availability during network partitions.

### 2. Sequential Consistency
* **Definition:** All nodes see all operations in the **exact same global order**, and operations from each individual client appear in the order issued—but without requiring alignment to real-world wall-clock time (a node may lag slightly behind real time as long as the global sequence is preserved).

### 3. Causal Consistency
* **Definition:** Operations that are **causally related** (e.g., a user posts a comment and another user replies to it) must be seen by every node in the exact causal order. Concurrent, unrelated operations may be observed in different orders by different nodes.
* **Advantage:** The strongest consistency model achievable in an **available, partition-tolerant (AP)** system without paying global linearizable coordination latency.

### 4. Eventual Consistency & Client-Centric Guarantees
* **Definition:** If no new updates are made to an object, all replicas will *eventually* converge to the same value. During the convergence window, stale reads occur.
* **Practical Session Guarantees (Fixing UX Anomalies in Eventual Consistency):**
  * **Read-Your-Writes (RYW):** After a user updates their profile, their subsequent reads must reflect that change (implemented by routing the user's reads to the primary DB for `N` seconds after a write, or comparing LSN/version tokens).
  * **Monotonic Reads:** Once a user observes data at version $V_2$, subsequent reads by that user will never return an older version $V_1$ (implemented via sticky routing to the same replica).
  * **Monotonic Writes:** Writes by the same client are serialized in the exact order they were issued.
