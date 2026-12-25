---
title: "Testing, testing/synctest, Race Detector, pprof, and Code Review"
description: "Go embeds table-driven testing, deterministic virtual-clock concurrency tests (testing/synctest), the -race detector, and pprof profiling directly into its standard toolchain."
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Testing, `testing/synctest`, Race Detector, `pprof`, and Code Review

Go builds testing, race detection, and CPU/heap profiling directly into its standard toolchain (`go test`, `go tool pprof`), making concurrency verification and performance diagnostics part of daily engineering workflows.

---

## Table-Driven Tests and Mocking in Go

The idiomatic standard for testing in Go is **Table-Driven Tests** using `t.Run()` subtests and parallel execution via `t.Parallel()`:

```go no-verify
package pricing

import (
	"testing"
	"github.com/stretchr/testify/require"
)

func TestCalculateDiscount(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		amount   int64
		isVIP    bool
		expected int64
	}{
		{name: "regular small order", amount: 1000, isVIP: false, expected: 0},
		{name: "vip discount 10%", amount: 1000, isVIP: true, expected: 100},
		{name: "zero amount", amount: 0, isVIP: true, expected: 0},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			actual := CalculateDiscount(tc.amount, tc.isVIP)
			require.Equal(t, tc.expected, actual)
		})
	}
}
```

* **Mock Generation & Integration Tests:** Use **`vektra/mockery`** to generate type-safe mocks for consumer-side interfaces, and **`testcontainers-go`** to spin up real PostgreSQL, Redis, or Kafka containers in Docker directly from Go integration tests.

---

## Deterministic Concurrency Testing: `testing/synctest` (Go 1.24+)

Previously, testing goroutines involving timers and tickers (`time.After`, `time.Ticker`) required real wall-clock sleeps (`time.Sleep(100 * time.Millisecond)`), slowing down test suites and causing flaky CI failures under CPU contention.

* **Go 1.24+ Solution — `testing/synctest`:**
  * Executes a group of goroutines inside an isolated bubble (`synctest.Run`) driven by a **virtual fake clock**.
  * Calling `synctest.Wait()` blocks until every goroutine inside the bubble reaches a durably blocked state (waiting on a channel, mutex, or `time.Sleep`), then advances virtual time instantaneously with zero real-world waiting.

---

## Race Detector (`-race`) and Profiling (`pprof`)

### 1. Data Race Detector (`go test -race`)
* The compiler instruments every memory read and write to detect unsynchronized concurrent access across goroutines at runtime.
* **Mandatory CI Rule:** Always run unit and integration test suites with **`go test -race ./...`** (note that `-race` increases RAM usage by 5–10x, so it is never enabled in production binaries).

### 2. CPU, Heap, and Goroutine Profiling (`net/http/pprof`)
Importing `_ "net/http/pprof"` on an internal, non-public administrative port lets you capture live profiles from a running Kubernetes pod:

```bash
# 1. Capture a 30-second CPU profile and open an interactive flamegraph in the browser
go tool pprof -http=:8081 http://localhost:6060/debug/pprof/profile?seconds=30

# 2. Identify functions allocating the most heap memory (inuse_space / alloc_objects)
go tool pprof -http=:8081 http://localhost:6060/debug/pprof/heap

# 3. Inspect goroutine leaks (dump full stack traces of all active/blocked goroutines)
curl http://localhost:6060/debug/pprof/goroutine?debug=2
```

---

## Go Microservice Code Review Checklist (Senior / Tech Lead)

1. **Goroutine Leaks:** Does every spawned `go func()` have a clear termination path via `ctx.Done()` or channel closure?
2. **Resource Leaks:** Is `defer rows.Close()` / `defer resp.Body.Close()` placed strictly *after* checking `if err != nil` on every `db.QueryContext` and `http.Client.Do` call?
3. **Panic Recovery:** Are background workers and HTTP/gRPC middleware guarded with `recover()`?
4. **Context & Timeouts:** Is `ctx` propagated to all outbound I/O calls, and are explicit timeouts configured on both `http.Server` and `http.Client`?
5. **Data Races & Struct Copying:** Are structs embedding `sync.Mutex` or `sync.WaitGroup` always passed by pointer (`*T`), and are all `map` accesses properly synchronized?
6. **Error Hygiene:** Are errors wrapped with `%w` and contextual details, and are internal SQL errors prevented from leaking into client JSON responses?

