---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Strings in PHP: zend_string, Interned Strings, CoW, and Encodings (mbstring)"
description: "Internal layout of zend_string (24+ bytes) in PHP 7/8, DJBX33A hash caching, interned strings in OPcache SHM, absence of SSO, index mutation, and mbstring."
tags: [php, zend-engine, zend-string, interned-strings, memory, mbstring, utf8]
tracked_components: ["php"]
---

# Strings in PHP: `zend_string`, Interned Strings, and `mbstring`

In PHP, strings are **binary-safe byte arrays** with an explicitly stored byte length (unlike null-terminated `\0` C strings, a PHP string safely stores arbitrary binary payloads including embedded `\0` bytes).

Inside the Zend Engine, every string is represented by **`struct _zend_string`** (`Zend/zend_types.h`).

---

## 1. `zend_string` Struct Layout

```text
+-----------------------------------+

| zend_refcounted_h gc (8 bytes)    | ◄── refcount (uint32) + type_info/flags (IS_STR_INTERNED, etc.)
+-----------------------------------+

| zend_ulong h (8 bytes)            | ◄── Cached DJBX33A hash (0 if not yet computed)
+-----------------------------------+

| size_t len (8 bytes)              | ◄── Byte length of the string (strlen() runs in O(1)!)
+-----------------------------------+

| char val[1] (len + 1 bytes)       | ◄── Flexible Array Member: raw bytes + trailing '\0'
+-----------------------------------+
```

### Key Engineering Properties
1. **24-Byte Header (on x64):** Even an empty non-interned string consumes at least 24 header bytes + 1 null terminator byte (`\0`), rounded up by the ZendMM allocator to **32 bytes**.
2. **`strlen()` in $O(1)$:** Unlike C `strlen()`, PHP's `strlen($str)` does not scan until `\0`—it simply reads the `len` field.
3. **Lazy Hash Caching (`h`):** The `h` field starts at `0`. The first time a string is used as an array key (`$arr[$str]`), Zend Engine computes its hash and caches it inside `zend_string`. Every subsequent array lookup using that string variable reuses the cached hash in $O(1)$.
4. **No Classic SSO (Small String Optimization):** Unlike `std::string` in C++ or `CompactString` in Rust, short strings are not packed inline inside the 16-byte `zval`—instead, PHP avoids allocations through **string interning** and preallocated single-character strings (`ZSTR_CHAR`).

---

## 2. Interned Strings

**String interning** deduplicates immutable strings inside a shared table (`CG(interned_strings)` / OPcache SHM). If `'user_id'` or `'App\Models\User'` appears 500 times across your codebase, **exactly one `zend_string` instance** exists in memory.

### What Gets Interned Automatically
* All string literals in source code (`'hello'`, `"status"`).
* Names of classes, interfaces, traits, methods, functions, properties, and constants.
* Associative array keys loaded from OPcache.
* Single-character strings (all 256 ASCII byte values are preallocated at engine startup in `zend_one_char_string`).

### Properties of `IS_STR_INTERNED`
* **Exempt from Reference Counting:** Assignments and pass-by-value calls never touch `refcount` (avoiding CPU cache-line bouncing when multiple FPM workers read shared memory concurrently).
* **Persist Beyond Request Shutdown:** Remain allocated until the PHP-FPM master process restarts (`opcache.interned_strings_buffer`, defaulting to 8–16 MB).
* **Runtime Allocation:** Userland code cannot manually intern dynamic strings (without FFI), though PHP automatically interns copies of dynamic strings inserted as array keys when context permits.

::: warning `opcache.interned_strings_buffer` Exhaustion
In large Laravel/Symfony codebases with thousands of classes and configuration keys, the default 8 MB buffer fills up quickly. Once exhausted, OPcache stops interning new strings in SHM and each FPM worker duplicates them in private RAM. Recommended production setting: `opcache.interned_strings_buffer=64`.
:::

---

## 3. Copy-on-Write, Concatenation, and String Mutation

PHP strings are formally **mutable by byte offset** (`$str[0] = 'X'`) while adhering to Copy-on-Write (CoW) rules:

```php no-verify
$a = str_repeat('a', 10_000); // zend_string (refcount = 1)
b = a;                       // zend_string (refcount = 2), zero memory copied

$b[0] = 'Z';                   // Triggers CoW: // 1. Allocates a fresh 10,000-byte zend_string for $b
                               // 2. Resets cached hash (h = 0)
                               // 3. Mutates byte 0 to 'Z'
```

### Concatenation Optimizations in Zend VM
1. **`ROPE_INIT` / `ROPE_ADD` / `ROPE_END`:** When interpolating strings like `"Hello $user, your order #$id is $status"`, the compiler **avoids** chained intermediate allocations. Instead, it builds a temporary pointer array (`zend_string**` rope) on the VM stack, sums `total_len`, and allocates heap memory **once**.
2. **Compound Assignment `.=` (`ASSIGN_OP`):** If the target string has `refcount == 1` (no other references exist), Zend Engine attempts to grow its buffer in place via `erealloc()` without allocating a new `zend_string`.

---

## 4. Byte Functions vs. `mbstring` (UTF-8)

Standard string functions (`strlen`, `substr`, `strpos`, `strtolower`) operate on **single-byte encodings (ASCII / raw bytes)**, whereas UTF-8 is a **variable-width encoding (1 to 4 bytes per code point)**.

| Task | Byte Function ($O(1)$ / Fast) | Multibyte Equivalent (`mbstring`, $O(N)$) | Hazard of Byte Functions on UTF-8 |
| :--- | :--- | :--- | :--- |
| String length | `strlen($s)` — reads `s->len` in **$O(1)$** | `mb_strlen($s, 'UTF-8')` — scans bytes in **$O(N)$** | `'Привет'` returns `12` bytes instead of `6` characters |
| Substring slicing | `substr($s, 0, 5)` — pointer offset in **$O(1)$** | `mb_substr($s, 0, 5, 'UTF-8')` — scans code points in **$O(N)$** | Can slice a multibyte sequence in half, producing invalid UTF-8 (`\xFF\xFD`) |
| Substring search | `strpos($s, $sub)` — returns **byte** offset | `mb_strpos($s, $sub, 0, 'UTF-8')` — returns **character** offset | Mixing byte offsets from `strpos` with `mb_substr` corrupts slicing |
| Case folding | `strtolower($s)` | `mb_strtolower($s, 'UTF-8')` | Cyrillic and accented characters remain uppercase |

::: tip Hybrid Optimization Pattern (`strpos` + `substr`)
Because `strpos($haystack, $needle)` matches an exact byte sequence, it **always lands on a valid UTF-8 character boundary** (UTF-8 continuation bytes `10xxxxxx` never collide with leading bytes `0xxxxxxx` or `11xxxxxx`). Combining byte-level `strpos()` + `substr()` up to the matched byte offset is 100% UTF-8 safe and orders of magnitude faster than `mb_strpos()` + `mb_substr()`.
:::

---

## 5. Self-Check Mini-Blitz

::: details 1. Why does `mb_strlen($str)` run in $O(N)$ while `strlen($str)` runs in $O(1)$?
`zend_string` stores only the byte length (`len`). To count UTF-8 characters, `mb_strlen()` must scan the entire `val` buffer from start to end, inspecting leading bit patterns (`0xxxxxxx`, `110xxxxx`, `1110xxxx`, `11110xxx`).
:::

::: details 2. What happens if you assign past the end of a string: `$str = 'abc'; $str[5] = 'x';`?
Intermediate byte positions (indexes `3` and `4`) are padded with ASCII spaces (`0x20`), producing `'abc  x'` of byte length 6 (unlike arrays, PHP strings are never sparse).
:::

::: tip Interview Practice
Worked "What will happen?" puzzles on PHP strings (out-of-bounds indexing, negative offsets, string `++` increment, and loose `switch` coercion) are in [PHP String Traps (`zend_string`, UTF-8, Increment, and Loose `switch`)](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-строк-php-zend-string-utf-8-инкремент-и-нестрогий-switch).
:::
