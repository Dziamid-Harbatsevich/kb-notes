---
title: "Live-Coding задачи на Concurrency в Go"
description: "На технических собеседованиях по Go секция Live-Coding почти всегда строится вокруг конкурентности (Concurrency): слияние каналов, ограничение параллелизма при "
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Live-Coding задачи на Concurrency в Go

На технических собеседованиях по Go секция Live-Coding почти всегда строится вокруг конкурентности (Concurrency): слияние каналов, ограничение параллелизма при массовых HTTP-запросах, реализация потокобезопасного Rate Limiter и кэша с TTL. Ниже разобраны 4 эталонных решения без утечек горутин.

---

## Задача 1. Слияние $N$ каналов в один (Fan-In / `mergeChannels`)

**Условие:** Написать функцию `merge(ctx context.Context, chans ...<-chan int) <-chan int`, которая объединяет данные из произвольного числа входных каналов в один выходной, корректно закрывает его после исчерпания всех входов и не допускает утечки горутин при отмене `ctx`.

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
					return // Входной канал закрыт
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

	// Закрываем выходной канал в отдельной горутине строго после завершения всех forward-горутин
	go func() {
		wg.Wait()
		close(out)
	}()

	return out
}
```

---

## Задача 2. 1000 параллельных HTTP-запросов с ограничением конкурентности (Semaphore / `errgroup`)

**Условие:** Получен список из 1 000 URL. Нужно опросить их параллельно, но выполнять **не более 20 запросов одновременно** (паттерн Семафор через буферизованный канал), соблюдая общий таймаут.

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

func FetchAll(ctx context.Context, client *http.Client, urls []string, maxConcurrent int) []Result {
	results := make([]Result, len(urls))
	sem := make(chan struct{}, maxConcurrent) // Буферизованный канал в роли семафора
	var wg sync.WaitGroup

	for i, rawURL := range urls {
		wg.Add(1)
		go func(idx int, target string) {
			defer wg.Done()

			// Захватываем слот семафора (или выходим, если контекст уже отменён)
			select {
			case <-ctx.Done():
				results[idx] = Result{URL: target, Err: ctx.Err()}
				return
			case sem <- struct{}{}:
				defer func() { <-sem }() // Освобождаем слот даже при панике или ошибке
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

## Задача 3. Потокобезопасный In-Memory Rate Limiter (Sliding Window на клиента)

**Условие:** Реализовать локальный Rate Limiter `Allow(clientID string) bool`, разрешающий не более `limit` запросов за скользящее окно `window` для каждого `clientID`.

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
	clients map[string][]time.Time
}

func NewSlidingWindowLimiter(limit int, window time.Duration) *SlidingWindowLimiter {
	return &SlidingWindowLimiter{
		limit:   limit,
		window:  window,
		clients: make(map[string][]time.Time),
	}
}

func (l *SlidingWindowLimiter) Allow(clientID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	cutoff := now.Add(-l.window)

	timestamps := l.clients[clientID]
	// Отбрасываем устаревшие метки времени за пределами окна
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

## Задача 4. Потокобезопасный TTL-кэш с фоновой очисткой (`Sharded` / `RWMutex`)

**Условие:** Реализовать in-memory кэш `Get(key)` / `Set(key, val, ttl)` с защитой от утечки памяти по истекшим ключам и корректной остановкой фонового сборщика.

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
