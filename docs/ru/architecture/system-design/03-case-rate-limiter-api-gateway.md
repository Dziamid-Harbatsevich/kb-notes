---
title: "Кейс: Распределённый Rate Limiter и API Gateway"
description: "Распределённый rate limiter защищает нижестоящие сервисы от DDoS-атак, шумных тенантов, брутфорса и каскадных перегрузок с задержкой < 2 ms."
tags: ["architecture", "system-design"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Кейс: Распределённый Rate Limiter и API Gateway

Распределённый rate limiter защищает нижестоящие сервисы от DDoS-атак, «шумных соседей» (noisy tenants), брутфорса при входе и каскадных перегрузок, добавляя при этом **< 2 ms накладных расходов по задержке** на запрос.

---

## Требования и проектные ограничения

* **Функциональные:** применять настраиваемые правила по `user_id`, `tenant_id`, API-ключу или IP (например, `100 req/min` на `/api/orders`, `5 req/min` на `/login`). Возвращать `HTTP 429 Too Many Requests` с заголовками `X-RateLimit-Limit`, `X-RateLimit-Remaining` и `Retry-After`.
* **Нефункциональные:** низкая задержка (`< 2 ms`), распределённая точность на 50+ stateless узлах API-шлюза, высокая доступность (**Fail-Open**, если Redis становится недоступен, чтобы сбой rate limiter никогда не блокировал легитимный платящий трафик).

---

## Сравнение алгоритмов Rate Limiting

| Алгоритм | Принцип работы | Потребление памяти | Плюсы и минусы |
| :--- | :--- | :---: | :--- |
| **Token Bucket** *(индустриальный стандарт)* | Корзина вмещает до $B$ токенов, пополняясь со скоростью $R$ токенов/сек. Каждый запрос тратит 1 токен. | **Сверхнизкое** (2 числа на ключ: `tokens`, `last_refill_ts`). | Допускает **контролируемые всплески трафика (bursts)** до ёмкости $B$, соблюдая среднюю скорость $R$. Используется в AWS, Stripe, Envoy. |
| **Leaky Bucket (Queue)** | Запросы попадают в FIFO-очередь фиксированного размера и обрабатываются с постоянной скоростью $R$. | Низкое (размер очереди / счётчик). | Жёстко сглаживает исходящий трафик; всплески отбрасываются или задерживаются (лучше подходит для сглаживания исходящих Webhook-запросов, чем для интерактивных API). |
| **Fixed Window Counter** | Увеличивает счётчик для текущего временного интервала (`floor(now / 60s)`). | **Сверхнизкое** (1 целое число на ключ). | **Проблема всплесков на границе окна:** пользователь может отправить 100 запросов в `00:59` и 100 в `01:01` — получив **2x от лимита** за 2 секунды. |
| **Sliding Window Log** | Хранит отсортированное множество (`Redis ZSET`) точных меток времени запросов; удаляет записи старше `now - window` и считает оставшиеся. | **Высокое** (хранит метку времени каждого запроса в RAM). | 100% математическая точность без всплесков на границах; дорого при высоких лимитах (`10k req/min`). |
| **Sliding Window Counter** | Взвешенное среднее счётчика предыдущего окна и текущего окна: `prevCount * overlap% + currCount`. | **Сверхнизкое** (2 целых числа на ключ). | Аппроксимирует точность скользящего окна с погрешностью **< 0.003%** и константной памятью $O(1)$ (используется в Cloudflare). |

---

## Распределённые состояния гонки и атомарный Lua-скрипт в Redis

В распределённом кластере выполнение последовательности `GET` $\rightarrow$ `проверка` $\rightarrow$ `SET` в коде приложения создаёт **состояние гонки Time-of-Check to Time-of-Use (TOCTOU)**: два параллельных запроса одновременно считывают `tokens = 1` и оба проходят проверку.

* **Решение:** выполнять весь расчёт Token Bucket **атомарно внутри Redis** с помощью однопоточного **Lua-скрипта** (или `EVALSHA`):

```lua
-- KEYS[1] = rate_limit:{tenant_id}:{route}
-- ARGV[1] = bucket_capacity (e.g., 100)
-- ARGV[2] = refill_rate_per_sec (e.g., 1.66)
-- ARGV[3] = current_unix_timestamp_ms
-- ARGV[4] = requested_tokens (default 1)

local bucket = redis.call('HMGET', KEYS[1], 'tokens', 'last_refill')
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

local capacity = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

if tokens == nil then
    tokens = capacity
    last_refill = now
else
    local elapsed_sec = math.max(0, (now - last_refill) / 1000.0)
    tokens = math.min(capacity, tokens + (elapsed_sec * rate))
    last_refill = now
end

local allowed = 0
if tokens >= requested then
    tokens = tokens - requested
    allowed = 1
end

redis.call('HMSET', KEYS[1], 'tokens', tokens, 'last_refill', last_refill)
-- Set TTL to full refill duration + buffer so inactive keys auto-expire
local ttl = math.ceil((capacity / rate) * 2)
redis.call('EXPIRE', KEYS[1], ttl)

return { allowed, math.floor(tokens) }
```

---

## Оптимизации для высоких нагрузок и защитные механизмы

1. **Динамическая конфигурация правил:** храните политики rate-limit в версионированных YAML/JSON-конфигах, которые пушатся в API Gateway через pub-sub механизм `etcd` / Consul, чтобы дежурные инженеры могли ужесточить лимиты во время инцидента без редеплоя сервисов.
2. **Локальное батчирование в памяти (при 500k+ RPS):** когда центральный Redis становится сетевым узким местом, каждый узел шлюза поддерживает локальный буфер токенов в памяти и синхронизирует квоты с Redis асинхронно батчами (например, резервируя по 50 токенов за раз), жертвуя небольшой долей точности ради 10-кратного роста пропускной способности.
3. **Circuit Breaker в режиме Fail-Open:** оборачивайте вызовы к Redis в жёсткий таймаут `5–10 ms` и Circuit Breaker. Если Redis упал, **пропускайте запросы дальше** (Fail-Open) и отправляйте критический алерт, вместо того чтобы устраивать полный отказ всей платформы.

