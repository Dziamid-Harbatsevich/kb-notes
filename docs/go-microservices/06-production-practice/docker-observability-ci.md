---
title: "Docker (scratch), Graceful Shutdown, log/slog, OTel, and Makefile Blueprints"
description: "Compiling Go services into static 10–25 MB binaries for distroless/scratch, graceful shutdown with signal.NotifyContext, structured log/slog, and OpenTelemetry."
tags: ["go", "microservices", "production-practice"]
tracked_components: ["docker-engine", "go"]
verifiedVersion: "1.26"
status: "verified"
lastUpdated: "2026-12-23"
---

# Docker (`scratch`), Graceful Shutdown, `log/slog`, OTel, and Makefile Blueprints

One of Go's biggest production advantages is compiling an entire application and its dependencies into a single static machine binary (**10–25 MB**) requiring no runtime interpreter, virtual machine, or heavy base OS image.

---

## Multi-Stage Dockerfile (`CGO_ENABLED=0` -> `scratch` / `distroless`)

```dockerfile
# ==========================================
# STAGE 1: Build static binary
# ==========================================
FROM golang:1.26-alpine AS builder

WORKDIR /app

# Copy go.mod and go.sum first to cache the dependency layer in Docker
COPY go.mod go.sum ./
RUN go mod download

COPY . .

# CGO_ENABLED=0 disables linking against system C libraries (glibc/musl)
# -ldflags="-w -s" strips DWARF debug info and symbol tables (~30% smaller binary)
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
    go build -trimpath -ldflags="-w -s" -o /bin/service ./cmd/api

# ==========================================
# STAGE 2: Minimal production image (< 20 MB)
# ==========================================
FROM gcr.io/distroless/static-debian12:nonroot
# Or FROM scratch (if copying /etc/ssl/certs/ca-certificates.crt and tzdata)

COPY --from=builder /bin/service /service

USER nonroot:nonroot
EXPOSE 8080

ENTRYPOINT ["/service"]
```

* **Why Choose `distroless/static` Over Empty `scratch`?**
  * `distroless/static` ships with root CA certificates (`ca-certificates`—without them, every outbound HTTPS call fails TLS verification), `tzdata` timezone definitions, and an unprivileged `nonroot` user at ~2 MB total size while omitting any shell (`sh`/`bash`), minimizing attack surface.

---

## Graceful Shutdown in a Go Microservice (`signal.NotifyContext`)

In modern Go (1.16+), intercepting Kubernetes `SIGINT` / `SIGTERM` termination signals is cleanly handled via `signal.NotifyContext`:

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
	// Context cancels automatically on SIGINT or SIGTERM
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

	// Allow in-flight HTTP requests 10s to drain (< K8s terminationGracePeriodSeconds)
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}

	// After HTTP server stops, close DB pools, Redis clients, and Kafka producers
	logger.Info("server stopped gracefully")
	return nil
}
```

---

## Structured Logging (`log/slog`) and OpenTelemetry

* **Standard `log/slog` Package (Go 1.21+):**
  * Emits structured JSON logs with zero third-party dependencies (`slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})`).
  * `context.Context` integration: wrap `slog.Handler` to extract `trace_id` / `request_id` automatically on every `logger.InfoContext(ctx, "order created", slog.Int64("order_id", id))` call.
* **Metrics & Distributed Tracing:**
  * **Prometheus (`prometheus/client_golang`):** Expose `/metrics` exporting standard Go runtime collectors (`go_goroutines`, `go_memstats_heap_alloc_bytes`, `go_gc_duration_seconds`) alongside HTTP/gRPC RED metrics.
  * **OpenTelemetry (`go.opentelemetry.io/otel`):** Instrument `otelhttp`, `otelgrpc`, and `otelpgx`, propagating W3C `traceparent` across HTTP headers and Kafka headers.

### RED Metrics, OpenTelemetry Over Kafka, and Continuous Profiling
* **Prometheus Metrics (`prometheus/client_golang`):** Register `HistogramVec` collectors for HTTP/gRPC endpoints (with latency buckets tuned to your SLOs: `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1]`) and guard **label cardinality**—never attach `user_id`, `uuid`, or raw parameterized URLs (`/users/123` instead of route template `/users/{id}`) as metric labels.
* **End-to-End Tracing Across Kafka:** Inject W3C `traceparent` into Kafka record headers via `otel.GetTextMapPropagator().Inject(ctx, carrier)` when publishing, and extract it in the Go consumer via `Extract()` so Jaeger/Tempo renders a single unified trace spanning PHP HTTP ingress to Go background workers.
* **Continuous Profiling (Grafana Pyroscope / Parca):** Run continuous background CPU and Heap profiling in production (< 1–2% CPU overhead) to diff profiles *before* and *after* releases and pinpoint allocation or goroutine regressions immediately.


- **Logger Trade-offs (`log/slog` vs. `zap` / `zerolog`):** Use stdlib `log/slog` + custom `slog.Handler` for 95% of services; pick `uber-go/zap` or `rs/zerolog` only for zero-allocation hot paths (> 100k logs/sec).
- **Error Tracking (`getsentry/sentry-go`):** Capture panics (`sentry.Recover()`), bind OTel `trace_id` tags, scrub headers in `BeforeSend`, and call `sentry.Flush(2 * time.Second)` during shutdown.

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

## Production Blueprints: `Makefile` and `docker-compose.yml`

### Standardized Project `Makefile`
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
	CGO_ENABLED=0 go build -trimpath -ldflags="-w -s" -o $(BINARY) $(MAIN_PATH)

migrate-up:
	migrate -path ./migrations -database "$(DSN)" up

migrate-down:
	migrate -path ./migrations -database "$(DSN)" down 1
```

### Local `docker-compose.yml` with Healthchecks and Automatic Migrations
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
