---
title: "Пулы соединений (sql.DB / pgxpool), Транзакции, Миграции и sqlc"
description: "В отличие от PHP, где каждый HTTP-запрос открывает и закрывает TCP-соединение к базе данных (или требует внешнего прокси вроде PgBouncer/ProxySQL), в Go приложе"
tags: ["go", "microservices", "databases-messaging"]
tracked_components: ["postgres", "mysql"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Пулы соединений (`*sql.DB` / `pgxpool`), Транзакции, Миграции и `sqlc`

В отличие от PHP, где каждый HTTP-запрос открывает и закрывает TCP-соединение к базе данных (или требует внешнего прокси вроде PgBouncer/ProxySQL), в Go приложение живёт постоянно и само управляет потокобезопасным пулом соединений внутри памяти процесса.

---

## Настройка пулов соединений (`*sql.DB` и `pgxpool.Pool`)

Функция `sql.Open("postgres", dsn)` (или `pgxpool.New(ctx, dsn)` для нативного драйвера) **не устанавливает соединение с БД сразу** — она лишь валидирует строку подключения и создаёт контроллер пула `*sql.DB`. Реальную доступность базы при старте проверяют через `db.PingContext(ctx)`.

### Четыре обязательных параметра тюнинга пула
1. **`SetMaxOpenConns(25)`:** Максимальное число одновременно открытых соединений (активных + простаивающих). Не должно превышать `max_connections` СУБД, поделённое на число реплик вашего микросервиса в Kubernetes.
2. **`SetMaxIdleConns(25)`:** Максимум простаивающих соединений в пуле. Рекомендуется устанавливать равным `SetMaxOpenConns`, чтобы под пиковой нагрузкой Go не тратил время на постоянное открытие и закрытие TCP-сокетов.
3. **`SetConnMaxLifetime(5 * time.Minute)`:** Максимальное время жизни одного соединения. Защищает от обрыва «зависших» соединений сетевыми балансировщиками и файрволами.
4. **`SetConnMaxIdleTime(2 * time.Minute)`:** Закрывает неиспользуемые соединения в часы ночного затишья, освобождая память на сервере БД.

---

## Маршрутизация запросов и главная причина утечки пула (`rows.Close()`)

* **`db.ExecContext(ctx, query, args...)`:** Для `INSERT`, `UPDATE`, `DELETE` (возвращает `sql.Result` без захвата курсора).
* **`db.QueryRowContext(ctx, query, args...)`:** Для чтения одной строки (автоматически возвращает соединение в пул при вызове `.Scan()`).
* **`db.QueryContext(ctx, query, args...)`:** Возвращает потоковый курсор `*sql.Rows`, который **удерживает соединение из пула до тех пор, пока не будет закрыт**!
  * **Критическая ошибка:** Забыть `defer rows.Close()` (или вызвать его *до* проверки `if err != nil`). Под нагрузкой все 25 соединений утекут за секунды, и сервис намертво зависнет.
  * Всегда проверяйте `if err := rows.Err(); err != nil` после цикла `for rows.Next()`, чтобы не пропустить сетевой обрыв в середине чтения выборки.

---

## ACID-транзакции с `context.Context` и паттерн `defer tx.Rollback()`

Передача `ctx` в `BeginTx` и `ExecContext` гарантирует, что если HTTP-клиент разорвёт соединение или истечёт дедлайн, драйвер Go пошлёт СУБД сигнал отмены активного SQL-запроса:

```go
package postgres

import (
	"context"
	"database/sql"
	"fmt"
)

func TransferFunds(ctx context.Context, db *sql.DB, fromID, toID int64, amount int64) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	// Безопасный страховочный откат: если функция выйдет по ошибке или панике,
	// транзакция откатится. Если ранее прошёл tx.Commit(), Rollback вернёт sql.ErrTxDone (no-op).
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx,
		"UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1",
		amount, fromID,
	)
	if err != nil {
		return fmt.Errorf("debit account: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil || affected == 0 {
		return fmt.Errorf("insufficient funds on account %d", fromID)
	}

	if _, err := tx.ExecContext(ctx,
		"UPDATE accounts SET balance = balance + $1 WHERE id = $2",
		amount, toID,
	); err != nil {
		return fmt.Errorf("credit account: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit tx: %w", err)
	}
	return nil
}
```

---

## Выбор инструментов работы с БД и миграций в Go

* **Драйвер для PostgreSQL:** В продакшене вместо стандартного `database/sql` чаще используют нативный драйвер **`github.com/jackc/pgx/v5`** — он на 20–30% быстрее за счёт бинарного протокола PostgreSQL, поддерживает `CopyFrom` (массовая вставка миллионов строк), `LISTEN/NOTIFY` и нативные типы массивов/JSONB.
* **Доступ к данным (`sqlc` vs `Squirrel` vs `GORM`):**
  * **`sqlc` (индустриальный стандарт Go):** Вы пишете чистый SQL в `.sql` файлах, а CLI-генератор `sqlc` компилирует его в строго типизированный Go-код без магии и рефлексии.
  * **`Squirrel` / `Masterminds/squirrel`:** Лёгкий конструктор динамических SQL-запросов (когда фильтры в `WHERE` собираются по условиям).
  * **`GORM`:** Тяжёлая ORM на рефлексии — подходит для быстрого прототипирования, но в высоконагруженных микросервисах её избегают из-за скрытых N+1 запросов и оверхеда на аллокации.
* **Миграции (`golang-migrate` или `goose`):** Версионируемые `.up.sql` и `.down.sql` файлы, запускаемые отдельным init-контейнером или job'ом в CI/CD перед раскаткой новых подов.
