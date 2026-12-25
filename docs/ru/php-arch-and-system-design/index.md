---
title: "PHP, Highload и Системная Архитектура: Карта подготовки"
description: "База знаний для подготовки к техническим собеседованиям уровней Senior и Team Lead (стек PHP 8.4–8.6, Laravel, Symfony, PostgreSQL/MySQL, Redis, Kafka/RabbitMQ,"
tags: ["php-arch-and-system-design"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# PHP, Highload и Системная Архитектура: Карта подготовки

База знаний для подготовки к техническим собеседованиям уровней **Senior** и **Team Lead** (стек PHP 8.4–8.6, Laravel, Symfony, PostgreSQL/MySQL, Redis, Kafka/RabbitMQ, Kubernetes и AI/RAG).

---

## Маршруты подготовки под вашу цель

Выберите сценарий в зависимости от того, сколько времени осталось до интервью и на чём делает акцент вакансия:

| Сценарий подготовки | Куда идти в первую очередь | Ориентировочное время |
| :--- | :--- | :--- |
| **Экспресс-повторение перед звонком** | [Блиц-шпаргалка (15 мин)](./07-interview-practice/cheatsheet-behavioral.md) -> [Capacity Estimation & Тайминг](./07-interview-practice/capacity-estimation.md) -> [Decision Matrix](./07-interview-practice/system-design.md#карта-принятия-архитектурных-решений-system-design-decision-matrix) | 30–60 минут |
| **Фокус на Senior Laravel / Symfony** | [Углублённый Laravel](./06-frameworks/laravel-deep-dive.md) -> [Углублённый Symfony](./06-frameworks/symfony-deep-dive.md) -> [Highload-паттерны фреймворков](./06-frameworks/laravel-symfony.md) -> [Live-Coding рефакторинг](./07-interview-practice/live-coding.md) | 2–3 часа |
| **Фокус на Highload и Базы данных** | [SQL, InnoDB и Кэширование](./03-databases-distributed/sql-innodb-cache.md) -> [Физика PostgreSQL/MySQL и HA](./03-databases-distributed/db-internals-ha.md) -> [Брокеры, Outbox и Saga](./03-databases-distributed/brokers-distributed.md) -> [System Design кейсы](./07-interview-practice/system-design.md) | 3–4 часа |
| **Глубокий PHP 8.6 и Внутренности** | [Типы, SPL и Деньги](./01-php-core/types-spl.md) -> [Память (`zval`, CoW, GC)](./01-php-core/zval-refcount-cow-gc.md) -> [Массивы (`HashTable`) и Строки](./01-php-core/hashtable-and-packed-arrays.md) -> [ООП и Zend Engine](./01-php-core/oop-zend-internals.md) -> [Опкоды вывода и Output Buffering](./01-php-core/output-buffering.md) -> [OPcache, Preloading и JIT](./01-php-core/opcache-preloading-jit.md) -> [Жизненный цикл SAPI и Worker Mode](./01-php-core/request-lifecycle-and-sapi.md) -> [Новинки PHP 8.6 и Hardening](./01-php-core/modern-php-hardening.md) | 3–4 часа |

---

## Полная карта разделов конспекта

### 1. Ядро и стандартная библиотека PHP
* [Система типов, SPL, функции, Streams, Деньги (`BcMath`) и Timezones](./01-php-core/types-spl.md)
* [Память в PHP: `zval`, Reference Counting, CoW и сборщик циклов (GC)](./01-php-core/zval-refcount-cow-gc.md)
* [Память, сборщик мусора (GC) и профилирование Xdebug](./01-php-core/memory-gc-debug.md)
* [Устройство массивов PHP: `HashTable`, `Packed Array` и сложность операций](./01-php-core/hashtable-and-packed-arrays.md)
* [Строки в PHP: `zend_string`, Interned Strings, CoW и кодировки (`mbstring`)](./01-php-core/zend-string-and-encodings.md)
* [ООП под капотом Zend Engine: `zend_class_entry`, `zend_object`, LSB и `Traits`](./01-php-core/oop-zend-internals.md)
* [Конструкции вывода PHP: `echo` vs. `print`, опкоды Zend VM и приоритет операторов](./01-php-core/echo-vs-print.md)
* [Output Buffering в PHP: пайплайн `zend_write`, стек буферов и SAPI](./01-php-core/output-buffering.md)
* [Обработка ошибок, исключений (`Throwable`) и `Fiber` в PHP 8.x](./01-php-core/errors-exceptions-fibers.md)
* [OPcache, Preloading и JIT-компилятор в PHP 8.x](./01-php-core/opcache-preloading-jit.md)
* [Zend Engine, OPcache, JIT и Генераторы](./01-php-core/internals-generators.md)
* [Жизненный цикл PHP (`MINIT`/`RINIT`/`RSHUTDOWN`/`MSHUTDOWN`) и модели SAPI](./01-php-core/request-lifecycle-and-sapi.md)
* [Асинхронный PHP (`Fibers`, `Io\Poll`) и раннеры (FrankenPHP, RoadRunner, Swoole)](./01-php-core/async-runners.md)
* [Продвинутый I/O: FFI, блокировки `flock` и таймауты cURL/Guzzle](./01-php-core/advanced-io.md)
* [Новые возможности PHP 8.6](./01-php-core/php86-features.md)
* [Связка PHP 8.4–8.6 и Security Hardening в продакшене](./01-php-core/modern-php-hardening.md)

### 2. Паттерны и Архитектура
* [Базовые паттерны GoF и смежные шаблоны (`Specification`, `Null Object`)](./02-architecture-patterns/gof-patterns.md)
* [Слоистые архитектуры (Hexagonal, Clean), тактики DDD и Strangler Fig](./02-architecture-patterns/clean-arch-ddd.md)
* [CQRS, Event Sourcing, Upcasting и Eventual Consistency](./02-architecture-patterns/cqrs-event-sourcing.md)

### 3. Базы данных и Распределённые системы
* [SQL, InnoDB, блокировки, N+1, кэширование и Redis Lua](./03-databases-distributed/sql-innodb-cache.md)
* [Физика PostgreSQL/MySQL (MVCC, Bloat, Replication Lag) и HA (Patroni)](./03-databases-distributed/db-internals-ha.md)
* [Полнотекстовый поиск (Elasticsearch) и OLAP-аналитика (ClickHouse)](./03-databases-distributed/search-olap.md)
* [Паттерны схем БД: Деревья в SQL, SCD Type 2 и `JSONB` vs EAV](./03-databases-distributed/schema-design-patterns.md)
* [Брокеры сообщений (RabbitMQ, Kafka), Transactional Outbox и Saga](./03-databases-distributed/brokers-distributed.md)
* [AI-интеграции в PHP: LLM-стриминг, RAG (`pgvector`), AI-агенты и MCP](./03-databases-distributed/ai-rag-llm.md)

### 4. API, Безопасность и Качество кода
* [API-дизайн (RFC 9457), gRPC/GraphQL, Rate Limiting и Webhooks](./04-api-security-quality/api-design-perimeter.md)
* [Безопасность веб-приложений (OWASP Top 10, Argon2id, JWT, Passkeys)](./04-api-security-quality/security-owasp.md)
* [Тестирование, Test Doubles, PHPStan и архитектурные тесты Deptrac](./04-api-security-quality/testing-quality.md)

### 5. Эксплуатация, Сеть и Observability
* [Сеть, HTTP/3, CORS, PHP-FPM, Docker (Multi-stage), Kubernetes и CI/CD](./05-operations-observability/network-k8s-prod.md)
* [Observability: Structured Logs, Метрики (Prometheus RED/USE) и OpenTelemetry](./05-operations-observability/observability.md)
* [Стратегия инкрементального обновления крупных PHP-проектов (Rector, Canary)](./05-operations-observability/upgrading-strategy.md)
* [Архитектура Real-Time: SSE, WebSockets, Laravel Reverb и Centrifugo](./05-operations-observability/realtime-websockets.md)
* [Git Workflow, внутреннее устройство `.git`, спасение данных и CI-хуки](./05-operations-observability/git-workflow.md)

### 6. Фреймворки под нагрузкой
* [Углублённый Laravel: Жизненный цикл, Eloquent, Horizon и Octane](./06-frameworks/laravel-deep-dive.md)
* [Углублённый Symfony: HttpKernel, Doctrine ORM (Unit of Work) и Messenger](./06-frameworks/symfony-deep-dive.md)
* [Сравнение DI-контейнеров Laravel и Symfony](./06-frameworks/frameworks-internals.md)
* [Практические паттерны Highload в Laravel и Symfony](./06-frameworks/laravel-symfony.md)

### 7. Практика собеседований
* [Capacity Estimation («расчёт на салфетке») и Эволюция архитектуры](./07-interview-practice/capacity-estimation.md)
* [Алгоритмы, структуры данных и Big O в PHP](./07-interview-practice/algorithms-big-o.md)
* [Чек-лист Live-Coding рефакторинга (Code Smells -> Clean PHP 8.6)](./07-interview-practice/live-coding.md)
* [Задачи «Что выведет этот код?» (Ловушки PHP 8.x и Laravel)](./07-interview-practice/php-code-puzzles.md)
* [System Design кейсы (Booking, Billing, Scheduler, Notifications) и Decision Matrix](./07-interview-practice/system-design.md)
* [Блиц-шпаргалка, Каверзные вопросы по всем разделам и Behavioral (STAR)](./07-interview-practice/cheatsheet-behavioral.md)
