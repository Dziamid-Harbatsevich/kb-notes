---
title: "Архитектура ошибок (errors.Is/As), маппинг БД и Валидация REST"
description: "В Go отсутствуют исключения (try/catch). Ошибки являются обычными значениями, реализующими встроенный интерфейс type error interface { Error() string }. Такой п"
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Архитектура ошибок (`errors.Is`/`As`), маппинг БД и Валидация REST

В Go отсутствуют исключения (`try/catch`). Ошибки являются обычными значениями, реализующими встроенный интерфейс `type error interface { Error() string }`. Такой подход делает все пути сбоя явными прямо в сигнатуре функции.

---

## Три уровня работы с ошибками в Go

### 1. Sentinel Errors (Сигнальные ошибки-константы)
Используются, когда вызывающему коду достаточно проверить сам факт конкретного состояния без дополнительных полей:
```go
package domain

import "errors"

var (
	ErrNotFound      = errors.New("resource not found")
	ErrAlreadyExists = errors.New("resource already exists")
	ErrInsufficient    = errors.New("insufficient funds")
)
```

### 2. Custom Error Structs (Структуры ошибок с контекстом)
Используются, когда при обработке ошибки нужно извлечь структурированные метаданные (код поля, список ошибок валидации, HTTP-статус внешнего API):
```go
type ValidationError struct {
	Fields map[string]string
}

func (e *ValidationError) Error() string {
	return "validation failed"
}
```

### 3. Оборачивание (`%w`) и проверка цепочки (`errors.Is`, `errors.As`, `errors.Join`)
* Оборачивайте ошибки при подъёме по слоям через `fmt.Errorf("create order for user %d: %w", userID, err)` — это добавляет контекст стека вызовов, сохраняя исходную ошибку внутри цепочки.
* **Никогда не сравнивайте ошибки через `err == domain.ErrNotFound` или `strings.Contains(err.Error(), ...)`!** Используйте функции стандартного пакета `errors`:
  * `errors.Is(err, domain.ErrNotFound)` — проходит по всей цепочке обёрток (`Unwrap()`) и проверяет совпадение со значением Sentinel Error.
  * `errors.As(err, &valErr)` — ищет в цепочке ошибку конкретного типа (`*ValidationError`) и извлекает её в переменную.
  * `errors.Join(err1, err2)` (Go 1.20+) — объединяет несколько независимых ошибок (например, при откате транзакции или закрытии нескольких ресурсов) в одну цепочку, по которой работают и `Is`, и `As`.

---

## Изоляция драйвера БД: маппинг ошибок PostgreSQL / MySQL в доменные ошибки

HTTP-хендлеры и бизнес-сервисы не должны зависеть от драйверов `pgx` или `go-sql-driver/mysql`. Репозиторий перехватывает коды ошибок СУБД и переводит их в доменные Sentinel Errors:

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
		if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation в PostgreSQL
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

## Быстрая валидация REST API без тяжёлой рефлексии

В высоконагруженных микросервисах на Go часто отказываются от тяжёлых тег-валидаторов на основе `reflect` в пользу явного типобезопасного аккумулятора ошибок (как в вашем Мастер-классе):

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

* **Применение в DTO запроса:** У входящей структуры `CreateOrderRequest` объявляется метод `Validate(v *validator.Validator)`, который проверяет поля (`v.Check(r.Amount > 0, "amount", "must be positive")`) за наносекунды без единой операции `reflect` и при `!v.Valid()` возвращает клиенту `HTTP 422 Unprocessable Entity`.
