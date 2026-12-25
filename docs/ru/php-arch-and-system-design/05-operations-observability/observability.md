---
title: "Observability: логи, метрики и распределённая трассировка в PHP"
description: "Диагностика распределённых PHP-систем с помощью структурированного JSON-логирования (Monolog Correlation ID, очистка PII), метрик Prometheus RED/USE (ловушка High Cardinality) и трассировки OpenTelemetry."
tags: ["php", "devops", "observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "8.6"
status: "verified"
lastUpdated: "2026-12-23"
en_body_sha256: "07cca2c686b1ee9f"
---

# Observability: логи, метрики и распределённая трассировка в PHP

На интервью уровня Senior проверяют, как вы диагностируете проблемы в распределённых системах, где один HTTP-запрос проходит через API Gateway, несколько микросервисов и асинхронные воркеры очередей — в таких условиях `var_dump` или `tail -f var/log/prod.log` бесполезны.

---

## Три столпа Observability

**Observability (наблюдаемость)** — это способность определить внутреннее состояние системы исключительно по её внешним телеметрическим сигналам без деплоя новой отладочной инструментации.

| Столп | Инструменты экосистемы PHP | Основная задача | На какой вопрос отвечает |
| :--- | :--- | :--- | :--- |
| **Logs (Логи)** | [Monolog](https://github.com), Loki, ELK / OpenSearch | Запись дискретных структурированных событий с богатым контекстом (ошибки, аудитные логи домена). | *«Что конкретно сломалось и с какими параметрами?»* |
| **Metrics (Метрики)** | [Prometheus](https://prometheus.io), VictoriaMetrics, Grafana | Агрегированные числовые измерения временных рядов (счётчики, gauge, гистограммы). | *«Насколько деградировала система прямо сейчас и растёт ли задержка?»* |
| **Traces (Трассировки)** | [OpenTelemetry PHP](https://opentelemetry.io), Jaeger, Grafana Tempo | Сквозной граф выполнения одного запроса через сервисы, очереди и базы данных. | *«Какой конкретно сервис или SQL-запрос занял 2,5 секунды?»* |

---

## Структурированное логирование и сквозной `Correlation ID`

В production никогда не пишите неструктурированные текстовые строки вроде `"Payment failed for order 123"`.

1. **JSON-вывод:** Пишите структурированные JSON-логи в `stdout` / `stderr` контейнера (`JsonFormatter` в Monolog), чтобы сборщики логов (Fluent Bit / Promtail / Vector) забирали их без хрупкого парсинга регулярными выражениями.
2. **Correlation ID (`trace_id` / `request_id`):**
   * Генерируйте уникальный `X-Request-Id` (или стандартный W3C `traceparent`) на периметре (Nginx / API Gateway).
   * Автоматически добавляйте этот ID в каждую запись лога в рамках запроса через **Monolog Processor**.
   * Пробрасывайте `trace_id` во все исходящие HTTP-запросы (Guzzle Middleware) и сообщения брокера (`Envelope` Stamp в Symfony Messenger / Job Payload в Laravel), чтобы Kibana или Grafana могли отфильтровать весь жизненный цикл заказа по одному ID.
3. **Очистка PII:** Удаляйте пароли, bearer-токены, номера банковских карт (PAN) и персональные данные внутри процессора логов до записи в поток.

```php
<?php

declare(strict_types=1);

use Monolog\LogRecord;
use Monolog\Processor\ProcessorInterface;

final readonly class CorrelationIdProcessor implements ProcessorInterface
{
    public function __construct(
        private RequestContextInterface $context,
    ) {}

    public function __invoke(LogRecord $record): LogRecord
    {
        return $record->with(extra: [
            ...$record->extra,
            'trace_id'  => $this->context->getTraceId(),
            'tenant_id' => $this->context->getTenantId(),
        ]);
    }
}
```

---

## Метрики: методологии RED / USE и ловушка High Cardinality

### 1. Фреймворки сбора метрик
* **RED Method (для микросервисов и HTTP/gRPC API):**
  * **R — Rate:** Количество запросов в секунду (RPS).
  * **E — Errors:** Количество или доля ошибочных запросов (HTTP 5xx, доменные сбои).
  * **D — Duration:** Распределение задержек (перцентили **p50, p95, p99** — никогда не полагайтесь только на среднее `avg`, которое скрывает всплески хвостовой задержки!).
* **USE Method (для инфраструктуры: CPU, RAM, диски, пулы соединений):**
  * **U — Utilization:** Процент активного использования ресурса.
  * **S — Saturation:** Глубина очереди ожидания ресурса (например, ожидающие подключения в PgBouncer или очередь `listen queue` в PHP-FPM).
  * **E — Errors:** Счётчики аппаратных, сокетных ошибок и ошибок пула.

### 2. Типы метрик Prometheus и архитектурный нюанс PHP-FPM
* **Counter:** Монотонно растущий счётчик (например, общее число запросов `http_requests_total`).
* **Gauge:** Мгновенное значение, которое может расти и падать (число активных воркеров, глубина очереди).
* **Histogram:** Распределяет наблюдения (например, длительность ответа) по заранее заданным бакетам (`0.05s`, `0.1s`, `0.5s`, `1s`), позволяя Prometheus вычислять перцентили через `histogram_quantile(0.99, ...)`.
* **Нюанс PHP-FPM:** Поскольку каждый воркер PHP-FPM является изолированным процессом (Shared-Nothing), метрики нельзя накапливать в локальных переменных процесса — скрапер Prometheus при обращении к `/metrics` попадёт лишь в один случайный воркер. Агрегируйте метрики между воркерами в **APCu** или **Redis** (`promphp/prometheus_client_php`), тогда как **FrankenPHP / RoadRunner** могут хранить метрики непосредственно в общей памяти раннера. Прикрепляйте OpenMetrics **Exemplars** (`$histogram->observe($duration, ['GET', '/orders/{id}', '200'], ['trace_id' => $traceId])`), чтобы связывать всплески `p99` напрямую с медленными trace. Прикрепляйте OpenMetrics **Exemplars** (`$histogram->observe($duration, ['GET', '/orders/{id}', '200'], ['trace_id' => $traceId])`), чтобы связывать всплески `p99` напрямую с медленными trace.

### 3. Ловушка High Cardinality
* **Классический вопрос на интервью:** *«Инженер добавил `user_id` или `order_uuid` в качестве `label` на метрику Prometheus `http_requests_total{user_id="12345"}`. Через час сервер мониторинга упал. Почему?»*
* **Объяснение:** В Prometheus каждая уникальная комбинация имени метрики и значений лейблов создаёт **отдельный временной ряд (Time Series)** в памяти (TSDB). Один миллион пользователей порождает миллион новых временных рядов, что приводит к взрывному росту потребления RAM и падению Prometheus с OOM.
* **Правило:** Ограничивайте лейблы метрик строго конечными, низкокардинальными измерениями (**Low Cardinality**): `method`, `route_name` (`/orders/{id}`, но никогда `/orders/123`!), `status_code` и `queue_name`. Неограниченные идентификаторы (`user_id`, `trace_id`) должны находиться исключительно в **логах** и **трассировках**.

---
## Распределённая трассировка (OpenTelemetry)

**OpenTelemetry (OTel)** — единый отраслевой стандарт для трассировок, метрик и логов, заменивший устаревшие OpenTracing и OpenCensus.

* **Анатомия Trace:**
  * **Trace:** Полный сквозной жизненный цикл выполнения запроса от входа на API Gateway через все асинхронные фоновые задачи.
  * **Span:** Отдельная замеряемая операция внутри trace (HTTP-вызов, SQL-запрос, публикация в Kafka, рендер шаблона), содержащая время старта, длительность, атрибуты (`db.statement`, `http.status_code`) и `parent_span_id`.
* **Проброс контекста (Context Propagation):** Стандартизированный HTTP-заголовок W3C Trace Context:
  ```http
  traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
  ```
  (версия — `trace_id` — `parent_span_id` — флаги сэмплирования).
* **Стратегии сэмплирования при высоких нагрузках:** Запись 100% трассировок при 10 000 RPS обходится слишком дорого по сети и хранилищу. Команды комбинируют:
  * **Head-Based Sampling:** Решение о записи trace принимается на входе (например, сэмплируется 1% обычных успешных запросов).
  * **Tail-Based Sampling (через OpenTelemetry Collector):** Буферизует спаны в Collector и сохраняет **100% трассировок с ошибками (`5xx`) или нарушением SLO по задержке (`> 1s`)**, сэмплируя лишь 1% быстрых успешных запросов.

```php
<?php

declare(strict_types=1);

use OpenTelemetry\API\Globals;
use OpenTelemetry\API\Trace\StatusCode;

final readonly class ExternalPaymentClient
{
    public function charge(string orderId, int amountMinor): string
    {
        $tracer = Globals::tracerProvider()->getTracer('billing-service');

        // Создаём дочерний span вокруг исходящего сетевого вызова
        span = tracer->spanBuilder('HTTP POST /gateway/charge')
            ->setAttribute('order.id', $orderId)
            ->setAttribute('payment.amount_minor', $amountMinor)
            ->startSpan();

        scope = span->activate();

        try {
            // Заголовки traceparent инжектируются автоматически через инструментацию Guzzle/PSR-18
            txId = this->sendHttpRequest(orderId, amountMinor);
            (span->setAttribute('payment.tx_id',)txId);

            return $txId;
        } catch (\Throwable $e) {
            span->recordException(e);
            (span->setStatus(StatusCode::STATUS_ERROR,)e->getMessage());
            throw $e;
        } finally {
            scope->detach(); span->end();
        }
    }

    private function sendHttpRequest(string orderId, int amountMinor): string
    {
        // Исходящий вызов платёжного шлюза через PSR-18 / Guzzle
        return 'tx_' . $orderId;
    }
}
```

---

## Непрерывное профилирование (`Excimer` + `Pyroscope`) и отслеживание ошибок (`Sentry`)

- **Непрерывное профилирование (`ext-excimer`):** Расширение Wikimedia `ext-excimer` сэмплирует стеки CPU через POSIX-таймеры (`EXCIMER_CPU`, период 20 мс) с **накладными расходами < 1%** и отправляет свёрнутые стеки (folded stacks) в **Grafana Pyroscope** / **Parca** для сравнения флеймграфов между релизами.
- **Отслеживание ошибок (`Sentry`):** Группирует исключения по отпечатку стека (stack fingerprint), отслеживает регрессии (`SENTRY_RELEASE`), привязывает активный OpenTelemetry `trace_id` и очищает секреты в `before_send`.

```php
<?php

declare(strict_types=1);

(profiler = new \ExcimerProfiler();)profiler->setPeriod(0.02);
(profiler->setEventType(EXCIMER_CPU);)profiler->start();

register_shutdown_function(static function () use ((profiler): void {)profiler->stop();
    $collapsed = $profiler->getLog()->formatCollapsed();
    if ($collapsed !== "") {
        file_put_contents("/var/run/pyroscope/php.collapsed", $collapsed, FILE_APPEND | LOCK_EX);
    }
});
```

---

## Каверзные вопросы на интервью по Observability

* **Вопрос 1: Почему нельзя полагаться на среднюю задержку (`avg`) для мониторинга SLA эндпоинтов и почему нельзя просто усреднить перцентили `p99` между подами?**
  * *Объяснение:* Среднее арифметическое скрывает длинный хвост задержек: если 99 запросов выполняются за 10 мс, а 1 запрос — за 10 секунд, `avg` составит ~109 мс (выглядит здоровым), хотя 1% пользователей ждёт 10 секунд. Перцентили нельзя математически усреднять между инстансами — агрегируйте сырые **бакеты гистограмм** в Prometheus и вычисляйте `histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket[5m])) by (le))`.
* **Вопрос 2: Как перейти напрямую со всплеска задержки на графике метрик Grafana к конкретному медленному trace в Tempo/Jaeger?**
  * *Объяснение:* С помощью **Exemplars** в Prometheus / OpenMetrics. При записи наблюдения в бакет гистограммы PHP прикрепляет активный `trace_id` к этому сэмплу бакета. Grafana отображает кликабельные точки exemplar прямо на графике `p99`, открывающие медленный trace в один клик.
