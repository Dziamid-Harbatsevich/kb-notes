---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Output Buffering in PHP: zend_write Pipeline, Buffer Stack, and SAPI"
description: "How output buffering works inside Zend Engine: zend_write, php_output_write, buffer stack (OG), chunking, ob_implicit_flush, and SAPI interaction (FPM/CLI)."
tags: [php, zend-engine, output-buffering, sapi, fpm, memory]
tracked_components: ["php"]
---

# Output Buffering in PHP: From `zend_write` to SAPI

When PHP executes `echo`, `print`, or outputs inline text outside `<?php ... ?>` tags, bytes do not hit the network socket immediately. Instead, they pass through a multi-layer output buffering pipeline inside the core engine (`main/output.c`).

---

## 1. Output Pipeline Architecture

```text
echo / print / inline HTML
         │
         ▼
   zend_write()          ◄── Output function pointer inside Zend Engine
         │
         ▼
  php_output_write()     ◄── Unified entry point of the buffering layer (main/output.c)
         │
         ├──► [ User buffer active (ob_start)? ]       ──► OG(handlers) stack (LIFO)
         │
         ├──► [ System buffer active (output_buffering)? ] ─► SAPI / PHP buffer
         │
         ▼
  sapi_module.ub_write() ◄── Unbuffered write for the active SAPI (FPM, CLI, Apache)
         │
         ▼
  Web Server (Nginx) / Terminal (STDOUT)
```

### Core Interception Points in the C Engine
1. **`zend_write`:** Global function pointer invoked by Zend VM when executing `ZEND_ECHO` or `ZEND_PRINT`. Defaults to `php_output_write`.
2. **`OG(handlers)` (`zend_stack`):** Stack of active output buffers (Output Globals). Buffers follow **LIFO** (Last In, First Out) semantics: the topmost buffer intercepts output and, when flushed (`ob_end_flush`), passes bytes to the **next buffer down** in the stack rather than directly to SAPI.
3. **`sapi_module.ub_write`:** Low-level write routine for the active SAPI:
   * In **PHP-FPM**, bytes are framed into binary **FastCGI** records (`FCGI_STDOUT`) and written to the Nginx/Apache socket.
   * In **CLI**, bytes are written directly to the `STDOUT` file descriptor (`write(1, ...)`).

---

## 2. Three Buffering Layers in Production

Interviews frequently test the distinction between PHP's internal output buffers and downstream server buffering. In a production PHP-FPM request, response bytes pass through at least three queues:

| Layer | Where Configured | What It Does | How to Flush Immediately |
| :--- | :--- | :--- | :--- |
| **1. Userland Stack** | `ob_start()` in PHP code | Intercepts, transforms (gzip, template engines), or discards output at runtime | `ob_flush()` / `ob_end_flush()` |
| **2. PHP SAPI Buffer** | `output_buffering` in `php.ini` (`4096` bytes default for FPM, `0` for CLI) | Accumulates bytes up to chunk size before calling `ub_write` (enabling `header()` after `echo`) | `flush()` |
| **3. Web Server (Nginx)** | `fastcgi_buffering`, `fastcgi_buffer_size` | Buffers the full FPM response so the PHP worker frees up quickly despite slow clients | `X-Accel-Buffering: no` response header |

::: warning Why `flush()` Alone Fails Without `ob_flush()` and Nginx Headers
Calling `flush()` by itself flushes only the SAPI buffer while leaving active `ob_start()` user buffers untouched. True streaming (SSE, LLM token streaming, live progress) requires all three steps:
```php
header('X-Accel-Buffering: no'); // 1. Disable Nginx FastCGI response buffering
while (ob_get_level() > 0) {
    ob_end_flush();              // 2. Flush and close all userland PHP buffers
}
ob_implicit_flush(true);         // 3. Auto-invoke sapi_module.flush() after every write
```
:::

---

## 3. Chunking (`chunk_size`) & Memory Consumption

By default, `ob_start()` allocates an unbounded buffer (growing in PHP RAM up to `memory_limit`) that flushes only when `ob_end_*()` is called or during request shutdown (`php_request_shutdown`).

The second parameter of `ob_start(?callable $callback, int $chunk_size = 0, int $flags = PHP_OUTPUT_HANDLER_STDFLAGS)` sets the **chunk threshold in bytes**:

```php no-verify
// Automatically invokes the callback and flushes output
// every time >= 8192 bytes (8 KB) accumulate
ob_start(function (string buffer, int phase): string {
    return strtoupper($buffer);
}, 8192);

for ($i = 0; i < 10₀₀₀; i++) {
    echo str_repeat('a', 1024); // Prevents OOM by streaming in 8 KB chunks
}
ob_end_flush();
```

* **`$chunk_size = 0` (Default):** Accumulates output in memory until explicit flush or script termination.
* **`$chunk_size > 0`:** As soon as the internal `php_output_buffer` reaches the byte threshold, core invokes `$callback` (with flag `PHP_OUTPUT_HANDLER_WRITE`) and pushes the transformed chunk down the stack.

---

## 4. Buffer Lifecycle & `$phase` Flags

An `ob_start()` handler receives two arguments: `function(string $buffer, int $phase): string`. The `$phase` bitmask indicates why the callback was triggered:

| Constant | Value | When Invoked |
| :--- | :--- | :--- |
| `PHP_OUTPUT_HANDLER_START` | `1` | Initial flush of data from this buffer |
| `PHP_OUTPUT_HANDLER_WRITE` | `0` | Intermediate write (via `ob_flush()` or reaching `chunk_size`) |
| `PHP_OUTPUT_HANDLER_FLUSH` | `4` | Explicit `ob_flush()` call |
| `PHP_OUTPUT_HANDLER_CLEAN` | `2` | `ob_clean()` or `ob_end_clean()` call (return value is discarded) |
| `PHP_OUTPUT_HANDLER_FINAL` | `8` | Buffer teardown (`ob_end_flush()`, `ob_get_clean()`, or script shutdown) |

::: danger Forbidden Operations Inside `ob_start` Callbacks
Inside an output buffer handler, calling any `ob_*` function (`ob_start`, `ob_get_contents`, `ob_end_clean`, etc.) or `print_r($var, false)` without `true` as the second argument is **strictly forbidden**. Core blocks re-entrant `php_output_op` calls and throws `Fatal error: Cannot use output buffering in output buffering display handlers`.
:::

---

## 5. HTTP Headers, `exit`, and Exceptions

### Why `header()` Fails with `Cannot modify header information`
HTTP headers must reach SAPI **before the first byte of the response body**:
* When `output_buffering` is enabled (e.g., `4096`) or `ob_start()` is active, early `echo` statements buffer in RAM while headers accumulate separately in `SG(sapi_headers)`.
* Once the buffer overflows (`> 4096` bytes) or `ob_end_flush()` runs, PHP flushes all queued headers via `sapi_send_headers()` followed by the body. Any subsequent `header()` call emits `Warning: Cannot modify header information - headers already sent`.

### Buffer Behavior on `exit` or Uncaught `Throwable`
During normal script termination, `exit` / `die`, or fatal errors, PHP executes **`php_request_shutdown()`**, which automatically flushes all remaining user buffers from top to bottom:

```php
ob_start();
echo "Draft output";
exit; // Outputs "Draft output"! Open buffers flush on shutdown rather than discarding.
```

Consequently, when catching exceptions during template rendering, explicitly clean buffers inside `catch` / `finally` so broken partial markup never leaks before a 500 error page:

```php
$level = ob_get_level();
ob_start();
try {
    renderView();
    return ob_get_clean();
} catch (\Throwable $e) {
    while (ob_get_level() > $level) {
        ob_end_clean(); // Discard every buffer opened inside try
    }
    throw $e;
}
```

---

## 6. Self-Check Mini-Blitz

::: details 1. Why does PHP CLI output `echo` immediately by default, whereas PHP-FPM allows calling `header()` even after `echo "test";`?
In CLI, `output_buffering` is hardcoded to `0` (disabled, writing straight to `STDOUT`). In PHP-FPM, `output_buffering = 4096` by default, so `"test"` stays buffered in PHP RAM, headers have not yet been flushed over FastCGI, and `header()` succeeds without a warning.
:::

::: details 2. How does `ob_get_clean()` differ from calling `ob_get_contents()` followed by `ob_end_clean()`?
Functionally both return the top buffer's contents and destroy it without flushing down the stack, but `ob_get_clean()` executes in a single C function call in Zend VM without allocating an intermediate `zend_string` copy during the read step.
:::
