---
title: "Standard Project Layout (/internal), Clean Architecture, and DI"
description: "Go enforces package encapsulation at the compiler level via the /internal directory and favors explicit manual dependency injection or compile-time code generation (Wire)."
tags: ["go", "microservices", "architecture-modules"]
tracked_components: ["go", "postgres", "redis", "docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Standard Project Layout (`/internal`), Clean Architecture, and DI

Unlike Laravel or Symfony, Go does not impose a rigid framework folder skeleton. However, the ecosystem has converged on a clean microservice layout anchored by compiler-enforced encapsulation.

---

## Standard Microservice Layout (`Standard Go Project Layout`)

```text
billing-service/
├── cmd/                          # Binary entry points (main.go)
│   ├── api/
│   │   └── main.go               # HTTP / gRPC server
│   └── worker/
│       └── main.go               # Background queue worker (Kafka consumer)
├── internal/                     # PRIVATE service code (enforced by the Go compiler!)
│   ├── config/                   # Environment config parsing and validation
│   ├── domain/                   # Entities, Value Objects, domain errors, and contracts
│   ├── usecase/                  # Business use cases (Application Layer)
│   ├── repository/               # Storage implementations (PostgreSQL / pgx, Redis)
│   └── transport/                # Inbound adapters (HTTP handlers, gRPC servers, middleware)
├── pkg/                          # Publicly shareable libraries (optional)
├── migrations/                   # SQL migrations (golang-migrate / goose)
├── api/                          # API contracts: OpenAPI (Swagger) and .proto definitions
├── Dockerfile                    # Multi-stage build (scratch / distroless)
├── Makefile                      # Standardized commands: test, lint, migrate, build
├── go.mod
└── go.sum
```

### Go's Primary Architectural Boundary: The `/internal` Directory
* The **`internal/`** directory is not merely a naming convention—it is **enforced by the Go compiler**.
* Packages under `.../a/b/internal/...` can **only** be imported by code rooted inside the parent tree `.../a/b/`.
* If another microservice or external module attempts to import `billing-service/internal/...`, compilation fails immediately (`use of internal package not allowed`), replacing external architectural linters like Deptrac in PHP.

---

## Layered Architecture (Clean / Hexagonal) in Idiomatic Go

1. **Dependency Flow (Dependency Rule):** `Transport (HTTP/gRPC)` -> `UseCase (Service)` -> `Domain` <- `Repository (PostgreSQL/Redis)`.
2. **Where to Define Interfaces:**
   * Rather than declaring a bloated `RepositoryInterface` inside `domain`, each `UseCase` defines a minimal consumer interface containing only the methods it actually calls:
     ```go
     package usecase

     import (
         "context"
         "billing-service/internal/domain"
     )

     // Interface declared on the consumer side (UseCase)
     type AccountGetter interface {
         GetByID(ctx context.Context, id string) (domain.Account, error)
     }

     type BalanceUseCase struct {
         accounts AccountGetter
     }
     ```
   * A concrete `*postgres.AccountRepo` automatically satisfies `AccountGetter` via implicit interface satisfaction.

---

## Dependency Injection (DI): Manual vs Wire vs Fx

Go avoids runtime reflection-based DI containers because they defer wiring errors to startup and add boot overhead. Teams rely on three approaches:

| Approach | How It Works | When to Choose |
| :--- | :--- | :--- |
| **1. Explicit Wiring in `cmd/api/main.go`** *(Composition Root)* | Constructors `NewRepo(db)` -> `NewUseCase(repo)` -> `NewHandler(uc)` are invoked manually in sequence inside `main()`. | **Default choice for 90% of microservices** (up to ~30–50 dependencies). Completely transparent, zero magic. |
| **2. Compile-Time Codegen (`Google Wire`)** | You write provider functions and the `wire` CLI generates a standard type-safe `wire_gen.go` file with constructor calls. | Large services (100+ dependencies) where manual `main.go` wiring gets verbose, while preserving compile-time graph checks. |
| **3. Modular Lifecycle DI (`Uber Fx`)** | Declarative module registration (`fx.Provide(...)`) with `fx.Lifecycle` hooks (`OnStart` / `OnStop`). | Large platforms sharing an internal chassis with complex worker startup/shutdown orchestration. |

### Idiomatic Composition Root Example (`cmd/api/main.go`)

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

	// Explicit bottom-up dependency graph wiring (Composition Root)
	accountRepo := postgres.NewAccountRepository(pool)
	transferUC := usecase.NewTransferUseCase(accountRepo, logger)
	httpHandler := httpapi.NewHandler(transferUC, logger)

	if err := httpapi.RunServer(cfg.HTTPAddr, httpHandler, logger); err != nil {
		logger.Error("server stopped with error", slog.Any("error", err))
		os.Exit(1)
	}
}
```
