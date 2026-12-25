---
title: "Case Study: Distributed Rate Limiter & API Gateway"
description: "A distributed rate limiter protects downstream services from DDoS attacks, noisy tenants, brute-force logins, and cascading overload while adding < 2 ms latency"
tags: ["architecture", "system-design"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Distributed Rate Limiter & API Gateway

A distributed rate limiter protects downstream services from DDoS attacks, noisy tenants, brute-force logins, and cascading overload while adding **< 2 ms latency overhead** per request.

---

## Requirements & Design Constraints

* **Functional:** Enforce configurable rules per `user_id`, `tenant_id`, API key, or IP (e.g., `100 req/min` on `/api/orders`, `5 req/min` on `/login`). Return `HTTP 429 Too Many Requests` with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` headers.
* **Non-Functional:** Low latency (`< 2 ms`), distributed accuracy across 50+ stateless API gateway nodes, high availability (**Fail-Open** if Redis becomes unreachable so rate-limiter outages never block legitimate paying traffic).

---

## Rate-Limiting Algorithms Compared

| Algorithm | How It Works | Memory Footprint | Pros & Cons |
| :--- | :--- | :---: | :--- |
| **Token Bucket** *(Industry Standard)* | Bucket holds up to $B$ tokens, refilling at rate $R$ tokens/sec. Each request consumes 1 token. | **Ultra-low** (2 numbers per key: `tokens`, `last_refill_ts`). | Allows **controlled traffic bursts** up to capacity $B$ while enforcing average rate $R$. Used by AWS, Stripe, Envoy. |
| **Leaky Bucket (Queue)** | Requests enter a FIFO queue of fixed size and drain at a constant rate $R$. | Low (queue depth / counter). | Smooths outgoing traffic strictly; bursts are dropped or delayed (better for outbound webhook smoothing than interactive APIs). |
| **Fixed Window Counter** | Increments counter for current time bucket (`floor(now / 60s)`). | **Ultra-low** (1 integer per key). | **Boundary Spike Flaw:** A user can send 100 requests at `00:59` and 100 at `01:01`—achieving **2x limit** within 2 seconds. |
| **Sliding Window Log** | Stores a sorted set (`Redis ZSET`) of exact request timestamps; removes entries older than `now - window` and counts remaining. | **High** (stores every request timestamp in RAM). | 100% mathematically accurate with zero boundary spikes; expensive at high limits (`10k req/min`). |
| **Sliding Window Counter** | Weighted average of previous window count and current window count: `prevCount * overlap% + currCount`. | **Ultra-low** (2 integers per key). | Approximates sliding window accuracy with **99.997% precision** and constant $O(1)$ memory (used by Cloudflare). |

---

## Distributed Race Conditions & Atomic Redis Lua Script

In a distributed cluster, performing `GET` $\rightarrow$ `check` $\rightarrow$ `SET` in application code creates a **Time-of-Check to Time-of-Use (TOCTOU) race condition**: two concurrent requests read `tokens = 1` simultaneously and both succeed.

* **Solution:** Execute the entire Token Bucket calculation **atomically inside Redis** using a single-threaded **Lua script** (or `EVALSHA`):

```lua
-- KEYS[1] = rate_limit:{tenant_id}:{route}
-- ARGV[1] = bucket_capacity (e.g., 100)
-- ARGV[2] = refill_rate_per_sec (e.g., 1.66)
-- ARGV[3] = current_unix_timestamp_ms
-- ARGV[4] = requested_tokens (default 1)

local bucket = redis.call('HMGET', KEYS[1], 'tokens', 'last_refill')
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

local capacity = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

if tokens == nil then
    tokens = capacity
    last_refill = now
else
    local elapsed_sec = math.max(0, (now - last_refill) / 1000.0)
    tokens = math.min(capacity, tokens + (elapsed_sec * rate))
    last_refill = now
end

local allowed = 0
if tokens >= requested then
    tokens = tokens - requested
    allowed = 1
end

redis.call('HMSET', KEYS[1], 'tokens', tokens, 'last_refill', last_refill)
-- Set TTL to full refill duration + buffer so inactive keys auto-expire
local ttl = math.ceil((capacity / rate) * 2)
redis.call('EXPIRE', KEYS[1], ttl)

return { allowed, math.floor(tokens) }
```

---

## High-Scale Optimizations & Operational Safeguards

1. **Dynamic Rule Configuration:** Store rate-limit policies in versioned YAML/JSON configs pushed to API Gateways via `etcd` / Consul pub-sub so ops teams can tighten limits during an active incident without redeploying services.
2. **Local In-Memory Batching (At 500k+ RPS):** When central Redis becomes a network bottleneck, each gateway node maintains a local in-memory token buffer and syncs quotas with Redis asynchronously in batches (e.g., reserving 50 tokens at a time), trading minor precision for 10x throughput.
3. **Fail-Open Circuit Breaker:** Wrap Redis calls in a strict `5–10 ms` timeout and a Circuit Breaker. If Redis is down, **allow requests through** (Fail-Open) and trigger a high-severity alert rather than causing a total platform outage.
