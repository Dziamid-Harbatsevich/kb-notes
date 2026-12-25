---
title: "Observability: Logs, Metrics, and Distributed Tracing in PHP"
description: "Diagnosing distributed PHP systems with Structured JSON Logging (Monolog Correlation ID, PII scrubbing), Prometheus RED/USE metrics (High Cardinality trap), and OpenTelemetry tracing."
tags: ["php", "devops", "observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "8.6"
status: "verified"
lastUpdated: "2026-12-23"
---

# Observability: Logs, Metrics, and Distributed Tracing in PHP

Senior-level interviews test how you diagnose issues across distributed systems where a single HTTP request traverses an API Gateway, multiple microservices, and asynchronous queue workers—making `var_dump` or `tail -f var/log/prod.log` ineffective.

---

## Three Pillars of Observability

**Observability** is the ability to infer a system's internal state solely from its external telemetry outputs without deploying new debugging instrumentation.

| Pillar | PHP Ecosystem Tools | Core Responsibility | Question Answered |
| :--- | :--- | :--- | :--- |
| **Logs** | [Monolog](https://github.com), Loki, ELK / OpenSearch | Recording discrete structured events with rich context (errors, domain audit trails). | *"What specifically broke and with which parameters?"* |
| **Metrics** | [Prometheus](https://prometheus.io), VictoriaMetrics, Grafana | Aggregated numerical time-series measurements (counters, gauges, histograms). | *"How degraded is the system right now and is latency trending up?"* |
| **Traces** | [OpenTelemetry PHP](https://opentelemetry.io), Jaeger, Grafana Tempo | End-to-end execution graph of a single request across services, queues, and databases. | *"Which specific service or SQL query consumed 2.5 seconds?"* |

---

## Structured Logging & End-to-End `Correlation ID`

In production, never write unstructured plain-text log strings like `"Payment failed for order 123"`.

1. **JSON Output:** Write structured JSON logs to container `stdout` / `stderr` (`JsonFormatter` in Monolog) so log collectors (Fluent Bit / Promtail / Vector) ingest them without brittle regex parsing.
2. **Correlation ID (`trace_id` / `request_id`):**
   * Generate a unique `X-Request-Id` (or standard W3C `traceparent`) at the perimeter (Nginx / API Gateway).
   * Attach that ID automatically to every log entry during the request via a **Monolog Processor**.
   * Propagate `trace_id` across outbound HTTP calls (Guzzle Middleware) and message broker payloads (`Envelope` Stamp in Symfony Messenger / Job Payload in Laravel) so Kibana or Grafana can filter an entire order lifecycle by one ID.
3. **PII Scrubbing:** Strip passwords, bearer tokens, card PANs, and personal identifiers inside a log processor before writing to the stream.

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

## Metrics: RED / USE Methodologies & the High Cardinality Trap

### 1. Metric Collection Frameworks
* **RED Method (for Microservices & HTTP/gRPC APIs):**
  * **R — Rate:** Requests per second (RPS).
  * **E — Errors:** Count or ratio of failed requests (HTTP 5xx, domain failures).
  * **D — Duration:** Latency distribution (**p50, p95, p99** percentiles—never rely solely on `avg`, which hides tail latency spikes!).
* **USE Method (for Infrastructure: CPU, RAM, Disks, Connection Pools):**
  * **U — Utilization:** Percentage of resource capacity actively used.
  * **S — Saturation:** Queue depth waiting for the resource (e.g., queued checkouts in PgBouncer or `listen queue` backlog in PHP-FPM).
  * **E — Errors:** Hardware, socket, and pool error counters.

### 2. Prometheus Metric Types & PHP-FPM Architecture Nuance
* **Counter:** Monotonically increasing count (e.g., total requests `http_requests_total`).
* **Gauge:** Point-in-time value that can rise or fall (active worker count, queue depth).
* **Histogram:** Buckets observations (such as response duration) into predefined intervals (`0.05s`, `0.1s`, `0.5s`, `1s`), enabling Prometheus to compute percentiles via `histogram_quantile(0.99, ...)`.
* **PHP-FPM Nuance:** Because each PHP-FPM worker is an isolated process (Shared-Nothing), metrics cannot accumulate in local process variables—Prometheus scraping `/metrics` only hits one random worker. Aggregate metrics across workers in **APCu** or **Redis** (`promphp/prometheus_client_php`), whereas **FrankenPHP / RoadRunner** can store metrics directly in shared runner memory. Attach OpenMetrics **Exemplars** (`$histogram->observe($duration, ['GET', '/orders/{id}', '200'], ['trace_id' => $traceId])`) to link `p99` spikes directly to slow traces. Attach OpenMetrics **Exemplars** (`$histogram->observe($duration, ['GET', '/orders/{id}', '200'], ['trace_id' => $traceId])`) to link `p99` spikes directly to slow traces.

### 3. The High Cardinality Trap
* **Classic Interview Question:** *"An engineer added `user_id` or `order_uuid` as a `label` on Prometheus metric `http_requests_total{user_id="12345"}`. An hour later, the monitoring server crashed. Why?"*
* **Explanation:** In Prometheus, every unique combination of metric name and label values creates a **distinct Time Series** in memory (TSDB). One million users generate one million new time series, exploding RAM usage and crashing Prometheus with OOM.
* **Rule:** Restrict metric labels strictly to bounded, low-cardinality dimensions (**Low Cardinality**): `method`, `route_name` (`/orders/{id}`, never `/orders/123`!), `status_code`, and `queue_name`. Unbounded identifiers (`user_id`, `trace_id`) belong exclusively in **logs** and **traces**.

---

## Distributed Tracing (OpenTelemetry)

**OpenTelemetry (OTel)** is the unified industry standard for traces, metrics, and logs, superseding legacy OpenTracing and OpenCensus.

* **Trace Anatomy:**
  * **Trace:** The complete end-to-end execution lifecycle of a request from API Gateway ingress through all async background jobs.
  * **Span:** An individual timed operation within a trace (HTTP call, SQL query, Kafka publish, template render) carrying start time, duration, attributes (`db.statement`, `http.status_code`), and `parent_span_id`.
* **Context Propagation:** Standardized W3C Trace Context HTTP header:
  ```http
  traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
  ```
  (version — `trace_id` — `parent_span_id` — sampling flags).
* **Highload Sampling Strategies:** Recording 100% of traces at 10,000 RPS is prohibitively expensive in network and storage. Teams combine:
  * **Head-Based Sampling:** Decides whether to record a trace at ingress (e.g., sampling 1% of routine successful requests).
  * **Tail-Based Sampling (via OpenTelemetry Collector):** Buffers spans in the Collector and retains **100% of traces containing errors (`5xx`) or SLO latency breaches (`> 1s`)**, while sampling only 1% of fast healthy traces.

```php
<?php

declare(strict_types=1);

use OpenTelemetry\API\Globals;
use OpenTelemetry\API\Trace\StatusCode;

final readonly class ExternalPaymentClient
{
    public function charge(string $orderId, int $amountMinor): string
    {
        $tracer = Globals::tracerProvider()->getTracer('billing-service');

        // Start a child span wrapping the outbound network call
        $span = $tracer->spanBuilder('HTTP POST /gateway/charge')
            ->setAttribute('order.id', $orderId)
            ->setAttribute('payment.amount_minor', $amountMinor)
            ->startSpan();

        $scope = $span->activate();

        try {
            // traceparent headers are injected automatically via Guzzle/PSR-18 instrumentation
            $txId = $this->sendHttpRequest($orderId, $amountMinor);
            $span->setAttribute('payment.tx_id', $txId);

            return $txId;
        } catch (\Throwable $e) {
            $span->recordException($e);
            $span->setStatus(StatusCode::STATUS_ERROR, $e->getMessage());
            throw $e;
        } finally {
            $scope->detach(); $span->end();
        }
    }

    private function sendHttpRequest(string orderId, int amountMinor): string
    {
        // Outbound payment gateway call via PSR-18 / Guzzle
        return 'tx_' . $orderId;
    }
}
```

---

## Continuous Profiling (`Excimer` + `Pyroscope`) & Error Tracking (`Sentry`)

- **Continuous Profiling (`ext-excimer`):** Wikimedia `ext-excimer` samples CPU stacks via POSIX timers (`EXCIMER_CPU`, 20ms period) at **< 1% overhead** and ships folded stacks to **Grafana Pyroscope** / **Parca** for release flamegraph diffs.
- **Error Tracking (`Sentry`):** Groups exceptions by stack fingerprint, tracks regressions (`SENTRY_RELEASE`), tags active OpenTelemetry `trace_id`, and scrubs secrets in `before_send`.

```php
<?php

declare(strict_types=1);

$profiler = new \ExcimerProfiler();
$profiler->setPeriod(0.02);
$profiler->setEventType(EXCIMER_CPU);
$profiler->start();

register_shutdown_function(static function () use ($profiler): void {
    $profiler->stop();
    $collapsed = $profiler->getLog()->formatCollapsed();
    if ($collapsed !== "") {
        file_put_contents("/var/run/pyroscope/php.collapsed", $collapsed, FILE_APPEND | LOCK_EX);
    }
});
```

---

## Tricky Interview Questions on Observability

* **Question 1: Why can't you rely on average latency (`avg`) to monitor endpoint SLAs, and why can't you simply average `p99` percentiles across pods?**
  * *Explanation:* Arithmetic mean hides long-tail latency: if 99 requests finish in 10 ms and 1 request takes 10 seconds, `avg` is ~109 ms (appearing healthy) even though 1% of users wait 10 seconds. Percentiles cannot be averaged mathematically across instances—aggregate raw **histogram buckets** in Prometheus and compute `histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket[5m])) by (le))`.
* **Question 2: How do you jump directly from a latency spike on a Grafana metric chart to the exact slow trace in Tempo/Jaeger?**
  * *Explanation:* Via Prometheus / OpenMetrics **Exemplars**. When recording an observation into a histogram bucket, PHP attaches the active `trace_id` to that bucket sample. Grafana renders clickable exemplar dots directly on the `p99` graph that open the slow trace in one click.
