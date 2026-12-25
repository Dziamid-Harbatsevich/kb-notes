---
title: "Тестирование, testing/synctest, Race Detector, pprof и Code Review"
description: "В Go инструменты тестирования, детектор гонок данных и профилировщик встроены прямо в стандартный тулчейн (go test, go tool pprof), что делает проверку производ"
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Тестирование, `testing/synctest`, Race Detector, `pprof` и Code Review

В Go инструменты тестирования, детектор гонок данных и профилировщик встроены прямо в стандартный тулчейн (`go test`, `go tool pprof`), что делает проверку производительности и многопоточности частью ежедневной разработки.

---

## Table-Driven Tests и Мокирование в Go

Стандарт идиоматичного тестирования в Go — **табличные тесты (Table-Driven Tests)** с запуском подтестов через `t.Run()` и параллельным выполнением `t.Parallel()`:

```go no-verify
package pricing

import (
	"testing"
	"github.com/stretchr/testify/require"
)

func TestCalculateDiscount(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		amount   int64
		isVIP    bool
		expected int64
	}{
		{name: "regular small order", amount: 1000, isVIP: false, expected: 0},
		{name: "vip discount 10%", amount: 1000, isVIP: true, expected: 100},
		{name: "zero amount", amount: 0, isVIP: true, expected: 0},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			actual := CalculateDiscount(tc.amount, tc.isVIP)
			require.Equal(t, tc.expected, actual)
		})
	}
}
```

* **Генерация моков:** Используйте **`vektra/mockery`** (генерирует типобезопасные моки для ваших интерфейсов потребителя), а для интеграционных тестов репозиториев — **`testcontainers-go`**, поднимающий реальный PostgreSQL / Redis / Kafka в Docker прямо из Go-теста.

---

## Детерминированное тестирование Concurrency: `testing/synctest` (Go 1.24+)

Раньше тестирование горутин с таймаутами и тикерами (`time.After`, `time.Ticker`) требовало реальных пауз `time.Sleep(100 * time.Millisecond)`, из-за чего тесты шли медленно и периодически «моргали» (flaky tests) под нагрузкой в CI.

* **Решение в Go 1.24+ — пакет `testing/synctest`:**
  * Запускает группу горутин в изолированном пузыре (`synctest.Run`) с **виртуальными часами (Fake Clock)**.
  * Функция `synctest.Wait()` блокируется до тех пор, пока все горутины в пузыре не перейдут в состояние ожидания (на канале, мьютексе или `time.Sleep`), после чего виртуальное время мгновенно перематывается вперёд без реального ожидания CPU!

---

## Race Detector (`-race`) и Профилирование (`pprof`)

### 1. Детектор гонок данных (`go test -race`)
* Компилятор инструментирует каждое обращение к памяти и отслеживает одновременный доступ из разных горутин без синхронизации.
* **Обязательное правило CI:** Всегда запускайте юнит- и интеграционные тесты с флагом **`go test -race ./...`** (учитывайте, что `-race` увеличивает потребление RAM в 5–10 раз, поэтому в продакшн-бинарник его не включают).

### 2. Профилирование CPU, Памяти и Горутин (`net/http/pprof`)
Подключение `_ "net/http/pprof"` на внутреннем административном порту (не доступном из публичного интернета!) позволяет снимать профили с живого пода в Kubernetes:

```bash
# 1. Снять 30-секундный профиль CPU и открыть интерактивный граф в браузере
go tool pprof -http=:8081 http://localhost:6060/debug/pprof/profile?seconds=30

# 2. Найти функции, делающие больше всего аллокаций в куче (inuse_space / alloc_objects)
go tool pprof -http=:8081 http://localhost:6060/debug/pprof/heap

# 3. Проверить утечку горутин (посмотреть стектрейсы всех зависших горутин)
curl http://localhost:6060/debug/pprof/goroutine?debug=2
```

---

## Чек-лист Code Review в Go-микросервисах (для Senior / Tech Lead)

1. **Утечки горутин:** У каждой запущенной `go func()` есть понятный механизм завершения через `ctx.Done()` или закрытие канала?
2. **Утечки ресурсов:** Везде ли после `db.QueryContext` / `http.Client.Do` стоит `defer rows.Close()` / `defer resp.Body.Close()` строго *после* проверки `if err != nil`?
3. **Защита от паник:** Есть ли `recover()` в фоновых воркерах и HTTP/gRPC middleware?
4. **Контекст и таймауты:** Пробрасывается ли `ctx` во все внешние вызовы, и заданы ли таймауты у `http.Server` и `http.Client`?
5. **Гонки и копирование:** Не передаются ли структуры с `sync.Mutex` / `sync.WaitGroup` по значению, и не происходит ли запись в `map` без блокировки?
6. **Ошибки:** Оборачиваются ли ошибки через `%w` с контекстом, и не утекают ли внутренние ошибки SQL в JSON-ответ клиенту?
