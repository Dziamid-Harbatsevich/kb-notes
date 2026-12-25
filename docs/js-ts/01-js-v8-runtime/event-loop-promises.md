---
title: "Event Loop (Browser vs Node.js libuv), Microtasks, and Promise API"
description: "How JavaScript achieves non-blocking concurrency on a single thread via the browser Event Loop (WHATWG) vs Node.js libuv phases, microtask queues, and Promise combinators."
tags: ["js", "ts", "js-v8-runtime"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Event Loop (Browser vs Node.js `libuv`), Microtasks, and Promise API

JavaScript executes user code on a single main thread (**Single-Threaded**), while all asynchronous operations (networking, timers, file I/O, DOM events) are coordinated by the runtime's **Event Loop**.

---

## Browser Event Loop Architecture (WHATWG)

On every iteration (**Tick**), the browser Event Loop coordinates three structures:
1. **Call Stack:** Executes synchronous frames until completely empty.
2. **Microtask Queue (High Priority):** `Promise.then / catch / finally`, `await` continuations, `queueMicrotask()`, and `MutationObserver`.
3. **Macrotask / Task Queue:** `setTimeout`, `setInterval`, UI events (`click`, `scroll`), network callbacks, and `MessageChannel`.

### Single Browser Tick Algorithm
1. Dequeue and execute **one** macrotask from the Task Queue (the initial script execution itself is the first macrotask).
2. Once the Call Stack empties, drain **ALL** microtasks in the Microtask Queue until it is completely empty (including newly queued microtasks scheduled while draining!).
3. When a frame render is due (typically 60–120 Hz, every ~8.3–16.6 ms), run the rendering pipeline: **`requestAnimationFrame` (rAF)** -> Style -> Layout -> Paint -> Composite.
4. Proceed to the next macrotask.

> **Blocking Trap (Microtask Starvation):** An infinite microtask loop `function loop() { Promise.resolve().then(loop); }` completely freezes the browser tab because the Event Loop never reaches the rendering step or processes user clicks (macrotasks).

---

## Node.js Event Loop (`libuv`) vs Browser Event Loop

In Node.js, the Event Loop is implemented by **`libuv`** and runs across **6 sequential phases**:

```text
   ┌───────────────────────────┐
┌─►│ 1. timers (setTimeout)    │
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │ 2. pending callbacks      │ (system TCP errors, etc.)
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │ 3. idle, prepare          │ (internal libuv housekeeping)
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │ 4. poll (I/O events)      │ ◄── File reads, sockets, HTTP
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │ 5. check (setImmediate)   │
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
└──┤ 6. close callbacks        │ (socket.on('close'))
   └───────────────────────────┘
```

### Key Node.js vs Browser Differences (Common Interview Question)
1. **`process.nextTick()` Priority:** The `nextTick` queue sits outside `libuv` and holds **even higher priority than `Promise` microtasks**—it drains immediately after the current operation *before* `Promise.then` callbacks and between every `libuv` phase transition.
2. **`setTimeout(fn, 0)` vs `setImmediate(fn)`:**
   * At the top-level module scope, their execution order is **non-deterministic** (depends on process startup CPU timing).
   * Inside an I/O callback (such as `fs.readFile`), **`setImmediate` always executes first** because the `check` phase immediately follows `poll`, whereas `timers` runs on the next loop iteration.

---

## Promise Combinators & Request Cancellation (`AbortController`)

| Method | Fulfillment Behavior | Rejection Behavior | When to Use |
| :--- | :--- | :--- | :--- |
| **`Promise.all([...])`** | Waits for **all** promises to fulfill; returns an array of results in input order. | **Fail-fast:** rejects immediately on the first rejected promise. | Loading required parallel dependencies for a screen. |
| **`Promise.allSettled([...])`** | Always waits for **all** promises to settle; returns `{ status: 'fulfilled' \| 'rejected', value \| reason }` objects. | **Never rejects.** | Bulk notifications, analytics, or independent dashboard widgets. |
| **`Promise.race([...])`** | Settles with the result of the **first** promise to settle. | Rejects if the fastest-settling promise rejects. | Implementing timeouts (`Promise.race([fetchData(), timeout(3000)])`). |
| **`Promise.any([...])`** | Fulfills with the **first FULFILLED** promise, ignoring earlier rejections. | Rejects with `AggregateError` only if **every** promise rejects. | Querying redundant mirrors/CDNs—taking the fastest healthy response. |

* **Canceling `fetch` and Async Operations (`AbortController`):**
  ```js
  // Built-in timeout signal helper without manual setTimeout boilerplate:
  const response = await fetch('https://example.com', {
    signal: AbortSignal.timeout(3000), // Automatically aborts after 3 seconds (TimeoutError)
  });
  ```
