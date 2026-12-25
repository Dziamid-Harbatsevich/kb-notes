---
title: "Композиция (Struct Embedding), Receivers, Интерфейсы и typed nil"
description: "В Go отсутствуют классы, наследование (extends) и ключевое слово implements. Вместо иерархий классов Go использует композицию структур и неявные интерфейсы (Duc"
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go", "postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Композиция (Struct Embedding), Receivers, Интерфейсы и `typed nil`

В Go отсутствуют классы, наследование (`extends`) и ключевое слово `implements`. Вместо иерархий классов Go использует **композицию структур** и **неявные интерфейсы (Duck Typing)**, позволяющие проектировать слабосвязанные микросервисы.

---

## Композиция структур (Struct Embedding), Promotion и Shadowing

Вместо наследования от базового класса (`BaseModel`) в Go одну структуру встраивают внутрь другой анонимно (без указания имени поля):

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
	AuditMeta        // Анонимное встраивание (Struct Embedding)
	ID        string // Shadowing (затенение): перекрывает AuditMeta.ID на верхнем уровне
	Total     int64
}

func main() {
	o := Order{
		AuditMeta: AuditMeta{ID: 1001, CreatedAt: time.Now().UTC()},
		ID:        "ord_99a8b",
		Total:     15000,
	}

	// 1. Promotion (продвижение): поля и методы AuditMeta доступны напрямую у Order
	fmt.Println(o.FormatCreated())

	// 2. Shadowing: o.ID обращается к внешнему полю Order.ID ("ord_99a8b")
	fmt.Println("Order ID:", o.ID)

	// 3. Доступ к перекрытому полю вложенной структуры сохраняется через имя типа
	fmt.Println("DB Row ID:", o.AuditMeta.ID)
}
```

* **Важное отличие от наследования в PHP:** При вызове `o.FormatCreated()` получателем (receiver) метода остаётся именно `AuditMeta`, а не `Order` — в Go нет виртуальных методов и `parent::` / `$this` полиморфизма через встраивание.

---

## Value Receivers vs Pointer Receivers и наборы методов (Method Sets)

| Критерий | Value Receiver `func (u User) Name()` | Pointer Receiver `func (u *User) SetName()` |
| :--- | :--- | :--- |
| **Что передаётся в метод** | Копия всей структуры `User` (обычно на стеке). | 8-байтный указатель на оригинальную структуру. |
| **Мутация состояния** | Невозможна (меняется только локальная копия). | Изменяет поля оригинальной структуры. |
| **Method Set (удовлетворение интерфейсу)** | Реализует интерфейс **и для значения `User`, и для указателя `*User`**. | Реализует интерфейс **ТОЛЬКО для указателя `*User`**! |

* **Правило консистентности (Consistency Rule):** Если хотя бы один метод структуры требует Pointer Receiver (`*T`), объявляйте **все** методы этой структуры с Pointer Receiver. Иначе при попытке передать значение `T` в интерфейс вы получите ошибку компиляции `T does not implement Interface (method X has pointer receiver)`.

---

## Неявные интерфейсы (Duck Typing) и принцип Go

* **Правило Go:** *«Accept interfaces, return structs»* («Принимай интерфейсы, возвращай конкретные структуры»).
* **Интерфейсы объявляются на стороне ПОТРЕБИТЕЛЯ, а не провайдера:**
  * В PHP пакет репозитория сам тащит `interface UserRepositoryInterface`.
  * В Go ваш `OrderService` сам объявляет маленький интерфейс из 1–2 методов (`type UserProvider interface { GetByID(ctx context.Context, id int64) (User, error) }`), и любая структура (реальный PostgreSQL-репозиторий или мок в тестах) автоматически ему удовлетворяет без импорта пакета сервиса.

---

## Внутреннее устройство интерфейса (`iface` / `eface`) и ловушка `typed nil`

Под капотом переменная интерфейсного типа в Go — это структура из **двух машинных слов (16 байт)**:
1. `tab` / `_type`: указатель на метаданные конкретного динамического типа и таблицу методов.
2. `data`: указатель на само значение в памяти.

**Интерфейс равен `nil` ТОЛЬКО тогда, когда ОБА указателя (`type` и `data`) равны `nil`!**

### Классическая ошибка собеседований (`typed nil != nil`)

```go
package main

import "fmt"

type CustomError struct {
	Code int
}

func (e *CustomError) Error() string {
	return fmt.Sprintf("error code: %d", e.Code)
}

// ОШИБКА: функция возвращает конкретный указатель *CustomError вместо интерфейса error
func validate(ok bool) *CustomError {
	if !ok {
		return &CustomError{Code: 400}
	}
	return nil // Возвращается типизированный nil (*CustomError)(nil)
}

func run() error {
	var err error = validate(true) // В интерфейсе err теперь: type = *CustomError, data = nil!
	return err
}

func main() {
	err := run()
	// Ловушка: err != nil вернёт TRUE, потому что type внутри интерфейса не nil!
	if err != nil {
		fmt.Println("Поймали не-nil ошибку:", err) // Сработает!
	}
}
```

* **Решение:** Функции, возвращающие ошибки, всегда должны иметь сигнатуру `(..., error)` и при отсутствии ошибки возвращать явный нетипизированный `return nil`.
