---
title: "Redis, singleflight (Cache Stampede), NoSQL, Kafka, and Saga"
description: "Asynchronous event streaming, distributed caching with singleflight stampede protection, Kafka consumer hygiene, and Saga / Transactional Outbox patterns in Go."
tags: ["go", "microservices", "databases-messaging"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Redis, `singleflight` (Cache Stampede), NoSQL, Kafka, and Saga

In Go microservice architectures, asynchronous event streaming, distributed caching, and distributed transaction coordination are built on high-throughput streaming clients bound tightly to `context.Context`.

---

## Redis Caching & Cache Stampede Protection (`singleflight`)

::: info Architectural Foundation
The general theory of cache anomalies (Thundering Herd, Penetration, Avalanche) and multi-tier caching is covered in [Distributed Caching & CDN Topologies](/architecture/theory/02-data-scalability/caching-cdn-topologies). Below is the Go implementation using `golang.org/x/sync/singleflight` and `go-redis`.
:::

When a hot Redis key expires (such as a popular product page at 5,000 RPS), thousands of concurrent goroutines receive `redis.Nil` simultaneously and stampede the database (*Cache Stampede / Thundering Herd*).

* **Go Solution — `golang.org/x/sync/singleflight`:**
  * Deduplicates concurrent in-flight calls sharing the same string key within a single service instance: **only the first goroutine** queries the database/upstream, while the remaining 999 goroutines block and share its result from a single load.

```go no-verify
package cache

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
	"golang.org/x/sync/singleflight"
)

type ProductCache struct {
	rdb   *redis.Client
	group singleflight.Group
}

func (c *ProductCache) GetOrLoad(ctx context.Context, id string, loader func(context.Context) ([]byte, error)) ([]byte, error) {
	key := "product:" + id

	// 1. Fast path: read from Redis
	val, err := c.rdb.Get(ctx, key).Bytes()
	if err == nil {
		return val, nil
	}
	if !errors.Is(err, redis.Nil) {
		return nil, fmt.Errorf("redis get: %w", err)
	}

	// 2. Cache miss: collapse concurrent requests into a single loader call via singleflight
	res, err, _ := c.group.Do(key, func() (any, error) {
		data, loadErr := loader(ctx)
		if loadErr != nil {
			return nil, loadErr
		}
		// Store in Redis with TTL (add small random jitter to prevent Cache Avalanche)
		_ = c.rdb.Set(ctx, key, data, 5*time.Minute).Err()
		return data, nil
	})
	if err != nil {
		return nil, err
	}

	return res.([]byte), nil
}
```

---

## NoSQL in Go Microservices (MongoDB / DynamoDB)

* **When to Choose NoSQL over PostgreSQL:** Unstructured or polymorphic documents with evolving schemas (catalogs with thousands of dynamic attributes, event profiles, shopping carts, audit logs) requiring native horizontal sharding out of the box.
* **Go Driver Best Practices (`mongo-driver`):**
  * Reuse a single goroutine-safe `*mongo.Client` across the entire process (it manages an internal socket pool just like `*sql.DB`).
  * Use explicit BSON struct tags (`bson:"_id,omitempty"`) and narrow projections (`options.FindOne().SetProjection(...)`) to avoid transferring megabytes of unused nested arrays over the wire.

---

## Apache Kafka in Go (`franz-go` / `segmentio/kafka-go`) and Outbox

In the Go ecosystem, the high-performance standard for Apache Kafka is the pure-Go client **`twmb/franz-go`** (supporting all Kafka protocol versions, transactions, and KIP-848 rebalancing without CGO dependencies, unlike `confluent-kafka-go` which wraps `librdkafka`).

### Reliable Producer & Consumer Rules in Go
1. **Producer:** Enable `RequiredAcks: AllISRs` (acknowledgment from all in-sync replicas) and producer idempotence, and set the partition key (`Record.Key`) to `aggregate_id` (e.g., `order_id` or `booking_id`) to guarantee strict per-entity event ordering.
2. **Consumer Group & Graceful Shutdown:**
   * Fetch message batches (`PollFetches(ctx)`), process them with database-level idempotency checks (`INSERT INTO processed_events ... ON CONFLICT DO NOTHING`), and **commit offsets (`CommitRecords`) only after durable database persistence** (*at-least-once* delivery).
   * On `SIGTERM`, cancel the consumer `ctx`, wait for the active batch to finish, and call `client.Close()` so Kafka rebalances partitions immediately to healthy pods without waiting for `session.timeout.ms`.

---

## Saga Pattern & Transactional Outbox: Flight Booking Service Example

::: info Architectural Foundation
The theory of distributed transactions (2PC vs. Saga, compensating transactions, Semantic Locks, and Debezium CDC) is covered in [Distributed Transactions (2PC vs. Saga)](/architecture/theory/02-data-scalability/distributed-transactions-sagas). Below is the idiomatic Go workflow (`pgx` + `FOR UPDATE SKIP LOCKED` + Kafka).
:::

When designing a distributed flight booking platform (`Airlines`, `Flights`, `Bookings`, `Passengers`), a local ACID transaction is insufficient because payment capture and airline seat reservation live in separate microservices:

1. **Transactional Outbox in `Bookings`:**
   * Within a single PostgreSQL transaction, the service inserts `bookings (status = 'PENDING')` and writes a `BookingCreated` record into `outbox_events`.
   * A dedicated background worker goroutine (or Debezium CDC) polls `outbox_events` (`FOR UPDATE SKIP LOCKED`) and publishes events to Kafka.
2. **Saga Orchestration with Compensating Transactions:**
   * **Step 1:** `Bookings` -> creates reservation (`PENDING`) -> publishes `BookingCreated`.
   * **Step 2:** `Flights / Airline Adapter` -> reserves seat on the flight -> publishes `SeatReserved` (or `SeatReservationFailed`).
   * **Step 3:** `Billing / Payments` -> charges payment -> publishes `PaymentSucceeded` (or `PaymentFailed`).
   * **Failure Compensation:** If Step 3 fails (`PaymentFailed`), the Saga orchestrator dispatches compensating commands: `ReleaseSeat` to `Flights` and `CancelBooking` to `Bookings` (transitioning status to `CANCELLED`).
