---
title: "Composition (Struct Embedding), Receivers, Interfaces, and typed nil"
description: "Go replaces class inheritance with struct embedding and implicit interfaces (Duck Typing), requiring careful handling of method sets and the typed nil interface trap."
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Composition (Struct Embedding), Receivers, Interfaces, and `typed nil`

Go has no classes, inheritance (`extends`), or `implements` keyword. Instead of class hierarchies, Go relies on **struct composition** and **implicit interfaces (Duck Typing)** to build loosely coupled microservices.

---

## Struct Embedding, Promotion, and Shadowing

Instead of inheriting from a base class (`BaseModel`), Go embeds one struct anonymously inside another (without a field name):

```go
package main

import (
	"fmt"
	"time"
)

type AuditMeta struct {
	ID        int64
	CreatedAt time.Time
}

func (a AuditMeta) FormatCreated() string {
	return a.CreatedAt.Format(time.RFC3339)
}

type Order struct {
	AuditMeta        // Anonymous Struct Embedding
	ID        string // Shadowing: overrides AuditMeta.ID at the outer level
	Total     int64
}

func main() {
	o := Order{
		AuditMeta: AuditMeta{ID: 1001, CreatedAt: time.Now().UTC()},
		ID:        "ord_99a8b",
		Total:     15000,
	}

	// 1. Promotion: AuditMeta fields and methods are promoted directly onto Order
	fmt.Println(o.FormatCreated())

	// 2. Shadowing: o.ID resolves to the outer field Order.ID ("ord_99a8b")
	fmt.Println("Order ID:", o.ID)

	// 3. The shadowed inner field remains accessible via its embedded type name
	fmt.Println("DB Row ID:", o.AuditMeta.ID)
}
```

* **Key Difference from PHP Inheritance:** When invoking `o.FormatCreated()`, the receiver remains `AuditMeta`, not `Order`—Go has no virtual dispatch or `parent::` / `$this` polymorphism via embedding.

---

## Value Receivers vs Pointer Receivers and Method Sets

| Dimension | Value Receiver `func (u User) Name()` | Pointer Receiver `func (u *User) SetName()` |
| :--- | :--- | :--- |
| **Argument Passed** | Copy of the entire `User` struct (typically on the stack). | 8-byte pointer to the original struct. |
| **State Mutation** | Impossible (mutates only the local copy). | Mutates fields on the original struct. |
| **Method Set (Interface Satisfaction)** | Satisfies an interface **for both value `User` and pointer `*User`**. | Satisfies an interface **ONLY for pointer `*User`**. |

* **Consistency Rule:** If even a single method on a struct requires a Pointer Receiver (`*T`), declare **all** methods on that struct with Pointer Receivers. Otherwise, passing a value `T` as an interface fails at compile time with `T does not implement Interface (method X has pointer receiver)`.

---

## Implicit Interfaces (Duck Typing) and Go Idioms

* **Go Proverb:** *"Accept interfaces, return structs."*
* **Define Interfaces on the Consumer Side, Not the Provider Side:**
  * In PHP, the repository package defines `interface UserRepositoryInterface`.
  * In Go, `OrderService` defines a minimal 1–2 method interface (`type UserProvider interface { GetByID(ctx context.Context, id int64) (User, error) }`), and any struct (a production PostgreSQL repository or a test stub) satisfies it automatically without importing the service package.

---

## Interface Internals (`iface` / `eface`) and the `typed nil` Trap

Under the hood, an interface variable in Go is a **two-word (16-byte) struct**:
1. `tab` / `_type`: pointer to concrete dynamic type metadata and method dispatch table.
2. `data`: pointer to the underlying value in memory.

**An interface equals `nil` ONLY when BOTH pointers (`type` and `data`) are `nil`.**

### Classic Interview Bug (`typed nil != nil`)

```go
package main

import "fmt"

type CustomError struct {
	Code int
}

func (e *CustomError) Error() string {
	return fmt.Sprintf("error code: %d", e.Code)
}

// BUG: returns concrete pointer *CustomError instead of the error interface
func validate(ok bool) *CustomError {
	if !ok {
		return &CustomError{Code: 400}
	}
	return nil // Returns a typed nil: (*CustomError)(nil)
}

func run() error {
	var err error = validate(true) // Inside err: type = *CustomError, data = nil!
	return err
}

func main() {
	err := run()
	// Trap: err != nil evaluates to TRUE because the dynamic type inside the interface is non-nil!
	if err != nil {
		fmt.Println("Caught non-nil error:", err) // Executes!
	}
}
```

* **Fix:** Functions returning errors must always declare `(..., error)` in their signature and return an explicit untyped `return nil` when no error occurs.
