---
title: "Channels, select, sync.Mutex/RWMutex, Once, Pool, and atomic"
description: "Combining Go channels (buffered/unbuffered, channel axioms, select) with low-level sync primitives (Mutex, RWMutex, WaitGroup.Go, OnceValue, Pool, atomic) for highload services."
tags: ["go", "microservices", "concurrency"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Channels, `select`, `sync.Mutex`/`RWMutex`, `Once`, `Pool`, and `atomic`

Go's concurrency motto is: *"Do not communicate by sharing memory; instead, share memory by communicating"* (**CSP**). In production microservices, engineers combine channels with low-level primitives from the `sync` package for maximum throughput.

---

## Channels (`chan`): Buffered vs Unbuffered and 4 Channel Axioms

1. **Unbuffered Channel (`make(chan T)`):**
   * Capacity `0`. A send (`ch <- val`) blocks the sender goroutine until another goroutine executes a receive (`<-ch`), guaranteeing a synchronization point (rendezvous).
2. **Buffered Channel (`make(chan T, 100)`):**
   * Operates as a goroutine-safe ring buffer in memory. Sends block **only when the buffer is full**, and receives block only when the buffer is empty.

### Four Channel Axioms (Classic "What will happen?" Interview Matrix)

| Operation | `nil` Channel (`var ch chan int`) | Closed Channel (`close(ch)`) | Open Channel |
| :--- | :--- | :--- | :--- |
| **Send (`ch <- v`)** | **Blocks forever (Deadlock)** | **PANIC** (`send on closed channel`) | Writes (or waits for buffer space) |
| **Receive (`v, ok := <-ch`)** | **Blocks forever (Deadlock)** | **Non-blocking!** Immediately returns `(zero_value, false)` | Reads (or waits for data) |
| **Close (`close(ch)`)** | **PANIC** (`close of nil channel`) | **PANIC** (`close of closed channel`) | Closes the channel |

* **Golden Closing Rule:** Only the **sender (Producer)** (or a coordinator after all senders finish via `WaitGroup`) should close a channel—**never the receiver (Consumer)**.

---

## Multiplexing with `select` and the `time.After` Memory Leak Trap

The `select` statement blocks until one of its channel `case` branches becomes ready (picking one **at random** if multiple are ready simultaneously):

```go no-verify
select {
case res := <-resultCh:
	return res, nil
case <-ctx.Done():
	return Result{}, ctx.Err()
}
```

* **Dangerous Memory Leak with `time.After` Inside a `for` Loop:**
  * Calling `case <-time.After(5 * time.Second):` inside an infinite `for { select { ... } }` loop allocates a brand-new runtime timer on every iteration that cannot be garbage-collected until all 5 seconds elapse. At 10,000 messages/sec, this causes rapid RAM exhaustion.
  * **Fix:** Allocate a single timer `timer := time.NewTimer(5 * time.Second)` before the loop with `defer timer.Stop()` and reuse it via `timer.Reset(...)` (or use `context.WithTimeout`).

---

## Synchronization Primitives (`sync` and `atomic`)

When protecting shared in-memory state (caches, metric counters, runtime configuration), `sync` primitives are faster and simpler than channels:

| Primitive | Purpose & Behavior | Key Rules & Prohibitions |
| :--- | :--- | :--- |
| **`sync.Mutex`** | Exclusive lock (`Lock()` / `Unlock()`). | Always call `defer mu.Unlock()` immediately after `mu.Lock()`. Keep critical sections as short as possible (never perform network I/O under a lock). |
| **`sync.RWMutex`** | Shared read / exclusive write lock: allows **multiple concurrent readers** (`RLock()`), while writers (`Lock()`) acquire exclusive access. | Ideal when reads outnumber writes by 10x+ (e.g., in-memory lookup caches). |
| **`sync.WaitGroup`** | Waits for a group of goroutines to complete (`Add(1)`, `Done()`, `Wait()`). | 1. Call `wg.Add(1)` **strictly BEFORE launching `go func()`**, or `wg.Wait()` may race past `Add`. 2. **Safe goroutine launch via `wg.Go()` (Go 1.25+):** Standard `sync.WaitGroup` provides `wg.Go(func() { ... })`, which atomically calls `Add(1)` before spawning and `Done()` via `defer` inside the goroutine, eliminating `Add`/`Done` mismatch bugs. |
| **`sync.Once` / `sync.OnceValue`** | Guarantees one-time thread-safe initialization. | In Go 1.21+, prefer generic helpers `sync.OnceValue(fn)` and `sync.OnceValues(fn)` for lazy singletons. |
| **`sync.Pool`** | Goroutine-safe pool of reusable temporary objects (e.g., `bytes.Buffer`) to reduce GC pressure. | Never store database connections in `sync.Pool`—the GC can evict pooled items at any time without notice. |
| **`sync/atomic`** | Lock-free atomic CPU operations (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`). | Ideal for metric counters, state flags, and lock-free config hot-reloads. |

* **`noCopy` Rule:** Never copy structs containing `sync.Mutex`, `sync.RWMutex`, or `sync.WaitGroup` by value (always pass them by pointer `*T`)—enforced by `go vet`.
