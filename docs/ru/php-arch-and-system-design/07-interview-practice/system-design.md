---
title: "System Design кейсы и Decision Matrix"
description: "Универсальный 45-минутный фреймворк интервью, таблица задержек CPU/RAM/NVMe/Network и 9 классических кейсов System Design (URL Shortener, Rate Limiter, News Fee"
tags: ["php-arch-and-system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# System Design кейсы и Decision Matrix

::: info Архитектурная база
Универсальный 45-минутный фреймворк интервью, таблица задержек CPU/RAM/NVMe/Network и 9 классических кейсов System Design (URL Shortener, Rate Limiter, News Feed, Chat, Crawler, Video Streaming, Geospatial H3, AI RAG Gateway, Cloud File Sync) вынесены в [System Design: 45-Minute Playbook & Case Studies](/architecture/system-design/). Здесь разобраны прикладные кейсы с фокусом на стек PHP 8.6 / PostgreSQL / Redis.
:::

## System Design кейс: Высоконагруженная система бронирования и Flash-распродаж

Практический разбор архитектурной задачи уровня Senior (Ticket Booking / Flash Sale System) на стеке PHP, объединяющий паттерны из предыдущих глав: защиту от гонок (Zero Overselling), Redis Lua, Sorted Sets для TTL-броней, Transactional Outbox, идемпотентность и компенсирующие транзакции Saga.

---

### Требования и ограничения (Requirements)

* **Сценарий:** Старт продаж билетов на крупный концерт или лимитированную Flash-распродажу (10 000 позиций).
* **Профиль нагрузки:** Пиковый всплеск в первые 60 секунд — до **15 000 RPS** на чтение схемы зала/остатков и **3 000 RPS** на попытку бронирования.
* **Жесткие бизнес-ограничения:**
  1. **Zero Overselling:** Нельзя продать больше билетов, чем есть в наличии, или забронировать одно место двум пользователям одновременно.
  2. **TTL-бронь (10 минут):** Неоплаченная бронь автоматически сгорает через 10 минут, возвращая билет в свободную продажу.
  3. **Отказоустойчивость:** Внешний платежный шлюз может отвечать медленно (до 15 секунд) или присылать дубликаты Webhook-запросов об оплате.

---

### Визуальная схема, Capacity Estimation и Эволюция

* **Capacity Estimation (за 30 сек):**
  * **Трафик:** 15 000 RPS на чтение схемы зала + 3 000 RPS на бронь в пике.
  * **Память (Redis):** 10 000 билетов + 50 000 броней по $\sim 500\text{ байт} \approx \mathbf{30\text{ МБ RAM}} $.
* **Эволюция архитектуры:**
  * *До 200 RPS:* Хватит одного PostgreSQL и короткого атомарного `UPDATE seats SET status = 'RESERVED' ... WHERE status = 'FREE'`.
  * *3 000+ RPS:* Одиночный PostgreSQL упрётся в блокировки строк -> выносим горячий резерв в **Redis Lua**, а создание заказов сглаживаем через брокер.

```text
[ Клиенты (15k Read / 3k Write RPS) ]
                 │
                 ▼
┌─────────────────────────────────────────┐
│ API Gateway / Nginx (Rate Limit + TLS)  │
│  ├─ GET /seats ──► Микрокэш CDN (1 сек) │ ◄── Гасит 95% Read-трафика
│  └─ POST /book ──► FrankenPHP Workers   │
└────────────────────────┬────────────────┘
                         │ 1. Lua-скрипт (атомарный резерв + ZSET TTL 10 мин)
                         ▼
          ┌─────────────────────────────┐
          │   Redis Cluster (In-Memory) │◄── 3. Фоновый Poller раз в 1 сек
          └──────────────┬──────────────┘    (ZRANGEBYSCORE -> возврат билетов)
                         │ 2. HTTP 202 + событие в брокер
                         ▼
          ┌─────────────────────────────┐
          │    RabbitMQ / Kafka Bus     │
          └──────────────┬──────────────┘
                         │ 4. Асинхронная фиксация заказа
                         ▼
          ┌─────────────────────────────┐
          │ PostgreSQL (ACID + Outbox)  │◄── 5. Вебхук оплаты (Saga Refund,
          └─────────────────────────────┘    если бронь уже истекла в Redis)
```

---

### High-Level архитектура решения

Прямая запись 3 000 RPS в MySQL/PostgreSQL с пессимистическими блокировками (`SELECT ... FOR UPDATE`) приведет к деградации базы из-за очередей на блокировки и исчерпания пула соединений. Поэтому архитектура разделяется на **горячий слой резервирования (In-Memory)** и **слой финансовой фиксации (ACID БД)**:

1. **Edge & API Gateway (Nginx / Caddy + FrankenPHP Worker Mode):**
   * Терминация TLS, Rate Limiting по IP / `user_id`, отсечение ботов.
   * Запуск PHP в Worker-режиме (FrankenPHP или RoadRunner) устраняет накладные расходы на инициализацию фреймворка при каждом запросе.
   * Микрокэширование схемы зала и счетчиков на уровне Nginx/CDN (`Cache-Control: public, max-age=1, stale-while-revalidate=2`) гасит 15 000 RPS на чтение без нагрузки на PHP.
2. **Горячий слой инвентаря (Redis Cluster):**
   * Хранит актуальные остатки (`event:{id}:stock`), хеши броней (`booking:{uuid}`) и очередь истечения срока действия (`ZSET booking_expirations`).
   * Все проверки остатков, идемпотентности и переходы статусов выполняются атомарно через **Lua-скрипты**.
3. **Асинхронная шина (RabbitMQ / Apache Kafka):**
   * После успешного резерва в Redis API мгновенно возвращает клиенту `202 Accepted` (бронь активна 10 минут) и публикует событие на создание заказа в БД.
4. **Транзакционное ядро (PostgreSQL / MySQL InnoDB + PgBouncer):**
   * Хранит заказы (`bookings`), платежи, таблицу идемпотентности (`processed_messages`) и таблицу событий (`outbox_messages`).

---

### Пошаговый разбор критических узлов (Deep Dive)

#### Шаг А. Атомарное бронирование и защита от дублей (Redis Lua)
Клиент при нажатии «Забронировать» передает сгенерированный на фронтенде `Idempotency-Key` (UUIDv7). PHP вызывает Lua-скрипт в Redis (выполняется в одном потоке за ~0.1 мс):
* Проверяет `EXISTS idemp:{key}` (если клиент дважды нажал кнопку — возвращаем уже созданную бронь).
* Проверяет достаточность остатка `GET event:{id}:stock >= qty`.
* Уменьшает остаток (`DECRBY`), сохраняет хеш брони (`HSET booking:{uuid} status RESERVED ...`) и добавляет UUID брони в **Sorted Set** (`ZADD booking_expirations <expires_at_ts> <booking_uuid>`).

#### Шаг Б. Асинхронная фиксация заказа и Transactional Outbox
Воркер вычитывает задачу из брокера и в **одной локальной ACID-транзакции БД**:
1. Вставляет `message_id` в таблицу `processed_messages` (`ON CONFLICT DO NOTHING` — защита от дублей брокера).
2. Создает запись в `bookings` со статусом `PENDING_PAYMENT`.
3. Пишет событие `BookingCreated` в таблицу `outbox_messages` (для отправки уведомлений и аналитики).

#### Шаг В. Оплата и защита от гонки с истечением TTL (Race Condition)
* **Критическая проблема:** Пользователь начал оплату на 9-й минуте 58-й секунде. Платежный шлюз прислал Webhook об успешном списании на 10-й минуте 05-й секунде, когда фоновый воркер уже пометил бронь как `EXPIRED` и вернул билет в продажу!
* **Решение через конечный автомат в Redis Lua:**
  1. Фоновый процесс раз в секунду выбирает просроченные брони (`ZRANGEBYSCORE booking_expirations 0 <now>`) и запускает Lua-скрипт отмены. Скрипт переводит статус из `RESERVED` в `EXPIRED` и возвращает билеты (`INCRBY`) **только если текущий статус в Redis равен `RESERVED`**.
  2. При получении Webhook-запроса об оплате PHP сначала вызывает Lua-скрипт подтверждения оплаты. Скрипт переводит статус из `RESERVED` в `PAID` **только если бронь еще не истекла**. Если скрипт вернул `ALREADY_EXPIRED` — система не подтверждает заказ, а запускает **компенсирующую транзакцию (Refund / возврат средств)** через платежный шлюз (паттерн **Saga**).

---

### Реализация на PHP 8.2+ и Redis Lua (освобождение TTL-броней и оплата)

```php
<?php

declare(strict_types=1);

final readonly class BookingLifecycleService
{
    public function __construct(private \Redis $redis) {}

    /**
     * Атомарно подтверждает оплату брони в Redis до фиксации в БД.
     * Защищает от гонки с фоновым воркером истечения TTL.
     *
     * @return string 'PAID' | 'ALREADY_PAID' | 'EXPIRED_OR_NOT_FOUND'
     */
    public function confirmPaymentInRedis(string $bookingUuid): string
    {
        $luaScript = <<<'LUA'
            local bookingKey = KEYS[1]
            local expZsetKey = KEYS[2]
            local bookingId  = ARGV[1]

            local status = redis.call('HGET', bookingKey, 'status')
            if not status or status == 'EXPIRED' then
                return 'EXPIRED_OR_NOT_FOUND'
            end

            if status == 'PAID' then
                return 'ALREADY_PAID'
            end

            -- Атомарно переводим бронь в PAID и убираем из очереди истечения TTL
            redis.call('HSET', bookingKey, 'status', 'PAID')
            redis.call('ZREM', expZsetKey, bookingId)

            return 'PAID'
        LUA;

        return (string) $this->redis->eval(
            $luaScript,
            ["booking:{$bookingUuid}", 'booking_expirations', $bookingUuid],
            2
        );
    }

    /**
     * Атомарно отменяет просроченную бронь и возвращает билеты в продажу,
     * только если пользователь не успел её оплатить.
     */
    public function expireBookingIfUnpaid(string $bookingUuid): bool
    {
        $luaScript = <<<'LUA'
            local bookingKey = KEYS[1]
            local expZsetKey = KEYS[2]
            local bookingId  = ARGV[1]

            local status = redis.call('HGET', bookingKey, 'status')
            if status ~= 'RESERVED' then
                -- Бронь уже оплачена (PAID) или отменена ранее — просто чистим ZSET
                redis.call('ZREM', expZsetKey, bookingId)
                return 0
            end

            local eventId  = redis.call('HGET', bookingKey, 'event_id')
            local qty      = tonumber(redis.call('HGET', bookingKey, 'qty') or '0')
            local stockKey = 'event:' .. eventId .. ':stock'

            -- Переводим в EXPIRED, возвращаем остаток и удаляем из ZSET
            redis.call('HSET', bookingKey, 'status', 'EXPIRED')
            redis.call('INCRBY', stockKey, qty)
            redis.call('ZREM', expZsetKey, bookingId)

            return 1
        LUA;

        return (int) $this->redis->eval(
            $luaScript,
            ["booking:{$bookingUuid}", 'booking_expirations', $bookingUuid],
            2
        ) === 1;
    }
}
```

---

### Компромиссы, отказоустойчивость и вопросы интервьюера (Trade-offs)

* **Что произойдет, если мастер-нода Redis упадет?**
  * Включаем персистентность **AOF (`appendfsync everysec`)** + репликацию Master-Replica с автоматическим фейловером (Redis Sentinel / Cluster).
  * Для защиты от потери последней 1 секунды данных при жестком сбое питания реализуем процедуру прогрева/сверки (**Reconciliation**): при старте сервиса остатки в Redis пересчитываются из транзакционной таблицы БД (`total_tickets - COUNT(bookings WHERE status IN ('PENDING_PAYMENT', 'PAID'))`).
* **Почему для очереди истечения броней выбран `Redis ZSET`, а не `Keyspace Notifications` (события истечения ключей Redis)?**
  * Redis Pub/Sub для Keyspace Notifications работает по принципу **At-most-once** («отправил и забыл»): если PHP-воркер перезагружался в момент истечения ключа, событие о сгорании брони будет безвозвратно потеряно, и билет «зависнет» навсегда. Хранение времени истечения в `ZSET` гарантирует, что воркер рано или поздно вычитает все ключи со score `< now()` и обработает их с надежностью **At-least-once**.


---

## System Design кейс: Мультитенантный биллинг и кошелёк (Billing & Wallet System)

Практический разбор архитектурной задачи уровня Senior/Staff на стеке PHP + PostgreSQL/MySQL, проверяющий умение проектировать финансовые системы со строгой согласованностью (ACID), бухгалтерским учётом и изоляцией данных клиентов.

---

### Требования и ограничения (Requirements)

* **Функциональные:**
  * Поддержка множества тенантов (компаний/мерчантов), у каждого — свои счета в разных валютах (`BYN`, `USD`, `EUR`).
  * Операции: пополнение (Deposit), списание (Charge), перевод между счетами (Transfer), холд/заморозка средств (Hold -> Capture / Release) и возврат (Refund).
  * Полная аудируемость: любое изменение баланса должно быть доказуемо историей транзакций.
* **Нефункциональные:**
  * **Zero Lost Money / Strict Consistency:** Никакого eventual consistency для балансов — только строгий ACID.
  * **Идемпотентность:** Повторный запрос с тем же `Idempotency-Key` обязан вернуть результат первой операции без повторного списания.
  * **Мультитенантная изоляция:** Полное исключение утечки данных между тенантами на уровне архитектуры и БД.
  * **Нагрузка:** 1 000–2 000 финансово-значимых транзакций в секунду, пики на отдельных горячих счетах (например, мастер-счёт платформы, куда падают комиссии).

---

### Визуальная схема, Capacity Estimation и Эволюция

* **Capacity Estimation (за 30 сек):**
  * **Трафик:** 2 000 TPS (запись) $\implies 4\,000\text{ INSERT/s} $ в `ledger_entries` (по 2 проводки: `DEBIT` и `CREDIT`).
  * **Диск (PostgreSQL):** $2\,000\text{ транзакций/с} \times 10^5\text{ сек/день} \approx 200\text{ млн транзакций/день} \approx \mathbf{60\text{ ГБ/день}} $ $\implies $ обязательное партиционирование `ledger_entries` по месяцам/дням.
* **Эволюция архитектуры:**
  * *До 200 TPS:* Один инстанс PostgreSQL + `SELECT ... FOR UPDATE` с сортировкой ID счетов (`ORDER BY id ASC`).
  * *2 000+ TPS с горячими счетами:* Добавляем **Account Sharding** (разбиение счёта комиссий платформы на N субсчетов) и партиционирование таблицы проводок.

```text
[ Внутренние сервисы / Платежные шлюзы (Idempotency-Key) ]
                             │
                             ▼
            ┌─────────────────────────────────┐
            │    Billing API (FrankenPHP)     │
            └────────────────┬────────────────┘
                             │ ACID-транзакция (SET LOCAL tenant_id для RLS)
                             ▼
┌─────────────────────────────────────────────────────────┐
│ PostgreSQL Primary + PgBouncer (Transaction Pooling)    │
│  ├─ 1. INSERT ledger_transactions (ON CONFLICT DO NOTHING)│
│  ├─ 2. SELECT accounts ... ORDER BY id ASC FOR UPDATE   │ ◄── Защита от Deadlock
│  ├─ 3. INSERT ledger_entries (DEBIT / CREDIT, append-only)│
│  ├─ 4. UPDATE accounts.balance (субсчета для Hot Account)│
│  └─ 5. INSERT outbox_messages ──► Kafka (Вебхуки/Отчеты)│
└─────────────────────────────────────────────────────────┘
```

---

### Модель данных: Double-Entry Bookkeeping (Двойная запись)

Главное правило финансового системного дизайна: **нельзя просто хранить колонку `balance` и делать `UPDATE accounts SET balance = balance - 100` без неизменяемого реестра (Ledger)**.

Используем принцип **двойной бухгалтерской записи**:
* У каждой операции есть **Дебет** (откуда ушли деньги) и **Кредит** (куда пришли деньги). Сумма всех проводок в рамках одной транзакции всегда равна **0** (в минимальных единицах валюты — копейках/центах, `BIGINT`, никакого `FLOAT`!).
* **Ключевые таблицы (с обязательным `tenant_id` в каждой):**
  1. `accounts (id, tenant_id, owner_id, currency, balance, hold_balance, version)` — материализованный текущий срез баланса для быстрого чтения и блокировок.
  2. `ledger_transactions (id, tenant_id, idempotency_key, type, status, created_at)` — заголовок финансовой транзакции (`UNIQUE (tenant_id, idempotency_key)`).
  3. `ledger_entries (id, tenant_id, transaction_id, account_id, amount_minor, direction, created_at)` — неизменяемые (`append-only`) проводки (`DEBIT` / `CREDIT`).
  4. `outbox_messages` — таблица для паттерна Transactional Outbox (уведомления, Webhook-запросы, аналитика).

---

### Пошаговый разбор критических узлов (Deep Dive)

#### Узел А. Мультитенантная изоляция (Tenant Isolation)
* **Уровень приложения (PHP):** Middleware извлекает `tenant_id` из JWT/API-ключа и помещает его в `TenantContext`. Все репозитории обязаны принимать `TenantId` в сигнатурах методов (никакого скрытого глобального состояния, которое может протечь в Swoole/FrankenPHP).
* **Уровень БД (PostgreSQL Row-Level Security — RLS):** В качестве второго рубежа обороны включаем политики **RLS** (`CREATE POLICY tenant_isolation ON accounts USING (tenant_id = current_setting('app.current_tenant_id')::uuid)`), устанавливая переменную сессии внутри транзакции через `SET LOCAL app.current_tenant_id = '...'`. Даже если разработчик забудет `WHERE tenant_id = ?`, БД не отдаст чужие строки.

#### Узел Б. Переводы и защита от Deadlocks (Lock Ordering)
При переводе средств со счёта А на счёт Б необходимо заблокировать оба счёта (`SELECT ... FOR UPDATE`), чтобы проверить баланс и исключить гонку:
1. **Сортировка ID счетов:** Перед блокировкой всегда сортируем `account_id` в лексикографическом/числовом порядке (`sort($accountIds)`). Если счёт А переводит Б и одновременно Б переводит А, обе транзакции сначала заблокируют счёт с меньшим ID — **Deadlock математически невозможен**.
2. **Холдирование (Two-Step Payment: Hold -> Capture / Release):** При оплате заказа сначала увеличиваем `hold_balance` (проверяя `balance - hold_balance >= amount`), а после подтверждения от внешнего шлюза списываем оба поля (`balance -= amount`, `hold_balance -= amount`).

#### Узел В. Проблема «Горячего счёта» (Hot Account Contention)
* **Проблема:** Если 1 000 пользователей в секунду покупают товары и с каждой покупки 5% комиссии падает на один общий счёт платформы (`platform_revenue_account`), все 1 000 транзакций выстроятся в очередь на блокировку `FOR UPDATE` одной строки этого счёта, и пропускная способность упадёт до ~50–100 TPS.
* **Решение — Шардирование горячего счёта (Account Sharding / Sub-accounts):**
  * Системный счёт платформы разбивается на N субсчетов (например, `platform_revenue_0` ... `platform_revenue_15`).
  * При начислении комиссии PHP-код выбирает случайный бакет `random_int(0, 15)`, распределяя конкуренцию по блокировкам в 16 раз.
  * Итоговый баланс платформы вычисляется как `SUM(balance)` по всем 16 субсчетам (или периодически консолидируется фоновым воркером).

---

### Реализация ядра перевода на PHP 8.2+ и PDO

```php
<?php

declare(strict_types=1);

final readonly class WalletTransferService
{
    public function __construct(private \PDO $pdo) {}

    public function transfer(
        string $tenantId,
        string $idempotencyKey,
        string $fromAccountId,
        string $toAccountId,
        int $amountMinor,
    ): string {
        if ($amountMinor <= 0 || $fromAccountId === $toAccountId) {
            throw new \InvalidArgumentException('Некорректные параметры перевода.');
        }

        $this->pdo->beginTransaction();
        try {
            // 1. Включаем изоляцию на уровне PostgreSQL RLS для текущей транзакции
            $this->pdo->exec('SET LOCAL app.current_tenant_id = ' . $this->pdo->quote($tenantId));

            // 2. Проверка идемпотентности через уникальный индекс (tenant_id, idempotency_key)
            $txId = $this->generateUuidV7();
            $stmt = $this->pdo->prepare(
                'INSERT INTO ledger_transactions (id, tenant_id, idempotency_key, type, status)
                 VALUES (:id, :tenant, :key, :type, :status)
                 ON CONFLICT (tenant_id, idempotency_key) DO NOTHING'
            );
            $stmt->execute([
                'id'     => $txId,
                'tenant' => $tenantId,
                'key'    => $idempotencyKey,
                'type'   => 'TRANSFER',
                'status' => 'COMPLETED',
            ]);

            if ($stmt->rowCount() === 0) {
                // Дубликат: возвращаем ID уже проведенной транзакции
                $existing = $this->pdo->prepare(
                    'SELECT id FROM ledger_transactions WHERE tenant_id = :tenant AND idempotency_key = :key'
                );
                $existing->execute(['tenant' => $tenantId, 'key' => $idempotencyKey]);
                $this->pdo->commit();
                return (string) $existing->fetchColumn();
            }

            // 3. Детерминированная блокировка счетов по возрастанию ID (защита от Deadlock)
            $sortedIds = [$fromAccountId, $toAccountId];
            sort($sortedIds);

            $lockStmt = $this->pdo->prepare(
                'SELECT id, currency, balance, hold_balance FROM accounts
                 WHERE id IN (:id1, :id2) ORDER BY id ASC FOR UPDATE'
            );
            $lockStmt->execute(['id1' => $sortedIds[0], 'id2' => $sortedIds[1]]);
            $accounts = $lockStmt->fetchAll(\PDO::FETCH_UNIQUE | \PDO::FETCH_ASSOC);

            $from = $accounts[$fromAccountId] ?? throw new \DomainException('Счёт списания не найден.');
            $to   = $accounts[$toAccountId]   ?? throw new \DomainException('Счёт зачисления не найден.');

            if ($from['currency'] !== $to['currency']) {
                throw new \DomainException('Валюты счетов не совпадают.');
            }
            if (($from['balance'] - $from['hold_balance']) < $amountMinor) {
                throw new \DomainException('Недостаточно доступных средств.');
            }

            // 4. Запись парных бухгалтерских проводок (Double-Entry) и обновление среза баланса
            $entryStmt = $this->pdo->prepare(
                'INSERT INTO ledger_entries (id, tenant_id, transaction_id, account_id, amount_minor, direction)
                 VALUES (:id, :tenant, :tx, :acc, :amount, :dir)'
            );
            $entryStmt->execute(['id' => $this->generateUuidV7(), 'tenant' => $tenantId, 'tx' => $txId, 'acc' => $fromAccountId, 'amount' => -$amountMinor, 'dir' => 'DEBIT']);
            $entryStmt->execute(['id' => $this->generateUuidV7(), 'tenant' => $tenantId, 'tx' => $txId, 'acc' => $toAccountId,   'amount' => $amountMinor,  'dir' => 'CREDIT']);

            $this->pdo->prepare('UPDATE accounts SET balance = balance - :amt, version = version + 1 WHERE id = :id')
                ->execute(['amt' => $amountMinor, 'id' => $fromAccountId]);
            $this->pdo->prepare('UPDATE accounts SET balance = balance + :amt, version = version + 1 WHERE id = :id')
                ->execute(['amt' => $amountMinor, 'id' => $toAccountId]);

            $this->pdo->commit();
            return $txId;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    private function generateUuidV7(): string
    {
        return bin2hex(random_bytes(16)); // В продакшене: symfony/uid Uuid::v7()->toRfc4122()
    }
}
```

---

### Масштабирование и эксплуатация (Trade-offs)

* **Партиционирование `ledger_entries`:** Таблица проводок растёт бесконечно (сотни миллионов строк). Партиционируем её декларативно по `RANGE (created_at)` (по месяцам) или `HASH (tenant_id)` — это удерживает активные индексы в RAM и ускоряет формирование выписок.
* **Шардирование по тенантам:** При росте свыше одного кластера БД тенанты легко разносятся по разным физическим шардам (по ключу `tenant_id` через Citus или роутинг на уровне приложения), так как переводы между разными тенантами обычно не требуются.
* **Ночная сверка (Reconciliation Job):** Фоновый аудиторский скрипт раз в сутки сверяет `accounts.balance` с суммой проводок `SELECT SUM(amount_minor) FROM ledger_entries WHERE account_id = ?`, гарантируя отсутствие расхождений.


---

## System Design кейс: Распределённый планировщик отложенных задач (Delayed Job Scheduler)

Практический разбор архитектурной задачи уровня Senior на стеке PHP + PostgreSQL + Redis + Kafka/RabbitMQ, проверяющий умение проектировать отказоустойчивое отложенное выполнение задач на миллионы записей с высокой точностью срабатывания, защитой от дублей и горизонтальным масштабированием воркеров.

---

### Требования и ограничения (Requirements)

* **Функциональные:**
  * Постановка задачи на выполнение в конкретный момент времени (`run_at`: через 5 секунд, 2 часа или 30 дней).
  * Поддержка периодических задач (Cron-расписания) и одноразовых отложенных триггеров (напоминания, отмена неоплаченных заказов, ретраи Webhook-запросов).
  * Возможность отменить (`cancel`) или перенести (`reschedule`) запланированную задачу до её старта.
  * Гарантия **At-least-once** + **Идемпотентность** (задача не должна потеряться при падении воркера, а два воркера не должны выполнить её одновременно).
* **Нефункциональные:**
  * **Масштаб:** До **50 миллионов** активных отложенных задач в хранилище одновременно; пиковая скорость запуска — до **5 000 задач/сек**.
  * **Точность (Latency):** Задержка между наступлением `run_at` и реальным началом выполнения — не более **1–2 секунд**.
  * **Горизонтальное масштабирование:** Десятки параллельных нод планировщика без единой точки отказа (No SPOF).

---

### Визуальная схема, Capacity Estimation и Эволюция

* **Capacity Estimation (за 30 сек):**
  * **Хранилище БД:** $50 \times 10^6\text{ задач} \times 1\text{ КБ} \approx \mathbf{50\text{ ГБ}} $ на диске PostgreSQL.
  * **Горячее окно (Redis):** В `ZSET` загружаем только задачи ближайших 5 минут (~ 1.5 млн ID по $64\text{ байта} \approx \mathbf{100\text{ МБ RAM}} $), шардируя по 16 бакетам (`~310 ops/sec` на бакет).
* **Эволюция архитектуры:**
  * *До 10 000 задач:* Достаточно стандартных отложенных очередей фреймворка (`Job::dispatch()->delay(...)` в Laravel Horizon / `DelayStamp` в Symfony Messenger).
  * *50 млн задач и 5 000/сек:* Переходим на двухуровневое хранилище (**PostgreSQL партиции + Redis ZSET**).

```text
[ API постановки задачи ]
     │
     ├─► (run_at > 5 мин) ──► ┌─────────────────────────────────────┐
     │                        │ PostgreSQL (партиции по run_at)    │
     │                        └──────────────────┬──────────────────┘
     │                                           │ Feeder (FOR UPDATE SKIP LOCKED
     │                                           │ раз в 10 сек забирает окно 5 мин)
     └─► (Fast-Path <= 5 мин) ───────────────────▼
                              ┌─────────────────────────────────────┐
                              │ Redis ZSET (16 бакетов: due + inflight)│
                              └──────────────────┬──────────────────┘
                                                 │ Poller (Lua ZRANGEBYSCORE + ZREM)
                                                 ▼
                              ┌─────────────────────────────────────┐
                              │   Kafka / RabbitMQ (Шины исполнения) │
                              └──────────────────┬──────────────────┘
                                                 │
                                                 ▼
                              ┌─────────────────────────────────────┐
                              │ PHP Workers (Атомарный захват в БД) │
                              └─────────────────────────────────────┘
```

---

### Почему не подходят наивные решения

1. **Одиночный `cron` + `SELECT * FROM jobs WHERE run_at <= NOW()`:**
   * При запуске нескольких инстансов планировщика возникает гонка (несколько воркеров вычитают одни и те же строки) либо блокировка всей таблицы. Минимальный шаг системного `cron` — 1 минута, что нарушает требование задержки в 1–2 секунды.
2. **Delayed-очереди в RabbitMQ (`x-delayed-message` / TTL + DLX) или чистый Redis `ZSET` на 50 млн записей:**
   * В RabbitMQ плагин `x-delayed-message` хранит все отложенные сообщения в одной таблице Mnesia на одной ноде — при миллионах задач RAM заканчивается.
   * В Redis хранение 50 млн тяжелых JSON-данных (payload) в оперативной памяти стоит дорого, а при жестком рестарте без AOF часть задач может потеряться.

---

### Двухуровневая гибридная архитектура (Two-Tier Storage)

Оптимальное решение для Senior System Design — разделение **холодного долговременного хранилища (БД)** и **горячего окна выполнения (Redis)**:

1. **Уровень 1. Персистентное хранилище (PostgreSQL, партиционированная таблица `scheduled_jobs`):**
   * Хранит **все** задачи (на дни, недели и месяцы вперёд) и их полные JSON-данные (payload).
   * Таблица партиционируется по времени (`RANGE (run_at)` — например, по дням или часам). Прошедшие партиции удаляются мгновенно через `DROP TABLE`, не нагружая `VACUUM`.
2. **Уровень 2. Горячее окно (Redis `Sorted Set` — шардированный по бакетам):**
   * В Redis загружаются **только задачи ближайших 5–10 минут** (`run_at <= NOW() + 5 min`), причём в `ZSET` хранятся только компактные `job_id` (16–36 байт), а `score` = Unix timestamp запуска.
   * Чтобы избежать «горячего ключа» (Hot Key) на 5 000 RPS, задачи распределяются по `N` шардам/бакетам (`scheduler:bucket:0` ... `scheduler:bucket:15` по хешу `crc32(job_id) % 16`).
3. **Уровень 3. Три типа PHP-компонентов (FrankenPHP / RoadRunner / CLI-демоны):**
   * **Feeder (Наполнитель):** Раз в 10–30 секунд забирает из PostgreSQL задачи, попадающие в ближайшее 5-минутное окно, и перекладывает их `job_id` в Redis `ZSET` (помечая в БД статусом `QUEUED_IN_REDIS`).
   * **Poller / Dispatcher (Диспетчер):** Непрерывно опрашивает свой набор бакетов Redis через **атомарный Lua-скрипт**, забирает созревшие задачи (`score <= now`) и публикует их в брокер исполнения (**Apache Kafka** или **RabbitMQ**).
   * **Execution Workers (Исполнители):** Обычные консьюмеры очередей, выполняющие бизнес-логику с проверкой статуса в БД (идемпотентность).

---

### Пошаговый разбор критических узлов (Deep Dive)

#### Узел А. Безопасная выборка из PostgreSQL (`FOR UPDATE SKIP LOCKED`)
Несколько экземпляров **Feeder** могут работать параллельно. Чтобы они не блокировали друг друга и не забирали одни и те же задачи в Redis, используем конструкцию `FOR UPDATE SKIP LOCKED`:

```sql no-verify
WITH batch AS (
    SELECT id
    FROM scheduled_jobs
    WHERE status = 'SCHEDULED'
      AND run_at <= NOW() + INTERVAL '5 minutes'
    ORDER BY run_at ASC
    LIMIT 1000
    FOR UPDATE SKIP LOCKED
)
UPDATE scheduled_jobs sj
SET status = 'ENQUEUED', updated_at = NOW()
FROM batch
WHERE sj.id = batch.id
RETURNING sj.id, EXTRACT(EPOCH FROM sj.run_at)::bigint AS run_at_ts;
```
* **Почему это эффективно:** Каждый Feeder мгновенно пропускает строки, уже заблокированные соседним процессом (`SKIP LOCKED`), не тратя время на ожидание блокировок.

#### Узел Б. Атомарный захват созревших задач из Redis (Lua-скрипт)
Обычный `ZRANGEBYSCORE` + `ZREM` в PHP неатомарен: два диспетчера прочитают один `job_id` и дважды отправят задачу в Kafka. Используем Lua-скрипт, который за один шаг читает батч, удаляет его из `ZSET` и кладёт в временный список `processing` (для защиты от падения диспетчера до отправки в брокер):

```php
<?php

declare(strict_types=1);

final readonly class RedisSchedulerPoller
{
    public function __construct(private \Redis $redis) {}

    /**
     * Атомарно извлекает созревшие задачи из бакета Redis и перемещает их
     * в страховочный ZSET (in-flight) на случай падения диспетчера.
     *
     * @return string[] Список UUID задач для отправки в брокер
     */
    public function claimDueJobs(int $bucketId, int $nowTs, int $batchSize = 200, int $leaseSec = 30): array
    {
        $luaScript = <<<'LUA'
            local dueKey      = KEYS[1]
            local inFlightKey = KEYS[2]
            local now         = tonumber(ARGV[1])
            local limit       = tonumber(ARGV[2])
            local leaseUntil  = now + tonumber(ARGV[3])

            local jobs = redis.call('ZRANGEBYSCORE', dueKey, '-inf', now, 'LIMIT', 0, limit)
            if #jobs == 0 then
                return {}
            end

            for _, jobId in ipairs(jobs) do
                redis.call('ZREM', dueKey, jobId)
                redis.call('ZADD', inFlightKey, leaseUntil, jobId)
            end

            return jobs
        LUA;

        /** @var string[]|false $claimed */
        $claimed = $this->redis->eval(
            $luaScript,
            [
                "scheduler:due:{$bucketId}",
                "scheduler:inflight:{$bucketId}",
                $nowTs,
                $batchSize,
                $leaseSec,
            ],
            2
        );

        return is_array($claimed) ? $claimed : [];
    }

    public function ackDispatched(int $bucketId, string $jobId): void
    {
        $this->redis->zRem("scheduler:inflight:{$bucketId}", $jobId);
    }
}
```

#### Узел В. Отмена задачи (`Cancel`) и защита от «Зомби-задач»
* **Отмена задачи до запуска:** Если задача ещё в статусе `SCHEDULED` в PostgreSQL, достаточно сделать `UPDATE scheduled_jobs SET status = 'CANCELLED' WHERE id = :id AND status = 'SCHEDULED'`. Если она уже попала в Redis (`ENQUEUED`), дополнительно вызываем `ZREM scheduler:due:{bucket} {job_id}`.
* **Финальный барьер идемпотентности на воркере:** Даже если задача успела проскочить в Kafka за миллисекунду до отмены, воркер перед исполнением делает атомарный захват в PostgreSQL:
  ```sql
  UPDATE scheduled_jobs
  SET status = 'RUNNING', started_at = NOW(), attempts = attempts + 1
  WHERE id = :id AND status = 'ENQUEUED'
  RETURNING payload;
  ```
  Если вернулось `0` строк (задача отменена или уже запущена другим воркером) — воркер просто подтверждает сообщение (`ACK`) и ничего не делает.
* **Восстановление зависших задач (Reaper / Janitor):** Отдельный фоновый процесс раз в 15 секунд проверяет `scheduler:inflight:{bucket}` (где `score < NOW()`) и возвращает потерянные при падении диспетчера `job_id` обратно в `scheduler:due:{bucket}`, а также сбрасывает в БД задачи, застрявшие в статусе `RUNNING` дольше `timeout_at`.

---

### Масштабирование и компромиссы (Trade-offs)

* **Что если Redis полностью очистится при аварии?**
  * Поскольку источником истины (Source of Truth) является PostgreSQL, восстанавливающий скрипт переводит задачи со статусом `ENQUEUED` и `run_at <= NOW() + 5 min` обратно в `SCHEDULED` — через 10 секунд Feeder заново наполнит Redis без потери ни одной задачи.
* **Что если задача ставится на выполнение «через 2 секунды» (не попадает в цикл Feeder раз в 10 секунд)?**
  * **Fast-Path (Горячий путь):** При создании задачи через API проверяем: если `run_at <= NOW() + 5 minutes`, пишем её в PostgreSQL сразу со статусом `ENQUEUED` и в `afterCommit` (после фиксации транзакции) напрямую добавляем `job_id` в Redis `ZSET`, минуя ожидание Feeder-воркера.
* **Периодические задачи (Cron):**
  * После успешного выполнения очередной итерации Cron-задачи воркер в той же транзакции вычисляет следующее время запуска (`next_run_at`) и планирует новый экземпляр задачи с детерминированным ключом идемпотентности `cron:{task_name}:{next_run_timestamp}` — это исключает дублирование периодических запусков при ретраях.


---

## System Design кейс: Система массовых и транзакционных уведомлений (Notification System)

Практический разбор архитектурной задачи уровня Senior на стеке PHP + Kafka/RabbitMQ + Redis + PostgreSQL/ClickHouse, проверяющий умение разделять трафик по приоритетам, защищать внешние провайдеры (SMS, Push, Email, Telegram) от перегрузки через Rate Limiting и Circuit Breaker, обеспечивать идемпотентность и управлять пользовательскими настройками.

---

### Требования и ограничения (Requirements)

* **Функциональные:**
  * Поддержка множества каналов доставки: **Push** (FCM / APNs), **Email** (SES / Mailgun / SMTP), **SMS** (Twilio / локальные шлюзы), **Telegram / Webhooks**.
  * Два принципиально разных типа трафика:
    1. **Транзакционные уведомления (High Priority):** коды 2FA/OTP, подтверждения оплаты, сброс пароля.
    2. **Массовые маркетинговые рассылки (Bulk / Low Priority):** акции, дайджесты на 5–10 млн пользователей за раз.
  * Шаблонизация с локализацией (`ru`, `en`, `be`), управление настройками пользователя (User Preferences: «не слать маркетинг ночью», отписка в 1 клик) и трекинг статусов (`QUEUED`, `SENT`, `DELIVERED`, `FAILED`, `BOUNCED`).
* **Нефункциональные:**
  * **SLA по задержке:** Транзакционные (OTP) — доставка провайдеру за **< 1–2 секунды**; массовые рассылки — допускается завершение за 15–30 минут без деградации OTP.
  * **Нагрузка:** Пики до **10 000 уведомлений/сек** при запуске крупной маркетинговой кампании.
  * **Надёжность:** Никаких дубликатов (пользователь не должен получить 3 одинаковых SMS об оплате) и строгий контроль бюджета на платные каналы (SMS).

---

### Визуальная схема, Capacity Estimation и Эволюция

* **Capacity Estimation (за 30 сек):**
  * **Пиковый трафик:** 10 000 уведомлений/сек при старте массовой рассылки на 5 млн человек (завершится за ~ 8.5 минут).
  * **Логи доставки:** При 50 млн отправок/день (~ 500 байт/запись) ≈ 25 ГБ/день $\implies $ оперативные 7 дней в PostgreSQL (175 ГБ), долгая история в **ClickHouse** (~ 2 ГБ/день после сжатия).
* **Эволюция архитектуры:**
  * *До 50 уведомлений/сек:* Обычные очереди Laravel/Symfony с разделением на две очереди (`high` и `default`).
  * *10 000+ уведомлений/сек:* Полная изоляция пулов воркеров (**Bulkhead**), пакетное разворачивание рассылок (Keyset Pagination) и **Token Bucket Rate Limiter** на внешних провайдеров.

```text
[ Внутренние сервисы / Kafka события ] ──► [ Notification API (Idempotency-Key) ]
                                                        │
                        ┌───────────────────────────────┴───────────────────────────────┐
                        ▼ (OTP, Платежи: < 1 сек)                                       ▼ (Рассылки: 5 млн чел.)
         ┌─────────────────────────────┐                                 ┌─────────────────────────────┐
         │  High-Priority Queue (OTP)  │                                 │  Bulk Queue (Marketing)     │
         └──────────────┬──────────────┘                                 └──────────────┬──────────────┘
                        │ Быстрые воркеры (без Rate Limit)                              │ Воркеры + Quiet Hours + Cap
                        └───────────────────────────────┬───────────────────────────────┘
                                                        ▼
                                     ┌─────────────────────────────────────┐
                                     │ Channel Adapters (Rate Limit + CB)  │
                                     │  ├─ Push (FCM/APNs) ──► Fallback SMS│
                                     │  ├─ SMS (Provider A ──► Provider B) │
                                     │  └─ Email / Telegram                │
                                     └──────────────────┬──────────────────┘
                                                        │ Статусы доставки (Webhooks)
                                                        ▼
                                     ┌─────────────────────────────────────┐
                                     │ PostgreSQL (7 дней) + ClickHouse    │
                                     └─────────────────────────────────────┘
```

---

### High-Level архитектура решения

Главная архитектурная ошибка в системах уведомлений — отправлять транзакционные коды 2FA и массовые рассылки в **одну общую очередь**. Маркетинговая кампания на 5 млн писем забьёт очередь на полчаса, и коды входа перестанут приходить вовремя.

#### Компоненты системы:
1. **Notification API & Ingestion Service (FrankenPHP / RoadRunner):**
   * Принимает запросы от внутренних сервисов (`POST /v1/notifications/send` с обязательным `Idempotency-Key`) или слушает доменные события из **Apache Kafka** (`OrderPaid`, `UserRegistered`).
   * Проводит базовую валидацию, обогащает запрос контактами и настройками пользователя (кэш в Redis) и маршрутизирует в раздельные топики/очереди.
2. **Изолированные очереди по приоритетам и каналам (Bulkhead Pattern):**
   * **Топики высокого приоритета (`notif.high.sms`, `notif.high.push`, `notif.high.email`):** обслуживаются выделенным пулом быстрых PHP-воркеров с высоким `prefetch` и минимальными таймаутами.
   * **Топики массовых рассылок (`notif.bulk.email`, `notif.bulk.push`):** отдельный пул воркеров с ограничением скорости (Rate Limiter), чтобы не превысить квоты SMTP/FCM и не положить собственные БД при переходе пользователей по ссылкам из рассылки.
3. **Campaign Fan-out Service (Сервис разворачивания рассылок):**
   * При старте рассылки на 5 млн человек не грузит всех в RAM, а потоково читает сегмент аудитории батчами (Keyset Pagination `WHERE id > last_id LIMIT 5000`) и публикует задачи в `notif.bulk.*`.
4. **Channel Workers (Адаптеры провайдеров + Fallback):**
   * Инкапсулируют работу со сторонними SDK (паттерн **Strategy / Adapter**), применяют Rate Limiter, Circuit Breaker и при падении основного SMS-провайдера переключаются на резервного.
5. **Хранилище статусов и аналитики:**
   * **Redis:** Дедупликация (`Idempotency-Key`), счетчики Rate Limiter, кэш шаблонов и настроек подписок.
   * **PostgreSQL (партиционированная по дням) / ClickHouse:** Лог отправки и статусы доставки (Delivery Receipts от провайдеров).

---

### Пошаговый разбор критических узлов (Deep Dive)

#### Узел А. Контроль частоты (User Frequency Capping) и тихие часы (Quiet Hours)
* **Quiet Hours:** Если маркетинговое Push-уведомление попало в воркер в 03:00 по локальному часовому поясу пользователя (`Europe/Minsk`), воркер не отбрасывает его, а перекладывает в отложенный планировщик (см. кейс «Распределённый планировщик отложенных задач») на 09:00 утра пользователя. Транзакционные уведомления (2FA, списание денег) игнорируют тихие часы.
* **Frequency Capping (Защита от спама):** Ограничение «не более 3 промо-уведомлений в сутки на пользователя» реализуется в Redis через атомарный счетчик `INCR cap:promo:{user_id}:{YYYY-MM-DD}` с `EXPIRE 86400`.

#### Узел Б. Защита внешних провайдеров и квот (Distributed Rate Limiter)
Платные SMS-шлюзы и API Push-уведомлений имеют жёсткие лимиты (например, не более 100 запросов/сек) и возвращают `HTTP 429 Too Many Requests`.
* Используем **Sliding Window / Token Bucket Rate Limiter** на Redis Lua перед вызовом внешнего HTTP-клиента. Если лимит исчерпан — воркер делает небольшую паузу или возвращает сообщение в очередь с короткой задержкой.

#### Узел В. Отказоустойчивость провайдеров и Smart Fallback
* **Circuit Breaker + Fallback:** Если основной SMS-провайдер (Provider A) выдаёт > 50% ошибок `5xx` или таймаутов за 15 секунд, Circuit Breaker переходит в `OPEN`, и PHP-воркер автоматически переключается на резервного провайдера (Provider B).
* **Каскадная доставка (Omnichannel Fallback) для критичных OTP:** Если в течение 15 секунд клиентское приложение не прислало подтверждение получения Push-кода, система автоматически отправляет резервное SMS (экономит до 70% бюджета на SMS по сравнению с отправкой SMS всем подряд).

---

### Реализация диспетчера каналов с идемпотентностью и Fallback (PHP 8.2+)

```php
<?php

declare(strict_types=1);

enum NotificationPriority: string
{
    case High = 'high'; // OTP, платежи, безопасность
    case Bulk = 'bulk'; // Маркетинг, дайджесты
}

interface ChannelProviderInterface
{
    public function getName(): string;
    public function send(string $recipient, string $message): string; // Возвращает external_id провайдера
}

final readonly class SmsDispatcherService
{
    /**
     * @param ChannelProviderInterface[] $providers Упорядоченный список: [PrimaryProvider, FallbackProvider]
     */
    public function __construct(
        private \Redis $redis,
        private array $providers,
        private CircuitBreakerInterface $circuitBreaker,
        private RateLimiterInterface $rateLimiter,
    ) {}

    public function dispatch(
        string $idempotencyKey,
        string $phone,
        string $text,
        NotificationPriority $priority,
    ): string {
        // 1. Атомарная проверка идемпотентности (защита от двойного списания бюджета на SMS)
        $lockKey = "notif:sms:idemp:{$idempotencyKey}";
        if (!$this->redis->set($lockKey, 'PROCESSING', ['NX', 'EX' => 86400])) {
            $status = $this->redis->get($lockKey);
            if ($status !== 'PROCESSING' && $status !== false) {
                return (string) $status; // Возвращаем уже сохранённый external_id провайдера
            }
            throw new \RuntimeException('Уведомление уже находится в процессе отправки.');
        }

        try {
            // 2. Перебор провайдеров с учётом Circuit Breaker и Rate Limiter
            foreach ($this->providers as $provider) {
                $providerName = $provider->getName();

                if ($this->circuitBreaker->isOpen($providerName)) {
                    continue; // Провайдер в аварии — мгновенно переключаемся на резервный
                }

                // Для Bulk-трафика строго соблюдаем квоту RPS; для High (OTP) — пропускаем вне очереди
                if ($priority === NotificationPriority::Bulk && !$this->rateLimiter->acquire("sms:{$providerName}", 100)) {
                    throw new RetryLaterException("Превышен лимит RPS для {$providerName}");
                }

                try {
                    $externalId = $provider->send($phone, $text);
                    $this->circuitBreaker->recordSuccess($providerName);

                    // Фиксируем успешный external_id в ключе идемпотентности
                    $this->redis->setex($lockKey, 86400, $externalId);
                    return $externalId;
                } catch (\Throwable $e) {
                    $this->circuitBreaker->recordFailure($providerName);
                    // Пробуем следующего провайдера из списка
                }
            }

            throw new \RuntimeException('Все SMS-провайдеры недоступны.');
        } catch (\Throwable $e) {
            // Удаляем ключ блокировки при неуспешной попытке, чтобы ретрай воркера смог повторить отправку
            $this->redis->del($lockKey);
            throw $e;
        }
    }
}
```

---

### Компромиссы, масштабирование и вопросы интервьюера (Trade-offs)

* **Где хранить миллионы записей логов отправки (`notification_logs`)?**
  * Хранение миллиардов строк истории отправки в основной транзакционной PostgreSQL быстро забьёт диск и замедлит бэкапы.
  * **Решение:** В PostgreSQL храним только оперативный срез за последние 7–14 дней (в таблице с декларативным партиционированием по дням `RANGE (created_at)`), а события о статусах доставки потоково пишем в **ClickHouse** — для мгновенной аналитики конверсии рассылок (`Open Rate`, `Delivery Rate` по провайдерам и странам) и архивного поиска.
* **Что если один и тот же пользователь попал в массовую рассылку дважды (например, при рестарте Campaign Fan-out воркера)?**
  * Детерминированный `Idempotency-Key` формируется как `campaign:{campaign_id}:user:{user_id}:channel:{channel}`. Даже если Fan-out сервис перезапустится и повторно вычитает сегмент аудитории, Redis / БД отсечёт дубликаты за $O(1)$, и ни один пользователь не получит повторное сообщение.
* **Как обрабатывать асинхронные статусы доставки (Webhooks от провайдеров)?**
  * Провайдеры присылают статусы (`DELIVERED`, `UNDELIVERED`, `SPAM_REPORT`) на публичный Webhook-эндпоинт. Воркер обработки Webhook проверяет HMAC-подпись провайдера, складывает событие в Kafka (для обновления аналитики в ClickHouse) и при получении `HARD_BOUNCE` / `UNSUBSCRIBED` автоматически обновляет флаг в таблице `user_notification_preferences`, чтобы больше не тратить деньги на невалидный контакт.


---

## Карта принятия архитектурных решений (System Design Decision Matrix)

Шпаргалка для быстрого выбора архитектурных паттернов, структур данных и инфраструктурных инструментов на секции System Design с учётом компромиссов (Trade-offs).

| Задача / Узкое место | Рекомендуемое решение | Когда НЕ применять | Ключевой компромисс (Trade-off) |
| :--- | :--- | :--- | :--- |
| **Защита от гонок на пике (Flash Sales, 3 000+ RPS)** | **Redis Lua-скрипт** для атомарного резерва в RAM + асинхронная фиксация заказа в БД через брокер. | Если требуется строгая транзакционная проверка сразу по нескольким сложным таблицам БД. | Высочайший RPS (~0.1 мс на операцию), но требуется персистентность AOF и сверка (Reconciliation) с БД при сбоях. |
| **Строгая финансовая согласованность (Биллинг / Кошелёк)** | **Double-Entry Ledger** (`append-only` проводки) + `SELECT ... FOR UPDATE` с сортировкой ID (`ORDER BY id ASC`). | Для некритичных счётчиков (лайки, просмотры), где допустима погрешность. | Гарантия *Zero Lost Money* и полная аудируемость, но пропускная способность ограничена блокировками строк. |
| **Конкуренция за один «горячий» счёт платформы** | **Account Sharding** (разбиение одного счёта на $N$ субсчетов с выбором бакета через `random_int()`). | При обычной нагрузке (< 50–100 TPS на один аккаунт). | Убирает очередь на `FOR UPDATE`, но итоговый баланс требует суммирования (`SUM`) по бакетам или фоновой консолидации. |
| **Гарантированная отправка событий при записи в БД** | **Transactional Outbox** (запись сущности и события в одной локальной транзакции + Relay / CDC Debezium). | Если потеря редких событий допустима (например, метрики кликов). | Исключает проблему *Dual Write* без тяжелых 2PC-транзакций, но добавляет задержку в несколько миллисекунд и требует идемпотентности консьюмера. |
| **Распределённая транзакция между микросервисами** | **Паттерн Saga** (Оркестрация для $\ge 4$ шагов; Хореография для 2–3 шагов) с компенсирующими действиями. | Внутри одного монолита или одной БД, где хватает обычной ACID-транзакции. | Сохраняет слабую связанность сервисов, но усложняет отладку и вводит *Eventual Consistency* (промежуточные состояния). |
| **Сложная маршрутизация задач vs Стриминг событий** | **RabbitMQ** для фоновых джобов, приоритетов и сложного роутинга; **Apache Kafka** для лога событий, аналитики и Replay. | Поднимать Kafka ради 50 фоновых писем в минуту (избыточный оверхед). | RabbitMQ удаляет сообщение после `ACK`; Kafka хранит лог по `offset`, но требует контроля партиций и ребалансировок. |
| **Защита внешнего API от перегрузки и каскадных сбоев** | **Circuit Breaker** (`Closed -> Open -> Half-Open` в Redis) + **Retry с Exponential Backoff + Jitter**. | Для неидемпотентных запросов без ключа идемпотентности (ретрай вызовет дубль). | Быстрый отказ (*Fail Fast*) спасает пул PHP-воркеров от зависания, но требует продуманного fallback-поведения. |
| **Отложенные задачи на миллионы записей (Delayed Jobs)** | **Two-Tier Storage:** PostgreSQL (партиции по времени) для долгого хранения + **Redis ZSET** (шардированный) для окна 5 минут. | Если задач мало (< 10 000) — хватит стандартных отложенных очередей фреймворка. | Экономит RAM (в Redis только ID ближайших задач) и даёт точность ~1 сек, но требует Feeder-воркера. |
| **Смешанный трафик уведомлений (OTP + Маркетинг)** | **Bulkhead Pattern:** раздельные очереди и пулы воркеров для `High` (2FA) и `Bulk` (рассылки) + Rate Limiter на провайдеров. | Если в системе нет массовых рассылок. | Изолирует критичный трафик от деградации при пиках, но требует больше воркеров и мониторинга отдельных очередей. |
| **Высокая нагрузка на чтение (95% Read, сложные фильтры)** | **CQRS:** запись через доменную модель (ORM), чтение через денормализованные Read-модели, **Elasticsearch** или **Redis**. | Простой CRUD, где хватает обычных индексов БД. | Кратно ускоряет выборки и разгружает Master БД, но требует синхронизации Read-моделей. |
| **Пагинация по таблице на 50+ млн строк** | **Keyset / Cursor Pagination** (`WHERE (created_at, id) < (:ts, :id) LIMIT 20`) по составному индексу. | Если пользователю критично прыгать на произвольную 542-ю страницу по номеру. | Стабильная скорость $O(\log N)$ вместо деградации `OFFSET`, но нет случайного доступа по номеру страницы. |
| **Отказ от легаси-монолита без остановки бизнеса** | **Strangler Fig («Душащая фига»):** API Gateway (Nginx/Caddy) + постепенный перенос доменов по Bounded Contexts. | Маленький проект проще и дешевле переписать целиком (*Big Bang*). | Минимальные бизнес-риски при миграции, но временно приходится поддерживать две системы и синхронизацию данных. |
| **Отставание Read-реплик БД (Replication Lag -> 404 после записи)** | **Read-Your-Own-Writes:** sticky-маршрутизация на Master на 3–5 сек после записи (по cookie/Redis) или проверка позиции WAL (`LSN`). | Для публичного каталога и аналитики, где задержка в 1–2 секунды некритична. | Гарантирует консистентность для автора изменений, но временно повышает нагрузку чтения на Master БД. |
| **Защита от падения внешнего API и нагрузка на воркеры PHP-FPM** | Жёсткие таймауты (`connect_timeout` 1с + `timeout` 3с) + **Circuit Breaker** (`symfony/lock` / Redis) + **Token Bucket Rate Limiter**. | Для внутренних синхронных вызовов внутри одного локального процесса. | Предотвращает исчерпание пула `pm.max_children` и каскадный отказ 502/504, но требует продуманного fallback. |
| **Диагностика медленных запросов в микросервисах и очередях** | **OpenTelemetry** (`traceparent` через HTTP и Kafka/RabbitMQ) + **Tail-based Sampling** + метрики **RED** в Prometheus без `user_id` в лейблах. | Писать 100% успешных трейсов без сэмплирования на пике 10 000+ RPS. | Позволяет найти узкий SQL или сервис за секунды без перегрузки TSDB и хранилища трейсов. |
| **Доставка событий в реальном времени (чаты, живые статусы, LLM)** | **SSE** (`X-Accel-Buffering: no`) для однонаправленного стриминга; **Laravel Reverb / Centrifugo** + **Redis Pub/Sub** для двунаправленных WebSockets. | Удерживать тысячи постоянных соединений внутри классических воркеров PHP-FPM. | Мгновенная доставка клиенту без опроса БД, но требует stateful-инфраструктуры и повышения `ulimit -n`. |
| **Интеграция LLM и поиск по базе знаний компании (RAG)** | Очереди / SSE-стриминг + **PostgreSQL `pgvector` (HNSW)** + гибридный поиск (BM25 + векторы) + лимиты токенов в Redis. | Вызывать внешние LLM API синхронно в обычном HTTP-воркере PHP-FPM без таймаутов. | Даёт точные ответы по приватным данным без дообучения модели, но требует контроля задержек и бюджета токенов. |
| **Хранение деревьев категорий и динамических характеристик товаров** | **Adjacency List** (`WITH RECURSIVE`) или `ltree` для деревьев; колонка **`JSONB` + GIN-индекс** вместо EAV для атрибутов. | Классический EAV с 5+ `SELF JOIN` на фильтр или `Nested Sets` при частых вставках. | Быстрая фильтрация по любым характеристикам (`@>`) без взрыва числа таблиц, но требует валидации схемы JSON в PHP. |
| **Защита аккаунтов от фишинга и утечки паролей** | **Passkeys / WebAuthn (FIDO2)** (`web-auth/webauthn-lib`) с привязкой к домену (`rpId`) или Argon2id + MFA. | Для внутренних систем без поддержки биометрии/аппаратных ключей на устройствах. | Полная защита от фишинга и credential stuffing, но требуется продуманный сценарий восстановления доступа при потере устройства. |
