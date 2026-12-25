---
title: "Networking, HTTP/3, Docker, and Production PHP Operations"
description: "Production PHP infrastructure from DNS/TCP/TLS 1.3 and PHP-FPM pm.max_children sizing to HTTP/3 (QUIC), Cache-Control/ETag, CORS, TrustedProxies, multi-stage Docker, Graceful Shutdown, and CI/CD."
tags: ["php", "devops", "observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Networking, HTTP/3, Docker, and Production PHP Operations

Mid-level+ and Senior interviews evaluate not only language syntax and design patterns, but also how a PHP application operates inside production infrastructure: from network connection setup to zero-downtime container shutdown.

---

## HTTP Request Lifecycle & PHP-FPM Tuning

### Path of a Request from Browser to PHP Execution
1. **DNS Lookup:** Browser resolves the domain name to an IP address (browser cache -> OS `/etc/hosts` -> ISP/recursive resolver -> Root/TLD/Authoritative DNS servers).
2. **TCP 3-Way Handshake:** Establishes a reliable transport connection (`SYN` -> `SYN-ACK` -> `ACK`), adding 1 RTT (Round-Trip Time).
3. **TLS Handshake:** Negotiates cipher suites, validates X.509 certificates, and exchanges keys. **TLS 1.3** completes in **1 RTT** (or **0-RTT** on resumed sessions), down from 2 RTT in TLS 1.2.
4. **Reverse Proxy ([Nginx](https://nginx.org)):** Terminates TLS, serves static assets directly from disk, buffers slow clients, and proxies dynamic requests over binary **FastCGI** (`unix:/run/php/php-fpm.sock` or TCP `php-fpm:9000`).
5. **Process Manager ([PHP-FPM](https://php.net)):** Master process dispatches each incoming FastCGI connection to a free Worker process, which executes the PHP script and returns the response.

### PHP-FPM Process Manager Modes (`pm`)
* **`pm = static`:** Keeps a fixed number of workers (`pm.max_children`) resident in RAM permanently. *Pro:* zero fork overhead during sudden traffic spikes (ideal for dedicated highload nodes/pods). *Con:* RAM stays reserved even when idle.
* **`pm = dynamic`:** Scales workers dynamically between `pm.min_spare_servers` and `pm.max_spare_servers` (booting `pm.start_servers` initially). Standard default for most web workloads.
* **`pm = ondemand`:** Spawns `0` workers at startup, forking a worker only when a request arrives and reaping idle workers after `pm.process_idle_timeout`. *Use case:* dev environments, low-traffic admin panels, or packing hundreds of low-RPS microservices on one host.

### Calculating `pm.max_children` (Common Interview Question)
Never guess `pm.max_children`—if total worker memory exceeds available RAM, the **Linux OOM Killer** terminates PHP-FPM or co-located databases.

$$\text{pm.max\_children} = \frac{\text{Available RAM for PHP}}{\text{Average RSS Footprint per Worker}}$$

* **Worked Example:** A container has `2048 MB` RAM. Reserve `300 MB` for OS, Nginx, and socket buffers. Average RSS per PHP worker (measured via `ps -ylC php-fpm --sort:rss`) is `70 MB`:
  $$\text{pm.max\_children} = \lfloor (2048 - 300) / 70 \rfloor = 24$$
* Always configure `pm.max_requests = 500` (or `1000`) so PHP-FPM gracefully recycles workers after $N$ requests, mitigating gradual memory leaks in third-party C extensions.

---

## Protocol Evolution: HTTP/1.1 vs HTTP/2 vs HTTP/3 (QUIC)

| Dimension | HTTP/1.1 | HTTP/2 | HTTP/3 |
| :--- | :--- | :--- | :--- |
| **Transport Protocol** | TCP | TCP (+ TLS 1.2/1.3) | **QUIC over UDP** (+ mandatory TLS 1.3) |
| **Wire Format** | Plain-text (human-readable) | Binary Framing | Binary frames over QUIC streams |
| **Multiplexing** | None (1 active request per TCP socket; browsers open up to 6 parallel sockets per host) | Yes: dozens of concurrent requests/responses multiplexed over one TCP socket | Yes: independent Streams inside a single QUIC connection |
| **Head-of-Line (HoL) Blocking** | Present at both HTTP and TCP layers | Solved at HTTP layer, **persists at TCP layer** (1 lost TCP packet stalls all streams) | **Completely solved**: packet loss on one stream never blocks sibling streams |
| **Header Compression** | None (repeated `Cookie` and `User-Agent` headers sent verbatim) | **HPACK** (static + dynamic header tables) | **QPACK** (adapted for out-of-order UDP packet delivery) |
| **Connection Migration** | Drops on IP change (Wi-Fi -> LTE) | Drops on IP change | **Connection ID**: seamless session survival across network switches |

---

## HTTP Caching (`Cache-Control`, `ETag`, `Stale-While-Revalidate`)

Well-configured HTTP caching offloads 80–95% of public and semi-static API traffic from PHP and databases using browser caches and CDNs (Cloudflare, Varnish, Nginx FastCGI Cache).

### `Cache-Control` Directives
* `public` vs `private`: `public` permits caching in both browsers and shared proxies/CDNs; `private` restricts caching **strictly** to the end user's browser (essential for personalized responses!).
* `max-age=60`: Response stays fresh for 60 seconds without origin revalidation.
* `s-maxage=300`: Overrides TTL specifically for shared caches (CDNs / Varnish); ignored by browsers.
* `no-cache`: **Does not forbid** storing the response in cache, but mandates origin revalidation before serving it.
* `no-store`: Prohibits storing the response on disk or in memory anywhere (for bank statements, tokens, and payment forms).
* `stale-while-revalidate=30`: Allows CDNs/browsers to serve a slightly stale response instantaneously for 30 seconds past `max-age` while refreshing the cache asynchronously in the background.

### Conditional Requests & Revalidation (`ETag` / `Last-Modified`)
Once `max-age` expires, the browser sends `If-None-Match: "v1-a8f9c"` carrying the response's `ETag` content hash. If unchanged, PHP returns an empty **`304 Not Modified`** response—saving bandwidth and serialization CPU.

```php
<?php

use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

function catalogAction(Request $request, array products): Response
{
    json = json_encode($products, JSON_THROW_ON_ERROR);
    $etag = '"' . hash('xxh128', $json) . '"';

    $response = new Response($json, Response::HTTP_OK, [
        'Content-Type' => 'application/json',
    ]);

    // Configure public caching + background CDN revalidation
    $response->setPublic();
    $response->setMaxAge(60);
    $response->setSharedMaxAge(300);
    $response->headers->addCacheControlDirective('stale-while-revalidate', '30');
    $response->setEtag($etag);

    // If client sends a matching If-None-Match header, Symfony automatically
    // strips the body and sets status 304 Not Modified
    if ($response->isNotModified($request)) {
        return $response;
    }

    return $response;
}
```

---

## Production HTTP Nuances: CORS, Trusted Proxies, and Keep-Alive

### 1. CORS (Cross-Origin Resource Sharing) & Preflight (`OPTIONS`) Optimization
* **Simple Requests vs Preflight:** Standard `GET` or `POST` requests with simple headers (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`) go straight through. Adding `Authorization: Bearer ...` or `Content-Type: application/json` triggers a browser preflight **`OPTIONS`** request first.
* **Critical Misconfiguration:** The CORS spec **forbids** returning `Access-Control-Allow-Origin: *` alongside `Access-Control-Allow-Credentials: true` (authenticated credentialed requests must echo an explicit allowlisted origin).
* **Highload Optimization:** Prevent millions of `OPTIONS` requests from hitting PHP workers by returning `Access-Control-Max-Age: 86400` (caches preflight approval in the browser for 24 hours) or terminating `OPTIONS` directly at Nginx / API Gateway.

### 2. Reverse Proxy & `TrustedProxies` Spoofing Vulnerabilities
* Behind Nginx, Cloudflare, or AWS ALB, the real client IP and scheme travel via `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Forwarded-Host` (or RFC 7239 `Forwarded`).
* **Header Spoofing Risk:** Configuring `*` (trust all proxies) in Laravel (`TrustProxies`) or Symfony (`framework.trusted_proxies`) lets attackers forge `X-Forwarded-For: 127.0.0.1` to bypass rate limiters or spoof `X-Forwarded-Host` for **Host Header Injection** (poisoning password-reset links with phishing domains).
* **Rule:** Restrict `trusted_proxies` **strictly to the CIDR subnets** of your load balancer or Kubernetes Ingress controller.

### 3. Keep-Alive & Response Compression (`Brotli` / `Zstd` / `Gzip`)
* **Backend Keep-Alive:** Enable `keepalive` in Nginx `upstream` blocks along with `fastcgi_keep_conn on` to reuse open connections to PHP runners/workers and prevent ephemeral port exhaustion (`TIME_WAIT`) under traffic spikes.
* **Where to Compress:** Always terminate compression (`Brotli` / `Zstd` for modern browsers, `Gzip` fallback) at **Nginx / CDN** rather than inside PHP (`zlib.output_compression = Off`) so expensive PHP workers do not burn CPU compressing responses. *Security Caveat (BREACH Attack):* Disable HTTP compression on dynamic HTML/JSON responses that combine a secret (e.g., CSRF token) with reflected user input.

---

## Multi-Stage Docker Builds for Production PHP

::: tip Reference Production Blueprints
A complete production Multi-Stage `Dockerfile` for Laravel (with `opcache.validate_timestamps=0` and `STOPSIGNAL SIGQUIT`), database network isolation, and a local `docker-compose.yml` with Nginx Reverse Proxy are available in [End-to-End 3-Tier Ecosystem Blueprint](/architecture/blueprints/).
:::

In production, never ship a monolithic `Dockerfile` containing `gcc`, `autoconf`, `composer`, `npm`, and test suites. A **Multi-Stage Build** solves two core operational requirements:

1. **Build Artifact Isolation:** C/C++ compilers, header packages (`$PHPIZE_DEPS`), Composer, and Node.js (for frontend asset compilation) remain in intermediate build stages and never enter the production image.
2. **Security & Layer Caching:** Shrinks final image size by 3–4x (**80–120 MB** instead of 600+ MB), enforces non-root execution (`www-data`), and speeds up CI/CD builds via layer caching (`composer.json` and `composer.lock` are copied before application source code so `vendor/` stays cached across business-logic commits).

### Canonical Multi-Stage `Dockerfile` (PHP 8.6-FPM Alpine)

```dockerfile
# ==============================================================================
# STAGE 1: Install Composer Dependencies (production-only, no dev packages)
# ==============================================================================
FROM composer:2.8 AS vendor

WORKDIR /app

# Copy only dependency manifests first to maximize Docker layer cache hits
COPY composer.json composer.lock ./

RUN composer install \
    --no-dev \
    --no-interaction \
    --no-scripts \
    --prefer-dist \
    --ignore-platform-reqs

# ==============================================================================
# STAGE 2: Production Runtime (Clean PHP-FPM without build toolchains)
# ==============================================================================
FROM php:8.6.0-fpm-alpine AS production

# Install runtime shared libraries (libpq, icu) and temporary build dependencies
# for compiling PHP extensions, purging .build-deps inside the exact same RUN layer
RUN apk add --no-cache \
        icu-libs \
        libpq \
        libzip \
    && apk add --no-cache --virtual .build-deps \
        \$PHPIZE_DEPS \
        icu-dev \
        postgresql-dev \
        libzip-dev \
    && docker-php-ext-install -j\$(nproc) \
        intl \
        opcache \
        pdo_pgsql \
        zip \
    && pecl install redis \
    && docker-php-ext-enable redis \
    && apk del .build-deps \
    && rm -rf /tmp/* /var/cache/apk/*

# Copy hardened production PHP and FPM pool configurations
COPY docker/php/php.ini /usr/local/etc/php/conf.d/99-production.ini
COPY docker/php/www.conf /usr/local/etc/php-fpm.d/www.conf

WORKDIR /var/www/html

# Copy vendor directory from Stage 1 and application code owned by www-data
COPY --from=vendor --chown=www-data:www-data /app/vendor ./vendor
COPY --chown=www-data:www-data . .

# Optimize Composer autoloader (authoritative classmap)
RUN composer dump-autoload --optimize --classmap-authoritative --no-dev 2>/dev/null || true

# Switch to unprivileged user (Security Best Practice)
USER www-data

# Graceful shutdown signal for PHP-FPM master process
STOPSIGNAL SIGQUIT

EXPOSE 9000
CMD ["php-fpm", "-F"]
```

### PHP `Dockerfile` Optimization Checklist
* **Mandatory `.dockerignore`:** Exclude `.git`, `.env`, `node_modules`, `vendor`, `tests`, `storage/logs/*`, and IDE metadata—this speeds up Docker build context transfer and prevents leaking local secrets into image layers.
* **Virtual Build Packages in Alpine (`--virtual .build-deps`):** Compilation toolchains (`gcc`, `make`, `*-dev`) must be installed and removed **inside the same `RUN` instruction**—removing them in a later `RUN` leaves them baked into the lower image layer on disk.
* **Pre-Warming Framework & OPcache Metadata:** Warm framework caches during image build via `php artisan config:cache && php artisan route:cache` (Laravel) or `php bin/console cache:warmup --env=prod` (Symfony) so Kubernetes pods boot instantaneously.

---

## Graceful Shutdown in Docker and Kubernetes

During application deployments or pod scaling, the orchestrator (Kubernetes / Docker Swarm) terminates old containers. Killing processes abruptly serves **`502 Bad Gateway`** errors to users and aborts background jobs mid-transaction with corrupted state.

### Kubernetes Pod Termination Lifecycle
1. Kubernetes transitions the pod to `Terminating`, removes its IP from `Endpoints` (stopping new ingress traffic), and simultaneously sends **`SIGTERM`** to the container's main process (`PID 1`).
2. **`terminationGracePeriodSeconds`** starts counting down (defaults to **30 seconds**).
3. If the process is still running after 30 seconds, the Linux kernel sends an uncatchable **`SIGKILL`**.

### Graceful Shutdown for PHP-FPM
* **Linux Signal Trap:** In PHP-FPM, `SIGTERM` triggers *immediate* termination, whereas **`SIGQUIT`** triggers **graceful** shutdown (finishing active requests while rejecting new connections).
* **`PID 1` Trap in Docker:** Never launch PHP-FPM using shell form `CMD php-fpm` (which makes `/bin/sh` `PID 1`, failing to forward signals to child processes). Always use exec form `CMD ["php-fpm", "-F"]` and set `process_control_timeout = 25s` in `php-fpm.conf` so the master process gives workers time to drain active requests.
> **Note:** PHP-FPM uses `SIGQUIT` for graceful shutdown (while `SIGTERM` performs fast shutdown), whereas CLI queue workers and Kubernetes containers receive `SIGTERM`.

### Graceful Shutdown for Long-Running Queue Workers
Queue workers (Symfony Messenger, Laravel Queue, Kafka Consumers) must never abort mid-transaction or mid-message processing.

* **Native Approach (`pcntl_signal`):** Since PHP 7.1, `pcntl_async_signals(true)` enables asynchronous signal handling without `declare(ticks=1)` overhead. The signal handler sets `$shouldStop = true`, and the worker checks it **between** jobs:

```php
<?php

declare(strict_types=1);

pcntl_async_signals(true);

$shouldStop = false;

$shutdownHandler = static function (int $signal) use (&$shouldStop): void {
    echo "Received signal {$signal}. Finishing current job before exiting...\n";
    $shouldStop = true;
};

pcntl_signal(SIGTERM, $shutdownHandler);
pcntl_signal(SIGINT, $shutdownHandler);

while (!$shouldStop) {
    $message = $queue->pop(timeoutSeconds: 2);
    if ($message === null) {
        continue;
    }

    // This critical section completes cleanly even if SIGTERM arrives mid-transaction
    $db->beginTransaction();
    try {
        processMessage($message);
        $db->commit();
        $queue->ack($message);
    } catch (\Throwable $e) {
        $db->rollBack();
        $queue->nack($message);
    }
}

echo "Worker stopped gracefully.\n";
```

* **Framework Integration:**
  * **Symfony Console / Messenger:** Built-in signal handling in `messenger:consume` (exits cleanly after the current message on `SIGTERM`/`SIGINT`) plus `SignalableCommandInterface` for custom CLI commands.
  * **Laravel Horizon / Queue:** `php artisan queue:work` natively intercepts `SIGTERM` when `ext-pcntl` is installed and finishes the active job before exiting.

---

# CI/CD, Deployment Strategies, Feature Flags, and Secrets Management

Senior and Tech Lead interviews evaluate how you deliver code safely from commit to production following 12-Factor App principles.

## 1. Comparing Kubernetes Deployment Strategies

| Strategy | How It Works | Pros & Cons | Database Migration Compatibility |
| :--- | :--- | :--- | :--- |
| **Rolling Update** (K8s default) | Incrementally replaces old pods with new pods (e.g., 25% per batch). | **Pro:** Requires no 2x cluster capacity.<br>**Con:** Old and new code run concurrently for several minutes. | Requires **Expand — Migrate — Contract** (backward-compatible schema). |
| **Blue-Green Deployment** | Spins up a complete parallel environment (**Green**) alongside active (**Blue**); load balancer flips 100% of traffic atomically. | **Pro:** Instant 1-second rollback via router switch.<br>**Con:** Requires 2x compute capacity during releases. | If sharing one database, migrations must still remain backward-compatible with Blue! |
| **Canary Release** | Routes **1–5% of live traffic** to the new release; gradually ramps to 100% if SLO metrics (`p99`, `5xx`) stay healthy. | **Pro:** Minimizes blast radius for hidden regressions.<br>**Con:** Requires traffic-splitting routing (Ingress / Argo Rollouts / Istio). | Requires backward-compatible schema changes. |

## 2. Trunk-Based Development & Feature Flags (Laravel Pennant)
* Rather than long-lived GitFlow branches (which accumulate merge conflicts), teams practice **Trunk-Based Development**: short-lived PRs merged into `main` daily, with incomplete features guarded behind **Feature Flags**.
* In Laravel, use **[Laravel Pennant](https://laravel.com)** (in Symfony, `Flagception` or the Unleash SDK) to enable features for internal testers, specific `tenant_id`s, or 10% rollouts—and disable faulty features instantaneously without redeploying.

## 3. Secrets Management
* **Why `.env` Files on Production Servers Are an Anti-Pattern:** Files on disk risk accidental commits, backup leaks, RCE/LFI exposure (`phpinfo()`), and manual credential rotation across hosts.
* **Production Standard (12-Factor App):**
  * Inject configuration via container environment variables sourced from a centralized secret manager (**HashiCorp Vault**, **AWS Secrets Manager**, **Kubernetes External Secrets Operator**).
  * **Dynamic Secrets (Vault):** Vault provisions ephemeral PostgreSQL credentials with a short TTL (e.g., 24 hours) per pod and revokes privileges automatically when the pod terminates.
