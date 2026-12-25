---
title: "Итераторы (iter.Seq), стандартная библиотека и безопасный I/O (os.Root)"
description: "Начиная с Go 1.23–1.24, в язык добавлена нативная поддержка пользовательских итераторов в цикле for ... range, обновлённая стандартная библиотека для работы с к"
tags: ["go", "microservices", "go-internals"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Итераторы (`iter.Seq`), стандартная библиотека и безопасный I/O (`os.Root`)

Начиная с **Go 1.23–1.24**, в язык добавлена нативная поддержка пользовательских итераторов в цикле `for ... range`, обновлённая стандартная библиотека для работы с коллекциями (`slices`, `maps`, `cmp`) и безопасный API для работы с файловой системой `os.Root`.

---

## Итераторы в Go (`iter.Seq` и `iter.Seq2`) — аналог генераторов PHP

Если в PHP для потоковой отдачи элементов без загрузки всей коллекции в память используют генераторы (`yield`), то в Go для этого используется стандартный пакет **`iter`** и механизм **Range-over-Func**:

* `iter.Seq[V]` — функция вида `func(yield func(V) bool)` (итератор одного значения).
* `iter.Seq2[K, V]` — функция вида `func(yield func(K, V) bool)` (итератор пары ключ-значение или `(item, error)`).
* **Как работает прерывание (`break`):** Если внутри цикла `for v := range mySeq` срабатывает `break` или `return`, функция `yield` возвращает `false`, сигнализируя итератору, что нужно немедленно остановить генерацию и освободить ресурсы (`defer`).

```go
package stream

import "iter"

// Filter лениво фильтрует поток элементов без выделения промежуточного слайса в памяти
func Filter[T any](seq iter.Seq[T], predicate func(T) bool) iter.Seq[T] {
	return func(yield func(T) bool) {
		for item := range seq {
			if predicate(item) {
				// Если вызывающий код сделал break, yield вернёт false — выходим!
				if !yield(item) {
					return
				}
			}
		}
	}
}
```

### Практический пример: потоковое чтение строк из БД через `iter.Seq2`

```go no-verify
func (r *UserRepo) StreamActiveUsers(ctx context.Context) iter.Seq2[User, error] {
	return func(yield func(User, error) bool) {
		rows, err := r.db.QueryContext(ctx, "SELECT id, email FROM users WHERE is_active = true")
		if err != nil {
			yield(User{}, err)
			return
		}
		defer rows.Close()

		for rows.Next() {
			var u User
			if err := rows.Scan(&u.ID, &u.Email); err != nil {
				yield(User{}, err)
				return
			}
			if !yield(u, nil) {
				return // Клиент прервал цикл — defer rows.Close() закроет курсор БД!
			}
		}
		if err := rows.Err(); err != nil {
			yield(User{}, err)
		}
	}
}
```

---

## Современные пакеты стандартной библиотеки (`slices`, `maps`, `cmp`)

В современном Go не нужно писать ручные циклы для базовых операций над коллекциями:

* **Пакет `slices`:**
  * `slices.Contains(s, val)`, `slices.Index(s, val)`, `slices.BinarySearch(s, val)`.
  * `slices.SortFunc(users, func(a, b User) int { return cmp.Compare(a.Age, b.Age) })` (использует быстрый `pdqsort` без аллокаций, в отличие от старого `sort.Slice`).
  * `slices.Compact(s)` — удаляет соседние дубликаты (после сортировки заменяет `array_unique`).
  * `slices.Clip(s)` — обрезает лишнюю `capacity` до `len(s)` (помогает избежать утечки памяти).
  * `slices.Values(s)` / `slices.All(s)` / `slices.Collect(seq)` — мосты между слайсами и итераторами `iter.Seq`.
* **Пакет `maps`:**
  * `maps.Clone(m)`, `maps.Copy(dst, src)`, `maps.Equal(m1, m2)`.
  * `maps.Keys(m)` и `maps.Values(m)` — возвращают итераторы `iter.Seq` (сбор в слайс через `slices.Collect(maps.Keys(m))`).
* **Пакет `cmp`:**
  * `cmp.Or(envPort, configPort, "8080")` — возвращает первое ненулевое (non-zero) значение из списка аргументов (идеально для дефолтных настроек конфигурации).

---

## Безопасная работа с файлами: защита от Path Traversal через `os.Root` (Go 1.24+)

Классическая уязвимость микросервисов при работе с загружаемыми файлами или распаковке архивов (*Zip Slip / Directory Traversal*) — передача путей вида `../../etc/passwd` или символических ссылок, выводящих за пределы рабочей директории.

* Простая проверка через `filepath.Clean` и `strings.HasPrefix` не спасает от атак через **симлинки (Symlink attacks)** и гонок (TOCTOU).
* **Решение в Go 1.24+ — тип `os.Root`:** Открывает директорию на уровне системных вызовов ядра ОС (`openat` с флагами `O_NOFOLLOW` / `RESOLVE_BENEATH`) и **гарантирует на уровне ядра**, что ни одна операция (`Open`, `Create`, `Mkdir`, `Remove`) не выйдет за пределы корневой папки даже по симлинкам:

```go
package storage

import (
	"fmt"
	"io"
	"os"
)

func ReadTenantFile(baseDir string, relativePath string) ([]byte, error) {
	// Создаём изолированную песочницу директории
	root, err := os.OpenRoot(baseDir)
	if err != nil {
		return nil, fmt.Errorf("open root dir: %w", err)
	}
	defer root.Close()

	// Попытка передать "../secret.key" или симлинк наружу вернёт ошибку os.ErrInvalid / path escapes from parent
	f, err := root.Open(relativePath)
	if err != nil {
		return nil, fmt.Errorf("open file in root: %w", err)
	}
	defer f.Close()

	return io.ReadAll(f)
}
```
