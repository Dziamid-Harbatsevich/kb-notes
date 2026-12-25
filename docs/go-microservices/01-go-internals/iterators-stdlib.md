---
title: "Iterators (iter.Seq), Modern Standard Library, and Safe I/O (os.Root)"
description: "Starting in Go 1.23–1.24, Go introduces native custom iterators in for...range loops, upgraded slices/maps/cmp packages, and kernel-enforced filesystem sandboxing with os.Root."
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Iterators (`iter.Seq`), Modern Standard Library, and Safe I/O (`os.Root`)

Starting in **Go 1.23–1.24**, Go supports custom iterators directly inside `for ... range` loops alongside modernized standard library collection utilities (`slices`, `maps`, `cmp`) and path-traversal-safe filesystem operations via `os.Root`.

---

## Iterators in Go (`iter.Seq` and `iter.Seq2`) — Analogous to PHP Generators

Where PHP uses generators (`yield`) to stream items lazily without loading an entire collection into memory, Go uses the standard **`iter`** package and **Range-over-Func**:

* `iter.Seq[V]` — function signature `func(yield func(V) bool)` (single-value iterator).
* `iter.Seq2[K, V]` — function signature `func(yield func(K, V) bool)` (key-value or `(item, error)` iterator).
* **How Early Exit (`break`) Works:** When the caller executes `break` or `return` inside `for v := range mySeq`, `yield` returns `false`, signaling the iterator to stop yielding immediately and run cleanup (`defer`).

```go
package stream

import "iter"

// Filter lazily filters a stream of elements without allocating an intermediate slice
func Filter[T any](seq iter.Seq[T], predicate func(T) bool) iter.Seq[T] {
	return func(yield func(T) bool) {
		for item := range seq {
			if predicate(item) {
				// If the caller breaks out of the loop, yield returns false — exit cleanly!
				if !yield(item) {
					return
				}
			}
		}
	}
}
```

### Practical Example: Streaming Database Rows with `iter.Seq2`

```go no-verify
func (r *UserRepo) StreamActiveUsers(ctx context.Context) iter.Seq2[User, error] {
	return func(yield func(User, error) bool) {
		rows, err := r.db.QueryContext(ctx, "SELECT id, email FROM users WHERE is_active = true")
		if err != nil {
			yield(User{}, err)
			return
		}
		defer rows.Close()

		for rows.Next() {
			var u User
			if err := rows.Scan(&u.ID, &u.Email); err != nil {
				yield(User{}, err)
				return
			}
			if !yield(u, nil) {
				return // Caller exited early — defer rows.Close() closes the DB cursor!
			}
		}
		if err := rows.Err(); err != nil {
			yield(User{}, err)
		}
	}
}
```

---

## Modern Standard Library Packages (`slices`, `maps`, `cmp`)

Modern Go eliminates manual boilerplate loops for common collection operations:

* **`slices` package:**
  * `slices.Contains(s, val)`, `slices.Index(s, val)`, `slices.BinarySearch(s, val)`.
  * `slices.SortFunc(users, func(a, b User) int { return cmp.Compare(a.Age, b.Age) })` (uses allocation-free `pdqsort`, replacing legacy `sort.Slice`).
  * `slices.Compact(s)` — removes adjacent duplicates (replaces `array_unique` after sorting).
  * `slices.Clip(s)` — trims excess `capacity` down to `len(s)` (prevents backing-array memory leaks).
  * `slices.Values(s)` / `slices.All(s)` / `slices.Collect(seq)` — bridges between slices and `iter.Seq` iterators.
* **`maps` package:**
  * `maps.Clone(m)`, `maps.Copy(dst, src)`, `maps.Equal(m1, m2)`.
  * `maps.Keys(m)` and `maps.Values(m)` — return `iter.Seq` iterators (materialize with `slices.Collect(maps.Keys(m))`).
* **`cmp` package:**
  * `cmp.Or(envPort, configPort, "8080")` — returns the first non-zero argument (ideal for configuration fallback chains).

---

## Safe File I/O: Preventing Path Traversal with `os.Root` (Go 1.24+)

A classic microservice vulnerability when handling user uploads or archive extraction (*Zip Slip / Directory Traversal*) is malicious paths like `../../etc/passwd` or symlinks escaping the target directory.

* Prefix checks using `filepath.Clean` and `strings.HasPrefix` remain vulnerable to **symlink attacks** and TOCTOU race conditions.
* **Go 1.24+ Solution — `os.Root`:** Opens a directory using OS kernel primitives (`openat` with `O_NOFOLLOW` / `RESOLVE_BENEATH`) and **enforces at the kernel level** that no operation (`Open`, `Create`, `Mkdir`, `Remove`) can escape the root directory—even through symlinks:

```go
package storage

import (
	"fmt"
	"io"
	"os"
)

func ReadTenantFile(baseDir string, relativePath string) ([]byte, error) {
	// Open an isolated directory sandbox
	root, err := os.OpenRoot(baseDir)
	if err != nil {
		return nil, fmt.Errorf("open root dir: %w", err)
	}
	defer root.Close()

	// Passing "../secret.key" or an escaping symlink returns os.ErrInvalid / path escapes from parent
	f, err := root.Open(relativePath)
	if err != nil {
		return nil, fmt.Errorf("open file in root: %w", err)
	}
	defer f.Close()

	return io.ReadAll(f)
}
```
