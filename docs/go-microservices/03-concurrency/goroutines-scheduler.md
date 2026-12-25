---
title: "Goroutines, 2 KB Stack, and Go Scheduler (GMP Model)"
description: "Understanding Go's user-space M:N scheduler (Goroutines, Machine OS threads, and Logical Processors), netpoller, work stealing, and container-aware GOMAXPROCS."
tags: ["go", "microservices", "concurrency"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Goroutines, 2 KB Stack, and Go Scheduler (GMP Model)

Concurrency is Go's defining superpower and a guaranteed topic in every technical interview. Understanding how the Go scheduler multiplexes hundreds of thousands of goroutines across CPU cores lets you build high-throughput services without thread exhaustion.

---

## Concurrency Model Comparison: PHP-FPM vs Java/C# Threads vs Go

| Dimension | PHP-FPM (Multi-Process) | Java / C# (OS Threads) | Go (Goroutines / CSP) |
| :--- | :--- | :--- | :--- |
| **Scheduling Authority** | OS Kernel (preemptive process context switching). | OS Kernel (1 language thread = 1 OS kernel thread, 1:1 model). | **Go Runtime** in user space (**M:N** multiplexing model). |
| **Initial Stack Footprint** | Tens of megabytes of RAM per worker process. | Fixed **1 MB – 8 MB** stack per thread. | Dynamic stack starting at just **2 KB** (grows and shrinks on demand). |
| **Context Switch Cost** | Very high (address space switch, TLB flush). | High (~1–2 µs, Ring 0 kernel mode transition). | Ultra-low (**~100–200 nanoseconds**, saving 3 CPU registers in user space). |
| **Single-Node Scalability** | Tens to hundreds of workers (`pm.max_children`). | A few thousand threads (constrained by RAM and OS scheduler). | **Hundreds of thousands / millions** of concurrent goroutines. |

---

## Inside the Go Scheduler: The GMP Model

The Go runtime implements a cooperative-preemptive scheduler built around three entities (**GMP**):

* **G (Goroutine):** The goroutine itself (its stack, instruction pointer, and execution state).
* **M (Machine):** An actual operating system thread (OS Thread) executing instructions.
* **P (Processor):** A logical processor (scheduling context) owning a local queue of runnable goroutines (**LRQ — Local Run Queue**, capacity up to 256 goroutines). By default, the number of `P` instances matches CPU core count and is controlled by **`GOMAXPROCS`**.

```text
         [ Global Run Queue (GRQ) ]
                     │
       ┌─────────────┴─────────────┐
       ▼                           ▼
  ┌─────────┐                 ┌─────────┐
  │   P 0   │◄──Work Steal───│   P 1   │
  │ [G1][G2]│                 │ [G3][G4]│
  └────┬────┘                 └────┬────┘
       │                           │
  ┌────▼────┐                 ┌────▼────┐
  │   M 0   │                 │   M 1   │  (OS Threads)
  └─────────┘                 └─────────┘
```

### Core Scheduler Mechanisms (Interview Essentials)

1. **Network I/O Handling (`netpoller` — `epoll` / `kqueue` / `IOCP`):**
   * When goroutine `G1` performs an HTTP call or reads from PostgreSQL/Redis, OS thread `M0` **does not block**. `G1` parks inside the OS `netpoller`, while `M0` immediately pulls the next runnable goroutine `G2` from `P0`'s queue. Once socket bytes arrive, `netpoller` enqueues `G1` back onto `P`.
2. **Blocking Syscalls (CGO / File I/O):**
   * When `G1` invokes a blocking OS syscall (such as disk file I/O unsupported by `epoll`), thread `M0` blocks in the kernel. The Go scheduler detaches `P0` from `M0` and binds `P0` to another idle (or newly spawned) OS thread `M2` so remaining goroutines keep executing without stalling CPU cores.
3. **Work Stealing:**
   * When processor `P1` drains its Local Run Queue (and the Global Run Queue `GRQ` is empty), `P1` randomly picks another processor `P0` and **steals half of the goroutines** from `P0`'s queue, keeping all CPU cores evenly utilized.
4. **Asynchronous Preemption (Go 1.14+):**
   * If a goroutine enters a tight CPU loop without function calls (`for {}`), the runtime's background monitor **`sysmon`** (running without a `P`) sends an OS signal (`SIGURG` on Linux/macOS) after 10 ms to preempt the long-running goroutine and yield the core to other work.
5. **Container-Aware `GOMAXPROCS` (Go 1.25+) and Kubernetes CFS Throttling Protection:**
   * Prior to Go 1.25, the runtime sized `GOMAXPROCS` to physical host cores (e.g., 64 cores) even inside a Kubernetes pod capped at `limits.cpu: "1"`, spawning 64 OS threads `M`, triggering heavy Linux CFS throttling, and spiking p99 latency (previously requiring `uber-go/automaxprocs`).
   * Modern Go natively reads CPU quotas from **cgroups v1/v2** at startup and dynamically adjusts `P` count to match container limits.

---

## Panic Protection in Goroutines

* **Critical Go Rule:** An unrecovered `panic()` inside any spawned child goroutine **crashes the entire microservice process** (`recover()` in `main()` cannot catch panics from other goroutines).
* **Fix:** Every background goroutine must install its own top-level `defer func() { if r := recover(); r != nil { ... } }()`.
