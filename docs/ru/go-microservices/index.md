---
title: "Go и Микросервисная архитектура: Карта подготовки"
description: "База знаний по языку Go (Golang 1.24–1.26) и проектированию высоконагруженных микросервисов для инженеров с опытом в PHP / Laravel / Symfony, выходящих на собес"
tags: ["go", "microservices"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Go и Микросервисная архитектура: Карта подготовки

База знаний по языку **Go (Golang 1.24–1.26)** и проектированию высоконагруженных микросервисов для инженеров с опытом в **PHP / Laravel / Symfony**, выходящих на собеседования уровня **Middle+ / Senior Go Backend Engineer**.

---

## Сдвиг ментальной модели: от PHP-FPM к Go

| Аспект | Мир PHP (Laravel / Symfony) | Мир Go (Golang) |
| :--- | :--- | :--- |
| **Жизненный цикл процесса** | *Shared-Nothing*: каждый HTTP-запрос поднимает/очищает контекст, автозагрузку и соединения. | Единый скомпилированный бинарный файл: `main()` стартует один раз, конфиги и пулы живут в RAM постоянно. |
| **Многопоточность** | Синхронные процессы или внешние воркеры (Horizon / Messenger). | Лёгкие пользовательские **горутины** (стек от **2 КБ**), планировщик **GMP** ($M:N$) и каналы (**CSP**). |
| **Память и Указатели** | Неявное управление (zval, CoW, GC); объекты всегда по ссылке. | Явная семантика значений и указателей (`&` и `*`), компиляторный **Escape Analysis** (Stack vs Heap), `GOMEMLIMIT`. |
| **ООП и Инкапсуляция** | Классы, наследование (`extends`), `public`/`private`, `implements`. | Композиция структур (**Struct Embedding**), видимость по регистру первой буквы, **утиная типизация** интерфейсов. |
| **Обработка ошибок** | Исключения (`try / catch (\Throwable)`), раскрутка стека. | Ошибки как значения (`(T, error)`), немедленная проверка `if err != nil`, оборачивание `%w`, `errors.Is` / `errors.As`. |
| **Зависимости и Сборка** | Локальная папка `vendor/`, `composer.lock`. | Глобальный иммутабельный кэш (`$GOPATH/pkg/mod`), криптографический реестр `go.sum`, алгоритм **MVS** и монорепы `go.work`. |

---

## Маршруты подготовки под вашу цель

| Сценарий подготовки | Куда идти в первую очередь | Ориентировочное время |
| :--- | :--- | :--- |
| **Экспресс-повторение и ловушки кода** | [Задачи «What will happen in this code?» и Блиц](./06-production-practice/interview-puzzles-cheatsheet.md) -> [Практика Live-Coding Concurrency](./06-production-practice/live-coding-concurrency.md) | 45–60 минут |
| **Интенсивный переезд с PHP / Laravel** | [Жизненный цикл и Память](./01-go-internals/runtime-memory-pointers.md) -> [Композиция и Интерфейсы](./01-go-internals/composition-interfaces.md) -> [Ошибки и Валидация](./01-go-internals/errors-validation.md) -> [Пулы БД и Транзакции](./05-databases-messaging/sql-pools-transactions.md) | 2–3 часа |
| **Глубокий рантайм и Concurrency** | [GC, `weak` и `unsafe`](./01-go-internals/gc-weak-unsafe.md) -> [Планировщик GMP](./03-concurrency/goroutines-scheduler.md) -> [Каналы и Примитивы `sync`](./03-concurrency/channels-sync-primitives.md) -> [`testing/synctest` и `pprof`](./06-production-practice/testing-synctest-pprof.md) | 2–3 часа |

---

## Полная карта разделов стека Go

### 1. Ядро Go, Память, Типы и Рантайм
* [Жизненный цикл, Стек vs Куча, Escape Analysis и Указатели (`&` / `*`)](./01-go-internals/runtime-memory-pointers.md)
* [Сборщик мусора (`GOGC`, `GOMEMLIMIT`), пакеты `weak` и `unsafe`](./01-go-internals/gc-weak-unsafe.md)
* [Базовые типы, Slices (`len`/`cap`), Maps (Swiss Tables, `nil`-ловушки), Runes и Дженерики](./01-go-internals/types-slices-maps.md)
* [Итераторы (`iter.Seq`), стандартная библиотека и безопасный I/O (`os.Root`)](./01-go-internals/iterators-stdlib.md)
* [Композиция (Struct Embedding), Value vs Pointer Receivers, Интерфейсы и `typed nil`](./01-go-internals/composition-interfaces.md)
* [Архитектура ошибок (`errors.Is`/`As`), маппинг ошибок БД и валидация REST без рефлексии](./01-go-internals/errors-validation.md)

### 2. Модули, Архитектура и Структура проекта
* [Go Modules (`go.mod`, `go.sum`, `tool`), Minimal Version Selection (MVS) и Workspaces (`go.work`)](./02-architecture-modules/modules-workspaces.md)
* [Стандартная структура (`/cmd`, `/internal`, `/pkg`), Clean Architecture и DI](./02-architecture-modules/project-layout-di.md)
* [Официальный фреймворк Laravel Go (`laravel/go`): Request Lifecycle, Workflows, Inertia и сравнение с Idiomatic Go](./02-architecture-modules/laravel-go-framework.md)

### 3. Concurrency и Многопоточность
* [Горутины, стек 2 КБ и планировщик Go (Модель GMP, Work Stealing, cgroups `GOMAXPROCS`)](./03-concurrency/goroutines-scheduler.md)
* [Каналы (Buffered/Unbuffered, аксиомы), `select`, `sync.Mutex`/`RWMutex`, `Once`, `Pool`, `atomic`](./03-concurrency/channels-sync-primitives.md)
* [`context.Context`, Bounded Worker Pool с Graceful Shutdown, Fan-in/Out и `errgroup`](./03-concurrency/context-worker-pools.md)

### 4. Сеть, REST/gRPC и Отказоустойчивость
* [`net/http`, цепочка Middleware (Panic Recovery, `X-Request-ID`, `slog`), стриминг `json.NewDecoder` и `json/v2`](./04-net-microservices/http-middleware-json.md)
* [gRPC, Protobuf, отказоустойчивость (Retry, Circuit Breaker), безопасность (mTLS/SSRF) и интеграция с PHP](./04-net-microservices/grpc-resilience.md)

### 5. Базы данных, Кэш и Брокеры сообщений
* [Пулы `*sql.DB` / `pgxpool`, утечки `rows.Close()`, ACID-транзакции (`BeginTx`), `golang-migrate` и `sqlc`](./05-databases-messaging/sql-pools-transactions.md)
* [Redis, `singleflight` (Cache Stampede), NoSQL, Kafka, Transactional Outbox и Saga](./05-databases-messaging/nosql-cache-messaging.md)

### 6. Productionization, Тестирование и Практика собеседований
* [Docker (`CGO_ENABLED=0`, `scratch` < 25 МБ), Graceful Shutdown, `log/slog`, OTel, Makefile и Compose](./06-production-practice/docker-observability-ci.md)
* [Table-Driven Tests, `testing/synctest`, `testcontainers-go`, `-race`, `pprof` и Code Review](./06-production-practice/testing-synctest-pprof.md)
* [Live-Coding задачи на Concurrency (Worker Pool, Merge Channels, Rate Limiter, 1000 HTTP запросов)](./06-production-practice/live-coding-concurrency.md)
* [Задачи «What will happen in this code?» (130+ ловушек) и Блиц-шпаргалка](./06-production-practice/interview-puzzles-cheatsheet.md)
