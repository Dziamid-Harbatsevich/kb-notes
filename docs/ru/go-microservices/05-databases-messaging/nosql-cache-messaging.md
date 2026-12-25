---
title: "Redis, singleflight (Cache Stampede), NoSQL, Kafka и Saga"
description: "В микросервисной архитектуре на Go асинхронный обмен событиями, распределённое кэширование и координация распределённых транзакций строятся поверх высокопроизво"
tags: ["go", "microservices", "databases-messaging"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Redis, `singleflight` (Cache Stampede), NoSQL, Kafka и Saga

В микросервисной архитектуре на Go асинхронный обмен событиями, распределённое кэширование и координация распределённых транзакций строятся поверх высокопроизводительных потоковых клиентов с жёсткой привязкой к `context.Context`.

---

## Кэширование в Redis и защита от Cache Stampede (`singleflight`)

::: info Архитектурная база
Общая теория аномалий кэша (Thundering Herd, Penetration, Avalanche) и многоуровневого кэширования разобрана в [Distributed Caching & CDN Topologies](/architecture/theory/02-data-scalability/caching-cdn-topologies). Ниже приведена реализация на Go (`golang.org/x/sync/singleflight` и `go-redis`).
:::

Когда истекает TTL популярного ключа в Redis (например, карточка топового товара при 5 000 RPS), тысячи горутин одновременно получают `redis.Nil` и устремляются в базу данных (*Cache Stampede / Thundering Herd*).

* **Решение в Go — пакет `golang.org/x/sync/singleflight`:**
  * Группирует одновременные вызовы с одинаковым строковым ключом внутри одного инстанса сервиса: **только первая горутина** реально идёт в БД/Redis, а остальные 999 горутин ждут её результата и получают копию ответа за 1 запрос.

```go no-verify
package cache

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
	"golang.org/x/sync/singleflight"
)

type ProductCache struct {
	rdb   *redis.Client
	group singleflight.Group
}

func (c *ProductCache) GetOrLoad(ctx context.Context, id string, loader func(context.Context) ([]byte, error)) ([]byte, error) {
	key := "product:" + id

	// 1. Быстрый путь: читаем из Redis
	val, err := c.rdb.Get(ctx, key).Bytes()
	if err == nil {
		return val, nil
	}
	if !errors.Is(err, redis.Nil) {
		return nil, fmt.Errorf("redis get: %w", err)
	}

	// 2. Cache Miss: схлопываем конкурентные запросы в один вызов loader через singleflight
	res, err, _ := c.group.Do(key, func() (any, error) {
		data, loadErr := loader(ctx)
		if loadErr != nil {
			return nil, loadErr
		}
		// Сохраняем в Redis с TTL (добавляя небольшой случайный jitter против Cache Avalanche)
		_ = c.rdb.Set(ctx, key, data, 5*time.Minute).Err()
		return data, nil
	})
	if err != nil {
		return nil, err
	}

	return res.([]byte), nil
}
```

---

## NoSQL в Go-микросервисах (MongoDB / DynamoDB)

* **Когда выбирать NoSQL вместо PostgreSQL:** Неструктурированные документы с плавающей схемой (каталоги с тысячами динамических атрибутов, профили событий, корзины, логи аудита), требующие горизонтального шардирования из коробки.
* **Особенности работы в Go (`mongo-driver`):**
  * Переиспользуйте единый потокобезопасный `*mongo.Client` на весь процесс приложения (он сам управляет пулом сокетов, аналогично `*sql.DB`).
  * Используйте BSON-теги (`bson:"_id,omitempty"`) и строгие проекции (`options.FindOne().SetProjection(...)`), чтобы не тянуть по сети лишние мегабайты вложенных массивов.

---

## Apache Kafka на Go (`franz-go` / `segmentio/kafka-go`) и Outbox

В Go-экосистеме для работы с Apache Kafka стандартом высокой производительности является чистая Go-библиотека **`twmb/franz-go`** (поддерживает все протоколы Kafka, транзакции, KIP-848 ребалансировку без CGO, в отличие от `confluent-kafka-go`, требующей `librdkafka`).

### Правила надёжного Producer и Consumer в Go
1. **Producer:** Включайте `RequiredAcks: AllISRs` (подтверждение от всех синхронных реплик) и идемпотентность продюсера, а ключ партиционирования (`Record.Key`) задавайте по `aggregate_id` (например, `order_id` или `booking_id`), чтобы гарантировать строгий порядок событий по одной сущности.
2. **Consumer Group & Graceful Shutdown:**
   * Читайте батч сообщений (`PollFetches(ctx)`), обрабатывайте с проверкой идемпотентности в БД (`INSERT INTO processed_events ... ON CONFLICT DO NOTHING`) и **фиксируйте offset (`CommitRecords`) только после успешной записи в БД** (*At-least-once* доставка).
   * При получении `SIGTERM` отменяйте `ctx` консьюмера, дождитесь завершения текущего батча и вызовите `client.Close()`, чтобы Kafka немедленно перебалансировала партиции на соседние поды без ожидания `session.timeout.ms`.

---

## Паттерн Saga и Transactional Outbox на примере Booking Service

::: info Архитектурная база
Теория распределённых транзакций (2PC vs. Saga, компенсирующие транзакции, Semantic Locks и CDC Debezium) разобрана в разделе [Distributed Transactions (2PC vs. Saga)](/architecture/theory/02-data-scalability/distributed-transactions-sagas). Ниже — идиоматичная реализация на Go (`pgx` + `FOR UPDATE SKIP LOCKED` + Kafka).
:::

При проектировании распределённого сервиса бронирования авиабилетов (`Airlines`, `Flights`, `Bookings`, `Passengers`) локальной ACID-транзакции недостаточно, если оплата и резервирование места у авиакомпании живут в разных микросервисах:

1. **Transactional Outbox в `Bookings`:**
   * В одной локальной транзакции PostgreSQL сервис создаёт запись `bookings (status = 'PENDING')` и пишет событие `BookingCreated` в таблицу `outbox_events`.
   * Отдельная фоновая горутина (или Debezium CDC) вычитывает `outbox_events` (`FOR UPDATE SKIP LOCKED`) и публикует событие в Kafka.
2. **Оркестрация Saga с компенсирующими транзакциями:**
   * **Шаг 1:** `Bookings` -> создаёт бронь (`PENDING`) -> публикует `BookingCreated`.
   * **Шаг 2:** `Flights / Airline Adapter` -> резервирует место на рейсе -> публикует `SeatReserved` (или `SeatReservationFailed`).
   * **Шаг 3:** `Billing / Payments` -> списывает оплату -> публикует `PaymentSucceeded` (или `PaymentFailed`).
   * **Компенсация при сбое:** Если на Шаге 3 оплата не прошла (`PaymentFailed`), координатор Саги запускает компенсирующие команды: `ReleaseSeat` в `Flights` и `CancelBooking` в `Bookings` (переводя статус в `CANCELLED`).
