---
title: "API Design, Contracts, and Perimeter Protection"
description: "Designing predictable, backward-compatible APIs (HTTP semantics, RFC 9457 Problem Details, REST vs gRPC vs GraphQL DataLoader, Expand-Contract) and perimeter rate limiting (Token Bucket Lua, HMAC Webhooks)."
tags: ["php", "api", "security"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# API Design, Contracts, and Perimeter Protection

Senior-level interviews evaluate your ability to design predictable, backward-compatible APIs, select the optimal transport for inter-service communication, and protect the application perimeter against overload, credential stuffing, and replay attacks.

---

## REST API Design, HTTP Semantics, and RFC 9457 Error Format

### 1. Idempotency & Safety of HTTP Methods

| Method | Safe | Idempotent | Semantics & Usage |
| :--- | :---: | :---: | :--- |
| **`GET` / `HEAD`** | Yes | Yes | Reads a resource without mutating server state. |
| **`POST`** | No | **No** | Creates a new resource or triggers a non-idempotent action (requires an `Idempotency-Key` header for payments/orders). |
| **`PUT`** | No | **Yes** | Replaces a resource completely at a known URI (repeating the identical payload yields the exact same state). |
| **`PATCH`** | No | No* | Partially updates a resource (idempotent when setting target values, non-idempotent for relative increments). |
| **`DELETE`** | No | **Yes** | Deletes a resource (repeated calls return `204` or `404` with identical resulting system state). |

### 2. Choosing Precise HTTP Status Codes
* **`201 Created`:** Resource created (always include `Location: /api/v1/orders/{uuid}`).
* **`202 Accepted`:** Request accepted for asynchronous background processing (queue), result will be available later.
* **`204 No Content`:** Succeeded with an empty response body (standard for `DELETE` or `PUT`).
* **`400 Bad Request` vs `422 Unprocessable Entity`:** `400` indicates malformed JSON syntax or invalid header encoding; `422` indicates valid syntax that failed domain/field validation (e.g., negative transfer amount).
* **`409 Conflict`:** Resource state conflict (uniqueness violation, Optimistic Locking version mismatch, or attempting to pay a canceled order).
* **`429 Too Many Requests`:** Client exceeded the rate limit threshold.

### 3. Standardized Error Format: RFC 9457 (Problem Details for HTTP APIs)
Instead of inventing ad-hoc error payloads (`{"error": "..."}` on one endpoint and `{"errors": [...]}` on another), adopt **[RFC 9457](https://rfc-editor.org)** (`Content-Type: application/problem+json`):

```json
{
  "type": "https://example.com",
  "title": "Insufficient account funds",
  "status": 422,
  "detail": "Available balance 150.00 BYN is less than requested debit 200.00 BYN.",
  "instance": "/api/v1/transfers/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

---

## Inter-Service Contracts: REST vs gRPC vs GraphQL

| Dimension | REST (OpenAPI 3.1 + JSON) | [gRPC](https://grpc.io) (Protobuf over HTTP/2) | [GraphQL](https://graphql.org) |
| :--- | :--- | :--- | :--- |
| **Wire Format & Size** | Textual JSON (easy to inspect in browsers and `curl`, larger payload footprint). | Binary **Protocol Buffers** (3–5x smaller, fast zero-reflection serialization). | Schema-driven JSON (clients query strictly the fields they need). |
| **Contract Strictness** | Declared externally in YAML/JSON (OpenAPI), validated at runtime. | **Strict `.proto` schema** with generated PHP client and server stubs. | Strongly typed GraphQL SDL (Schema Definition Language). |
| **Streaming** | Limited (requires separate SSE / WebSockets). | Native bidirectional streaming over HTTP/2. | Subscriptions (over WebSockets). |
| **PHP Use Cases** | Public APIs, partner integrations, webhooks. | High-throughput internal microservice calls (e.g., PHP <-> Go / RoadRunner). | BFF (Backend-for-Frontend) for mobile apps and rich SPAs. |

### Solving the N+1 Problem in GraphQL: The DataLoader Pattern
In GraphQL, every nested field resolver runs independently per list item, triggering an N+1 query storm.
* **DataLoader Pattern (Batching + Per-Request Cache):** Resolvers do not issue SQL queries immediately; instead, they queue requested IDs into a shared batch buffer on the current Event Loop / Promise tick (`webonyx/graphql-php` + `ReactPHP`/`AMPHP` or `Fibers`), after which `DataLoader` executes **one batched query** (`WHERE id IN (...)`) and resolves each caller.

---

## API Versioning & Evolution (Contract-First and Expand-Contract)

1. **Contract-First:** Design the OpenAPI / `.proto` specification first, align with consumers (frontend / peer teams), generate mocks and DTOs, and then implement the backend handlers.
2. **Versioning Strategies:**
   * **URI Versioning (`/api/v1/orders`, `/api/v2/orders`):** Most transparent, easiest to route/cache at CDN/Nginx, and simplest to inspect in access logs.
   * **Header Versioning (`Accept: application/vnd.company.v2+json`):** Keeps URIs clean, at the cost of extra testing and cache-key complexity (`Vary: Accept`).
3. **Evolving APIs Without Breaking Clients (Expand — Migrate — Contract):**
   * *Backward-compatible changes (no `v2` required):* adding optional response fields, adding new endpoints, adding optional query parameters.
   * *Breaking changes:* removing/renaming fields, changing field types (`int` -> `string`), adding required request fields. Roll out via three phases: **Expand** (emit new field alongside `@deprecated` old field) -> **Migrate** (upgrade all clients) -> **Contract** (remove deprecated field).

### Specification-Driven Development (SDD) & OpenAPI 3.0 / 3.1 Toolchain

1. **OpenAPI 3.0 vs. 3.1 Key Differences:**
   * **Full JSON Schema 2020-12 Alignment:** OpenAPI 3.1 eliminates the custom OpenAPI schema subset—nullable fields use standard JSON Schema type arrays (`type: ["string", "null"]`) instead of `nullable: true`, and `examples` replaces single `example`.
   * **Top-Level `webhooks` Object:** OpenAPI 3.1 natively describes asynchronous outbound webhooks alongside synchronous `paths` inside the same contract file.
2. **Production SDD CI/CD & Runtime Pipeline:**
   * **Linting ([Spectral](https://stoplight.io)):** Enforces organization API style guides in CI (`spectral lint openapi.yaml`—checking `operationId` naming, RFC 9457 error responses, pagination cursors, and security schemes).
   * **Breaking-Change Detection ([oasdiff](https://github.com)):** Compares the PR spec against `main` (`oasdiff breaking base.yaml revision.yaml`) and fails CI if a required field is added, a property is removed, or a status code changes without a version bump.
   * **Parallel Frontend/Backend Mocking ([Stoplight Prism](https://stoplight.io)):** Spins up an instant mock HTTP server (`prism mock openapi.yaml`) returning realistic schema-validated responses before backend implementation begins, or runs as a validation proxy (`prism proxy`) flagging contract drift in staging.
   * **Client & DTO Codegen ([openapi-generator](https://openapi-generator.tech)):** Generates strongly typed TypeScript frontend clients and PHP SDK/DTO stubs directly from the verified `openapi.yaml`.
   * **Runtime PHP Contract Enforcement ([league/openapi-psr7-validator](https://github.com)):** PSR-15 middleware validating incoming PSR-7 requests (and responses in staging/tests) directly against `openapi.yaml` so undocumented parameters or schema violations are caught immediately.

---

## Perimeter Protection: Rate Limiting Algorithms & Webhooks

::: info Architectural Foundation
Rate limiting algorithms (Token Bucket, Leaky Bucket, Sliding Window Log/Counter), Bulkheads, Load Shedding, and Retry Budgets are covered in [Resiliency, Bulkheads & Load Shedding](/architecture/theory/04-microservices-resiliency/resiliency-fault-tolerance) and [Case Study: Distributed Rate Limiter](/architecture/system-design/03-case-rate-limiter-api-gateway).
:::

### 1. Comparing Rate Limiting Algorithms
* **Fixed Window Counter:** Counter `INCR key:{minute}` with `EXPIRE 60`. *Flaw:* at minute boundaries, a client can burst double the limit (100 requests at `00:59` + 100 requests at `01:01`).
* **Sliding Window Log / Counter:** Stores request timestamps in a `Redis ZSET` or interpolates weights across current and prior windows, eliminating boundary spikes.
* **Token Bucket (Industry Standard):** A bucket of capacity `capacity` refills at `refill_rate` tokens/sec; each request consumes 1 token. *Advantage:* absorbs short traffic bursts gracefully while enforcing a strict sustained average rate.
* **Leaky Bucket:** Queues incoming requests in a FIFO buffer and drains them at a fixed rate (smooths bursty traffic into steady downstream calls).

### 2. Token Bucket Rate Limiter in PHP 8.2+ & Redis Lua
Always return standard IETF headers (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` on `429 Too Many Requests`):

```php no-verify
<?php

declare(strict_types=1);

final readonly class TokenBucketRateLimiter
{
    public function __construct(private \Redis $redis) {}

    /**
     * Atomically checks and consumes tokens using the Token Bucket algorithm.
     *
     * @return array{allowed: bool, remaining: int, retryAfterSec: int}
     */
    public function consume(string clientKey, int capacity, float refillRatePerSec, int cost = 1): array
    {
        $luaScript = <<<'LUA'
            local bucketKey = KEYS[1]
            local rate      = tonumber(ARGV[1])
            local capacity  = tonumber(ARGV[2])
            local nowMs     = tonumber(ARGV[3])
            local requested = tonumber(ARGV[4])

            local data = redis.call('HMGET', bucketKey, 'tokens', 'last_refill_ms')
            local tokens       = tonumber(data[1])
            local lastRefillMs = tonumber(data[2])

            if tokens == nil then
                tokens = capacity
                lastRefillMs = nowMs
            else
                local elapsedSec = math.max(0, (nowMs - lastRefillMs) / 1000.0)
                tokens = math.min(capacity, tokens + (elapsedSec * rate))
                lastRefillMs = nowMs
            end

            local allowed = 0
            local retryAfterSec = 0

            if tokens >= requested then
                tokens = tokens - requested
                allowed = 1
            else
                local deficit = requested - tokens
                retryAfterSec = math.ceil(deficit / rate)
            end

            local ttlSec = math.ceil((capacity / rate) * 2)
            redis.call('HMSET', bucketKey, 'tokens', tokens, 'last_refill_ms', lastRefillMs)
            redis.call('EXPIRE', bucketKey, ttlSec)

            return {allowed, math.floor(tokens), retryAfterSec}
        LUA;

        $nowMs = (int) (microtime(true) * 1000);

        /** @var array{0: int, 1: int, 2: int} $res */ $res = $this->redis->eval($luaScript,
            ["rate:tb:{$clientKey}", refillRatePerSec, capacity, nowMs, cost],
            1
        );

        [allowed, remaining, $retryAfter] = $res;

        return [
            'allowed'       => $allowed === 1, 'remaining'     => $remaining,
            'retryAfterSec' => $retryAfter,
        ];
    }
}
```

### 3. Securing Inbound & Outbound Webhooks (HMAC + Anti-Replay)
When receiving webhooks from payment gateways or dispatching webhooks to tenants, checking a static shared secret header is not enough—captured payloads can be replayed (**Replay Attack**).
* **Proper Verification Scheme:**
  1. Sender signs `"{$timestamp}.{$rawBody}"` using `HMAC-SHA256`.
  2. Receiver rejects timestamps older than **5 minutes** (`abs(time() - $timestamp) <= 300`), blocking replayed traffic.
  3. Receiver compares signatures strictly via constant-time **`hash_equals()`** (preventing timing attacks).

```php
<?php

declare(strict_types=1);

final readonly class WebhookSignatureVerifier
{
    public function __construct(
        private string $secretKey,
        private int $toleranceSeconds = 300,
    ) {}

    public function isValid(string $rawPayload, string signatureHeader, int timestamp): bool
    {
        if (abs(time() - timestamp) > this->toleranceSeconds) {
            return false; // Anti-replay guard
        }

        $signedData = "{timestamp.rawPayload}";
        $expectedSignature = hash_hmac('sha256', signedData, this->secretKey);

        return hash_equals(expectedSignature, signatureHeader);
    }
}
```

---

## Tricky Interview Questions on API Design & Perimeter Security

* **Question 1: What is the difference between Rate Limiting at the API Gateway (Nginx / Envoy / Cloudflare) vs inside the PHP application?**
  * *Explanation:* **API Gateway** rate limiting drops DDoS floods, bots, and IP-level abuse before requests ever enter PHP-FPM/FrankenPHP (protecting worker pools from memory and CPU exhaustion). **Application-level rate limiting in PHP** enforces domain-aware subscription tiers (e.g., *"Pro plan: 1,000 requests/hour per `tenant_id`, but report exports capped at 5/minute"*), which require authenticated user and plan context.
* **Question 2: Why must you compare webhook HMAC signatures or CSRF tokens with `hash_equals()` instead of `===`?**
  * *Explanation:* `===` compares strings byte-by-byte from left to right and short-circuits (`return false`) **at the first mismatched character**. By measuring microsecond response-time variance (*Timing Attack*), an attacker can deduce a valid signature character by character. `hash_equals()` always scans both strings in constant time regardless of where a mismatch occurs.
