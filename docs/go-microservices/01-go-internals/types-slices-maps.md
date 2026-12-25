---
title: "Core Types, Slices, Maps (Swiss Tables), Strings, and Generics"
description: "Understanding Go's built-in data structures (slice, map, string) and generics is essential for avoiding memory leaks, hidden data races, and subtle interview traps."
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Core Types, Slices, Maps (Swiss Tables), Strings, and Generics

Understanding the internals of Go's built-in data structures (`slice`, `map`, `string`) is essential for passing technical interviews and writing code free of memory leaks and hidden race conditions.

---

## Slices (`slice`): Header Layout and 3 Classic Traps

In Go, an **array (`[5]int`)** is a fixed-length value type (copied in full when passed to a function), whereas a **slice (`[]int`)** is a lightweight 24-byte header (on 64-bit platforms) describing a view into a backing array:

```text
Slice Header (24 bytes):
┌──────────────┬──────────┬──────────┐
│ Data (*T)    │ Len (int)│ Cap (int)│
└──────┬───────┴──────────┴──────────┘
       ▼
Base Array: [ 10 | 20 | 30 | 40 |  _ |  _ ]
              ▲              ▲         ▲
              └──── len=4 ───┘         └─ cap=6
```

### Trap 1. Overwriting a Shared Backing Array on `append`
Creating a sub-slice `sub := s[0:2]` points to the **same backing array**. As long as `len(sub) < cap(sub)`, calling `append(sub, 99)` **overwrites the 3rd element of the original slice `s`**.
* **Fix:** Use a full slice expression to cap capacity (`sub := s[0:2:2]`) so the next `append` allocates a fresh backing array.

### Trap 2. Memory Leak When Sub-Slicing a Large Buffer
If you read a 100 MB file into `data := make([]byte, 100<<20)` and return `return data[:16]` (the first 16 header bytes), the Garbage Collector **cannot reclaim the entire 100 MB buffer** while that 16-byte slice remains reachable.
* **Fix:** Copy the needed sub-range into a compact slice via `slices.Clone(data[:16])` or `copy()`.

### Trap 3. Passing a Slice by Value and Appending Inside a Function
A slice header is passed **by value**. Calling `s = append(s, 10)` inside a callee updates only the local copy of `len` (and any newly allocated backing array) unless the function returns the updated slice (`return s`) or accepts `*[]int`.

---

## Hash Tables (`map`): Swiss Tables and Critical Rules

Starting in **Go 1.24**, Go's `map` runtime uses **Swiss Tables** (open addressing with SIMD control-byte probing), accelerating lookups and inserts by ~30% while reducing memory overhead.

### Four Ironclad Rules for `map`
1. **Writing to a `nil map` panics (`panic: assignment to entry in nil map`):**
   * Reading from a `nil map` (`v, ok := m["key"]`) and `delete(m, "key")` are safe no-ops, but you must initialize a map via `make(map[string]int, expectedSize)` or `map[string]int{}` before inserting keys.
2. **Map elements are not addressable (`&m["key"]` fails to compile):**
   * Map growth triggers bucket evacuation (rehashing), moving entries in memory. Consequently, mutating a struct field directly in place (`m["user"].Age++`) does not compile—store pointers (`map[string]*User`) or reassign the entire struct value.
3. **Iteration order (`for k, v := range m`) is randomized:**
   * The runtime intentionally randomizes starting bucket offsets so code cannot rely on key ordering.
4. **`map` is not goroutine-safe:**
   * Concurrent reads and writes across goroutines trigger an unrecoverable runtime crash: **`fatal error: concurrent map read and map write`**. Guard access with `sync.RWMutex`, shard maps, or use `sync.Map` (for append-heavy workloads or disjoint per-goroutine keys).

---

## Strings (`string`), `byte` vs `rune`, and UTF-8

* **`string` in Go is an immutable byte slice** encoded as UTF-8 (16-byte header: data pointer + byte length).
* **`len("Привет")`** returns **12** (byte count), not 6 characters. Count Unicode code points with `utf8.RuneCountInString(s)`.
* **`byte` (`uint8`) vs `rune` (`int32`):**
  * Indexing `s[i]` yields a `byte`.
  * Ranging `for i, r := range s` decodes UTF-8 sequences and yields `r` as a **`rune`** (Unicode code point).
* **Efficient Concatenation:** Build strings in loops using `strings.Builder` (with `b.Grow(size)`) rather than `+=`, which allocates a new string on every iteration.

---

## Type Conversion vs Type Assertion

Classic interview puzzle (*"What will happen in this code?"*):

```go
package main

import "fmt"

type MyInt int

func main() {
	var a any = 11

	// 1. Type Assertion checks the EXACT dynamic type stored inside `any`
	// `a` holds `int`, NOT `MyInt`!
	v, ok := a.(MyInt) // Without `, ok`, this triggers a PANIC!
	fmt.Println(v, ok) // 0 false

	// 2. Extract `int` first, then apply an explicit Type Conversion to `MyInt`
	if num, ok := a.(int); ok {
		myNum := MyInt(num)
		fmt.Println(myNum) // 11
	}
}
```

---

## Generics (Go 1.18+): When to Use Them

Generics enable type-safe algorithms and data structures without code duplication or `any` boxing overhead (implemented via hybrid GCShape stenciling and dictionaries):

```go
package sliceutil

// Map transforms a slice of T into a slice of R without reflection
func Map[T any, R any](items []T, fn func(T) R) []R {
	result := make([]R, len(items))
	for i, item := range items {
		result[i] = fn(item)
	}
	return result
}

// Sum works with any numeric type satisfying the constraint
type Number interface {
	~int | ~int64 | ~float64 // Tilde (~) permits defined types (e.g., type Money int64)
}

func Sum[T Number](values []T) T {
	var total T
	for _, v := range values {
		total += v
	}
	return total
}
```

> **Idiomatic Go Rule:** Do not reach for generics where a standard interface (`io.Reader`, `fmt.Stringer`) suffices. Use generics for containers (`Set[T]`, `Cache[K, V]`), slice/map helpers, and generic infrastructure wrappers (such as `Repository[T]`).
