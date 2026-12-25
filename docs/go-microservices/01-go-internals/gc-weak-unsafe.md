---
title: "Garbage Collector (GOGC, GOMEMLIMIT), weak, and unsafe Packages"
description: "Understanding Go's Garbage Collector tuning (GOGC, GOMEMLIMIT) and low-level weak and unsafe packages prevents Kubernetes OOMKills and eliminates hot-path allocations."
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Garbage Collector (`GOGC`, `GOMEMLIMIT`), `weak`, and `unsafe` Packages

In highload Go microservices, understanding how the Garbage Collector behaves and when to apply the `weak` and `unsafe` packages prevents Kubernetes OOMKills and eliminates hot-path heap allocations.

---

## How Go's Garbage Collector Works

Go uses a **Concurrent Tri-Color Mark-and-Sweep GC** without object compaction or relocation:

1. **Tri-Color Marking:**
   * **White objects:** Candidate garbage (unreachable objects to be reclaimed at the end of the cycle).
   * **Grey objects:** Reachable objects whose outgoing references have not yet been scanned.
   * **Black objects:** Reachable objects whose outgoing pointers have all been scanned (guaranteed not to point directly to white objects).
2. **Sub-Millisecond Stop-The-World (STW) Pauses:**
   * STW pauses in modern Go take **fractions of a millisecond (< 0.5 ms)** and occur only at the start (enabling the *Write Barrier*) and end of the mark phase. Heap scanning executes concurrently alongside application goroutines (~25% CPU budget allocated to background GC mark workers).
3. **Why Minimizing Heap Allocations Matters in Go:**
   * Because Go's GC is non-moving, high churn of small short-lived heap objects fragments spans and forces more frequent GC cycles, stealing CPU from request handlers.

---

## Production GC Tuning: `GOGC` and `GOMEMLIMIT`

### 1. Classic `GOGC` Parameter (Default `100`)
* Controls the heap growth target percentage relative to live heap size surviving the previous collection.
* With `GOGC=100`, if `100 MB` of live data survives a cycle, the next GC triggers when total heap reaches `200 MB` (`100 MB + 100%`).
* *Trade-off:* Raising `GOGC=200` lowers CPU overhead (fewer GC cycles) at the cost of higher RAM consumption.

### 2. Preventing Kubernetes OOMKills: `GOMEMLIMIT` (Go 1.19+)
* **Problem:** Kubernetes enforces a hard container memory ceiling (e.g., `512 MiB`). During sudden traffic spikes, heap growth can exceed `512 MiB` before hitting the `GOGC` threshold, causing the Linux kernel **OOM Killer (`SIGKILL`)** to terminate the pod.
* **Solution:** Set `GOMEMLIMIT` (e.g., `GOMEMLIMIT=450MiB` — roughly **85–90% of the container's memory limit**). As memory approaches this soft cap, the Go runtime runs GC aggressively to keep the process safely below the cgroup hard limit.
* *Advanced pattern:* Pairing `GOMEMLIMIT` with `GOGC=off` disables periodic GC triggers during idle/low-memory periods and runs GC strictly when heap usage approaches `GOMEMLIMIT`.

---

## Weak Pointers (`weak.Pointer`) and `runtime.AddCleanup`

Starting in **Go 1.24**, the standard library includes the **`weak`** package (analogous to `WeakReference` / `WeakMap` in PHP) alongside `runtime.AddCleanup`:

* **`weak.Pointer[T]`:** Holds a reference to a heap object **without preventing the GC from reclaiming it**. Once no strong references remain, `ptr.Value()` safely returns `nil`.
  * *Use cases:* In-memory caches and string/object canonicalization maps that automatically shed entries under memory pressure.
* **`runtime.AddCleanup` (replaces deprecated `runtime.SetFinalizer`):** Attaches a cleanup callback (e.g., closing a handle or evicting a map key) when an object is collected, supporting multiple independent cleanups per object without leaking cyclic references.

```go
package cache

import (
	"runtime"
	"sync"
	"weak"
)

type WeakCache[K comparable, V any] struct {
	mu    sync.Mutex
	items map[K]weak.Pointer[V]
}

func (c *WeakCache[K, V]) Set(key K, val *V) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.items == nil {
		c.items = make(map[K]weak.Pointer[V])
	}

	c.items[key] = weak.Make(val)

	// Automatically remove map entry once GC reclaims val
	runtime.AddCleanup(val, func(k K) {
		c.mu.Lock()
		delete(c.items, k)
		c.mu.Unlock()
	}, key)
}

func (c *WeakCache[K, V]) Get(key K) *V {
	c.mu.Lock()
	defer c.mu.Unlock()

	wp, ok := c.items[key]
	if !ok {
		return nil
	}
	return wp.Value() // Returns nil if GC has already collected the object
}
```

---

## `unsafe` Package and Zero-Copy Conversions

The **`unsafe`** package bypasses Go's type safety to inspect memory layouts and perform zero-copy conversions:
* `unsafe.Sizeof(x)`, `unsafe.Alignof(x)`, `unsafe.Offsetof(s.Field)` — inspect struct field alignment (**Memory Padding**: ordering fields from largest to smallest alignment—`int64` -> `int32` -> `bool`—minimizes struct footprint).
* **Zero-Copy `[]byte` <-> `string` Conversion (Go 1.20+):**
  * Standard `string(bytes)` allocates and copies the entire buffer. On hot paths (protocol parsers, routers, loggers), `unsafe.String` and `unsafe.Slice` avoid allocations completely:

```go
package conv

import "unsafe"

// BytesToString converts []byte to string without copying memory.
// WARNING: the underlying slice b must never be mutated afterward!
func BytesToString(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	return unsafe.String(unsafe.SliceData(b), len(b))
}

// StringToBytes returns a byte slice backed by the string's internal buffer.
// WARNING: writing to the returned slice causes a fatal fault (SIGSEGV)!
func StringToBytes(s string) []byte {
	if s == "" {
		return nil
	}
	return unsafe.Slice(unsafe.StringData(s), len(s))
}
```

> **Interview Rule:** Avoid `unsafe` in standard microservice business logic—reserve it strictly for high-throughput parsers, serializers, and libraries where `pprof` proves allocation overhead is a bottleneck.
