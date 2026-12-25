---
title: "PHP Standard Library (SPL), Type System, and Built-In Functions"
description: "PHP 8.x type system (loose vs strict comparison, DNF types, variance, attributes), SPL data structures and iterators, array/string traps, Streams, BcMath\\Number, and UTC/DST."
tags: ["php", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# PHP Standard Library (SPL), Type System, and Built-In Functions

Questions on the Standard PHP Library (SPL / `ext-standard`), the PHP 8.x type system, and built-in function edge cases regularly appear in technical interviews to test mastery of the core language without framework abstractions.

---

## PHP 8.x Type System: Comparisons, DNF Types, Variance, and Attributes

### Loose (`==`) vs Strict (`===`) Comparison in PHP 8+
PHP 8.0 fundamentally revised loose comparisons between strings and numbers:
* **Prior to PHP 8.0:** `'abc' == 0` evaluated to `true` (the string was coerced to `0`).
* **Since PHP 8.0:** Numbers coerce to strings only when compared against non-numeric strings. Therefore, `'0' == 0` -> `true`, `'42abc' == 42` -> `false`, and `'abc' == 0` -> `false`.
* **Interview Rule:** Always declare `declare(strict_types=1);`, use strict equality `===`, and pass `strict: true` to `in_array($needle, $haystack, strict: true)`.

### Advanced Types & Variance (LSP)
* **Union Types (PHP 8.0):** `int|float|null`
* **Intersection Types (PHP 8.1):** `Countable & Iterator` (object must implement *both* interfaces simultaneously).
* **DNF Types — Disjunctive Normal Form (PHP 8.2):** Combines intersections and unions in "OR of ANDs" form: `(Countable & Iterator)|array|null`.
* **Covariance and Contravariance (Liskov Substitution Principle):**
  * **Return Type Covariance:** A child method may return a **narrower (more specific)** type than its parent/interface (e.g., interface declares `UserInterface`, implementation returns `AdminUser`).
  * **Parameter Type Contravariance:** A child method may accept a **wider (more general)** parameter type than its parent (interface accepts `AdminUser`, implementation accepts `UserInterface`).

### Native Attributes (`#[Attribute]`) and Reflection API
Attributes (PHP 8.0+) replaced string-parsed PHPDoc annotations with structured metadata validated at the syntax level and exposed through Reflection:

```php
<?php

declare(strict_types=1);

#[\Attribute(\Attribute::TARGET_CLASS | \Attribute::TARGET_METHOD)]
final readonly class RateLimit
{
    public function __construct(
        public int $maxAttempts,
        public int $decaySeconds = 60,
    ) {}
}

#[RateLimit(maxAttempts: 100, decaySeconds: 60)]
final class PaymentController {}

// Reading attributes via Reflection API
$reflection = new \ReflectionClass(PaymentController::class);
attributes = reflection->getAttributes(RateLimit::class);

if ($attributes !== []) {
    /** @var RateLimit $rateLimit */
    rateLimit = attributes[0]->newInstance();
    echo "Limit: {rateLimit->maxAttempts requests per rateLimit->decaySeconds} sec.";
}
```

> For `zend_class_entry` and `zend_object` internals ($O(1)$ offset property access), Late Static Binding (`static::`), and production Reflection costs, see [OOP Under the Hood in Zend Engine](./oop-zend-internals.md).

---

## Standard PHP Library (SPL): Data Structures and Iterators

PHP's general-purpose `array` (`HashTable`) is versatile but carries ~32–72 bytes of per-element overhead. SPL provides specialized structures:

| SPL Class | Underlying Structure | Complexity & Use Case |
| :--- | :--- | :--- |
| **`SplFixedArray`** | Contiguous fixed-length C array | Integer keys `0..N-1` only. Saves 30–50% RAM compared to a standard `array`. |
| **`SplStack` / `SplQueue`** | Doubly linked list (`SplDoublyLinkedList`) | $O(1)$ insertion/removal at both ends. Implements LIFO (stack) and FIFO (queue). |
| **`SplPriorityQueue` / `SplMinHeap` / `SplMaxHeap`** | Binary Heap | $O(\log N)$ extraction of min/max elements (ideal for graph algorithms and schedulers). |
| **`WeakMap`** (PHP 8.0+) | Weak object-keyed hash table | Replaces legacy `SplObjectStorage` for caching object metadata without incrementing `refcount` or leaking memory. |

### `Iterator` vs `IteratorAggregate` & SPL Iterator Composition
* When making a custom collection iterable in `foreach`, almost always implement **`IteratorAggregate`** (requires a single `getIterator(): \Traversable` method where you can use `yield`) instead of the verbose 5-method `Iterator` interface (`current`, `key`, `next`, `rewind`, `valid`).
* **Built-In SPL Iterator Decorators:** `LimitIterator` (stream slicing), `CallbackFilterIterator` (lazy filtering), and `RecursiveDirectoryIterator` + `RecursiveIteratorIterator` (recursive filesystem traversal without manual recursion).

---

## Core Built-In Functions (`array_*`, `str_*`, JSON, PCRE) & Common Traps

### Array Functions (Including PHP 8.4–8.6)
* **Search & Predicate Functions (PHP 8.4+):**
  * `array_find(array $arr, callable $cb): mixed` — returns the **first** matching element (and short-circuits immediately, unlike `array_filter()`).
  * `array_find_key(array $arr, callable $cb): int|string|null` — returns the key of the first matching element.
  * `array_any(array $arr, callable $cb): bool` and `array_all(array $arr, callable $cb): bool` — lazy existential and universal predicates with early short-circuiting.
  * `array_is_list(array $arr): bool` — checks in O(1) (for Packed Arrays) whether keys are sequential `0, 1, ..., count($arr) - 1`.
* **Classic Interview Traps:**
  * **`array_filter()` Preserves Keys!** Filtering `array(10, 20, 30)` for `> 15` yields `[1 => 20, 2 => 30]`. Passing that to `json_encode()` serializes a JSON object `{"1":20,"2":30}` instead of a JSON array `[20, 30]`. Wrap in `array_values()` whenever a JSON list is expected.
  * **`array_merge($a, $b)` vs `$a + $b`:** On colliding **string** keys, `array_merge()` overwrites `$a` with `$b` (right wins), whereas the union operator `+` keeps `$a` (left wins). `array_merge()` reindexes numeric keys from `0`, while `+` leaves numeric keys untouched.
  * **Sorting:** Since PHP 8.0, all sort functions (`usort`, `uasort`, `asort`) are **стабильными** / **stable** (elements with equal comparison keys preserve their original relative order).

### Strings, UTF-8, JSON, and Regular Expressions
* **Bytes vs UTF-8 Code Points:** `strlen('Привет')` returns `12` (bytes), and `substr('Привет', 0, 1)` slices a two-byte sequence in half, producing invalid UTF-8 bytes. For multibyte text, always use `mb_strlen()`, `mb_substr()`, `mb_strtolower()`, and `mb_str_split()`.
* **Modern Substring Helpers (PHP 8.0+):** `str_contains($haystack, $needle)`, `str_starts_with()`, and `str_ends_with()`—readable, fast replacements for `strpos(...) !== false`.
* **Safe JSON Handling:**
  ```php
  // Always pass JSON_THROW_ON_ERROR; otherwise json_decode() silently returns null on malformed JSON
  $data = json_decode($rawJson, associative: true, flags: JSON_THROW_ON_ERROR);
  $json = json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
  ```
* **Regular Expressions (PCRE):** Complex patterns on long inputs can trigger **Catastrophic Backtracking**, causing `preg_match()` to return `false` instead of `0`/`1`. In critical parsers, check `preg_last_error() !== PREG_NO_ERROR` (or `preg_last_error_msg()`).

> For `zend_string` layout, interned strings in OPcache SHM, `ROPE` concatenation optimization, and `mbstring`, see [Strings in PHP: `zend_string`, Interned Strings, and `mbstring`](./zend-string-and-encodings.md).

---

## Error & Exception Hierarchy (`Throwable`)

Since PHP 7.0, all errors and exceptions implement the root **`\Throwable`** interface:

```text
\Throwable (interface; userland classes CANNOT implement directly — extend Exception)
├── \Error (internal PHP engine errors — code bugs to fix rather than silence)
│   ├── \TypeError (wrong argument or return type under strict_types=1)
│   ├── \ValueError (valid type, invalid value: e.g. clamp(10, 50, 20) or json_decode('', depth: 0))
│   ├── \ParseError (syntax error inside eval() or include)
│   ├── \DivisionByZeroError (division by zero)
│   └── \UnhandledMatchError (no arm matched in match())
└── \Exception (application/domain exceptions)
    ├── \LogicException (programmer logic errors: InvalidArgumentException, BadMethodCallException, DomainException)
    └── \RuntimeException (runtime environment failures: network timeouts, DB outages, OutOfBoundsException)
```

* **Critical Nuance:** `catch (\Exception $e)` **does not catch** `TypeError` or `ValueError` because they extend `\Error`. Always use `catch (\Throwable $e)` in global error handlers and queue workers.

> For `EG(exception)` internals in Zend VM, `set_error_handler()` conversion, the `@` operator in PHP 8.x, and uncatchable Fatal Errors, see [Error & Exception Handling and `Fiber` in PHP 8.x](./errors-exceptions-fibers.md).

---

## PHP Streams, Wrappers, and Filters

**PHP Streams** provide a unified interface for files, network sockets, compression, and memory buffers via standard functions (`fopen`, `fread`, `fwrite`, `stream_copy_to_stream`).

* **Essential Built-In Stream Wrappers:**
  * `php://input` — reads the raw HTTP request body (JSON/XML payloads in REST APIs). Reusable multiple times since PHP 5.6.
  * `php://memory` vs `php://temp` — both buffer data in RAM, but **`php://temp` spills automatically to a temporary disk file** once size exceeds **2 MB** (configurable via `php://temp/maxmemory:5242880`), protecting against `memory_limit` OOMs.
  * `compress.zlib://` — transparent on-the-fly `.gz` compression and decompression without loading entire archives into RAM.
* **Streaming Copy Without Buffering in RAM:**
  ```php
  <?php

  $source = fopen('https://example.com', 'rb');
  $dest   = fopen('/tmp/local-export.csv', 'wb');

  if ($source !== false && $dest !== false) {
      // Copies gigabytes in small C-level chunks with minimal RAM overhead
      $bytesCopied = stream_copy_to_stream($source, $dest);
      fclose($source);
      fclose($dest);
  }
  ```

---

## Financial Arithmetic (`BcMath\Number`) & Timezones (UTC / DST)

Senior interviews routinely test how to avoid two costly production bugs: losing cents during tax/discount calculations and schedule drift across Daylight Saving Time transitions.

### 1. Money & Arbitrary-Precision Arithmetic (`BcMath\Number` in PHP 8.4+ & `brick/money`)
* **Why `float` Is Forbidden for Money:** IEEE 754 binary floating-point cannot represent many decimal fractions accurately (`0.1 + 0.2 === 0.30000000000000004`, `(int) ((0.1 + 0.7) * 10) === 7`).
* **Why Integer Cents (`int $amountMinor`) Alone Are Not Enough:** Storing minor units solves addition and subtraction, but percentages (20% VAT, 1.75% acquiring fees, FX conversions) introduce fractional cents.
* **PHP 8.4+ Solution — Object-Oriented `BcMath\Number`:**
  * Immutable arbitrary-precision value object supporting standard operators (`+`, `-`, `*`, `/`, `<=>`):

```php
<?php

declare(strict_types=1);

use BcMath\Number;

$price   = new Number('199.99');
$vatRate = new Number('0.20'); // 20% VAT

// Exact multiplication without precision loss
$vatAmount = price->mul( vatRate); // "39.9980"

// Banker's rounding (Half-Even) to 2 decimal places
$roundedVat = vatAmount->round(2, \RoundingMode::HalfEven); // "40.00"
$total      = price->add( roundedVat);                      // "239.99"
```

* *(For complex multi-currency billing engines built on `BCMath`, **`brick/money`** encapsulates currencies, rounding modes, and penny-allocation distribution when splitting amounts across $N$ recipients).*

### 2. Time Handling, UTC, and the Daylight Saving Time (DST) Trap
1. **Database & Server Storage Rule:**
   * Application servers, Docker containers, and PostgreSQL (`TIMESTAMPTZ`) must always run strictly in **UTC**. Convert to a user's local timezone (`Europe/Minsk`, `America/New_York`) only at the presentation/API edge.
2. **Future Recurring Events Trap (DST):**
   * **Broken Approach:** Scheduling "send a report every day at 09:00 New York time" by computing a single Unix timestamp and adding `86400` seconds. On DST transition days, a local day has 23 or 25 hours, shifting the report to 10:00.
   * **Proper Approach:** Store local wall-clock time (`09:00:00`) alongside the **IANA** timezone identifier (`America/New_York`—**never store a numeric offset like `+03:00`**, which lacks DST rules) and compute each next `UTC` instant via `DateTimeImmutable` + `DateTimeZone`.
