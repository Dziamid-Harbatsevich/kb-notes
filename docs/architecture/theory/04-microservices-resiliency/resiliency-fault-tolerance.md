---
title: "Resiliency, Bulkheads & Load Shedding"
description: "In distributed systems, partial failures are inevitable. A single degraded downstream dependency (e.g., a slow third-party payment provider or database replica)"
tags: ["architecture", "theory", "microservices-resiliency"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Resiliency, Bulkheads & Load Shedding

In distributed systems, partial failures are inevitable. A single degraded downstream dependency (e.g., a slow third-party payment provider or database replica) must never exhaust thread pools and take down the entire platform (**Cascading Failure**).

---

## Core Fault-Tolerance Patterns

### 1. Timeouts & Deadline Propagation
* **Rule:** Every network call (HTTP, gRPC, SQL, Redis) must enforce explicit **Connect Timeouts** (~0.5–1s) and **Read/Request Timeouts** (~2–5s).
* **Deadline Propagation:** If an incoming API request has a 1,000 ms budget and spends 300 ms in Service A, Service A propagates the remaining **700 ms deadline** (`grpc-timeout` or `X-Request-Deadline`) to Service B—preventing Service B from wasting CPU on a request whose caller has already timed out.

### 2. Circuit Breaker (`Closed` $\rightarrow$ `Open` $\rightarrow$ `Half-Open`)
* **Closed (Normal):** Requests flow normally; failures are tracked in a sliding window.
* **Open (Tripped):** When the error rate or slow-call rate exceeds a threshold (e.g., > 50% failures over 20 requests), the breaker trips. All subsequent calls fail fast immediately (returning cached fallback or degraded response) without hitting the struggling downstream service.
* **Half-Open (Recovery Probe):** After a cooldown period (e.g., 15 seconds), a limited number of probe requests are allowed through. If they succeed, the breaker resets to `Closed`; if they fail, it returns to `Open`.

### 3. Bulkhead Isolation (Compartmentalization)
Named after watertight compartments in a ship's hull: isolate resources (connection pools, worker queues, CPU quotas) so a failure in one non-critical feature cannot starve critical paths.
* *Example:* Never share the same database connection pool or worker queue between **Checkout/Payments** (critical) and **CSV Report Exports** (heavy/slow).

---

## Retry Amplification, Jitter & Retry Budgets

* **Exponential Backoff + Full Jitter:**
  * Retrying immediately or at fixed intervals synchronizes clients into a **Thundering Herd** that keeps a recovering server down. Add randomized jitter: `sleep = random(0, min(cap, base * 2^attempt))`.
* **Retry Amplification & Retry Budgets:**
  * If Service A retries 3 times, calling Service B which retries 3 times, calling Service C which retries 3 times, a single user request generates **$3 \times 3 \times 3 = 27$ downstream requests**!
  * **Solution:** Retry only at **one layer** (typically closest to the client or via a Service Mesh policy) and enforce a **Retry Budget** (e.g., cap retries at max 10% of total traffic volume).

---

## Traffic Control: Rate Limiting vs. Load Shedding

| Mechanism | Perspective | Purpose & Mechanics |
| :--- | :--- | :--- |
| **Rate Limiting** | **Caller-Centric** (Fairness & Quota) | Protects the system from noisy neighbors or abuse based on `tenant_id`, `user_id`, or IP using **Token Bucket** or **Sliding Window** algorithms (HTTP `429 Too Many Requests` + `Retry-After`). |
| **Load Shedding** | **Server-Centric** (Self-Preservation) | Protects the server from collapse when total incoming load exceeds its actual CPU/memory capacity, regardless of who is calling. Drops low-priority traffic first (`HTTP 503 Service Unavailable`). |
| **Adaptive Concurrency Limits** | **Dynamic Feedback** (Little's Law) | Inspired by TCP congestion control (Netflix `concurrency-limits` / Envoy Adaptive Concurrency): dynamically adjusts `max_inflight_requests` in real time based on observed `min_latency` vs. `current_latency` without static tuning. |

---

## Cell-Based Architecture & Shuffle Sharding

Standard multi-AZ deployments still share global databases, caches, or control planes—meaning a bad deployment, poison-pill request, or noisy tenant can trigger a region-wide outage.

### 1. Cell-Based Architecture (Blast Radius Containment)
* **Concept:** Partition the entire system into multiple completely independent, self-contained **Cells** (each Cell contains its own stateless compute, cache, message broker, and database shard), fronted by a thin, ultra-reliable **Cell Router** (routing by `tenant_id` or `user_id` range).
* **Benefit:** Cells share **zero runtime state** with one another. If Cell #3 experiences a cascading failure or bad canary rollout, impact is strictly capped to the percentage of tenants assigned to that single cell (e.g., 5% of traffic).

### 2. Shuffle Sharding (Noisy-Neighbor Isolation)
* **Problem:** With standard sharding (e.g., 8 workers divided into 4 shards of 2 workers each), if Tenant A sends toxic traffic that crashes its shard, all other tenants sharing that shard go down too.
* **Solution:** Instead of static shards, assign each tenant a **virtual shard** composed of a random combination of $K$ workers out of $N$ total workers (e.g., $K = 2$ out of $N = 8 \implies \binom{8}{2} = 28$ unique combinations). Even if Tenant A crashes both of its assigned workers, the probability that Tenant B shares *both* exact workers is just $\frac{1}{28} \approx 3.5\%$—preserving uninterrupted service for Tenant B on its second worker.
