---
title: "Replication, Quorums & Consensus (Raft)"
description: "Replicating state across multiple nodes improves read throughput, geographic latency, and fault tolerance. However, keeping replicas synchronized without data l"
tags: ["architecture", "theory", "distributed-fundamentals"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Replication, Quorums & Consensus (Raft)

Replicating state across multiple nodes improves read throughput, geographic latency, and fault tolerance. However, keeping replicas synchronized without data loss or conflicting writes requires choosing the right replication topology and consensus protocol.

---

## Replication Topologies & Trade-Offs

| Topology | How Writes Work | Strengths | Failure Modes & Trade-Offs |
| :--- | :--- | :--- | :--- |
| **Single-Leader (Primary-Replica)** | All writes go to one **Leader**; changes stream via WAL/Binlog to **Followers** (sync, semi-sync, or async). | Simple conflict-free writes; scales read traffic horizontally across followers. | **Replication lag** causes stale reads; failover risks data loss (async) or split-brain if uncoordinated. |
| **Multi-Leader (Active-Active)** | Multiple nodes accept writes (typically one leader per datacenter) and replicate asynchronously across DCs. | Low write latency across global regions; tolerates an entire datacenter outage. | **Write conflicts** when two regions update the same record concurrently (requires CRDTs or custom merge). |
| **Leaderless (Dynamo-Style)** | Clients send writes and reads directly to multiple replicas in parallel using **Quorums**. | No single point of failure; no failover downtime; high availability under node crashes. | Complex conflict resolution (**Read Repair**, **Anti-Entropy Merkle Trees**, Vector Clocks). |

---

## Dynamo-Style Quorums (R + W > N)

In leaderless systems (Cassandra, DynamoDB, Riak) with N replicas per partition:
* **W (Write Quorum):** Number of replicas that must acknowledge a write before it succeeds.
* **R (Read Quorum):** Number of replicas queried on a read to return the value with the highest version/timestamp.
* **Strict Quorum Condition:** Whenever **R + W > N**, the read set and write set are guaranteed to **overlap by at least one node** containing the latest write.

### Common Quorum Configurations (for N = 3)
* **Balanced (W = 2, R = 2):** Tolerates 1 node failure for both reads and writes.
* **Write-Heavy (W = 1, R = 3):** Ultra-fast writes, slow reads; tolerates 2 node failures on writes, 0 on reads.
* **Read-Heavy (W = 3, R = 1):** Fast single-node reads, slow writes; any single node failure blocks writes.
* **Sloppy Quorums & Hinted Handoff:** During a network partition, if W home nodes are unreachable, the coordinator writes temporarily to healthy reachable nodes (*Sloppy Quorum*) and forwards the data back once the partition heals (*Hinted Handoff*).

---

## Split-Brain & Consensus Algorithms (Raft)

**Split-Brain** occurs when a network partition splits a cluster in two, and both halves promote their own Leader—resulting in divergent, corrupted writes. Consensus algorithms prevent Split-Brain by requiring a **strict majority quorum (\(\lfloor N/2 \rfloor + 1\))** for every leader election and log commit.

### How Raft Consensus Works (`etcd`, `CockroachDB`, `TiKV`, `Consul`)

Raft decomposes consensus into three clean sub-problems:

```text
[ Follower ] ──(Election Timeout, no heartbeat)──► [ Candidate ] ──(Majority Votes)──► [ Leader ]
     ▲                                                  │                                 │
     └────────(Discovers higher Term or Leader)─────────┴───────(Steps down on higher Term)┘
```

1. **Leader Election & Terms:**
   * Time is divided into logical epochs called **Terms** (monotonically increasing integers).
   * If a Follower receives no heartbeat from the Leader within a randomized election timeout (e.g., `150–300 ms`—randomization prevents split votes), it increments the `Term`, transitions to **Candidate**, votes for itself, and sends `RequestVote` RPCs.
   * A Candidate wins only if it receives votes from a **majority ($\lfloor N/2 \rfloor + 1$)** of nodes *and* its log is at least as up-to-date as the voters' logs.
2. **Log Replication (Two-Phase Flow):**
   * The Leader appends client commands to its local log and replicates `AppendEntries` RPCs to Followers.
   * Once a **majority** of nodes persist the entry, the Leader marks it **committed**, applies it to its state machine, responds to the client, and notifies Followers to apply it on the next heartbeat.
3. **Safety & Cluster Sizing:**
   * Because a majority quorum is required, a cluster of **$2F + 1$ nodes tolerates $F$ simultaneous node failures**:
     * **3 nodes** tolerate **1** failure.
     * **5 nodes** tolerate **2** failures (standard production size allowing 1 node down for maintenance + 1 unexpected crash).
     * *Why even numbers (4 nodes) are avoided:* A 4-node cluster still only tolerates 1 failure (majority = 3), adding cost and replication latency without improving fault tolerance.

---

## Conflict-Free Replicated Data Types (CRDTs)

In Multi-Leader and Leaderless topologies where concurrent writes occur without global consensus, **Last-Write-Wins (LWW)** silently discards updates due to clock skew. **CRDTs** are mathematical data structures designed so that concurrent updates on separate replicas **always merge deterministically** into the exact same state without central coordination (**Strong Eventual Consistency**).

* **State-Based CRDTs (CvRDT):** Replicas exchange their full local state and merge them using a **join-semilattice** function that is *commutative*, *associative*, and *idempotent* ($A \sqcup B = B \sqcup A$ and $A \sqcup A = A$).
* **Operation-Based CRDTs (CmRDT):** Replicas broadcast individual commutative operations over a reliable delivery channel.

| CRDT Structure | Use Case | Merge Mechanics |
| :--- | :--- | :--- |
| **G-Counter / PN-Counter** | Distributed likes, page views, inventory counters. | Each node increments its own slot in a per-node vector; total value is $\sum \text{increments} - \sum \text{decrements}$ (merged via element-wise `max()`). |
| **OR-Set (Observed-Remove Set)** | Shopping carts, collaborative tag lists. | Tags every addition with a unique causal token; `remove` only deletes tokens observed locally, preventing concurrent add/remove anomalies. |
| **LWW-Element-Set / RGA** | Collaborative rich-text editors (Figma, Notion, Yjs/Automerge). | Assigns fractional or causal tree positions to characters so concurrent insertions never collide or scramble text order. |

---

## Production Failover Mechanics (Patroni, DCS & Fencing)

* **Automated Primary Failover (`Patroni` + `etcd`/`Consul`):** In relational HA clusters (PostgreSQL / MySQL), a cluster manager holds a TTL leader lease key inside a Raft-backed Distributed Configuration Store (`etcd`). If the primary stops renewing its lease, healthy replicas campaign for leadership; the replica with the highest WAL Log Sequence Number (LSN) wins the `etcd` lease and promotes itself.
* **Preventing Split-Brain Writes on Old Primary:** When a partitioned or GC-paused old primary recovers, it must immediately demote itself to read-only before accepting traffic—enforced via **STONITH** (*Shoot The Other Node In The Head* — power/network fencing at the hypervisor/cloud API level) and synchronous replication quorum (`synchronous_commit = remote_apply`).
