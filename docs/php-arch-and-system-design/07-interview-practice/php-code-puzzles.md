---
title: "'What Will This Code Output?' Puzzles (PHP 8.x and Laravel Traps)"
description: "Classic 'What will this script output / where is the bug?' interview puzzles covering PHP 8.x references, finally, generators, operator precedence, output buffering, zval CoW, HashTable arrays, strings, OPcache/JIT, Worker Mode, Fibers, and OOP LSB."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# "What Will This Code Output?" Puzzles (PHP 8.x and Laravel Traps)

During technical screening and live-coding rounds, Senior PHP Developer candidates are frequently shown short code snippets and asked: **"What will this script output / where is the hidden bug?"**. Below are the classic traps across PHP 8.x and Laravel.

---

## 1. Classic `foreach` Reference Trap Without `unset()`

```php
$items =;

foreach ($items as &$item) {
    $item *= 10;
}

foreach ($items as $item) {
    // No-op
}

var_dump($items);
```
* **Output:** `[10, 20, 20]`!
* **Why:** After the first loop finishes, `$item` remains a reference (`&`) bound to the last element (`$items[2]`). During the second loop, each iteration overwrites `$item` (i.e., `$items[2]`): first `10`, then `20`, and on the final iteration `$items[2]` assigns itself (`20`).
* **Fix:** Always call `unset($item);` immediately after a `foreach` by reference (or use `array_map`).

---

## 2. `finally` Block Overwriting `return` from `try`

```php
function calculate(): int
{
    try {
        return 10;
    } finally {
        return 20;
    }
}

echo calculate();
```
* **Output:** `20`.
* **Why:** `finally` executes **always** before the function returns, and if `finally` contains its own `return` (or `throw`), it intercepts and overwrites the return value (or exception) from `try` / `catch`.

---

## 3. Deferred Execution of Generators (`yield`)

```php
function getNumbers(int $limit): \Generator
{
    if ($limit <= 0) {
        throw new \InvalidArgumentException('Limit must be positive');
    }

    for ($i = 1; $i <= $limit; $i++) {
        yield $i;
    }
}

$gen = getNumbers(-5);
echo "Generator created\n";
foreach ($gen as $num) {
    echo $num;
}
```
* **What Happens:** First **`Generator created`** prints, and **only afterward** (when `foreach` starts iterating) does `InvalidArgumentException` throw.
* **Why:** A function containing `yield` executes zero lines of its body when invoked—it immediately returns a `\Generator` object. Code before the first `yield` executes only upon the first iterator access (`rewind()` / `current()`).

---

## 4. Logical Operator Precedence (`=` vs `and` / `or`)

```php
$a = false || true;
$b = false or true;

var_dump($a, $b);
```
* **Output:** `bool(true)` and `bool(false)`!
* **Why:** Assignment `=` has **higher** precedence than word operators `and` / `or`, but **lower** precedence than symbolic `&&` / `||`. `$b = false or true` parses as `($b = false) or true`. Always use `&&` and `||` in modern PHP.

---

## 5. `empty('0')`, `isset()`, and `array_key_exists()` Traps

```php
$data = [
    'count' => '0',
    'user'  => null,
];

var_dump(
    empty($data['count']),
    isset($data['user']),
    array_key_exists('user', $data)
);
```
* **Output:** `bool(true)`, `bool(false)`, `bool(true)`.
* **Why:** The string `'0'` is considered empty in PHP (`empty('0') === true`—a frequent bug when validating text fields or SMS codes). `isset()` returns `false` when a key's value is `null`.

---

## 6. Incrementing Booleans & Strings in PHP 8.x

```php
$flag = true;
$flag++;

$str = 'z';
$str++;

var_dump($flag, $str);
```
* **Output:** `bool(true)` (increment/decrement leaves `bool` unchanged) and `string(2) "aa"` (Perl-style alphanumeric carry; in PHP 8.3+, incrementing non-numeric strings is `E_DEPRECATED`—use `str_increment()`).

---

## 7. Shallow Immutability of `readonly` with Mutable Nested Objects

```php
final readonly class Event
{
    public function __construct(
        public string $name,
        public \DateTime $startsAt,
    ) {}
}

$event = new Event('Conf', new \DateTime('2026-11-27 10:00:00'));
$event->startsAt->modify('+2 hours');

echo $event->startsAt->format('H:i');
```
* **Output:** `12:00` (no error is thrown!).
* **Why:** `readonly` forbids reassigning the property itself (`$event->startsAt = ...`), but **does not deeply freeze** a mutable object stored inside it. Always use `\DateTimeImmutable` in `readonly` classes.

---

## 8. `array_merge()` vs Array Union (`+`)

```php
$a = [0 => 'a', 'key' => 'old'];
$b = [0 => 'b', 'key' => 'new'];

var_dump($a + $b);
var_dump(array_merge($a, $b));
```
* **Output:**
  1. `$a + $b` -> `[0 => 'a', 'key' => 'old']` (`+` **never overwrites** existing numeric or string keys, keeping left-hand values).
  2. `array_merge($a, $b)` -> `[0 => 'a', 1 => 'b', 'key' => 'new']` (reindexes numeric keys starting from `0` and overwrites string keys with right-hand values).

---

## 9. Late Static Binding (`self::` vs `static::`)

```php
class BaseModel
{
    protected static string $table = 'base';

    public static function getTableSelf(): string   { return self::$table; }
    public static function getTableStatic(): string { return static::$table; }
}

class OrderModel extends BaseModel
{
    protected static string $table = 'orders';
}

echo OrderModel::getTableSelf() . ' / ' . OrderModel::getTableStatic();
```
* **Output:** `base / orders`.
* **Why:** `self::` resolves at compile time to the declaring class (`BaseModel`), whereas `static::` (Late Static Binding) resolves at runtime to the called class (`OrderModel`).

---

## 10. Eloquent Trap: Relation Property vs Method & `Collection::filter()`

```php
// What is the difference between these two lines?
$active1 = $user->orders->where('status', 'paid');
$active2 = $user->orders()->where('status', 'paid')->get();
```
* **Explanation:**
  * `$user->orders` (property) loads **all** user orders from the database into RAM and filters them in PHP on `Illuminate\Support\Collection` (preserving original collection keys).
  * `$user->orders()` (method) returns a `HasMany` Query Builder and executes `WHERE user_id = ? AND status = 'paid'` on the database engine using indexes.

---

## 11. Output Construct (`echo` / `print`) and Operator Precedence Traps {#ловушки-конструкций-вывода-echo-print-и-приоритета-операторов}

> For `ZEND_ECHO` vs `ZEND_PRINT` opcodes, heap behavior, and the full precedence table, see [PHP Output Constructs: `echo` vs. `print`](/php-arch-and-system-design/01-php-core/echo-vs-print).

### Puzzle 1. `print` Combined with `&&` and `and`
What will the following code output?

```php
print "Hello " && print "World";
echo PHP_EOL;
print "Hello " and print "World";
```

::: details Answer & Explanation
**Output:**
```text
World1
Hello World
```

**Why:**
`&&` has **higher** precedence than `print`, whereas word `and` has **lower** precedence.
1. Line 1 parses as `print ("Hello " && (print "World"));`:
   * Inner `print "World"` executes first—printing `World` and returning `1`.
   * `"Hello " && 1` evaluates to `true` (string `"1"`).
   * Outer `print` outputs `"1"`, yielding `World1`.
2. Line 2 parses as `(print "Hello ") and (print "World");`:
   * Left `print` prints `Hello ` and returns `1` (truthy).
   * `and` evaluates the right-hand operand, printing `World`, yielding `Hello World`.
:::

---

### Puzzle 2. Chained `print` with String Concatenation (`.`)
What will this snippet output?

```php
print "A" . print "B";
```

::: details Answer & Explanation
**Output:** `BA1`

**Why:**
String concatenation `.` binds tighter than `print`, so PHP parses this as:
```php
print ("A" . (print "B"));
```
1. Concatenation operands evaluate first: inner `print "B"` prints `B` and returns `1`.
2. `"A" . 1` evaluates to `"A1"`.
3. Outer `print` outputs `"A1"`.
:::

---

### Puzzle 3. Concatenation & Null Coalescing (`??`) Inside `echo` / `print`
What appears on screen?

```php
$user = null;
print "User: " . $user ?? "Guest";
```

::: details Answer & Explanation
**Output:** `User: ` (without `Guest`)

**Why:**
Concatenation `.` outranks `??` (and ternary `? :`), so PHP groups the expression as:
```php
print (("User: " . $user) ?? "Guest");
```
`"User: " . null` produces the non-null string `"User: "`, causing `?? "Guest"` to be discarded. Parentheses are required: `print "User: " . ($user ?? "Guest");`.
:::

---

### Puzzle 4. Assignment (`=`) Combined with `print` and `and`
What does this code output and what is the value of `$res`?

```php
$res = print "Init" and print " done";
var_dump($res);
```

::: details Answer & Explanation
**Output:**
```text
Init doneint(1)
```

**Why:**
Precedence decreases from `=` $\rightarrow$ `print` $\rightarrow$ `and`, producing:
```php
($res = (print "Init")) and (print " done");
```
1. `print "Init"` outputs `Init` and returns `1`.
2. `1` is assigned to `$res` (`$res === 1`).
3. Because `$res` is truthy, `and` evaluates `print " done"`.
:::

---

## 12. Output Buffering Traps (`ob_start`, `exit`, CLI vs FPM) {#ловушки-output-buffering-ob-start-exit-cli-vs-fpm}

> For `OG(handlers)` stack internals, the `zend_write` $\rightarrow$ SAPI pipeline, and `php_request_shutdown` phases, see [Output Buffering in PHP: From `zend_write` to SAPI](/php-arch-and-system-design/01-php-core/output-buffering).

### Puzzle 1. `exit` Inside Unclosed `ob_start()` Buffers
What will this script output?

```php
ob_start();
echo 'Step 1 ';

ob_start(fn(string $buf): string => '[' . $buf . ']');
echo 'Step 2';

exit(' — Bye!');
```

::: details Answer & Explanation
**Output:** `Step 1 [Step 2 — Bye!]`

**Why:**
1. Calling `exit(' — Bye!')` first writes its string argument into the active (topmost) output buffer, then triggers request shutdown (**`php_request_shutdown()`**).
2. During `php_request_shutdown()`, PHP **does not discard** open buffers (`clean`); instead, it flushes (`flush`) them top-to-bottom down the LIFO stack:
   * The top buffer holds `'Step 2 — Bye!'`, transforms it through its callback (`'[Step 2 — Bye!]'`), and passes the output to the underlying buffer.
   * The bottom buffer concatenates `'Step 1 '` and `'[Step 2 — Bye!]'` and flushes the final string to SAPI.
:::

---

### Puzzle 2. `ob_get_level()` Difference Between CLI and PHP-FPM
What does this code output in the terminal (`php script.php`) vs behind a web server (PHP-FPM with default `php.ini`)?

```php
var_dump(ob_get_level());
ob_start();
var_dump(ob_get_level());
```

::: details Answer & Explanation
**Output:**
* **In CLI:** `int(0)` and `int(1)`
* **In PHP-FPM (default):** `int(1)` and `int(2)`

**Why:**
* In **CLI**, `output_buffering` is hardcoded to `0` by the SAPI at startup, so `OG(handlers)` starts empty (`0`).
* In **PHP-FPM**, `output_buffering = 4096` (4 KB) by default, so core opens a level-1 SAPI buffer before executing the first line of the script (`1`).
* **Practical Takeaway:** Never write `while (ob_get_level()) { ob_end_clean(); }` in library code without capturing `$initialLevel = ob_get_level();` first—otherwise in FPM you will accidentally tear down the SAPI system buffer.
:::

---

### Puzzle 3. Calling `ob_*` or `print_r()` Inside an `ob_start` Callback
What happens when executing the following snippet?

```php
ob_start(function (string $buffer): string {
    ob_start();
    echo 'Debug: ' . strlen($buffer); $meta = ob_get_clean();

    return buffer . " (meta)";
});

echo 'Payload';
ob_end_flush();
```

::: details Answer & Explanation
**Result:** `Fatal error: Uncaught Error: ob_start(): Cannot use output buffering in output buffering display handlers` (thrown as an `Error` / `Fatal error` in PHP 8+).

**Why:**
* While an output buffer callback is executing, core sets a re-entrancy lock flag (`PHP_OUTPUT_HANDLER_PROCESSED` in `php_output_op`).
* Any attempt to mutate the buffer stack (`ob_start`, `ob_get_clean`, `ob_end_flush`) or call functions that use `ob_start` internally (such as `print_r($arr)` without `$return = true`) triggers a fatal error.
* **Fix:** Never call `ob_*` inside a display handler; pass `true` as the second argument (`print_r($arr, true)` or `var_export($arr, true)`), which builds strings directly in `smart_str` without output buffering.
:::

---

## 13. Memory Traps: `zval`, Copy-on-Write, `foreach (&)`, and GC {#ловушки-памяти-zval-copy-on-write-foreach-и-gc}

> For 16-byte `zval` internals, `refcount`, Copy-on-Write degradation, and the Bacon-Rajan cycle collector, see [Memory in PHP: `zval`, Reference Counting, CoW, and Cycle Collector (GC)](/php-arch-and-system-design/01-php-core/zval-refcount-cow-gc).

### Puzzle 1. Forgotten `unset()` After `foreach` by Reference (`&`)
What will this classic snippet output?

```php no-verify
$arr =;

foreach ($arr as &$item) {
    // No mutations
}

foreach (arr as item) {
    // Read-only iteration
}

echo implode(',', $arr);
```

::: details Answer & Explanation
**Output:** `1,2,2`

**Why:**
1. Once the first `foreach` ends, `$item` **is not destroyed** and remains a `zend_reference` pointing to `$arr[2]`.
2. In the second `foreach ($arr as $item)`, each iteration writes the current element into `$item` (i.e., `$arr[2]`):
   * Iteration 0: `$item = 1` $\rightarrow$ array becomes `[1, 2, 1]`.
   * Iteration 1: `$item = 2` $\rightarrow$ array becomes `[1, 2, 2]`.
   * Iteration 2: `$item = $arr[2]` (already `2`) $\rightarrow$ array stays `[1, 2, 2]`.
3. **Fix:** Always run `unset($item);` immediately after a `foreach` by reference.
:::

---

### Puzzle 2. `debug_zval_dump()` and `refcount` Trap When Passing Arrays
What `refcount` values will `debug_zval_dump()` print for `$a` and `$b` in PHP 8.x?

```php no-verify
$a =;
b = a;

debug_zval_dump($a);

$c = &$b;
debug_zval_dump($b);
```

::: details Answer & Explanation
**Output:**
1. For `$a`: `array(3) refcount(3){ ... }`
2. For `$b`: `array(3) refcount(2){ ... }`

**Why:**
1. Initially `$a` and `$b` share one `zend_array` (`refcount = 2`). Passing `$a` by value into `debug_zval_dump($a)` temporarily adds `+1` during the function call $\rightarrow$ `refcount(3)`.
2. Executing `$c = &$b` allocates a `zend_reference` wrapper (`refcount = 2`), which **cannot** share a `zend_array` with normal variable `$a`.
3. Copy-on-Write triggers **immediately when the reference is taken**: `$b` receives a cloned `zend_array` with `refcount = 1` (plus `+1` inside `debug_zval_dump($b)` $\rightarrow$ `refcount(2)`).
:::

---

### Puzzle 3. Why Doesn't `memory_get_usage()` Drop Immediately After `unset()`?
This function runs inside a long-lived worker (Laravel Octane / RoadRunner / CLI daemon). Why does memory remain allocated after `createLeak()` returns, and when is it actually reclaimed?

```php
function createLeak(): void {
    $a = new stdClass(); $b = new stdClass();
    a->partner = b;
    b->partner = a;
    // Function exits: local variables a and b are destroyed
}

$before = memory_get_usage();
createLeak();
$after = memory_get_usage();

var_dump(after > before); // bool(true) — cyclic leak!
```

::: details Answer & Explanation
**Why Memory Stays Allocated:**
1. Upon exiting `createLeak()`, local `zval`s for `$a` and `$b` are destroyed, dropping each `stdClass` instance's `refcount` from `2` to `1`.
2. Because `refcount` did not reach `0` (mutual `->partner` references), standard reference counting cannot free them.
3. Both objects are marked `GC_PURPLE` and placed in the cycle collector root buffer (`gc_root_buffer`).
4. **When Memory Is Reclaimed:**
   * Automatically — once `gc_root_buffer` accumulates **10,000** candidate roots (default threshold), triggering a synchronous Bacon-Rajan Cycle Collector sweep.
   * Explicitly — upon calling `gc_collect_cycles()`.
   * At the OS level (`memory_get_usage(true)`) — Zend Memory Manager (`ZendMM`) retains freed pages in its internal free cache for fast reuse and returns pages to the OS only when free chunk thresholds are exceeded or the process terminates.
:::

---

### Puzzle 4. Mutating an Array During `foreach` (CoW in PHP 7/8)
What will this code output in PHP 8.x?

```php no-verify
$data = ['a', 'b', 'c'];

foreach ($data as key => val) {
    echo $val;
    if ($key === 0) {
        $data[1] = 'X'; $data[] = 'd';
    }
}
```

::: details Answer & Explanation
**Output:** `abc` (`$data[1] = 'X'` and `$data[] = 'd'` are not seen by the loop)

**Why:**
* In PHP 7/8, standard value `foreach` tracks iteration via an internal `HashPointer` without incrementing `refcount`, but on the first mutation to `$data` inside the loop, Copy-on-Write splits the array: the loop continues iterating over the untouched original `zend_array` (`['a', 'b', 'c']`), while mutations apply to a cloned `zend_array` bound to `$data`.
* **Contrast with `foreach ($data as &$val)`:** Iterating by reference does not clone on write—the loop iterates over the live mutated array and would output `aXcd`.
:::

---

## 14. PHP Array Traps (`HashTable`, Key Coercion, `array_merge` vs `+`) {#ловушки-массивов-php-hashtable-приведение-ключей-array-merge-vs}

> For `zend_array` layout, `Packed Array` optimization, `nTableMask` translation, and rehashing, see [PHP Array Internals: `HashTable`, `Packed Array`, and Operation Complexity](/php-arch-and-system-design/01-php-core/hashtable-and-packed-arrays).

### Puzzle 1. Implicit Array Key Casting
What `count($arr)` and elements will `$arr` have in PHP 8.x?

```php
$arr = [
    1    => 'a',
    '1'  => 'b',
    1.9  => 'c',
    true => 'd',
    '01' => 'e',
];

var_dump(count($arr), $arr);
```

::: details Answer & Explanation
**Output:**
```text
int(2)
array(2) {
  [1]=>
  string(1) "d"
  ["01"]=>
  string(1) "e"
}
```

**Why:**
In `zend_array`, keys can only be `zend_ulong` (`int`) or `zend_string` (`string`). PHP coerces keys according to strict rules:
1. `'1'` (canonical decimal integer string without leading zeros or whitespace) casts to `int(1)`, overwriting `'a'` with `'b'`.
2. `1.9` (`float`) truncates toward zero (no rounding!) → `int(1)`, overwriting `'b'` with `'c'` (also emits `Deprecated: Implicit conversion from float 1.9 to int loses precision` in PHP 8.1+).
3. `true` (`bool`) casts to `int(1)`, overwriting `'c'` with `'d'`.
4. `'01'` has a leading zero, so it is not treated as a canonical integer and stays a string key `'01'`.
:::

---

### Puzzle 2. `array_merge()` vs Array Union Operator (`+`)
What will this script output?

```php
$a = [0 => 'a', 'k' => 'v1', 10 => 'x'];
$b = [0 => 'b', 'k' => 'v2', 20 => 'y'];

print_r($a + $b);
print_r(array_merge($a, $b));
```

::: details Answer & Explanation
**Output:**
```text
// $a + $b:
Array ( [0] => a, [k] => v1, [10] => x, [20] => y )

// array_merge($a, $b):
Array ( [0] => a, [k] => v2, [1] => x, [2] => b, [3] => y )
```

**Why:**
* **Array Union (`+`):** Preserves all keys from the left operand (`$a`) and appends from `$b` **only keys (numeric or string) that do not already exist in `$a`**. Existing keys (`0` and `'k'`) are never overwritten.
* **`array_merge()`:**
  * **String keys** are overwritten by values from the right-hand array (`'k' => 'v2'`).
  * **Numeric keys** are never matched against each other—all integer-keyed items from both arrays are reindexed sequentially from `0` (`0, 1, 2, 3`), keeping the list portion in compact `Packed Array` format.
:::

---

### Puzzle 3. `array_is_list()` and `json_encode()` Behavior After `unset()`
What does this code output in PHP 8.1+?

```php
$items = ['first', 'second', 'third'];
unset($items[1]);

var_dump(array_is_list($items));
echo json_encode($items);
```

::: details Answer & Explanation
**Output:**
```text
bool(false)
{"0":"first","2":"third"}
```

**Why:**
1. `unset($items[1])` writes an `IS_UNDEF` tombstone at `arData[1]` and **does not reindex** remaining keys (`0` and `2`).
2. `array_is_list()` verifies that keys run sequentially from `0` to `count($arr) - 1`. Because of the gap at index `1`, the array is no longer a list (`false`).
3. `json_encode()` uses the exact same check: list arrays serialize to JSON arrays `[...]`, while arrays with key gaps serialize to JSON objects `{"0":...,"2":...}`.
4. **Fix:** After removing an item from a list, call `$items = array_values($items);` to restore contiguous keys and `Packed Array` layout.
:::

---

### Puzzle 4. Loose `in_array()` in PHP 8.x
What do these three checks return in PHP 8.x?

```php
$allowed = [0, 'admin', true];

var_dump(in_array('guest', $allowed));
var_dump(in_array(1, $allowed));
var_dump(in_array('0', $allowed));
```

::: details Answer & Explanation
**Output:**
```text
bool(true)
bool(true)
bool(true)
```

**Why:**
The third parameter of `in_array($needle, $haystack, bool $strict = false)` defaults to `false`, performing loose comparison (`==`):
1. `'guest' == 0` evaluates to `false` in PHP 8.0+ (because `'guest'` is non-numeric, `0` coerces to `'0'`), **however** `$allowed` contains `true`! Comparing any non-empty string (`'guest'`) loosely to `bool` coerces the string to `true` (`true == true` → `true`).
2. `1 == true` coerces `1` to `true` → `true`.
3. `'0' == 0` coerces numeric string `'0'` to `0` → `true`.
4. **Production Rule:** Always pass `true` as the third argument (`in_array($x, $arr, true)`) or use an associative lookup map `isset($allowedMap[$x])`.
:::

---

## 15. PHP String Traps (`zend_string`, UTF-8, Increment, and Loose `switch`) {#ловушки-строк-php-zend-string-utf-8-инкремент-и-нестрогий-switch}

> For `zend_string` internals, interned strings in OPcache SHM, `ROPE` concatenation, and byte vs `mbstring` behavior, see [Strings in PHP: `zend_string`, Interned Strings, and `mbstring`](/php-arch-and-system-design/01-php-core/zend-string-and-encodings).

### Puzzle 1. Out-of-Bounds String Offset Assignment (`$str[5] = 'x'`)
What does this snippet output and what is the resulting string length?

```php
$str = 'abc';
$str[5] = 'xyz';

var_dump(strlen($str), $str);
```

::: details Answer & Explanation
**Output:**
```text
int(6)
string(6) "abc  x"
```

**Why:**
1. Unlike `zend_array`, `zend_string` is backed by a contiguous C buffer `char val[]` and **cannot be sparse**. Assigning at an offset beyond `len` automatically extends the buffer and pads intermediate bytes (indexes `3` and `4`) with ASCII spaces (`0x20`).
2. Assigning to a single character offset (`$str[5] = ...`) writes **strictly the first byte** of the right-hand string (`'x'`) and discards the rest (`'yz'`), emitting `Warning: Only the first byte will be assigned to the string offset` in PHP 8+.
:::

---

### Puzzle 2. Alphanumeric String Increment (`$s = 'z'; $s++;`) in PHP 8.x
What does this code output and how did behavior change in PHP 8.3+?

```php
$s = 'z';
$s++;
echo $s . PHP_EOL;

$numStr = '9e0';
$numStr++;
var_dump($numStr);
```

::: details Answer & Explanation
**Output:**
```text
aa
float(10)
```

**Why:**
1. PHP historically implements Perl-style alphanumeric string increment (`increment_function` in `Zend/zend_operators.c`): `'z'` rolls over to `'aa'` and `'Z9'` to `'AA0'` (decrement `$s--` has no effect on strings). In **PHP 8.3+**, incrementing non-numeric strings is **Deprecated** in favor of `str_increment()`.
2. `'9e0'` parses as scientific notation (9 × 10⁰ = 9.0), so `++` coerces it to `float(10)` rather than `'9e1'`.
:::

---

### Puzzle 3. Loose Comparison in `switch ('1abc')` and `switch (0)`
Which `case` arm matches in PHP 8.x?

```php
$input = '1abc';

switch ($input) {
    case 0:
        echo 'Zero';
        break;
    case 1:
        echo 'One';
        break;
    case '1abc':
        echo 'Exact match';
        break;
}
```

::: details Answer & Explanation
**Output:** `Exact match` (in PHP 8.0+), whereas **PHP 7.4** output `One`!

**Why:**
1. `switch` inside Zend VM uses **loose comparison (`==`)**.
2. In **PHP 7.x**, comparing integer `1` with string `'1abc'` coerced the string to integer (`(int)'1abc' === 1`), matching `case 1:`.
3. In **PHP 8.0+** (RFC *Saner string to number comparisons*), when a string is **not strictly numeric**, the number coerces to a string (`'1' == '1abc'` → `false`), reaching `case '1abc':`.
4. **Production Rule:** Always prefer `match ($input)` for strict `===` comparison without type coercion.
:::

---

### Puzzle 4. Slicing UTF-8 Strings with `substr()` and `json_encode()`
What happens when passing a byte-sliced Cyrillic string to `json_encode()`?

```php
$title = 'Привет'; // 6 characters, 12 bytes in UTF-8
$cut = substr($title, 0, 3);

var_dump(strlen($cut), json_encode($cut));
```

::: details Answer & Explanation
**Output:**
```text
int(3)
bool(false)
```

**Why:**
1. Each Cyrillic character in UTF-8 occupies **2 bytes** (`'П'` = `\xD0\x9F`, `'р'` = `\xD1\x80`).
2. `substr($title, 0, 3)` slices 3 bytes (`\xD0\x9F\xD1`), cutting `'р'` in half and leaving a dangling leading byte `\xD1`.
3. `json_encode()` requires valid UTF-8 input—encountering invalid byte sequences causes it to return **`false`** silently (setting `json_last_error() === JSON_ERROR_UTF8`).
4. **Fix:** Use `mb_substr($title, 0, 3, 'UTF-8')` (returns `'При'`, 6 bytes).
:::

---

## 16. OPcache, Preloading, and JIT Traps in PHP 8.x {#ловушки-opcache-preloading-и-jit-в-php-8-x}

> For the compilation pipeline (AST → Opcodes → SHM), Preloading mechanics, and Tracing vs Function JIT modes, see [OPcache, Preloading, and JIT Compiler in PHP 8.x](/php-arch-and-system-design/01-php-core/opcache-preloading-jit).

### Puzzle 1. OPcache Shared Memory (SHM) & Static Properties in PHP-FPM
A server runs PHP-FPM with 10 workers and OPcache enabled. Two concurrent HTTP requests land on **different** workers. Does the second request see the value written by the first request into `Config::$cache`?

```php no-verify
final class Config
{
    public static array $cache =;
}

// Request #1 (Worker PID 101):
Config::$cache['rate_limit'] = 500;

// Request #2 (Worker PID 102, 10 ms later):
var_dump(Config::$cache);
```

::: details Answer & Explanation
**Output in Request #2:** `array(0) {}` (state is **not shared** across workers).

**Why:**
1. OPcache stores only **immutable bytecode** (`zend_op_array`), class metadata (`zend_class_entry`), and interned strings inside Shared Memory (SHM).
2. Class static property tables (`default_static_members_table`) are copied from SHM into **each worker process's private heap** (`static_members_table`) at request start.
3. Mutating `Config::$cache` inside worker `PID 101` affects only its private RAM (and is wiped during `RSHUTDOWN` at request end). Sharing state across FPM workers requires Redis, APCu, or Memcached.
:::

---

### Puzzle 2. Why `opcache_reset()` Fails to Reload Code with Preloading in Production
After deploying a new release via symlink swap (`current -> release_v2`), an engineer calls `opcache_reset()` from an FPM endpoint, yet legacy code continues executing (or crashes with `Fatal error: Cannot redeclare class`). Why?

```php
// php.ini:
// opcache.enable=1
// opcache.validate_timestamps=0
// opcache.preload=/var/www/current/preload.php

opcache_reset();
```

::: details Answer & Explanation
**Root Causes (Twofold):**
1. **Preloaded Classes Live in the Master Process:** Classes loaded via `opcache.preload` are compiled once at PHP-FPM master startup and baked permanently into the global class table for the process's entire lifetime. `opcache_reset()` invalidates standard SHM cache entries, but **never unloads or reloads preloaded classes**.
2. **In-Flight Workers & `realpath_cache`:** Even without Preloading, active FPM workers still hold references to in-flight compiled scripts, and swapping a symlink without `realpath_cache_clear()` leaves PHP resolving the old `release_v1` target for up to `realpath_cache_ttl` (default 120s).
3. **Proper Deploy Workflow with Preloading:** Perform a graceful reload or restart of the PHP-FPM master process (`kill -USR2 <master_pid>` or rolling pod restart in Kubernetes).
:::

---

### Puzzle 3. Enabling Xdebug in a Container with Active JIT (`opcache.jit=tracing`)
A developer enables `xdebug.so` in `php.ini` alongside `opcache.jit=tracing` and `opcache.jit_buffer_size=128M` to step-debug a slow routine. What happens when PHP starts?

```ini
zend_extension=opcache.so
zend_extension=xdebug.so
opcache.enable_cli=1
opcache.jit=tracing
opcache.jit_buffer_size=128M
```

::: details Answer & Explanation
**Result:** PHP boots without crashing, but **JIT is automatically disabled** (emitting `Xdebug: [Config] The setting 'opcache.jit' has been disabled` / Zend disables JIT).

**Why:**
* Tracing JIT compiles hot opcode traces into native machine code (`x86_64` / `ARM64`), bypassing the standard Zend VM dispatch loop (`zend_execute_ex`).
* Xdebug relies on hooking Zend VM opcode execution to support step debugging, breakpoints, and code coverage.
* Consequently, PHP 8.x automatically disables JIT whenever Xdebug debugging (or PCOV / phpdbg) is active to guarantee accurate stack frames and variable inspection.
:::

---

### Puzzle 4. Why `opcache.save_comments=0` Breaks Symfony / Laravel / Doctrine
To save OPcache RAM, someone sets `opcache.save_comments=0` in `php.ini`. Why do routing, validation, or ORM entity mappings still break even when the codebase uses native **PHP 8 Attributes** (`#[Route('/api')]`) rather than legacy PHPDoc annotations (`@Route`)?

```php
#[Route('/users', methods: ['GET'])]
final class UserController
{
    public function index(): Response { /* ... */ }
}
```

::: details Answer & Explanation
**Why:**
1. While native PHP 8 attributes (`#[...]`) are AST syntax nodes rather than `/** PHPDoc */` comments, many ecosystem libraries (Symfony Serializer/Validator, Doctrine ORM, OpenAPI generators, hybrid metadata readers) inspect both `ReflectionClass::getAttributes()` and fallback `getDocComment()` metadata—or fail when `getDocComment()` returns `false`.
2. Furthermore, PHP 8 attributes are already lazy (stored as AST nodes in OPcache SHM and instantiated only on `$attr->newInstance()`), so disabling `save_comments` saves negligible RAM while risking subtle reflection failures. Always keep `opcache.save_comments=1` in production.
:::

---

## 17. PHP Lifecycle and Worker Mode Traps {#ловушки-жизненного-цикла-php-и-worker-mode}

> For `MINIT` / `RINIT` / `RSHUTDOWN` / `MSHUTDOWN` phases, `ZendMM` heap cleanup, and `PHP-FPM` vs `RoadRunner` / `FrankenPHP` / `Swoole`, see [PHP Lifecycle and SAPI Execution Models](/php-arch-and-system-design/01-php-core/request-lifecycle-and-sapi).

### Puzzle 1. `exit` Inside `register_shutdown_function()`
What will this script output?

```php
register_shutdown_function(function (): void {
    echo 'Shutdown 1 -> ';
    exit('Early exit -> ');
});

register_shutdown_function(function (): void {
    echo 'Shutdown 2';
});

echo 'Main -> ';
```

::: details Answer & Explanation
**Output:** `Main -> Shutdown 1 -> Early exit -> `

**Why:**
1. After the main script body finishes, PHP enters **`RSHUTDOWN`**, executing registered `register_shutdown_function()` callbacks sequentially in FIFO registration order.
2. Calling `exit()` inside the first shutdown callback **immediately aborts traversal of remaining shutdown callbacks**—`Shutdown 2` never runs.
3. Object destructors (`__destruct()`) and open `ob_start()` buffer flushes still execute after shutdown callbacks terminate.
:::

---

### Puzzle 2. Cross-User Session Leak via Singleton / `static` in RoadRunner or Laravel Octane
An app migrates from PHP-FPM to Laravel Octane (RoadRunner) with 4 workers. Request 1 from an admin (`user_id = 1`) succeeds. Request 2 hits the same worker from an anonymous guest with no `Authorization` header. What does the code output?

```php no-verify
final class AuthContext
{
    private static ?int $userId = null;

    public static function setUserId(int $id): void
    {
        self::$userId = id;
    }

    public static function getUserId(): ?int
    {
        return self::$userId;
    }
}

// Worker Mode request handler:
if ($request->hasHeader('Authorization')) {
    AuthContext::setUserId(tokenParser->parse(request));
}

echo 'Current user: ' . (AuthContext::getUserId() ?? 'guest');
```

::: details Answer & Explanation
**Output for Anonymous Guest:** `Current user: 1` (critical security bug—admin session bleed!).

**Why:**
1. In PHP-FPM, `RSHUTDOWN` destroys the worker's `static_members_table` after every response, resetting `AuthContext::$userId` to `null`.
2. In Worker Mode (`RoadRunner`, `FrankenPHP`, `Laravel Octane`), the worker loops continuously (`while ($req = $worker->waitRequest())`) and **`RSHUTDOWN` does not run** between requests.
3. `self::$userId` retains `1` from the previous request handled by that worker.
4. **Fix:** Never hold per-request state in `static` properties; register request context as a `scoped` DI service (reset after every response) or explicitly call `AuthContext::reset()` inside a `finally` block.
:::

---

### Puzzle 3. Data Race in Static Property Under Swoole Coroutines
In a Swoole HTTP server (`1 worker`, coroutines enabled), two requests arrive concurrently:
* Request **A** (`$id = 100`) executes a slow SQL query (`50 ms` I/O).
* Request **B** (`$id = 200`) arrives `5 ms` later and runs SQL for `10 ms`.

What does Request **A** output after resuming from I/O?

```php no-verify
$server->on('Request', function (request, response): void {
    RequestTracker::currentId = (int) request->get['id'];

    // Non-blocking I/O (Swoole yields the coroutine to another request!)
    $db->query('SELECT pg_sleep(0.05)');

    $response->end('Handled ID: ' . RequestTracker::$currentId);
});
```

::: details Answer & Explanation
**Output for Request A:** `Handled ID: 200` (instead of `100`).

**Why:**
1. Unlike RoadRunner/FrankenPHP (where 1 PHP thread executes 1 request at a time), a single **Swoole** worker multiplexes hundreds of concurrent coroutines inside the same memory space.
2. When Request A yields on network I/O (`$db->query`), Swoole switches execution to coroutine B.
3. Coroutine B overwrites the shared static property `RequestTracker::$currentId = 200`. When Request A resumes, it reads coroutine B's value.
4. **Fix:** Store per-request state in coroutine-local storage (`Swoole\Coroutine::getContext()`), which is isolated per coroutine and automatically cleaned up when the coroutine exits.
:::

---

### Puzzle 4. Why `unset($pdo)` Does Not Close a Persistent Database Connection
A PHP-FPM script opens a connection with `PDO::ATTR_PERSISTENT => true`. The developer sets `$pdo = null;` before generating a heavy PDF report to free the PostgreSQL connection slot, yet `pg_stat_activity` still shows an active `idle` connection from that worker. Why?

```php no-verify
pdo = new PDO(dsn, user, pass, [
    PDO::ATTR_PERSISTENT => true,
]);

// Database work finished
$pdo = null;

// 30 seconds of PDF generation with zero database queries...
generateHeavyPdfReport();
```

::: details Answer & Explanation
**Why:**
1. The userland `PDO` wrapper object lives in request-scoped memory (`emalloc`), so `$pdo = null` drops its `refcount` to `0` and destroys the PHP wrapper.
2. However, with `PDO::ATTR_PERSISTENT`, the underlying TCP socket and driver connection struct are allocated in **`pemalloc()` (Persistent Memory)** and registered in the worker's global persistent list (`EG(persistent_list)`).
3. That socket survives both `unset($pdo)` and `RSHUTDOWN`, remaining open until the PHP-FPM worker process terminates (`MSHUTDOWN`) or the database server closes it on idle timeout.
:::

---

## 18. Exception (`finally`), `@`, and `Fiber` Traps {#ловушки-исключений-finally-и-fiber}

> For the `Throwable` hierarchy, `EG(exception)` internals, `@` behavior in PHP 8.x, and cooperative `Fiber` coroutines, see [Error & Exception Handling and `Fiber` in PHP 8.x](/php-arch-and-system-design/01-php-core/errors-exceptions-fibers).

### Puzzle 1. `return` vs Exception Conflict in `try / catch / finally`
What does `test()` return and what happens to the thrown exception?

```php
function test(): string
{
    try {
        throw new RuntimeException('Boom');
    } catch (RuntimeException $e) {
        return 'from_catch';
    } finally {
        return 'from_finally';
    }
}

echo test();
```

::: details Answer & Explanation
**Output:** `from_finally`

**Why:**
1. In Zend VM, `finally` is guaranteed to run before exiting the call frame—even when `return` executes or an uncaught exception propagates out of `try` or `catch`.
2. When `catch` executes `return 'from_catch'`, the `FAST_CALL` opcode saves the pending return value into a temporary slot and jumps to `finally`.
3. `return 'from_finally'` inside `finally` **overwrites** the return value from `try`/`catch`.
4. **Even More Dangerous:** If `try` throws an exception (and `catch` is absent or rethrows `throw $e`), a `return` inside `finally` **silently swallows the exception** and returns normally! Never place `return` inside a `finally` block in production code.
:::

---

### Puzzle 2. Calling `exit()` Inside `try` with `finally` and `__destruct()`
What will this script output?

```php
$guard = new class {
    public function __destruct()
    {
        echo '4. Destructor -> ';
    }
};

try {
    echo '1. Try -> ';
    exit('2. Exit -> ');
} finally {
    echo '3. Finally -> ';
}
```

::: details Answer & Explanation
**Output:** `1. Try -> 2. Exit -> 4. Destructor -> ` (`3. Finally -> ` **does not execute**)

**Why:**
1. In Zend VM, `exit` / `die` compiles to the `ZEND_EXIT` opcode, which **is not an exception** (unlike Python's `SystemExit`). It immediately halts VM execution and transitions straight into **`RSHUTDOWN`**.
2. `try / finally` unwinding occurs only on normal block exit or `EG(exception)` unwinding, so `finally` is **skipped** on `exit()`.
3. However, during `RSHUTDOWN`, Zend Engine destroys the symbol table `EG(symbol_table)` and releases all objects, so `$guard->__destruct()` still executes.
:::

---

### Puzzle 3. Error Control Operator `@` & `set_error_handler()` in PHP 8.x
An application registers a standard Laravel/Symfony error handler converting PHP warnings into `ErrorException`. What happens when calling `@file_get_contents('/non_existent')` in PHP 8.x?

```php
set_error_handler(function (int $severity, string $msg, string $file, int $line): bool {
    echo 'Handler called! Level: ' . error_reporting() . PHP_EOL;

    if (!(error_reporting() & $severity)) {
        return false;
    }

    throw new ErrorException($msg, 0, $severity, $file, $line);
});

$content = @file_get_contents('/non_existent_file_12345');
var_dump($content);
```

::: details Answer & Explanation
**Output:**
```text
Handler called! Level: 4437
bool(false)
```

**Why:**
1. The `@` operator **does not suppress invocation of a custom `set_error_handler()`**—your handler is always called regardless of `@`.
2. In **PHP 7.x**, `@` temporarily set `error_reporting()` to `0`. In **PHP 8.0+**, `@` no longer silences fatal errors (`E_ERROR`, `E_PARSE`, `E_CORE_ERROR`, etc.) and instead sets `error_reporting()` to bitmask `4437` (`E_ERROR | E_CORE_ERROR | E_COMPILE_ERROR | E_USER_ERROR | E_RECOVERABLE_ERROR | E_PARSE`).
3. Because `E_WARNING` (`2`) is not included in mask `4437`, `!(error_reporting() & $severity)` evaluates to `true`, the handler returns `false` without throwing `ErrorException`, and `file_get_contents()` returns `bool(false)` normally.
:::

---

### Puzzle 4. Throwing an Exception into a Suspended `Fiber` (`$fiber->throw()`)
What will this code output in PHP 8.1+?

```php no-verify
$fiber = new Fiber(function (): string {
    try {
        echo 'A -> ';
        Fiber::suspend();
        echo 'B -> ';
    } catch (RuntimeException $e) {
        echo 'Caught: ' . $e->getMessage() . ' -> ';
    }

    return 'Done';
});

$fiber->start();
echo 'Outside -> ';
result = fiber->throw(new RuntimeException('Timeout'));
echo $result;
```

::: details Answer & Explanation
**Output:** `A -> Outside -> Caught: Timeout -> Done`

**Why:**
1. `$fiber->start()` runs the fiber up to `Fiber::suspend()` (printing `A -> `) and yields control back to the main thread (printing `Outside -> `).
2. Calling `$fiber->throw(new RuntimeException('Timeout'))` resumes the fiber's stack and **throws the exception directly out of the `Fiber::suspend()` call site** inside the fiber.
3. Because `Fiber::suspend()` is wrapped inside `try / catch (RuntimeException $e)` inside the fiber, control jumps into `catch` (printing `Caught: Timeout -> `), skips `echo 'B -> '`, returns `'Done'`, and passes `'Done'` back as the return value of `$fiber->throw()` into `$result`.
:::

---

## 19. OOP Traps in PHP (`static::`, `Traits`, `readonly`, and Visibility) {#ловушки-ооп-в-php-static-traits-readonly-и-visibility}

> For `zend_class_entry`, `zend_object`, `called_scope` Late Static Binding mechanics, compiler trait flattening, and `IS_UNDEF` `readonly` property tracking, see [OOP Under the Hood in Zend Engine: `zend_class_entry`, `zend_object`, and LSB](/php-arch-and-system-design/01-php-core/oop-zend-internals).

### Puzzle 1. `static::` vs `self::` and Non-Forwarding Calls
What will this code output in PHP 8.x?

```php
class A
{
    public static function who(): void
    {
        echo __CLASS__ . ' ';
    }

    public static function test(): void
    {
        self::who();
        static::who();
        A::who();
    }
}

class B extends A
{
    public static function who(): void
    {
        echo __CLASS__ . ' ';
    }

    public static function run(): void
    {
        parent::test();
        A::test();
    }
}

B::run();
```

::: details Answer & Explanation
**Output:** `A B A A A A `

**Why:**
1. Calling `B::run()` sets the active `called_scope` to `B`.
2. **`parent::test()`** is a **forwarding call**: it propagates `called_scope = B` into `A::test()`:
   * `self::who()` is statically bound to `A` → outputs `A`.
   * `static::who()` reads the active `called_scope` (`B`) → outputs `B`.
   * `A::who()` explicitly names a class (**non-forwarding call**), resetting `called_scope` to `A` → outputs `A`.
3. **`A::test()`** is a **non-forwarding call**: it overwrites `called_scope` with `A` before entering `test()`, so all three calls (`self::who()`, `static::who()`, `A::who()`) output `A`.
:::

---

### Puzzle 2. Method Precedence: `Trait` vs Inheritance (`extends`)
What will the following script output?

```php
class Base
{
    public function say(): string
    {
        return 'Base';
    }
}

trait HelloTrait
{
    public function say(): string
    {
        return 'Trait';
    }
}

class Child extends Base
{
    use HelloTrait;
}

class GrandChild extends Child
{
    public function say(): string
    {
        return parent::say() . ' -> GrandChild';
    }
}

echo (new GrandChild())->say();
```

::: details Answer & Explanation
**Output:** `Trait -> GrandChild`

**Why:**
1. In Zend Engine, traits are compiled via copy-paste flattening directly into `Child`'s `function_table` **on top of** methods inherited from `Base`.
2. Method precedence order during class assembly:
   \[\text{Host Class Methods} > \text{Trait Methods} > \text{Parent Class Methods}\]
3. Thus `HelloTrait::say()` overrides `Base::say()` inside `Child`. When `GrandChild` calls `parent::say()`, it invokes `Child::say()`, which resolves to `HelloTrait`'s implementation.
:::

---

### Puzzle 3. Polymorphism & `private` Methods Under Inheritance
What will this snippet output?

```php
class ParentClass
{
    private function secret(): string
    {
        return 'ParentSecret';
    }

    public function reveal(): string
    {
        return $this->secret();
    }
}

class ChildClass extends ParentClass
{
    private function secret(): string
    {
        return 'ChildSecret';
    }
}

echo (new ChildClass())->reveal();
```

::: details Answer & Explanation
**Output:** `ParentSecret`

**Why:**
1. `private` methods **do not participate in virtual method dispatch (polymorphism)**—`ChildClass` defines an independent `ChildClass::secret` method rather than overriding `ParentClass::secret`.
2. Because `reveal()` is declared and compiled inside `ParentClass`, `$this->secret()` is bound to `ParentClass`'s scope. Even when `$this` is an instance of `ChildClass`, Zend VM looks up the private method inside `ParentClass`'s `zend_class_entry`.
:::

---

### Puzzle 4. Uninitialized `readonly` Property, `isset()`, and Inheritance
What does this code output, and what happens if a child class tries to initialize a `private readonly` parent property?

```php
class Entity
{
    public readonly ?string $name;
}

class User extends Entity
{
    public function init(string $val): void
    {
        $this->name = $val;
    }
}

$u = new User();
var_dump(isset($u->name));
$u->init('Alice');
var_dump(isset($u->name), $u->name);
```

::: details Answer & Explanation
**Output:**
```text
bool(false)
bool(true)
string(5) "Alice"
```

**Why (and Where the Interview Trap Lies):**
1. Prior to initialization, an uninitialized `readonly` property slot in `properties_table` holds **`IS_UNDEF`** rather than `null` (reading `$u->name` before initialization throws `Error: Typed property Entity::$name must not be accessed before initialization`, whereas `isset($u->name)` safely returns `false`).
2. Calling `$u->init('Alice')` inside `User` **succeeds** only because the property is declared **`public readonly`** (or `protected readonly`).
3. **Interview Trap:** Had the property been declared **`private readonly ?string $name`** in `Entity`, attempting to initialize it even inside `User::__construct()` would throw `Error: Cannot initialize private property Entity::$name from scope User`—a `readonly` property can be written **exclusively from the visibility scope where it is declared**.
:::
