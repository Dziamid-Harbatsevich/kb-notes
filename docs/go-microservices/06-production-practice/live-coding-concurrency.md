---
title: "Go Concurrency Live-Coding Challenges"
description: "Live-coding rounds in Go interviews almost always center on concurrency: merging channels, bounding HTTP request parallelism, thread-safe rate limiters, and TTL caches."
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Go Concurrency Live-Coding Challenges

Live-coding rounds in Go technical interviews almost always revolve around concurrency: merging channels, bounding parallelism across bulk HTTP requests, building a thread-safe rate limiter, and implementing a TTL cache. Below are four leak-free reference implementations.

---

## Challenge 1. Merging $N$ Channels into One (Fan-In / `mergeChannels`)

**Prompt:** Write a function `Merge[T any](ctx context.Context, channels ...<-chan T) <-chan T` that multiplexes items from an arbitrary number of input channels into a single output channel, closes the output channel once all inputs drain, and prevents goroutine leaks when `ctx` is canceled.

```go
package concurrency

import (
	"context"
	"sync"
)

func Merge[T any](ctx context.Context, channels ...<-chan T) <-chan T {
	out := make(chan T)
	var wg sync.WaitGroup

	forward := func(ch <-chan T) {
		defer wg.Done()
		for {
			select {
			case <-ctx.Done():
				return
			case val, ok := <-ch:
				if !ok {
					return // Input channel closed
				}
				select {
				case <-ctx.Done():
					return
				case out <- val:
				}
			}
		}
	}

	wg.Add(len(channels))
	for _, ch := range channels {
		go forward(ch)
	}

	// Close the output channel in a dedicated goroutine strictly after all forwarders finish
	go func() {
		wg.Wait()
		close(out)
	}()

	return out
}
```

---

## Challenge 2. 1,000 Concurrent HTTP Requests with Bounded Parallelism (Semaphore)

**Prompt:** Given a slice of 1,000 URLs, fetch them concurrently while executing **at most 20 requests simultaneously** (Semaphore pattern via a buffered channel) and honoring a shared context timeout.

```go
package fetcher

import (
	"context"
	"net/http"
	"sync"
)

type Result struct {
	URL        string
	StatusCode int
	Err        error
}

func FetchAll(ctx context.Context, client *http.Client, urlsstring, maxConcurrent int)Result {
	results := make(Result, len(urls))
	sem := make(chan struct{}, maxConcurrent) // Buffered channel acting as a semaphore
	var wg sync.WaitGroup

	for i, rawURL := range urls {
		wg.Add(1)
		go func(idx int, target string) {
			defer wg.Done()

			// Acquire a semaphore slot (or exit early if the context is already canceled)
			select {
			case <-ctx.Done():
				results[idx] = Result{URL: target, Err: ctx.Err()}
				return
			case sem <- struct{}{}:
				defer func() { <-sem }() // Release slot even on panic or error
			}

			req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
			if err != nil {
				results[idx] = Result{URL: target, Err: err}
				return
			}

			resp, err := client.Do(req)
			if err != nil {
				results[idx] = Result{URL: target, Err: err}
				return
			}
			defer resp.Body.Close()

			results[idx] = Result{URL: target, StatusCode: resp.StatusCode}
		}(i, rawURL)
	}

	wg.Wait()
	return results
}
```

---

## Challenge 3. Thread-Safe In-Memory Rate Limiter (Per-Client Sliding Window)

**Prompt:** Implement a local rate limiter `Allow(clientID string) bool` permitting at most `limit` requests within a sliding `window` duration per `clientID`.

```go
package ratelimit

import (
	"sync"
	"time"
)

type SlidingWindowLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	clients map[string]time.Time
}

func NewSlidingWindowLimiter(limit int, window time.Duration) *SlidingWindowLimiter {
	return &SlidingWindowLimiter{
		limit:   limit,
		window:  window,
		clients: make(map[string]time.Time),
	}
}

func (l *SlidingWindowLimiter) Allow(clientID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	cutoff := now.Add(-l.window)

	timestamps := l.clients[clientID]
	// Evict expired timestamps outside the sliding window
	validIdx := 0
	for validIdx < len(timestamps) && timestamps[validIdx].Before(cutoff) {
		validIdx++
	}
	timestamps = timestamps[validIdx:]

	if len(timestamps) >= l.limit {
		l.clients[clientID] = timestamps
		return false
	}

	timestamps = append(timestamps, now)
	l.clients[clientID] = timestamps
	return true
}
```

---

## Challenge 4. Thread-Safe TTL Cache with Background Janitor (`RWMutex`)

**Prompt:** Implement an in-memory cache `Get(key)` / `Set(key, val, ttl)` that reclaims expired keys to prevent memory leaks and cleanly stops its background janitor goroutine on shutdown.

```go
package ttlcache

import (
	"context"
	"sync"
	"time"
)

type entry[V any] struct {
	value     V
	expiresAt time.Time
}

type Cache[K comparable, V any] struct {
	mu    sync.RWMutex
	items map[K]entry[V]
}

func New[K comparable, V any](ctx context.Context, cleanupInterval time.Duration) *Cache[K, V] {
	c := &Cache[K, V]{
		items: make(map[K]entry[V]),
	}
	go c.janitor(ctx, cleanupInterval)
	return c
}

func (c *Cache[K, V]) Set(key K, val V, ttl time.Duration) {
	c.mu.Lock()
	c.items[key] = entry[V]{value: val, expiresAt: time.Now().Add(ttl)}
	c.mu.Unlock()
}

func (c *Cache[K, V]) Get(key K) (V, bool) {
	c.mu.RLock()
	item, ok := c.items[key]
	c.mu.RUnlock()

	if !ok || time.Now().After(item.expiresAt) {
		var zero V
		return zero, false
	}
	return item.value, true
}

func (c *Cache[K, V]) janitor(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			c.mu.Lock()
			for k, item := range c.items {
				if now.After(item.expiresAt) {
					delete(c.items, k)
				}
			}
			c.mu.Unlock()
		}
	}
}
```
