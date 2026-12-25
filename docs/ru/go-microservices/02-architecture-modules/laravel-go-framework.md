---
title: "Официальный фреймворк Laravel Go (laravel/go): архитектура и возможности"
description: "Laravel Go(https://laravel.com) (https://github.com, импорт https://laravel.com..., создание проекта через laravel new app --go, требует Go 1.27+) — официальный"
tags: ["go", "microservices", "architecture-modules"]
tracked_components: ["go", "laravel", "postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Официальный фреймворк Laravel Go (`go.laravel.com`): архитектура и возможности

**[Laravel Go](https://laravel.com)** (`https://github.com`, импорт `https://laravel.com...`, создание проекта через `laravel new app --go`, требует **Go 1.27+**) — официальный full-stack веб-фреймворк от команды Laravel. В отличие от ранних сторонних портов (вроде Goravel), Laravel Go не копирует магические PHP-фасады и рефлексию, а строится **напрямую поверх стандартной библиотеки `net/http`**, дженериков Go и идиоматичных паттернов конкурентности.

---

## Ключевая архитектура и структура проекта `laravel/go`

Любое приложение на Laravel Go является стандартным `http.Handler`, а каждый запрос `*web.Request` встраивает стандартный `*http.Request`. Это обеспечивает 100% совместимость с любыми стандартными Go-пакетами и middleware из экосистемы `net/http`.

```text
example-app/
├── bootstrap/          # Инициализация приложения (bootstrap/app.go), регистрация драйверов БД и маршрутов
├── commands/           # Консольные команды (запуск через `laravel <command>`)
├── database/           # Схемы миграций, сидеры и фабрики моделей
├── events/ & listeners/# Типизированные события и подписчики
├── handlers/           # HTTP-хендлеры (аналог контроллеров, принимают `*web.Request`)
├── jobs/               # Фоновые задачи очередей (Database, Redis, Amazon SQS)
├── models/             # Обычные Go-структуры (`struct`) с типизированным Query Builder на дженериках
├── routes/             # Маршрутизация (`routes/web.go`, `routes/api.go`, `routes/channels.go`)
├── services/           # Бизнес-логика и доменные сервисы
├── tests/              # Интеграционные и feature-тесты поверх стандартного `go test`
├── .agents/skills/     # Встроенные инструкции и документация для AI-агентов (AGENTS.md / CLAUDE.md)
├── .air.toml           # Конфигурация hot-reload при разработке (`laravel dev`)
├── go.mod              # Имя модуля всегда `app` (импорты вида `app/models`, `app/services`)
└── main.go             # Точка входа единого скомпилированного бинарника
```

---

## Жизненный цикл обработки HTTP-запроса (`Request Lifecycle`)

Понимание того, как проходит запрос в **Laravel Go**, наглядно показывает разницу между классическим PHP-FPM и Go-рантаймом:

```text
[ HTTP Request ] ─► [ net/http Server (отдельная горутина на запрос) ]
                           │
                           ▼
               [ Global & Route Middleware ] (Session, CSRF, Auth, или любой stdlib net/http middleware)
                           │
                           ▼
               [ Router & Route Model Binding ] (model.FromRoute[T](r, "id"))
                           │
                           ▼
               [ Handler: func(r *web.Request) *web.Response ]
                 ├─ Валидация входной структуры
                 ├─ Запросы к БД / task.Both (r сам реализует context.Context!)
                 └─ r.Background(...) — фоновая задача после ответа с detached-контекстом и recover()
                           │
                           ▼
               [ *web.Response ] (JSON / Inertia SSR & Props / html/template)
```

### Ключевые особенности `*web.Request` для разработчика
1. **Единый `context.Context`:** `*web.Request` встраивает стандартный `*http.Request` и сам реализует `context.Context`. Передавая `r` в `model.Query[T]().Get(r)` или `task.Both(r, ...)`, вы автоматически пробрасываете отмену запроса (при разрыве соединения клиентом) и трейсы OpenTelemetry.
2. **Совместимость со стандартной библиотекой:** Поскольку приложение реализует `http.Handler`, любой сторонний middleware из Go-экосистемы подключается без адаптеров.
3. **Безопасная фоновая работа (`r.Background`):** В отличие от обычного `go func()`, где паника уронит весь процесс, а `r.Context()` отменится сразу после отправки HTTP-ответа, `r.Background` запускает горутину с отвязанным контекстом (`WithoutCancel`) и встроенным перехватом паник.

---

## Главные инженерные возможности Laravel Go

### 1. Роутинг, Типизированные Модели на Дженериках и Валидация
* **Маршрутизация и привязка моделей (Route Model Binding):** Поддерживает группы маршрутов, стандартные `net/http` middleware и типобезопасное извлечение моделей из URL через дженерики (`model.FromRoute[models.Post](r, "post")`).
* **Fluent Query Builder без магических фасадов:** Запросы к PostgreSQL, MySQL или SQLite пишутся через дженерики `model.Query[models.Post]().Where("votes", ">", 100).Get(r)` с явным возвратом `error`.
* **Декларативная валидация структур:** Правила валидации описываются прямо на полях Go-структур с автоматическим формированием структурированных ошибок.

### 2. Встроенная структурированная конкурентность (`task` и `r.Background`)
Laravel Go инкапсулирует типовые паттерны многопоточности с автоматическим пробросом `context.Context`, текущего пользователя, трейсов OpenTelemetry и перехватом `panic`:
* **`task.Both` / `task.Run` (Fan-Out / Join):** Параллельное выполнение независимых запросов к БД или внешним API с безопасным ожиданием результатов и превращением паник в обычные ошибки:
  ```go
  users, orders, err := task.Both(r,
      db.Table("users").Count,
      db.Table("orders").Count,
  )
  ```
* **`r.Background(...)` (Post-response work):** Запуск лёгких фоновых задач *после* формирования ответа клиенту с отвязанным от отмены HTTP-запроса контекстом и встроенным `recover()`.

### 3. Очереди и Durable Workflows (Долгоживущие отказоустойчивые процессы)
Помимо классических очередей (`jobs/`, поверх БД, Redis или Amazon SQS) с ретраями и backoff, в ядро встроен движок **Durable Workflows** (аналог Temporal / Laravel Workflow):
* Многодневные бизнес-процессы (например, онбординг пользователя или сложная сага оплаты) пишутся как обычный метод Go с `run.Do("step", fn)` и `run.Sleep(72 * time.Hour)`.
* Каждый шаг сохраняет контрольную точку (checkpoint) в хранилище: процесс не удерживает память во время сна и автоматически восстанавливается с нужного шага после деплоя или перезапуска контейнера.

### 4. Full-Stack монолит без API-бойлерплейта: Inertia.js + Live Props + Reverb
* **Встроенный Inertia.js (React, Vue, Svelte + TypeScript + Tailwind + Vite Plus):** Хендлер на Go напрямую возвращает компонент страницы и типизированные props (`inertia.Render(...)`) без создания отдельного REST/GraphQL слоя.
* **Deferred & Lazy Props (`inertia.Defer`):** Мгновенная отрисовка каркаса страницы с фоновой догрузкой тяжёлых выборок.
* **Real-Time Live Props (`inertia.Live`) + WebSockets (Reverb):** Привязка события вещания (`BroadcastOn`) к пропсу Inertia — при возникновении события на бэкенде подключённые браузеры автоматически обновляют только этот пропс по WebSocket без ручного кода подписки на клиенте.

### 5. Политики доступа, Тестирование и Agent-Ready архитектура
* **Типобезопасные политики (`auth.Ability[User]`):** Проверяются на этапе компиляции (`auth.Authorize(r, policies.UpdatePost(post))`).
* **Интеграционное тестирование через `go test`:** Встроенный клиент `tests.New(t)` прогоняет запросы через реальные роуты, middleware и политики на изолированной тестовой БД без поднятия сетевого порта.
* **Built for Coding Agents (`.agents/skills/`):** Каждый проект включает `AGENTS.md`, `CLAUDE.md` и версионированную документацию прямо внутри модуля `https://laravel.com` в `go.mod`, чтобы AI-агенты читали точные контракты текущей версии фреймворка с диска.

---

## Сравнение: Laravel PHP vs Laravel Go vs Idiomatic Go (`chi` / `pgx` / `sqlc`)

| Критерий | Laravel (PHP 8.6) | Laravel Go (`laravel/go`) | Idiomatic Go (`net/http` + `chi` + `sqlc`) |
| :--- | :--- | :--- | :--- |
| **Модель исполнения** | PHP-FPM (Shared-Nothing) или Octane (FrankenPHP/RoadRunner). | Единый скомпилированный бинарник (`go build -o app .`), горутина на запрос. | Единый скомпилированный бинарник, минимальный рантайм. |
| **Связь с фронтендом** | Blade, Livewire или Inertia.js. | **Inertia.js (React/Vue/Svelte)** с `Defer` и `Live` props из коробки или `html/template`. | Обычно чистый JSON REST / gRPC API для отдельного SPA/BFF. |
| **Работа с БД** | Eloquent ORM (Active Record, магия рантайма). | Типизированный Query Builder и модели-структуры на дженериках. | Кодогенерация чистого SQL (`sqlc`) или `pgxpool`. |
| **Долгие процессы** | Horizon (очереди) + сторонние пакеты для Workflow. | Встроенные **Queues** и **Durable Workflows** (`run.Sleep` на дни). | Внешний **Temporal** / **Cadence** + брокер Kafka. |
| **Когда выбирать** | Быстрая разработка продуктовых монолитов, богатая экосистема пакетов. | Full-stack приложения и продуктовые сервисы, где нужна скорость Go + DX Laravel и Inertia. | Высоконагруженные инфраструктурные микросервисы, gRPC-шлюзы, стриминг данных с жёстким контролем аллокаций.

---

## Критические нюансы и подводные камни Laravel Go (Senior Level)

1. **Детерминизм в Durable Workflows (`workflow.Run`):**
   * При пробуждении после `run.Sleep(...)` или перезапуске пода движок заново проигрывает метод `Handle(run *workflow.Run)` с самого начала (**Event Replay**), подставляя сохранённые результаты пройденных шагов `run.Do(...)`.
   * Внутри `Handle` (вне `run.Do`) **строго запрещены** недетерминированные вызовы (`time.Now()`, `rand`, прямые сетевые/БД запросы) — при реплее они нарушат последовательность шагов.
2. **Потокобезопасность (Thread-Safety) сервисов:**
   * В отличие от PHP-FPM, сервисы, зарегистрированные при старте в `bootstrap/app.go`, живут в памяти **постоянно** и разделяются между тысячами конкурентных горутин. Хранить request-scoped данные в полях структур сервисов запрещено — передавайте их только через аргументы и `context.Context` (`*web.Request`).
3. **Inertia SSR требует Node.js в продакшене:**
   * Без SSR приложение собирается в один бинарник (`go build -o app .`). При включении `INERTIA_SSR=true` необходимо дополнительно запускать процесс `node bootstrap/ssr/app.js` рядом с Go-сервером (как sidecar-контейнер в Kubernetes).
4. **Статус `0.x` и отсутствие магии Active Record:**
   * Модели в Laravel Go — это простые Go-структуры без ленивой загрузки связей (Lazy Loading) и скрытых геттеров; связи подгружаются явно (что защищает от скрытых N+1 запросов). Фреймворк находится в версии `0.x` (требует Go 1.27+), поэтому до `1.0` возможны изменения API.

### Пример детерминированного Durable Workflow (`workflows/onboard_user.go`)

```go no-verify
package workflows

import (
	"context"
	"fmt"
	"time"

	"app/models"
	"app/services"
	"https://laravel.com"
)

type OnboardUser struct {
	UserID int64
}

// Handle может вызываться повторно при восстановлении после рестарта/деплоя (Replay).
// Любые побочные эффекты и внешние вызовы ОБЯЗАНЫ быть обёрнуты в run.Do!
func (w OnboardUser) Handle(run *workflow.Run) error {
	// Шаг 1: Отправка приветственного письма (результат кэшируется в checkpoint)
	_, err := run.Do("send-welcome-email", func(ctx context.Context) (bool, error) {
		user, err := models.Find[models.User](ctx, w.UserID)
		if err != nil {
			return false, fmt.Errorf("find user %d: %w", w.UserID, err)
		}
		return true, services.Mailer.SendWelcome(ctx, user.Email)
	})
	if err != nil {
		return err
	}

	// Долгоживущая пауза: воркер освобождает память и проснётся ровно через 72 часа
	if err := run.Sleep(72 * time.Hour); err != nil {
		return err
	}

	// Шаг 2: Проверка активности и отправка напоминания (выполнится строго 1 раз)
	_, err = run.Do("send-followup-if-inactive", func(ctx context.Context) (bool, error) {
		user, err := models.Find[models.User](ctx, w.UserID)
		if err != nil {
			return false, err
		}
		if user.HasCompletedSetup() {
			return false, nil
		}
		return true, services.Mailer.SendSetupReminder(ctx, user.Email)
	})

	return err
}
```
