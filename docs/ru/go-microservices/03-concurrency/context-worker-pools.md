---
title: "context.Context, Bounded Worker Pool, Fan-in/Out и errgroup"
description: "Управление жизненным циклом горутин — ключевой навык Senior Go-разработчика. Без явного контроля отмены и ограничения параллелизма микросервис под пиковой нагру"
tags: ["go", "microservices", "concurrency"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# `context.Context`, Bounded Worker Pool, Fan-in/Out и `errgroup`

Управление жизненным циклом горутин — ключевой навык Senior Go-разработчика. Без явного контроля отмены и ограничения параллелизма микросервис под пиковой нагрузкой быстро исчерпает память, пулы соединений к БД или упадёт по лимитам внешних API.

---

## `context.Context`: распространение отмены, таймауты и метаданные

Пакет **`context`** решает три задачи в распределённых и многопоточных системах:
1. **Каскадная отмена (Cancellation):** Если HTTP-клиент разорвал соединение или одна из подзадач упала с ошибкой, сигнал через закрытие канала `<-ctx.Done()` мгновенно доходит до всех дочерних горутин, SQL-запросов и исходящих HTTP-вызовов.
2. **Дедлайны и таймауты:** Ограничение максимального времени выполнения операции (`context.WithTimeout`, `context.WithDeadline`).
3. **Передача request-scoped метаданных:** Хранение `trace_id` / `request_id` (использовать только для сквозных метаданных, **никогда не передавать** через `context.Value` опциональные параметры функций или зависимости!).

### Железные правила работы с `context.Context`
* Передавайте `ctx context.Context` **строго первым аргументом** каждой I/O-функции (`func (r *Repo) GetUser(ctx context.Context, id int64)`).
* **Никогда не храните `context.Context` внутри полей структуры** (`type Service struct { ctx context.Context }` — антипаттерн).
* Всегда вызывайте **`defer cancel()`** сразу после создания `WithCancel`, `WithTimeout` или `WithDeadline`, иначе внутренний таймер и привязка к родительскому контексту утекут в памяти до истечения срока.
* Если нужно запустить фоновую задачу *после* ответа клиенту, которая не должна прерваться при закрытии HTTP-запроса, используйте **`context.WithoutCancel(ctx)`** (Go 1.21+) — она сохранит значения (`trace_id`), но отвяжет от сигнала отмены.

---

## Паттерн Bounded Worker Pool с Graceful Shutdown

Бесконтрольный запуск `go sendWebhook(job)` на каждый входящий запрос при всплеске трафика в 50 000 сообщений породит 50 000 одновременных HTTP-запросов и положит соседние сервисы. Промышленное решение — **Bounded Worker Pool** (ограниченный пул воркеров поверх буферизованного канала):

```go
package worker

import (
	"context"
	"fmt"
	"sync"
)

type Job struct {
	ID      int64
	Payload []byte
}

type Pool struct {
	jobs    chan Job
	workers int
	wg      sync.WaitGroup
}

func NewPool(workers, queueSize int) *Pool {
	return &Pool{
		jobs:    make(chan Job, queueSize),
		workers: workers,
	}
}

// Start запускает фиксированное число воркеров
func (p *Pool) Start(ctx context.Context, handler func(context.Context, Job) error) {
	for i := 1; i <= p.workers; i++ {
		p.wg.Add(1)
		go func(workerID int) {
			defer p.wg.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case job, ok := <-p.jobs:
					if !ok {
						return // Канал закрыт и все задачи из буфера вычитаны
					}
					if err := handler(ctx, job); err != nil {
						fmt.Printf("worker %d: job %d failed: %v\n", workerID, job.ID, err)
					}
				}
			}
		}(i)
	}
}

// Submit безопасно кладёт задачу в очередь с учётом отмены контекста
func (p *Pool) Submit(ctx context.Context, job Job) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case p.jobs <- job:
		return nil
	}
}

// Shutdown закрывает очередь и ждёт завершения всех активных воркеров
func (p *Pool) Shutdown() {
	close(p.jobs)
	p.wg.Wait()
}
```

---

## Параллельные вызовы с обработкой ошибок: `golang.org/x/sync/errgroup`

Когда в одном HTTP-запросе нужно параллельно сходить в 3 микросервиса (Профиль пользователя, Баланс кошелька, Активные заказы) и отменить остальные запросы, если хотя бы один упал с ошибкой, используют **`errgroup.WithContext`**:

```go no-verify
package aggregator

import (
	"context"

	"golang.org/x/sync/errgroup"
)

type Dashboard struct {
	Profile UserProfile
	Balance int64
	Orders  []Order
}

func LoadDashboard(ctx context.Context, userID int64, clients Clients) (Dashboard, error) {
	g, gCtx := errgroup.WithContext(ctx)
	// При необходимости можно ограничить число одновременных горутин:
	g.SetLimit(10)

	var res Dashboard

	g.Go(func() error {
		var err error
		res.Profile, err = clients.Users.GetProfile(gCtx, userID)
		return err
	})

	g.Go(func() error {
		var err error
		res.Balance, err = clients.Billing.GetBalance(gCtx, userID)
		return err
	})

	g.Go(func() error {
		var err error
		res.Orders, err = clients.Orders.ListRecent(gCtx, userID)
		return err
	})

	// Ждём завершения всех горутин; если любая вернула ошибку, gCtx отменяется автоматически
	if err := g.Wait(); err != nil {
		return Dashboard{}, err
	}

	return res, nil
}
```

---

## Паттерн Fan-Out / Fan-In (Распределение и Слияние потоков)

* **Fan-Out:** Один входной канал задач читается несколькими параллельными горутинами-обработчиками для распараллеливания CPU- или I/O-нагрузки.
* **Fan-In:** Результаты из нескольких выходных каналов объединяются в один результирующий канал (мультиплексирование через `sync.WaitGroup` + закрытие общего выходного канала в отдельной координационной горутине после `wg.Wait()`).
