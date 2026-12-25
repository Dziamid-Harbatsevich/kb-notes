---
title: "What Is New in PHP 8.6"
description: "Detailed overview with code examples of PHP 8.6 features: Partial Function Application (PFA), Time\\Duration, native Io\\Poll API, clamp(), SortDirection enum, and readonly property defaults."
tags: ["php", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# What Is New in PHP 8.6

## What Is New in PHP 8.6 (Detailed Overview with Examples)

**PHP 8.6** continues advancing functional programming ergonomics, standard library completeness (SPL / `ext-standard`), type safety, and native primitives for high-throughput asynchronous I/O.

---

### Partial Function Application (PFA)
* **RFC:** [Partial Function Application v2](https://php.net)
* **Core Concept:** Binds a subset of arguments when calling a function, method, or constructor using placeholders (`?` for a single parameter and `...` for variadic remaining parameters), returning a new `Closure`.
* **Why It Matters:** Eliminates verbose anonymous function boilerplate (`fn($x) => ...`), pairing naturally with the pipe operator (`|>`, introduced in PHP 8.5) and higher-order functions (`array_map`, `array_filter`).

```php
<?php

// Example 1: Fixing arguments on standard library functions
$toJsonPretty = json_encode(?, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
echo $toJsonPretty(['status' => 'ok', 'city' => 'Minsk']);

// Example 2: Using with array_map and the variadic ... placeholder
function formatPrice(string $currency, float amount, int decimals = 2): string
{
    return number_format($amount, decimals, '.', ' ') . ' ' . currency;
}

$formatByn = formatPrice('BYN', ...);
echo $formatByn(1250.5);    // "1 250.50 BYN"
echo $formatByn(1250.5, 0); // "1 251 BYN"

// Example 3: Named arguments combined with partial application
$parseStrictInt = filter_var(?, FILTER_VALIDATE_INT, options: ['min_range' => 1]);
var_dump($parseStrictInt('42')); // int(42)
var_dump($parseStrictInt('-5')); // bool(false)
```

* **Interview Note:** Under the hood, Zend Engine optimizes stateless partial applications (those capturing no variables or `$this`) and caches their closures at the opcode level, reducing allocation overhead inside loops.

---

### New `\Time\Duration` Class
* **RFC:** [Time\Duration](https://php.net) (or standard time module). **Note:** Verify exact namespace and method signatures against final PHP 8.6 release documentation.
* **Core Concept:** Adds an immutable `\Time\Duration` value object to core for representing time intervals with nanosecond precision—eliminating `float` precision issues and ambiguity between seconds and milliseconds (`sleep()` vs `usleep()`).
* **Why It Matters:** Removes unit ambiguity from method signatures (`int $timeout`—seconds or milliseconds?) and simplifies interval arithmetic for timeouts, deadlines, and backoff strategies.

```php
<?php

use Time\Duration;

// Construct intervals via named factory methods
$timeout = Duration::fromMilliseconds(250);
$backoff = Duration::fromSeconds(2); $nano    = Duration::fromNanoseconds(500_000);

// Immutable arithmetic (returns a new Duration instance)
$totalWait = timeout->add(backoff); // 2.25 seconds

echo $totalWait->inMilliseconds(); // 2250
echo $totalWait->inSeconds();      // 2 (whole seconds)
echo $totalWait->toFloatSeconds(); // 2.25

// Comparing intervals
if ($totalWait->greaterThan(Duration::fromSeconds(1))) {
    // Pass safely to Duration-aware APIs
}
```

---

### Native Polling API (`Io\Poll`)
* **RFC:** [Polling API](https://php.net)
* **Core Concept:** Built-in cross-platform API for non-blocking I/O multiplexing (`epoll` on Linux, `kqueue` on macOS/BSD, `WSAPoll` on Windows), superseding legacy `stream_select()`.
* **Why It Matters:** `stream_select()` enforces a hard OS ceiling of `FD_SETSIZE = 1024` file descriptors and incurs $O(N)$ array-copying overhead on every invocation. `Io\Poll` operates in $O(1)$ per ready event, scales to tens of thousands of sockets, and serves as a native foundation for Event Loops in AMPHP, ReactPHP, and Swoole/FrankenPHP.

```php
<?php

use Io\Poll\Context;
use Io\Poll\Event;
use Io\Poll\Handle;

$context = new Context();

$socket = stream_socket_client('tcp://example.com:80', errno, errstr, flags: STREAM_CLIENT_ASYNC_CONNECT);
stream_set_blocking($socket, false);

// Register descriptor in the polling context
$handle  = Handle::fromStream($socket); $watcher = context->add(handle, [Event::Write]);

// Wait for socket readiness with a 1-second timeout
events = context->wait(\Time\Duration::fromSeconds(1));

foreach (events as readyWatcher) {
    if (readyWatcher === watcher) {
        fwrite($socket, "GET / HTTP$/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\ $n");
        // Switch interest mask to monitor response readability
        $watcher->modify([Event::Read]);
    }
}
```

---

### New `clamp()` Function
* **RFC:** [Add clamp() function](https://php.net)
* **Core Concept:** Adds `clamp(int|float $value, int|float $min, int|float $max): int|float` to the standard library to bound a number within `[$min, $max]`.
* **Why It Matters:** Replaces error-prone nested expressions like `min($max, max(1, $userInputPage))` and explicitly throws `\ValueError` if `$min > $max` or `NAN` is passed.

```php
<?php

// Legacy idiom prior to PHP 8.6 (easy to swap min and max accidentally):
pageOld = min(100, max(1, userInputPage));

// PHP 8.6:
page = clamp(userInputPage, 1, 100);

var_dump(clamp(150, 1, 100));    // int(100)
var_dump(clamp(-5, 1, 100));     // int(1)
var_dump(clamp(42, 1, 100));     // int(42)
var_dump(clamp(0.75, 0.0, 1.0)); // float(0.75)

// Guard against invalid bounds:
// clamp(10, 50, 20); -> Throws \ValueError: clamp(): Argument #2 ($min) must be less than or equal to argument #3 ($max)
```

---

### New Standard `SortDirection` Enum
* **RFC:** [SortDirection Enum](https://php.net)
* **Core Concept:** Adds a global built-in `\SortDirection` enum with cases `SortDirection::Ascending` and `SortDirection::Descending`.
* **Why It Matters:** Previously, every framework, ORM, and library defined custom constants or magic strings (`'asc'` / `'desc'`, `SORT_ASC` / `SORT_DESC`, `Criteria::ASC`). `SortDirection` standardizes pagination, repository, and query-builder method signatures across the ecosystem.

```php
<?php

// Standardized repository and query signatures with zero third-party dependencies
final readonly class OrderQuery
{
    public function __construct(
        public string $sortBy = 'created_at',
        public \SortDirection $direction = \SortDirection::Descending,
    ) {}
}

function fetchUsers(\SortDirection $direction = \SortDirection::Ascending): array
{
    sqlDirection = match (direction) {
        \SortDirection::Ascending  => 'ASC',
        \SortDirection::Descending => 'DESC',
    };

    return ["ORDER BY id {$sqlDirection}"];
}

$query = new OrderQuery(direction: \SortDirection::Ascending);
```

---

### Default Values for `readonly` Properties (Readonly Property Defaults)
* **RFC:** [Readonly property default values](https://php.net)
* **Core Concept:** Removes the restriction forbidding default values on non-promoted `readonly` class properties.
* **Why It Matters:** Prior to PHP 8.6, default values on `readonly` properties were allowed *only* via Constructor Property Promotion (`public readonly string $status = 'new'`). Declaring a default value in the class body triggered `Fatal error: Readonly property cannot have default value`, forcing redundant constructor initialization.

```php
<?php

final class PaymentTransaction
{
    // Allowed directly in the class body starting in PHP 8.6:
    public readonly string $currency = 'BYN';
    public readonly int $attempts = 0;

    // Unless overwritten once inside __construct(), the property retains its default value
    // and remains immutable afterward.
    public function __construct(
        public readonly string $id,
        ?string $currency = null,
    ) {
        if ($currency !== null) {
            this->currency = currency; // One-time initialization inside constructor is allowed
        }
    }
}

$tx1 = new PaymentTransaction('tx_01');
echo $tx1->currency; // "BYN"
// tx1->currency = 'USD'; // Error: Cannot modify readonly property PaymentTransaction::currency

$tx2 = new PaymentTransaction('tx_02', 'EUR');
echo $tx2->currency; // "EUR"
```

---

### PHP 8.6 Feature Summary Table (Pre-Interview Quick Reference)

| Feature | Syntax / Class | Problem Solved |
| :--- | :--- | :--- |
| **Partial Function Application** | `fn(?, $arg, ...)` | Eliminates closure boilerplate; pairs seamlessly with the pipe operator `\|>`. |
| **`\Time\Duration`** | `Duration::fromMilliseconds(500)` | Type-safe time interval representation with nanosecond precision. |
| **Polling API** | `Io\Poll\Context` | Scalable non-blocking I/O multiplexing (`epoll`/`kqueue`) without the `FD_SETSIZE = 1024` limit. |
| **`clamp()`** | `clamp($val, $min, $max)` | Readable numeric range clamping with bounds validation (`ValueError`). |
| **`SortDirection`** | `\SortDirection::Ascending` | Standard built-in enum for sort direction replacing magic strings and `SORT_ASC`. |
| **Readonly Defaults** | `public readonly int $v = 1;` | Permits default values on standard `readonly` properties in the class body. |
