---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Error & Exception Handling in PHP 8.x: Throwable, Error vs Exception, and Fiber"
description: "The Throwable hierarchy in PHP 8.x, Zend Exceptions internals (EG(exception)), converting Warnings/Notices via set_error_handler, uncatchable Fatal Errors, and cooperative Fiber coroutines."
tags: [php, zend-engine, exceptions, throwable, error-handling, fibers, concurrency]
tracked_components: ["php"]
---

# Error & Exception Handling and `Fiber` in PHP 8.x

In PHP 7+, failure handling was unified around the **`Throwable`** interface, separating userland/application exceptions (`Exception`) from internal engine errors (`Error`). Starting in PHP 8.1, **`Fiber`** was added to core—lightweight cooperative coroutines with their own call stack that power modern async PHP frameworks (RevoltPHP, Amp v3, ReactPHP).

---

## 1. The `Throwable` Hierarchy: `Error` vs `Exception`

Userland classes **cannot** directly implement `Throwable` (`class MyErr implements Throwable` triggers a `Fatal error`)—classes must extend either `Exception` or `Error`.

```text
                        Throwable (interface)
                       /                     \
                      /                       \
                 Exception                   Error
                /    |    \                 /  |  \
   RuntimeException  |  LogicException     /   |   \

          |          |        |      TypeError | ParseError
     PDOException    |   InvalidArgument-      |
                     |      Exception     ArithmeticError
               ErrorException                  |
           (bridge for set_error_handler)  DivisionByZeroError
```

### Core `Error` Subclasses (Zend Engine Errors)
* **`TypeError`:** Argument, return value, or typed property type mismatch (including `strict_types=1`).
* **`ValueError` (PHP 8.0+):** Valid argument type, but invalid value (e.g., `json_decode($json, depth: -1)` or `array_rand([])`).
* **`ParseError`:** Syntax error in code loaded via `require` / `include` or `eval()`.
* **`AssertionError`:** Failed `assert()` check when `zend.assertions = 1` and `assert.exception = 1`.
* **`UnhandledMatchError` (PHP 8.0+):** No `match` arm matched and no `default` arm was provided.

### What `catch (\Throwable $e)` CANNOT Catch
Even `catch (\Throwable $e)` cannot intercept critical failures that corrupt Zend Engine state or exceed hard system boundaries:
1. **`E_ERROR` (Classic Fatal Error):**
   * Out of memory: `Allowed memory size of ... bytes exhausted` (OOM).
   * Execution timeout: `Maximum execution time of ... seconds exceeded`.
   * Compile-time class linking errors: `Cannot declare class X, because the name is already in use` or incompatible inheritance signatures.
2. **`E_PARSE` / `E_COMPILE_ERROR`:** Syntax error in the **main entry-point** script prior to execution.
3. **`E_CORE_ERROR`:** C extension initialization failure during the `MINIT` phase.

::: tip Intercepting Fatal Errors (OOM / Timeout) for Telemetry
The sole execution hook invoked after an `E_ERROR` is **`register_shutdown_function()`** paired with **`error_get_last()`**. Because zero heap headroom remains during an OOM shutdown, production handlers pre-allocate a memory reserve (`$reserve = str_repeat('x', 1024 * 64);`) at request bootstrap and release it (`unset($reserve)`) at the start of the shutdown handler so enough RAM is freed to serialize and ship the error payload to Sentry or `stderr`.
:::

---

## 2. How Exceptions Work Inside Zend VM (`EG(exception)`)

In PHP's C core, throwing an exception is not a C-stack `longjmp`, but a **virtual machine state transition**:
1. The `THROW` opcode stores a pointer to the exception object inside the global executor slot **`EG(exception)`** and redirects `opline` to the `HANDLE_EXCEPTION` opcode.
2. If the active call frame (`zend_execute_data`) sits inside a `try` block, the function's exception table (`try_catch_array`) jumps `opline` to the matching `catch` or `finally` handler.
3. If no matching `catch` exists, Zend VM unwinds the frame (destroying local variables, invoking their `__destruct()` methods, and running the frame's `finally` block) and walks up the call stack.
4. **Performance Cost of Exceptions:** Instantiating `new Exception()` is expensive because its C constructor (`zend_fetch_debug_backtrace`) walks the entire `EG(current_execute_data)` call stack to capture file names, line numbers, method names, and arguments for `getTrace()`. Never use exceptions for normal control flow inside hot loops.

---

## 3. Legacy Errors (`Warning`, `Notice`, `Deprecated`) and `set_error_handler`

Traditional PHP errors (`E_WARNING`, `E_NOTICE`, `E_DEPRECATED`, `E_USER_*`) do not halt execution and bypass `try / catch`. Modern frameworks (Laravel, Symfony) convert them into `ErrorException` instances via `set_error_handler()`:

```php no-verify
set_error_handler(function (int severity, string message, string file, int line): bool {
    // Respect the @ error suppression operator (in PHP 8.0+, error_reporting() returns a non-zero mask)
    if (!(error_reporting() & $severity)) {
        return false;
    }

    throw new \ErrorException(message, 0, severity, file, line);
});
```

::: warning The `@` (Error Control) Operator in PHP 8.x
In PHP 7, `@` temporarily set `error_reporting()` to `0`. In **PHP 8.0+**, `@` no longer silences fatal errors (`E_ERROR`, `E_PARSE`, `E_CORE_ERROR`) and sets `error_reporting()` to the bitmask `E_ERROR | E_CORE_ERROR | E_COMPILE_ERROR | E_USER_ERROR | E_RECOVERABLE_ERROR | E_PARSE` (decimal `4437`) instead of `0`. Checking `!(error_reporting() & $severity)` inside `set_error_handler` remains the only reliable way to honor `@`.
:::

---

## 4. `Fiber` (PHP 8.1+): Cooperative Multitasking

A **`Fiber`** is a VM primitive with its **own C call stack (`zend_fiber_stack`)** that can suspend execution (`Fiber::suspend()`) from any call depth and resume later (`$fiber->resume()`) with all local variables and call frames preserved.

### Difference from Generators (`Generator` / `yield`)
* **Generators (`yield`) are stackless:** `yield` suspends only the immediate generator function itself. Propagating suspension five frames up the call stack requires turning every intermediate caller into a generator (`yield from`).
* **Fibers (`Fiber`) are stackful:** Each `Fiber` allocates its own C stack (2 MB virtual memory by default via `fiber.stack_size`). You can call `Fiber::suspend()` deep inside a PostgreSQL/Redis driver while an outer Event Loop switches execution to another `Fiber` without changing business-logic method signatures.

```php no-verify
fiber = new Fiber(function (string url): string {
    echo "1. Start fetching $url\n";

    // Suspend the fiber and yield control back to the outer caller (Event Loop)
    $rawBody = Fiber::suspend(['wait_socket' => $url]);

    echo "3. Resumed with payload\n";
    return strtoupper($rawBody);
});

// Start fiber execution until its first Fiber::suspend()
event = fiber->start('https://example.com');
echo "2. Event loop received task: {$event['wait_socket']}\n";

// Resume the fiber by passing the completed I/O result into suspend()
finalResult = fiber->resume('{"status":"ok"}');
echo "4. Final result: $finalResult\n";
```

### Critical `Fiber` Constraints
1. **Cooperative (Non-Preemptive):** Until `Fiber::suspend()` is called, a fiber holds the CPU thread exclusively. Tight loops like `while (true) {}` block the entire process.
2. **Forbidden Inside Destructors (`__destruct`) and `ob_start` Callbacks:** The engine forbids stack switching during object destruction or output buffer flushing (throws `FiberError`).
3. **Throwing Exceptions into Fibers (`$fiber->throw($e)`):** An Event Loop can resume a suspended fiber with an exception instead of a value, throwing `$e` directly out of the `Fiber::suspend()` call site inside the fiber's stack.

---

## 5. Self-Check Mini-Blitz

::: details 1. What is the difference between `catch (\Throwable $e)` and `catch (\Exception $e)` when calling an undefined method `$obj->missing()`?
In PHP 7/8, calling an undefined method, passing `null` to a non-nullable `string` parameter, or dividing by zero throws subclasses of **`\Error`** (`Error`, `TypeError`, `DivisionByZeroError`), which do **not** extend `\Exception`. A `catch (\Exception $e)` block misses them and crashes with an Uncaught Error. Always use `catch (\Throwable $e)` for top-level exception handlers.
:::

::: details 2. Does a `finally` block execute if `exit()` or `die()` is called inside `try`?
**No.** Calling `exit()` / `die()` terminates VM execution immediately and transitions straight into the `RSHUTDOWN` phase (running only `register_shutdown_function()` callbacks and `__destruct()`), bypassing `finally`.
:::

::: tip Practice & Related Core Modules
* Worked "What will happen?" puzzles on `try / catch / finally` (`return` precedence in `finally`, `exit`), `@` suppression, and `Fiber::throw()` are in [Exception (`finally`), `@`, and `Fiber` Traps](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-исключений-finally-и-fiber).
* For a comparison of stackful fibers (`Fiber`) vs stackless generators (`Generator`, `send()`, `yield from`), see [Zend Engine, OPcache, JIT, and Generators](./internals-generators.md); for fibers paired with native Event Loops (`Io\Poll`) and modern runners, see [Async PHP and Application Servers](./async-runners.md).
:::
