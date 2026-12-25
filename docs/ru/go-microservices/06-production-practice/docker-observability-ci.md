---
title: "Docker (scratch), Graceful Shutdown, log/slog, OTel и шаблоны Makefile"
description: "Компиляция Go-сервисов в статические бинарники 10–25 МБ для distroless/scratch, graceful shutdown через signal.NotifyContext, структурированный log/slog и OpenTelemetry."
tags: ["go", "microservices", "production-practice"]
tracked_components: ["docker-engine", "go"]
verifiedVersion: "1.26"
status: "verified"
lastUpdated: "2026-12-23"
en_body_sha256: "40e904220423321e"
---

# Docker (`scratch`), Graceful Shutdown, `log/slog`, OTel и шаблоны Makefile

Одно из главных production-преимуществ Go — компиляция всего приложения и его зависимостей в единый статический машинный бинарник (**10–25 МБ**), не требующий runtime-интерпретатора, виртуальной машины или тяжёлого базового образа ОС.

---

## Multi-Stage Dockerfile (`CGO_ENABLED=0` -> `scratch` / `distroless`)

```dockerfile
# ==========================================
# STAGE 1: Сборка статического бинарника
# ==========================================
FROM golang:1.26-alpine AS builder

WORKDIR /app

# Сначала копируем go.mod и go.sum для кэширования слоя зависимостей в Docker
COPY go.mod go.sum ./
RUN go mod download

COPY . .

# CGO_ENABLED=0 отключает линковку с системными C-библиотеками (glibc/musl)
# -ldflags="-w -s" вырезает отладочную информацию DWARF и таблицы символов (~на 30% меньше бинарник)
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
    go build -trimpath -ldflags="-w -s" -o /bin/service ./cmd/api

# ==========================================
# STAGE 2: Минимальный production-образ (< 20 МБ)
# ==========================================
FROM gcr.io/distroless/static-debian12:nonroot
# Или FROM scratch (при копировании /etc/ssl/certs/ca-certificates.crt и tzdata)

COPY --from=builder /bin/service /service

USER nonroot:nonroot
EXPOSE 8080

ENTRYPOINT ["/service"]
```

* **Почему стоит выбрать `distroless/static` вместо пустого `scratch`?**
  * `distroless/static` включает корневые CA-сертификаты (`ca-certificates` — без них любой исходящий HTTPS-запрос падает с ошибкой проверки TLS), базу часовых поясов `tzdata` и непривилегированного пользователя `nonroot` при общем размере ~2 МБ, полностью исключая shell (`sh`/`bash`) и минимизируя поверхность атаки.

---

## Graceful Shutdown в Go-микросервисе (`signal.NotifyContext`)

В современном Go (1.16+) перехват сигналов завершения Kubernetes `SIGINT` / `SIGTERM` реализуется через `signal.NotifyContext`:

```go
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func runServer(logger *slog.Logger, handler http.Handler) error {
	// Контекст автоматически отменяется при получении SIGINT или SIGTERM
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{
		Addr:              ":8080",
		Handler:           handler,
		ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("http server started", slog.String("addr", srv.Addr))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		logger.Warn("shutdown signal received, draining connections...")
	}

	// Даём активным HTTP-запросам 10с на завершение (< K8s terminationGracePeriodSeconds)
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}

	// После остановки HTTP-сервера закрываем пулы БД, клиенты Redis и продюсеры Kafka
	logger.Info("server stopped gracefully")
	return nil
}
```

---

## Структурированное логирование (`log/slog`) и OpenTelemetry

* **Стандартный пакет `log/slog` (Go 1.21+):**
  * Формирует структурированные JSON-логи без сторонних зависимостей (`slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})`).
  * Интеграция с `context.Context`: оберните `slog.Handler`, чтобы автоматически извлекать `trace_id` / `request_id` при каждом вызове `logger.InfoContext(ctx, "order created", slog.Int64("order_id", id))`.
* **Метрики и распределённая трассировка (Distributed Tracing):**
  * **Prometheus (`prometheus/client_golang`):** Экспортируйте `/metrics` со стандартными коллекторами Go runtime (`go_goroutines`, `go_memstats_heap_alloc_bytes`, `go_gc_duration_seconds`) и HTTP/gRPC RED-метриками.
  * **OpenTelemetry (`go.opentelemetry.io/otel`):** Инструментируйте `otelhttp`, `otelgrpc` и `otelpgx`, пробрасывая W3C `traceparent` через заголовки HTTP и Kafka.

### RED-метрики, OpenTelemetry через Kafka и непрерывное профилирование (Continuous Profiling)
* **Prometheus-метрики (`prometheus/client_golang`):** Регистрируйте коллекторы `HistogramVec` для HTTP/gRPC-эндпоинтов (с бакетами задержек под ваши SLO: `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1]`) и контролируйте **кардинальность лейблов (label cardinality)** — никогда не добавляйте `user_id`, `uuid` или сырые параметризованные URL (`/users/123` вместо шаблона маршрута `/users/{id}`) в качестве лейблов метрик.
* **Сквозная трассировка через Kafka:** Инжектируйте W3C `traceparent` в заголовки сообщений Kafka через `otel.GetTextMapPropagator().Inject(ctx, carrier)` при публикации и извлекайте его в Go-консьюмере через `Extract()`, чтобы Jaeger/Tempo строили единый сквозной trace от PHP HTTP ingress до фоновых Go-воркеров.
* **Непрерывное профилирование (Grafana Pyroscope / Parca):** Запускайте фоновое CPU- и Heap-профилирование в production (< 1–2% нагрузки на CPU), чтобы сравнивать профили *до* и *после* релизов и мгновенно находить регрессии аллокаций или утечки горутин.

- **Компромиссы логгеров (`log/slog` vs. `zap` / `zerolog`):** Используйте stdlib `log/slog` + кастомный `slog.Handler` для 95% сервисов; выбирайте `uber-go/zap` или `rs/zerolog` только для hot path без аллокаций (> 100k логов/сек).
- **Отслеживание ошибок (`getsentry/sentry-go`):** Перехватывайте паники (`sentry.Recover()`), привязывайте теги OTel `trace_id`, очищайте чувствительные заголовки в `BeforeSend` и вызывайте `sentry.Flush(2 * time.Second)` при завершении работы.

```go
package main

import (
	"context"
	"log/slog"
	"os"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/trace"
)

type TraceHandler struct{ slog.Handler }

func (h *TraceHandler) Handle(ctx context.Context, r slog.Record) error {
	if sc := trace.SpanContextFromContext(ctx); sc.IsValid() {
		r.AddAttrs(slog.String("trace_id", sc.TraceID().String()), slog.String("span_id", sc.SpanID().String()))
	}
	return h.Handler.Handle(ctx, r)
}

func newLogger() *slog.Logger {
	return slog.New(&TraceHandler{Handler: slog.NewJSONHandler(os.Stdout, nil)})
}

type KafkaCarrier map[string]string
func (c KafkaCarrier) Get(k string) string        { return c[k] }
func (c KafkaCarrier) Set(k, v string)            { c[k] = v }
func (c KafkaCarrier) Keys() (keys []string)      { for k := range c { keys = append(keys, k) }; return }
func injectKafka(ctx context.Context, h KafkaCarrier) { otel.GetTextMapPropagator().Inject(ctx, h) }
func extractKafka(ctx context.Context, h KafkaCarrier) context.Context {
	return otel.GetTextMapPropagator().Extract(ctx, h)
}
func extractKafka(ctx context.Context, h KafkaCarrier) context.Context {
	return otel.GetTextMapPropagator().Extract(ctx, h)
}
```

---

## Production-шаблоны: `Makefile` и `docker-compose.yml`

### Стандартизированный `Makefile` проекта
```makefile
MAIN_PATH := ./cmd/api
BINARY    := ./bin/service
DSN       := postgres://app:secret@localhost:5432/billing?sslmode=disable

.PHONY: lint test build migrate-up migrate-down

lint:
	golangci-lint run ./...

test:
	go test -v -race -cover ./...

build:
	CGO_ENABLED=0 go build -trimpath -ldflags="-w -s" -o (BINARY) (MAIN_PATH)

migrate-up:
	migrate -path ./migrations -database "\$(DSN)" up

migrate-down:
	migrate -path ./migrations -database "\$(DSN)" down 1
```

### Локальный `docker-compose.yml` с healthcheck и автоматическими миграциями
```yaml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: billing
    ports:
      - "5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d billing"]
      interval: 5s
      timeout: 3s
      retries: 5

  migrate:
    image: migrate/migrate:v4.18.1
    volumes:
      - ./migrations:/migrations:ro
    depends_on:
      postgres:
        condition: service_healthy
    command: ["-path=/migrations", "-database=postgres://app:secret@postgres:5432/billing?sslmode=disable", "up"]
```
