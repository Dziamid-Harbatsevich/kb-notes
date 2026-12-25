---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Memory in PHP: zval, Reference Counting, Copy-on-Write, and Cycle Collector (GC)"
description: "Internal 16-byte zval layout in PHP 7/8, reference counting (refcount), Copy-on-Write (CoW) mechanics, PHP reference (&) traps, and the Bacon-Rajan cycle collector."
tags: [php, zend-engine, memory, zval, refcount, cow, garbage-collector]
tracked_components: ["php"]
---

# Memory in PHP: `zval`, Reference Counting, CoW, and GC

In PHP 7+, the memory model was completely redesigned compared to PHP 5: **`zval`** shrank to a fixed **16 bytes**, and reference counters moved out of `zval` directly into the heap-allocated payload headers (`zend_string`, `zend_array`, `zend_object`).

---

## 1. `zval` Layout (16 Bytes) & Type Classification

Every variable in PHP is represented at the C layer by `struct _zval_struct`, occupying **16 bytes** on 64-bit architectures:

```text
+-----------------------------------------------+

| zend_value value (8 bytes / 64 bits)          |  ◄── Scalar (long/double) OR pointer to heap struct
+-----------------------+-----------+-----------+

| u1 (4 bytes)          | u2 (4 bytes)          |
| type, type_flags, ... | next, cache_slot, ... |  ◄── Type tag, flags (IS_TYPE_REFCOUNTED), and metadata
+-----------------------+-----------------------+
```

### Two Value Categories in Zend Engine

| Category | PHP Types | Where Data Lives | Participates in Refcounting / CoW? |
| :--- | :--- | :--- | :--- |
| **Immediate (Primitives)** | `null`, `bool`, `int`, `float`, interned strings | Inline inside the 8-byte `zval.value` union (copied by value) | **No** (`IS_TYPE_REFCOUNTED` is unset) |
| **Refcounted (Complex)** | `string` (non-interned), `array`, `object`, `resource`, `reference` (`&`) | On the heap via `zend_memory_manager`; `zval.value` holds a pointer | **Yes** (prefixed with `zend_refcounted_h` holding `refcount` and `gc_info`) |

::: tip Interned Strings
Source literals, class/function names, and array keys compile as **interned strings** (`IS_STR_INTERNED`). They reside in Shared Memory (OPcache SHM) across the worker's entire lifetime with `refcount = 1` (ignored), and are never copied or freed at request shutdown.
:::

---

## 2. Reference Counting & Copy-on-Write (CoW)

When assigning one variable to another (`$b = $a`) or passing by value (`foo($a)`), PHP **does not copy underlying memory**:
1. A new `zval` is created for `$b` (on the VM stack or symbol table).
2. The `zval.value` pointer is copied from `$a` to `$b`.
3. The `refcount` inside the shared heap header (`zend_array` / `zend_string`) increments by `1`.

```php no-verify
$a = range(1, 100_000); // Allocates zend_array in heap, refcount = 1
b = a;                // New zval pointing to the same zend_array, refcount = 2

// Memory usage stays flat! Both zvals share the exact same buffer.

$b[] = 100_001;         // WRITE operation while refcount > 1:
                        // 1. Zend Engine clones zend_array for $b (refcount = 1)
                        // 2. Decrements refcount on original zend_array ($a) back to 1
                        // 3. Applies mutation exclusively to $b's copy
```

### Exception: Objects (`zend_object`) Do NOT Use CoW
Objects in PHP are always passed by handle (pointer to `zend_object`). Assigning `$obj2 = $obj1` increments the object's `refcount` (`2`), while mutating `$obj2->name = 'New'` **does not trigger cloning**—it mutates the shared object in place. Explicit duplication requires `clone $obj1`.

---

## 3. The PHP Reference (`&`) Trap & CoW Degradation

Creating an explicit reference `&$b = &$a` allocates an intermediate **`zend_reference`** wrapper on the heap (with `refcount = 2`) pointing to the underlying `zval`.

**Primary Trap:** When an array simultaneously has a normal value copy (`$c = $a`) and a PHP reference (`$b = &$a`), Copy-on-Write breaks down and forces PHP to perform an **eager deep copy**:

```php
$a = range(1, 100_000); // zend_array (refcount = 1)
$b = &$a;               // Allocates zend_reference (refcount = 2) -> zend_array (refcount = 1)
$c = a; // WARNING! c cannot share zend_array with a reference wrapper:
                        // deep copy occurs IMMEDIATELY upon executing c = a!
```

::: warning Why Modern PHP Avoids `&` on Arrays and Strings
Passing large arrays by reference (`&`) to "save memory" in PHP 7/8 has the **opposite effect**: it disables CoW, allocates a `zend_reference` container, and forces immediate full array duplication whenever the array is passed downstream by value.
:::

---

## 4. Cycle Collector (GC)

Standard reference counting frees memory immediately when `refcount` drops to `0`, but cannot reclaim **cyclic references** where objects or arrays reference one another:

```php no-verify
class Node {
    public ?Node $next = null;
}

$a = new Node(); // Object #1 (refcount = 1) $b = new Node(); // Object #2 (refcount = 1)

a->next = b;   // Object #2 (refcount = 2)
b->next = a;   // Object #1 (refcount = 2)

unset(a, b);   // Variables destroyed, yet refcount remains 1 on both objects!
                 // Leaked until the Cycle Collector runs.
```

### How the GC Algorithm Works (Bacon-Rajan)
PHP uses a synchronous mark-and-sweep cycle collector (`Zend/zend_gc.c`) that triggers once enough candidate roots accumulate:

1. **Root Buffer (`gc_root_buffer`):** Whenever a `zend_object` or `zend_array` has its `refcount` decremented **without reaching `0`**, it is marked as a potential cycle root (`GC_PURPLE`) and added to the root buffer (default capacity: **10,000** roots; scales dynamically since PHP 7.3+).
2. **Phase 1 — Trial Deletion (Mark Grey):** Once the buffer fills, GC traverses the subgraph from each root, marks nodes grey (`GC_GREY`), and **tentatively decrements `refcount` by 1** for every internal edge inside the subgraph.
3. **Phase 2 — Garbage Identification (Scan):**
   * If a node still has `refcount > 0` after trial subtraction, external live references still point to it—the node and its reachable subgraph are marked black (`GC_BLACK`) and counts are restored.
   * If `refcount == 0`, the node is reachable **only within an isolated cycle**—it is marked white (`GC_WHITE`).
4. **Phase 3 — Sweep (Collect White):** GC invokes destructors (`__destruct`) and frees all white nodes.

### Controlling GC at Runtime (Long-Running Workers: Swoole, RoadRunner, Laravel Octane, Daemons)
* `gc_collect_cycles(): int` — forces an immediate cycle collection pass and returns the number of reclaimed nodes.
* `gc_status(): array` — returns cycle collector telemetry (`runs`, `collected`, `threshold`, `roots`).
* `gc_disable()` / `gc_enable()` — disables automatic collection (useful in short-lived CLI scripts or benchmarks with ample RAM to eliminate GC pause spikes).

---

## 5. Self-Check Mini-Blitz

::: details 1. Can you inspect a variable's live `refcount` in PHP without custom C extensions?
Yes, using the built-in `debug_zval_dump($var)` function. Note that passing `$var` by value to `debug_zval_dump()` temporarily adds `+1` to `refcount` during the call (so a newly created array prints `refcount(2)`).
:::

::: details 2. Does iterating over an array with `foreach ($arr as $item)` copy the array?
In PHP 7/8, standard `foreach ($arr as $item)` **does not increment `refcount`** and never triggers Copy-on-Write, even if `$arr` is modified inside the loop (the iterator tracks position via an internal `HashPointer`). Copying occurs only when mutating `$arr` while iterating by reference (`foreach ($arr as &$item)`).
:::

---

::: tip Practice & Production Diagnostics
* Worked "What will happen?" puzzles on `zval`, Copy-on-Write, `foreach (&)`, and GC leaks are in [Memory Traps: `zval`, Copy-on-Write, `foreach (&)`, and GC](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-памяти-zval-copy-on-write-foreach-и-gc).
* Practical memory-leak investigation workflows in long-running workers, `WeakMap`, **Xdebug 3 (DBGp)** setup, and production profilers (**Excimer**, **Blackfire**) are covered in [Memory Management, Garbage Collector (GC), and Xdebug Profiling](./memory-gc-debug.md).
:::
