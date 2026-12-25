---
title: "Error Architecture (errors.Is/As), DB Error Mapping, and REST Validation"
description: "Go treats errors as explicit return values rather than exceptions, enabling clean error wrapping (%w), database driver isolation, and reflection-free REST validation."
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Error Architecture (`errors.Is`/`As`), DB Error Mapping, and REST Validation

Go has no exceptions (`try/catch`). Errors are ordinary values implementing the built-in `type error interface { Error() string }` interface, making every failure path explicit in the function signature.

---

## Three Tiers of Error Handling in Go

### 1. Sentinel Errors (Constant Error Values)
Used when callers only need to check for a specific condition without structured metadata:
```go
package domain

import "errors"

var (
	ErrNotFound      = errors.New("resource not found")
	ErrAlreadyExists = errors.New("resource already exists")
	ErrInsufficient    = errors.New("insufficient funds")
)
```

### 2. Custom Error Structs (Structured Error Context)
Used when error handlers need structured fields (field name, validation map, upstream HTTP status):
```go
type ValidationError struct {
	Fields map[string]string
}

func (e *ValidationError) Error() string {
	return "validation failed"
}
```

### 3. Error Wrapping (`%w`) and Chain Inspection (`errors.Is`, `errors.As`, `errors.Join`)
* Wrap errors as they bubble up layers using `fmt.Errorf("create order for user %d: %w", userID, err)`—this adds call-path context while preserving the original error in the chain.
* **Never compare errors with `err == domain.ErrNotFound` or `strings.Contains(err.Error(), ...)`!** Use the standard `errors` package functions:
  * `errors.Is(err, domain.ErrNotFound)` — traverses the `Unwrap()` chain and checks equality against a sentinel error.
  * `errors.As(err, &valErr)` — searches the chain for a specific error type (`*ValidationError`) and extracts it into a typed variable.
  * `errors.Join(err1, err2)` (Go 1.20+) — combines multiple independent errors (e.g., transaction rollback plus resource close failures) into a single chain compatible with both `Is` and `As`.

---

## Database Driver Isolation: Mapping PostgreSQL / MySQL Errors to Domain Errors

HTTP handlers and domain services must not depend on `pgx` or `go-sql-driver/mysql`. The repository intercepts driver-specific error codes and translates them into domain sentinel errors:

```go no-verify
package postgres

import (
	"context"
	"errors"
	"fmt"

	"billing-service/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type UserRepository struct {
	pool *pgxpool.Pool
}

func (r *UserRepository) Create(ctx context.Context, email string) error {
	_, err := r.pool.Exec(ctx, "INSERT INTO users (email) VALUES ($1)", email)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" { // PostgreSQL unique_violation
			return fmt.Errorf("insert user %s: %w", email, domain.ErrAlreadyExists)
		}
		return fmt.Errorf("insert user: %w", err)
	}
	return nil
}

func (r *UserRepository) FindEmailByID(ctx context.Context, id int64) (string, error) {
	var email string
	err := r.pool.QueryRow(ctx, "SELECT email FROM users WHERE id = $1", id).Scan(&email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", fmt.Errorf("find user %d: %w", id, domain.ErrNotFound)
		}
		return "", fmt.Errorf("find user %d: %w", id, err)
	}
	return email, nil
}
```

---

## Fast REST API Validation Without Heavy Reflection

Highload Go microservices often avoid reflection-heavy struct-tag validators in favor of an explicit, type-safe error accumulator:

```go
package validator

type Validator struct {
	Errors map[string]string
}

func New() *Validator {
	return &Validator{Errors: make(map[string]string)}
}

func (v *Validator) Valid() bool {
	return len(v.Errors) == 0
}

func (v *Validator) AddError(field, message string) {
	if _, exists := v.Errors[field]; !exists {
		v.Errors[field] = message
	}
}

func (v *Validator) Check(ok bool, field, message string) {
	if !ok {
		v.AddError(field, message)
	}
}
```

* **Usage in Request DTOs:** Attach a `Validate(v *validator.Validator)` method to `CreateOrderRequest` that checks fields (`v.Check(r.Amount > 0, "amount", "must be positive")`) in nanoseconds with zero reflection, returning `HTTP 422 Unprocessable Entity` when `!v.Valid()`.
