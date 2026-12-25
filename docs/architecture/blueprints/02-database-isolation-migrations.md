---
title: "Multi-Database Isolation & Zero-Downtime Migrations"
description: "Consolidating multiple bounded contexts (Laravel transactional core and WordPress content engine) onto a single database engine in local or cost-constrained env"
tags: ["architecture", "blueprints"]
tracked_components: ["postgres", "mysql", "mariadb"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Multi-Database Isolation & Zero-Downtime Migrations

Consolidating multiple bounded contexts (Laravel transactional core and WordPress content engine) onto a single database engine in local or cost-constrained environments requires strict **schema-level isolation** and **least-privilege access control**.

---

## Automated Multi-Schema Bootstrapping (`docker/mysql/init.sql`)

When MySQL initializes an empty data volume, it executes every `.sql` and `.sh` file mounted inside `/docker-entrypoint-initdb.d/` in alphabetical order.

```sql
-- ==============================================================================
-- 1. ISOLATED SCHEMA PROVISIONING
-- ==============================================================================
CREATE DATABASE IF NOT EXISTS `laravel_db`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS `wordpress_db`
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

-- ==============================================================================
-- 2. DEDICATED SERVICE ACCOUNTS
-- ==============================================================================
-- Modern MySQL 8.4+ defaults to caching_sha2_password (supported natively by PHP 8.4+)
CREATE USER IF NOT EXISTS 'laravel_user'@'%' IDENTIFIED BY 'laravel_local_secure_pwd';
CREATE USER IF NOT EXISTS 'wordpress_user'@'%' IDENTIFIED BY 'wordpress_local_secure_pwd';

-- ==============================================================================
-- 3. LEAST-PRIVILEGE SCOPING (BLAST RADIUS CONTAINMENT)
-- ==============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, INDEX, ALTER, REFERENCES
    ON `laravel_db`.* TO 'laravel_user'@'%';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, INDEX, ALTER, REFERENCES
    ON `wordpress_db`.* TO 'wordpress_user'@'%';

-- ==============================================================================
-- 4. ADMINISTRATIVE ACCESS & COMMIT
-- ==============================================================================
GRANT ALL PRIVILEGES ON *.* TO 'root'@'%' WITH GRANT OPTION;
FLUSH PRIVILEGES;
```

---

## Architectural Rationale & Security Boundaries

1. **Blast Radius Containment:**
   * WordPress plugins represent the highest attack surface in a PHP stack. Because `wordpress_user` only holds grants on `wordpress_db.*`, an SQL injection vulnerability inside a third-party WordPress plugin **cannot read, modify, or drop** sensitive billing, order, or user authentication tables inside `laravel_db`.
2. **Full Unicode Compliance (`utf8mb4_unicode_ci`):**
   * Enforcing 4-byte UTF-8 (`utf8mb4`) at the schema level prevents silent data truncation when storing 4-byte emojis, mathematical symbols, or CJK characters across both Eloquent models and Gutenberg block JSON attributes.
3. **First-Boot Idempotency Caveat:**
   * Scripts in `/docker-entrypoint-initdb.d/` execute **only when `/var/lib/mysql` is completely uninitialized**. If you modify `init.sql` after starting the container, you must wipe the volume (`docker compose down -v`) or execute the new `GRANT` statements manually against the running instance.

---

## Production Database Topology & Connection Management

While sharing a single MySQL instance works well for local development and low-traffic deployments, scaling to production introduces distinct operational rules:

* **Separate Instances or Read Replicas at Scale:**
  * Move `laravel_db` (high-concurrency OLTP writes, strict ACID transactions) and `wordpress_db` (read-heavy CMS queries) onto separate database instances or dedicated managed tiers (e.g., AWS RDS / Aiven) so heavy WordPress `wp_postmeta` queries never contend for InnoDB Buffer Pool pages with Laravel checkout transactions.
* **Connection Pooling (`ProxySQL` / `PgBouncer`):**
  * Because PHP-FPM opens persistent or per-worker connections across dozens of Kubernetes pods, place a connection pooler in front of the database to prevent `Too many connections` errors during traffic spikes.
* **Zero-Downtime Schema Evolution (Expand — Migrate — Contract):**
  * Never rename or drop columns in a single deployment while old containers are still serving traffic:
    1. **Expand:** Add the new nullable column/table in Laravel migrations.
    2. **Migrate:** Dual-write to both old and new columns in application code; backfill historical rows in background batches.
    3. **Contract:** Switch reads to the new column, remove dual-write logic, and drop the legacy column in a subsequent release.
