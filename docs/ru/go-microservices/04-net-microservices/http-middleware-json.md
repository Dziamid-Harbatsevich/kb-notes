---
title: "net/http, цепочка Middleware и потоковый JSON (json.NewDecoder / json/v2)"
description: "В отличие от PHP, где для маршрутизации и обработки HTTP-запросов необходим Nginx + PHP-FPM + фреймворк, стандартная библиотека Go (net/http) включает полноценн"
tags: ["go", "microservices", "net-microservices"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# `net/http`, цепочка Middleware и потоковый JSON (`json.NewDecoder` / `json/v2`)

В отличие от PHP, где для маршрутизации и обработки HTTP-запросов необходим Nginx + PHP-FPM + фреймворк, стандартная библиотека Go (`net/http`) включает полноценный высокопроизводительный HTTP/1.1 и HTTP/2 сервер с паттерн-матчингом маршрутов из коробки.

---

## Современный роутинг `http.NewServeMux` (Go 1.22+)

Начиная с Go 1.22, стандартный мультиплексор `http.ServeMux` поддерживает HTTP-методы, path-параметры (`{id}`) и wildcard (`{path...}`) без сторонних роутеров (для сложных групп middleware и OpenAPI также часто используют лёгкие `chi` или `echo`):

```go no-verify
mux := http.NewServeMux()

// Явное указание HTTP-метода и параметра пути
mux.HandleFunc("GET /api/v1/products/{id}", env.GetProductHandler)
mux.HandleFunc("POST /api/v1/products", env.CreateProductHandler)

// Извлечение параметра внутри хендлера:
// idStr := r.PathValue("id")
```

* **Обязательные таймауты `http.Server` в продакшене:** Никогда не используйте `http.ListenAndServe(":8080", mux)` без явной настройки `http.Server` — по умолчанию в нём **нет таймаутов**, что делает сервис уязвимым к атаке **Slowloris**:
  * `ReadHeaderTimeout: 3 * time.Second` — защита от медленной отправки заголовков.
  * `ReadTimeout: 10 * time.Second` — максимальное время чтения всего запроса (заголовки + тело).
  * `WriteTimeout: 15 * time.Second` — максимальное время записи ответа.
  * `IdleTimeout: 60 * time.Second` — время удержания Keep-Alive соединения.

---

## Архитектура Middleware в Go (`func(http.Handler) http.Handler`)

Middleware в Go — это классический паттерн **Decorator** над интерфейсом `http.Handler`:

```go
package middleware

import (
	"log/slog"
	"net/http"
	"runtime/debug"
)

// Recovery перехватывает панику внутри HTTP-горутины, чтобы не упал весь процесс сервиса
func Recovery(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					logger.Error("http handler panic recovered",
						slog.Any("panic", rec),
						slog.String("path", r.URL.Path),
						slog.String("stack", string(debug.Stack())),
					)
					w.Header().Set("Content-Type", "application/problem+json")
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = w.Write([]byte(`{"title":"Internal Server Error","status":500}`))
				}
			}()

			next.ServeHTTP(w, r)
		})
	}
}
```

* **Порядок оборачивания (Луковица):** `Recovery(RequestID(Logging(Auth(mux))))` — `Recovery` всегда должен быть самым внешним слоем, чтобы перехватывать паники во всех внутренних middleware и хендлерах.

---

## Потоковое декодирование JSON и `encoding/json/v2`

1. **`json.NewDecoder(r.Body)` vs `json.Unmarshal(bytes)`:**
   * `io.ReadAll(r.Body)` + `json.Unmarshal` загружает всё тело HTTP-запроса в промежуточный срез `[]byte` в куче.
   * `json.NewDecoder(r.Body).Decode(&dst)` читает данные потоково напрямую из сетевого сокета.
2. **Защита от переполнения памяти и лишних полей:**
   ```go
   // Ограничиваем размер тела запроса (например, максимум 1 МБ)
   r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

   dec := json.NewDecoder(r.Body)
   dec.DisallowUnknownFields() // Запрещаем присылать неизвестные поля в JSON
   if err := dec.Decode(&req); err != nil {
       // Обработка синтаксической ошибки или превышения лимита *http.MaxBytesError
   }
   ```
3. **Современные возможности JSON в Go 1.24+ (`omitzero` и `encoding/json/v2`):**
   * Тег `omitzero` (Go 1.24+) корректно пропускает при сериализации нулевые значения структур (например, пустой `time.Time{}`), с чем не справлялся классический `omitempty`.
   * Новый пакет **`encoding/json/v2`** (экспериментально в Go 1.25+) радикально ускоряет десериализацию (до 3–10x за счёт отсутствия промежуточного буферизованного парсинга) и даёт строгий контроль над пустыми слайсами (сериализация `nil`-слайса как `[]`, а не `null`).
