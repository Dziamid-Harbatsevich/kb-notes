---
title: "Connection Pools (sql.DB / pgxpool), Transactions, Migrations, and sqlc"
description: "Unlike PHP—which opens connections per request or relies on external proxies—Go services run persistently and manage goroutine-safe SQL connection pools in memory."
tags: ["go", "microservices", "databases-messaging"]
tracked_components: ["postgres", "mysql"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Connection Pools (`*sql.DB` / `pgxpool`), Transactions, Migrations, and `sqlc`

Unlike PHP—where every HTTP request opens and closes a TCP connection to the database (or relies on an external proxy such as PgBouncer or ProxySQL)—a Go service runs persistently and manages a goroutine-safe connection pool directly inside process memory.

---

## Configuring Connection Pools (`*sql.DB` and `pgxpool.Pool`)

Calling `sql.Open("postgres", dsn)` (or `pgxpool.New(ctx, dsn)` for the native driver) **does not open a database connection immediately**—it only validates the DSN and initializes the `*sql.DB` pool controller. Verify actual database reachability at startup via `db.PingContext(ctx)`.

### Four Mandatory Pool Tuning Parameters
1. **`SetMaxOpenConns(25)`:** Maximum number of concurrently open connections (in-use + idle). Must not exceed the database's `max_connections` divided by your Kubernetes replica count.
2. **`SetMaxIdleConns(25)`:** Maximum idle connections retained in the pool. Set equal to `SetMaxOpenConns` so peak traffic spikes do not incur repeated TCP handshake overhead.
3. **`SetConnMaxLifetime(5 * time.Minute)`:** Maximum lifetime of a single connection. Prevents stale/dropped sockets caused by network load balancers and firewalls.
4. **`SetConnMaxIdleTime(2 * time.Minute)`:** Closes idle connections during off-peak traffic windows, freeing RAM on the database server.

---

## Query Routing & The #1 Pool Leak Cause (`rows.Close()`)

* **`db.ExecContext(ctx, query, args...)`:** Used for `INSERT`, `UPDATE`, and `DELETE` (returns `sql.Result` without holding an open cursor).
* **`db.QueryRowContext(ctx, query, args...)`:** Used for single-row lookups (automatically releases the connection back to the pool once `.Scan()` finishes).
* **`db.QueryContext(ctx, query, args...)`:** Returns a streaming `*sql.Rows` cursor that **holds a pooled connection until explicitly closed**.
  * **Critical Bug:** Forgetting `defer rows.Close()` (or calling it *before* checking `if err != nil`). Under load, all 25 pooled connections leak within seconds and the service deadlocks.
  * Always check `if err := rows.Err(); err != nil` after the `for rows.Next()` loop so mid-stream network drops are never silently ignored.

---

## ACID Transactions with `context.Context` and `defer tx.Rollback()`

Passing `ctx` to `BeginTx` and `ExecContext` ensures that if an HTTP client disconnects or a deadline expires, the Go driver signals the database to cancel the in-flight SQL statement:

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
	// Safe rollback guard: rolls back automatically on error or panic.
	// If tx.Commit() already succeeded, Rollback returns sql.ErrTxDone (safe no-op).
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

## Choosing Database Drivers, Query Layers, and Migrations in Go

* **PostgreSQL Driver:** In production, teams usually prefer the native driver **`https://github.com`** over generic `database/sql`—it is 20–30% faster via PostgreSQL's binary wire protocol and supports `CopyFrom` (bulk loading millions of rows), `LISTEN/NOTIFY`, and native array/JSONB types.
* **Data Access Layer (`sqlc` vs `Squirrel` vs `GORM`):**
  * **`sqlc` (Go Industry Standard):** Write plain SQL inside `.sql` files and let the `sqlc` CLI generate strictly typed Go code with zero runtime magic or reflection.
  * **`Squirrel` / `Masterminds/squirrel`:** Lightweight dynamic SQL query builder for endpoints with conditional `WHERE` filters.
  * **`GORM`:** Heavyweight reflection-based ORM—convenient for rapid prototyping, but avoided in highload microservices due to hidden N+1 queries and heap allocation overhead.
* **Schema Migrations (`golang-migrate` or `goose`):** Versioned `.up.sql` and `.down.sql` files executed via an init container or CI/CD migration job prior to rolling out new pods.
