---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "PHP Output Constructs: echo vs. print, Zend VM Opcodes, and Operator Precedence"
description: "Differences between echo and print at the Zend Engine opcode level (ZEND_ECHO vs ZEND_PRINT), expression usage, and operator precedence rules."
tags: [php, zend-engine, opcodes, operator-precedence]
tracked_components: ["php"]
---

# PHP Output Constructs: `echo` vs. `print`

Both `echo` and `print` are **language constructs**, not functions:
* Neither requires parentheses when invoked.
* Neither can be called dynamically via variable functions (`$fn = 'echo'; $fn();` throws `Fatal error: Uncaught Error: Call to undefined function echo()`).

---

## 1. Key Differences & Zend VM Opcodes

| Dimension | `echo` | `print` |
| :--- | :--- | :--- |
| **Zend VM Opcode** | `ZEND_ECHO` (`void`) | `ZEND_PRINT` (returns `IS_LONG` `1`) |
| **Return Value** | None (`void`) | Always `1` (`int`) |
| **Arguments** | Multiple comma-separated arguments | Strictly one argument |
| **Expression Context** | Forbidden (`ParseError`) | Allowed anywhere an expression value is expected |
| **Short Echo Tag** | `<?= $var ?>` | None |

### Memory Physics & Opcode Compilation

Inspect generated opcodes via the CLI:
```bash
php -d opcache.enable_cli=1 -d opcache.opt_debug_level=0x10000 script.php
```

* **Streaming Output (`echo`):** Passing comma-separated arguments emits a sequence of independent `ECHO` opcodes that flush bytes directly to SAPI (`zend_write`) without allocating an intermediate concatenated string on the heap:
  ```php
  echo 'Hello, ', $name, '!';
  // Opcodes:
  // ECHO string("Hello, ")
  // ECHO CV0($name)
  // ECHO string("!")
  ```

* **Intermediate Heap Allocation (`print`):** Because `PRINT` accepts a single operand, concatenation forces the compiler to emit `FAST_CONCAT` (allocating a temporary `zend_string` on the heap) plus a temporary slot `T3` for the returned integer `1`:
  ```php
  print 'Hello, ' . $name . '!';
  // Opcodes:
  // T1 = FAST_CONCAT string("Hello, ") CV0($name)
  // T2 = FAST_CONCAT T1 string("!")
  // T3 = PRINT T2
  // FREE T3  <-- Eliminated by OPcache DCE optimizer in PHP 8+ when return value is unused
  ```

::: warning Parentheses Trap
A single argument may be wrapped in parentheses (`echo('A');` and `print('A');` are valid), but wrapping multiple comma-separated arguments in parentheses triggers a `ParseError`:
```php no-verify
echo 'A', 'B';   // OK
echo('A', 'B');  // ParseError: syntax error, unexpected token ","
```
:::

---

## 2. Using `print` Inside Expressions

Because `print` always evaluates to `1` (a truthy `int`), it can be embedded in expression positions where `echo` produces a syntax error:

```php
// 1. Ternary operator branches (both branches must yield a value)
$isAdmin ? print 'Granted' : print 'Denied';

// 2. Short-circuit boolean logic & fallbacks
$debug && print "Debug active\n";
$conn = mysqli_connect($h, u, p) or print 'Connection failed';

// 3. Arrow functions (single expression after =>)
$log = fn(string $msg): int => print "[LOG] $msg\n";

// 4. match expressions (PHP 8.0+)
$status = match ($code) { 200 => print 'OK', 404 => print 'Not Found', default => print 'Error', }; // $status === 1
```

---

## 3. Operator Precedence Around `print`

`print` sits near the very bottom of PHP's operator precedence table—**lower** than `.` (concatenation), `&&`, `||`, `??`, `? :`, and `=`, yet **higher** than the word logical operators `and`, `xor`, and `or`. Consequently, `print` greedily consumes everything to its right up to `;` or `and`/`or`/`xor`.

**Precedence Chain (Highest to Lowest):**
`.` $\rightarrow$ `&&` $\rightarrow$ `||` $\rightarrow$ `??` $\rightarrow$ `? :` $\rightarrow$ `=` $\rightarrow$ **`print`** $\rightarrow$ `and` $\rightarrow$ `xor` $\rightarrow$ `or`

| Expression | How PHP Parses It | Nuance |
| :--- | :--- | :--- |
| `print "A" && print "B"` | `print ("A" && (print "B"))` | `&&` binds tighter than `print`; the right-hand `print` runs first |
| `print "A" and print "B"` | `(print "A") and (print "B")` | `and` is lower than `print`; both execute strictly left to right |
| `print "A" . print "B"` | `print ("A" . (print "B"))` | `.` binds tighter than `print`; outputs `B` first, then `A1` |
| `print "User: " . $x ?? "Guest"` | `print (("User: " . $x) ?? "Guest")` | `.` outranks `??`; the left side becomes a non-null string, so wrap `($x ?? "Guest")` in parentheses |
| `$a = print "Hi" and print "!"` | `($a = (print "Hi")) and (print "!")` | `=` outranks `print`, which outranks `and`; `$a` receives `1` |

::: tip Interview Practice
Worked "What will happen?" puzzles on output constructs (`echo` / `print`) and operator precedence are covered in [Output Construct (`echo` / `print`) and Operator Precedence Traps](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-конструкций-вывода-echo-print-и-приоритета-операторов).
:::
