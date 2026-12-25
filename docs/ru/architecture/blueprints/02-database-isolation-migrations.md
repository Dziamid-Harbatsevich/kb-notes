---
title: "Изоляция нескольких БД и Zero-Downtime миграции"
description: "Консолидация нескольких ограниченных контекстов (транзакционного ядра Laravel и контентного движка WordPress) на одном сервере БД требует строгой изоляции схем."
tags: ["architecture", "blueprints"]
tracked_components: ["postgres", "mysql", "mariadb"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Изоляция нескольких БД и Zero-Downtime миграции

Консолидация нескольких ограниченных контекстов (транзакционного ядра Laravel и контентного движка WordPress) на одном движке базы данных в локальных или бюджетно-ограниченных окружениях требует строгой **изоляции на уровне схем (schema-level isolation)** и **контроля доступа по принципу минимальных привилегий (least-privilege access control)**.

---

## Автоматизированный бутстраппинг схем (`docker/mysql/init.sql`)

При инициализации пустого data volume MySQL последовательно (в алфавитном порядке) выполняет каждый файл `.sql` и `.sh`, смонтированный в `/docker-entrypoint-initdb.d/`.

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

## Архитектурное обоснование и границы безопасности

1. **Ограничение радиуса поражения (Blast Radius Containment):**
   * Плагины WordPress представляют наибольшую поверхность атаки в PHP-стеке. Поскольку `wordpress_user` имеет права только на `wordpress_db.*`, SQL-инъекция в стороннем плагине WordPress **не сможет прочитать, изменить или удалить** критические таблицы биллинга, заказов или аутентификации пользователей внутри `laravel_db`.
2. **Полная поддержка Unicode (`utf8mb4_unicode_ci`):**
   * Принудительное использование 4-байтового UTF-8 (`utf8mb4`) на уровне схемы предотвращает молчаливое обрезание данных (silent data truncation) при сохранении 4-байтовых эмодзи, математических символов или иероглифов CJK как в моделях Eloquent, так и в JSON-атрибутах блоков Gutenberg.
3. **Нюанс идемпотентности при первом запуске:**
   * Скрипты в `/docker-entrypoint-initdb.d/` выполняются **только тогда, когда директория `/var/lib/mysql` полностью не инициализирована**. Если вы изменили `init.sql` после первого старта контейнера, необходимо очистить volume (`docker compose down -v`) или выполнить новые инструкции `GRANT` вручную на запущенном инстансе.

---

## Production-топология БД и управление соединениями

Хотя один инстанс MySQL отлично подходит для локальной разработки и проектов с невысоким трафиком, масштабирование в production диктует отдельные эксплуатационные правила:

* **Раздельные инстансы или Read Replicas под нагрузкой:**
  * Вынесите `laravel_db` (высококонкурентная OLTP-запись, строгие ACID-транзакции) и `wordpress_db` (CMS-запросы с преобладанием чтения) на раздельные серверы БД или выделенные managed-тарифы (например, AWS RDS / Aiven), чтобы тяжёлые выборки из `wp_postmeta` не конкурировали за страницы InnoDB Buffer Pool с транзакциями оформления заказов в Laravel.
* **Connection Pooling (`ProxySQL` / `PgBouncer`):**
  * Поскольку PHP-FPM открывает постоянные или привязанные к воркерам соединения на десятках подов Kubernetes, установите перед базой данных connection pooler, чтобы избежать ошибок `Too many connections` во время пиков трафика.
* **Zero-Downtime эволюция схемы (Expand — Migrate — Contract):**
  * Никогда не переименовывайте и не удаляйте колонки за один деплой, пока старые контейнеры ещё обслуживают трафик:
    1. **Expand:** добавьте новую nullable-колонку или таблицу в миграциях Laravel.
    2. **Migrate:** настройте двойную запись (dual-write) в старую и новую колонки на уровне кода приложения; заполните исторические строки фоновыми батчами (backfill).
    3. **Contract:** переключите чтение на новую колонку, удалите логику dual-write и удалите устаревшую колонку в следующем релизе.
