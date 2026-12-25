---
title: "Advanced PHP: FFI, File Locks (flock), and Network Timeouts"
description: "Low-level PHP interaction with the OS and network: calling C/Rust/Go shared libraries via FFI, coordinating local processes with flock, and preventing PHP-FPM hangs with cURL/Guzzle timeouts."
tags: ["php", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Advanced PHP: FFI, File Locks (`flock`), and Network Timeouts

Senior-level interviews on highload systems test low-level PHP interaction with the operating system and network: calling C/Rust/Go libraries via FFI, coordinating local processes with kernel file locks, and preventing PHP-FPM worker exhaustion on outbound HTTP calls.

---

## Foreign Function Interface (`FFI`)

**`FFI` (PHP 7.4+)** loads compiled shared libraries (`.so` on Linux, `.dylib` on macOS, `.dll` on Windows) written in C, Rust, or Go and invokes their functions directly from PHP without building custom C extensions (`ext-*`).

### 1. When FFI Is Justified vs When It Is Dangerous
* **When to Use It:**
  * CPU-intensive math, cryptography, image/video processing, ML inference, or proprietary SDKs lacking a native PHP extension.
  * Much lower maintenance burden than classic Zend API C extensions (no need to recompile across minor PHP upgrades).
* **Primary Risks & Trade-Offs:**
  * **Memory Safety:** Pointer mistakes (`FFI::new`, `FFI::memcpy`) trigger a **Segmentation Fault (`SIGSEGV`)** and crash the entire PHP-FPM/FrankenPHP worker process (`try/catch` cannot catch `SIGSEGV`).
  * **Call Marshalling Overhead:** Crossing the boundary between Zend VM and C incurs type-conversion overhead. Calling a tiny C function 10 million times inside a PHP loop can be slower than pure PHP—offload batch processing to C instead.
  * **Production Hardening:** In `php.ini`, `ffi.enable` defaults to `"preload"`—blocking dynamic `FFI::cdef()` calls inside normal HTTP requests (preventing RCE escalation if code is compromised) and permitting FFI initialization **strictly during OPcache Preloading**.

### 2. Calling a C Library (`libc`) via FFI

```php
<?php

declare(strict_types=1);

// Load getpid() from the standard C library (libc.so.6)
$ffi = \FFI::cdef(
    'int getpid(void);',
    'libc.so.6'
);

pid = ffi->getpid();
echo "Current OS process PID: {$pid}\n";
```

---

## File Locks (`flock`) and Preventing Overlapping Cron Jobs

When preventing two concurrent instances of a CLI script (such as a per-minute `cron` job on a single host) or safely updating a local cache file without deploying Redis, use kernel advisory locking via **`flock()`**.

### 1. `flock` Lock Modes
* **`LOCK_SH` (Shared):** For concurrent readers. Multiple processes can hold `LOCK_SH` simultaneously, blocking any exclusive `LOCK_EX` writer.
* **`LOCK_EX` (Exclusive):** For writers or singleton script execution. Only one process may hold `LOCK_EX` at a time.
* **`LOCK_NB` (Non-Blocking Flag):** Combined via bitwise OR (`LOCK_EX | LOCK_NB`). If the lock is already held, `flock()` returns `false` **immediately** instead of blocking indefinitely.
* **Key Advantage Over PID Files:** If a process crashes with a `Fatal error` or is killed via `SIGKILL`, the Linux kernel **automatically closes all open file descriptors and releases the `flock` lock**, whereas a stale PID file would block future runs forever.

### 2. `flock` Limitations in Distributed Environments
* **Single-Host Scope Only:** Locks are bound to the local OS kernel (and unreliable across network filesystems like NFS). In multi-pod Kubernetes clusters, use **Redis** (`SET key $token NX PX`) or **PostgreSQL Advisory Locks** (`pg_try_advisory_lock()`).
* **Multi-Threaded (ZTS) Caveat:** On certain OS/filesystem combinations, `flock` locks bind to the process rather than individual threads.

### 3. Singleton CLI Script Pattern

```php
<?php

declare(strict_types=1);

$lockFile = fopen('/tmp/import-catalog.lock', 'c+');
if ($lockFile === false) {
    throw new \RuntimeException('Failed to open lock file.');
}

// Attempt to acquire an exclusive lock without blocking (LOCK_NB)
if (!flock($lockFile, LOCK_EX | LOCK_NB)) {
    echo "Another import instance is already running. Exiting.\n";
    fclose($lockFile);
    exit(0);
}

try {
    // Write PID for diagnostics
    ftruncate($lockFile, 0);
    fwrite($lockFile, (string) getmypid());
    fflush($lockFile);

    // ... run catalog import ...
} finally {
    // Explicitly release lock and close descriptor
    flock($lockFile, LOCK_UN);
    fclose($lockFile);
}
```

---

## Network Timeouts in `cURL` and Guzzle: Why Missing Timeouts Kill PHP-FPM

One of the leading causes of full production outages in PHP is making outbound HTTP requests to external APIs (payment gateways, CRMs, shipping providers) without strict timeouts.

### 1. Worker Pool Cascading Failure
* A PHP-FPM pool has a fixed worker ceiling (e.g., `pm.max_children = 32`).
* If a downstream API stalls and stops responding while Guzzle/cURL lacks explicit timeouts (falling back to `default_socket_timeout = 60` seconds), each incoming request ties up a PHP-FPM worker for a full minute.
* At even 1 RPS, **all 32 workers saturate within 32 seconds**, causing the entire site to serve **`502 Bad Gateway` / `504 Gateway Timeout`**—even on routes completely unrelated to the external API!

### 2. Two Mandatory Timeouts (Never Confuse Them!)
1. **`connect_timeout` (`CURLOPT_CONNECTTIMEOUT_MS`):** Maximum time allowed for TCP connection establishment and TLS handshake. Keep this **very short**—typically **500–2000 ms** (`0.5–2.0` s). If a server cannot complete a TCP handshake within 1–2 seconds, waiting 30 seconds will not help.
2. **`timeout` (`CURLOPT_TIMEOUT_MS`):** Total wall-clock ceiling for the **entire HTTP exchange** (connect + request upload + server processing + response body download). Size according to endpoint SLA—typically **2–5 seconds** for synchronous web requests.

```php
<?php

declare(strict_types=1);

use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;

$client = new Client([
    'base_uri'        => 'https://shipping-provider.com',
    'connect_timeout' => 1.5, // Max 1.5s for TCP + TLS handshake
    'timeout'         => 4.0, // Max 4.0s for the entire HTTP round-trip
    'http_errors'     => true,
    'headers'         => [
        'Accept'     => 'application/json',
        'User-Agent' => 'ShopBackend/1.0',
    ],
]);

try {
    $response = $client->post('/v1/calculate', [
        'json' => ['city' => 'Minsk', 'weight_g' => 1200],
    ]);
} catch (ConnectException $e) {
    // Host unreachable or TCP/TLS handshake timed out at 1.5s -> trip Circuit Breaker
    throw new \RuntimeException('Shipping service unreachable (Connect Timeout).', previous: $e);
} catch (RequestException $e) {
    // Exceeded total 4.0s timeout or received 4xx/5xx HTTP response
    throw new \RuntimeException('Shipping calculation failed.', previous: $e);
}
```

### 3. Streaming Large Downloads & `SIGALRM` Protection
* **Never Buffer Large Files in Memory:** When downloading files via Guzzle, always pass `'sink' => '/tmp/archive.zip'` (or an open `fopen` stream); otherwise the entire file loads into RAM and hits `memory_limit`.
* **`CURLOPT_NOSIGNAL` Nuance:** Older cURL builds configured with sub-second timeouts (`< 1000 ms`) relied on OS `SIGALRM` signals to interrupt DNS resolution, causing crashes in multi-threaded environments (ZTS / FrankenPHP). Modern cURL builds compiled with the `c-ares` async DNS resolver avoid `SIGALRM` natively, though verifying `c-ares` support is recommended when using sub-second timeouts.
* **Disabling Auto-Decompression on Untrusted URLs:**
  * With automatic response decompression enabled (`decode_content => true` in Guzzle or `CURLOPT_ENCODING => ''` in cURL), a malicious server can return a "zip bomb" (a Brotli/Gzip stream expanding from 10 KB to 2 GB) or exploit a compression decoder vulnerability (such as **CVE-2026-111497** in Brotli) to crash or compromise the worker.
  * **Rule:** When fetching arbitrary user-supplied URLs (webhooks, external feeds), disable auto-decompression (`'decode_content' => false`) and enforce a strict byte cap on the stream reader.

---

## Tricky Interview Questions on Advanced PHP I/O

* **Question 1: Why can't you safely implement an atomic read-modify-write file update using `file_get_contents()` + `file_put_contents($file, $data, LOCK_EX)`?**
  * *Explanation:* `LOCK_EX` in `file_put_contents()` locks the file **only during the write phase**, leaving the gap between reading and writing unprotected! Two concurrent processes can read stale contents via `file_get_contents()`, modify them in memory, and overwrite each other's updates (*Lost Update*). Instead: open the file once via `fopen($path, 'c+')`, acquire `flock($fp, LOCK_EX)`, read via `stream_get_contents($fp)`, `rewind($fp)`, `ftruncate($fp, 0)`, `fwrite($fp, $newData)`, `fflush($fp)`, and only then release `flock($fp, LOCK_UN)`.
* **Question 2: How can you execute 10 external HTTP requests concurrently in native PHP 8.x without installing Swoole or AMPHP?**
  * *Explanation:* Use **`curl_multi_init()`** (or `GuzzleHttp\Pool` / `Utils::unwrap()`, or Symfony `HttpClient`, which uses `curl_multi` under the hood). While one upstream server takes 2 seconds to respond, `curl_multi_select()` multiplexes socket readiness non-blockingly so all 10 requests finish in ~2 seconds (the slowest single request) rather than 20 seconds.
