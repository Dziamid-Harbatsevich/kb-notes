---
title: "context.Context, Bounded Worker Pool, Fan-in/Out, and errgroup"
description: "Managing goroutine lifecycles with context.Context, bounded worker pools, and errgroup prevents memory exhaustion, DB pool saturation, and cascading failures under peak load."
tags: ["go", "microservices", "concurrency"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# `context.Context`, Bounded Worker Pool, Fan-in/Out, and `errgroup`

Managing goroutine lifecycles is a core Senior Go engineering skill. Without explicit cancellation propagation and concurrency bounds, a microservice under peak load quickly exhausts RAM, saturates database connection pools, or triggers upstream rate limits.

---

## `context.Context`: Cancellation Propagation, Timeouts, and Metadata

The **`context`** package solves three core problems in concurrent and distributed systems:
1. **Cascading Cancellation:** When an HTTP client disconnects or a sub-task fails, closing the `<-ctx.Done()` channel propagates immediately across all child goroutines, SQL queries, and outbound HTTP requests.
2. **Deadlines & Timeouts:** Bounds the maximum execution duration of an operation (`context.WithTimeout`, `context.WithDeadline`).
3. **Request-Scoped Metadata:** Carries cross-cutting metadata such as `trace_id` / `request_id` (use strictly for request-scoped tracing/auth metadata—**never pass** optional function arguments or service dependencies via `context.Value`).

### Ironclad Rules for `context.Context`
* Pass `ctx context.Context` **strictly as the first parameter** of every I/O function (`func (r *Repo) GetUser(ctx context.Context, id int64)`).
* **Never store `context.Context` inside a struct field** (`type Service struct { ctx context.Context }` is an anti-pattern).
* Always call **`defer cancel()`** immediately after creating `WithCancel`, `WithTimeout`, or `WithDeadline`; otherwise the internal timer and parent context reference leak in memory until expiration.
* When spawning a post-response background task that must survive HTTP request cancellation, use **`context.WithoutCancel(ctx)`** (Go 1.21+)—it preserves values (`trace_id`) while detaching the cancellation signal.

---

## Bounded Worker Pool Pattern with Graceful Shutdown

Spawning an unbounded `go sendWebhook(job)` per incoming request during a 50,000-message traffic spike launches 50,000 concurrent HTTP calls and overwhelms downstream services. The production pattern is a **Bounded Worker Pool** backed by a buffered channel:

```go
package worker

import (
	"context"
	"fmt"
	"sync"
)

type Job struct {
	ID      int64
	Payload []byte
}

type Pool struct {
	jobs    chan Job
	workers int
	wg      sync.WaitGroup
}

func NewPool(workers, queueSize int) *Pool {
	return &Pool{
		jobs:    make(chan Job, queueSize),
		workers: workers,
	}
}

// Start launches a fixed pool of worker goroutines
func (p *Pool) Start(ctx context.Context, handler func(context.Context, Job) error) {
	for i := 1; i <= p.workers; i++ {
		p.wg.Add(1)
		go func(workerID int) {
			defer p.wg.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case job, ok := <-p.jobs:
					if !ok {
						return // Channel closed and buffered jobs drained
					}
					if err := handler(ctx, job); err != nil {
						fmt.Printf("worker %d: job %d failed: %v\n", workerID, job.ID, err)
					}
				}
			}
		}(i)
	}
}

// Submit enqueues a job safely while respecting context cancellation
func (p *Pool) Submit(ctx context.Context, job Job) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case p.jobs <- job:
		return nil
	}
}

// Shutdown closes the job queue and waits for all active workers to finish
func (p *Pool) Shutdown() {
	close(p.jobs)
	p.wg.Wait()
}
```

---

## Parallel Calls with Error Propagation: `golang.org/x/sync/errgroup`

When a single HTTP handler needs to query three downstream microservices concurrently (User Profile, Wallet Balance, Active Orders) and cancel sibling requests if any call fails, use **`errgroup.WithContext`**:

```go no-verify
package aggregator

import (
	"context"

	"golang.org/x/sync/errgroup"
)

type Dashboard struct {
	Profile UserProfile
	Balance int64
	Orders  []Order
}

func LoadDashboard(ctx context.Context, userID int64, clients Clients) (Dashboard, error) {
	g, gCtx := errgroup.WithContext(ctx)
	// Optionally cap maximum concurrent goroutines:
	g.SetLimit(10)

	var res Dashboard

	g.Go(func() error {
		var err error
		res.Profile, err = clients.Users.GetProfile(gCtx, userID)
		return err
	})

	g.Go(func() error {
		var err error
		res.Balance, err = clients.Billing.GetBalance(gCtx, userID)
		return err
	})

	g.Go(func() error {
		var err error
		res.Orders, err = clients.Orders.ListRecent(gCtx, userID)
		return err
	})

	// Wait for all goroutines; if any returns an error, gCtx cancels automatically
	if err := g.Wait(); err != nil {
		return Dashboard{}, err
	}

	return res, nil
}
```

---

## Fan-Out / Fan-In Pattern (Work Distribution & Stream Multiplexing)

* **Fan-Out:** A single input job channel is consumed concurrently by multiple worker goroutines to parallelize CPU- or I/O-bound processing.
* **Fan-In:** Results from multiple worker output channels are multiplexed into a single output channel using `sync.WaitGroup` plus a dedicated coordinator goroutine that closes the merged channel once `wg.Wait()` completes.
