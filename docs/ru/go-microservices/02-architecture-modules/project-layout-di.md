---
title: "Стандартная структура проекта (/internal), Clean Architecture и DI"
description: "В отличие от Laravel или Symfony, в Go нет единого жёсткого каркаса папок, навязанного фреймворком. Однако индустрия выработала строгий стандарт организации мик"
tags: ["go", "microservices", "architecture-modules"]
tracked_components: ["go", "postgres", "redis", "docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Стандартная структура проекта (`/internal`), Clean Architecture и DI

В отличие от Laravel или Symfony, в Go нет единого жёсткого каркаса папок, навязанного фреймворком. Однако индустрия выработала строгий стандарт организации микросервисов, опирающийся на защиту инкапсуляции на уровне самого компилятора.

---

## Стандартная структура микросервиса (`Standard Go Project Layout`)

```text
billing-service/
├── cmd/                          # Точки входа (main.go) для каждого бинарника
│   ├── api/
│   │   └── main.go               # HTTP / gRPC сервер
│   └── worker/
│       └── main.go               # Фоновый воркер очередей (Kafka consumer)
├── internal/                     # ПРИВАТНЫЙ код сервиса (защищён компилятором!)
│   ├── config/                   # Парсинг и валидация ENV-конфигурации
│   ├── domain/                   # Сущности, Value Objects, доменные ошибки и интерфейсы
│   ├── usecase/                  # Бизнес-сценарии (Application Layer)
│   ├── repository/               # Реализации хранилищ (PostgreSQL / pgx, Redis)
│   └── transport/                # Входящие адаптеры (HTTP handlers, gRPC servers, middleware)
├── pkg/                          # Публичные переиспользуемые библиотеки (опционально)
├── migrations/                   # SQL-миграции (golang-migrate / goose)
├── api/                          # Контракты: OpenAPI (Swagger) и .proto файлы
├── Dockerfile                    # Multi-stage сборка (scratch / distroless)
├── Makefile                      # Единые команды: test, lint, migrate, build
├── go.mod
└── go.sum
```

### Главный архитектурный барьер Go: директория `/internal`
* Директория **`internal/`** — это не просто соглашение, а **правило компилятора Go**.
* Пакеты внутри `.../a/b/internal/...` могут быть импортированы **только** кодом, находящимся внутри родительского дерева `.../a/b/`.
* Попытка другого микросервиса или внешнего модуля импортировать `billing-service/internal/...` приведёт к **ошибке компиляции** (`use of internal package not allowed`). Это заменяет архитектурные линтеры вроде Deptrac в PHP.

---

## Слоистая архитектура (Clean / Hexagonal) в идиоматичном Go

1. **Поток зависимостей (Dependency Rule):** `Transport (HTTP/gRPC)` -> `UseCase (Service)` -> `Domain` <- `Repository (PostgreSQL/Redis)`.
2. **Где объявлять интерфейсы:**
   * Вместо создания огромного `RepositoryInterface` в слое `domain` каждый `UseCase` определяет свой минимальный интерфейс ровно с теми методами, которые ему нужны:
     ```go
     package usecase

     import (
         "context"
         "billing-service/internal/domain"
     )

     // Интерфейс объявлен на стороне потребителя (UseCase)
     type AccountGetter interface {
         GetByID(ctx context.Context, id string) (domain.Account, error)
     }

     type BalanceUseCase struct {
         accounts AccountGetter
     }
     ```
   * Реальный `*postgres.AccountRepo` автоматически удовлетворяет `AccountGetter` благодаря утиной типизации.

---

## Внедрение зависимостей (Dependency Injection): Manual vs Wire vs Fx

В Go избегают DI-контейнеров на основе рантайм-рефлексии, так как они скрывают ошибки связывания до запуска приложения и замедляют старт. Используют три подхода:

| Подход | Как работает | Когда выбирать |
| :--- | :--- | :--- |
| **1. Явная сборка в `cmd/api/main.go`** *(Composition Root)* | Конструкторы `NewRepo(db)` -> `NewUseCase(repo)` -> `NewHandler(uc)` вызываются вручную по порядку в `main()`. | **Выбор по умолчанию для 90% микросервисов** (до 30–50 зависимостей). Максимально прозрачно, ноль магии. |
| **2. Compile-time генерация (`Google Wire`)** | Вы описываете функции-провайдеры, а CLI-утилита `wire` генерирует обычный типобезопасный файл `wire_gen.go` с вызовами конструкторов. | Крупные сервисы (100+ зависимостей), где ручной `main.go` становится громоздким, но нужна проверка графа на этапе компиляции. |
| **3. Модульный DI (`Uber Fx`)** | Декларативная регистрация модулей `fx.Provide(...)` и хуков жизненного цикла `fx.Lifecycle` (`OnStart` / `OnStop`). | Большие платформы с единым внутренним фреймворком и сложным управлением запуском/остановкой фоновых воркеров. |

### Пример идиоматичного Composition Root (`cmd/api/main.go`)

```go no-verify
package main

import (
	"context"
	"log/slog"
	"os"

	"billing-service/internal/config"
	"billing-service/internal/repository/postgres"
	"billing-service/internal/transport/httpapi"
	"billing-service/internal/usecase"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	cfg, err := config.Load()
	if err != nil {
		logger.Error("failed to load config", slog.Any("error", err))
		os.Exit(1)
	}

	pool, err := postgres.NewPool(context.Background(), cfg.DatabaseURL)
	if err != nil {
		logger.Error("failed to connect to db", slog.Any("error", err))
		os.Exit(1)
	}
	defer pool.Close()

	// Явная сборка графа зависимостей снизу вверх (Composition Root)
	accountRepo := postgres.NewAccountRepository(pool)
	transferUC := usecase.NewTransferUseCase(accountRepo, logger)
	httpHandler := httpapi.NewHandler(transferUC, logger)

	if err := httpapi.RunServer(cfg.HTTPAddr, httpHandler, logger); err != nil {
		logger.Error("server stopped with error", slog.Any("error", err))
		os.Exit(1)
	}
}
```
