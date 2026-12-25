---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "PHP Array Internals: HashTable, Packed Array, and Operation Complexity"
description: "Internal architecture of zend_array in PHP 7/8: HashTable vs Packed Array, 32-byte Bucket layout, nTableMask hash translation table, rehashing, and Big O complexity."
tags: [php, zend-engine, hashtable, packed-array, data-structures, performance]
tracked_components: ["php"]
---

# PHP Array Internals: `HashTable` vs. `Packed Array`

PHP has no separate built-in types for lists, dictionaries, or sets—every array is backed by a single C structure, **`zend_array`** (an ordered hash table implementation `HashTable` in `Zend/zend_hash.c`).

In PHP 7+, array internals were redesigned from the ground up: individual `Bucket` entries shrank from 72 bytes to **32 bytes**, elements are stored in a contiguous array (CPU L1/L2 cache-friendly), and sequential integer lists gained the **Packed Array** optimization.

---

## 1. `zend_array` (HashTable) Architecture

Every `zend_array` consists of a 56-byte header plus a single contiguous memory block (`arData`) split into two regions:

```text
  arData (negative offsets)             arData (positive offsets: 0 .. nTableSize-1)
+--------+--------+--------+--------+  +------------+------------+------------+------------+

| idx -4 | idx -3 | idx -2 | idx -1 |  | Bucket [0] | Bucket [1] | Bucket [2] | Bucket [3] |
+--------+--------+--------+--------+  +------------+------------+------------+------------+
   ▲                                      ▲
   └── Hash translation table             └── Contiguous element array (insertion order)
       (nTableMask = -4)
```

### Core `zend_array` Header Fields
* **`arData`:** Pointer to the start of the `Bucket` array.
* **`nTableSize`:** Current array capacity—**always a power of two** (`8`, `16`, `32`, `64`...). Minimum non-empty capacity is `8` elements.
* **`nTableMask`:** Negative bitmask (`-nTableSize`, e.g., `-8` = `0xFFFFFFF8`), used to compute the hash translation table index in a single bitwise OR: `nIndex = h | nTableMask` (avoiding expensive `%` modulo division).
* **`nNumUsed`:** Index of the next free `Bucket` slot (including deleted tombstone holes).
* **`nNumOfElements`:** Live element count (`count($arr)` runs in **O(1)** by reading this field directly).

### `Bucket` Structure (32 Bytes)
```text
+-----------------------------------+

| zval val (16 bytes)               | ◄── Element value
+-----------------------------------+

| zend_ulong h (8 bytes)            | ◄── Integer key OR DJBX33A hash of string key
+-----------------------------------+

| zend_string *key (8 bytes)        | ◄── Key pointer (NULL for integer keys)
+-----------------------------------+
```

### How Insertion Order Is Preserved (`foreach`)
Unlike unordered hash maps, PHP guarantees deterministic iteration in insertion order:
1. New elements are always appended sequentially to `arData[nNumUsed++]`.
2. The new bucket index is written into the hash translation table at `arData[h | nTableMask]`.
3. On hash collisions, the previous bucket index is stored inside the `u2.next` metadata field of `Bucket.val` (an intrusive singly linked list inside the same buffer with zero extra `malloc` calls).
4. During `foreach`, PHP scans `arData[0 .. nNumUsed - 1]` linearly, skipping deleted slots (`IS_UNDEF`).

---

## 2. `Packed Array` Optimization (`HASH_FLAG_PACKED`)

When an array is created as a standard sequential list with ascending integer keys `0, 1, 2, ...` (`$list = ['a', 'b', 'c']`), PHP sets the **`HASH_FLAG_PACKED`** flag:

| Dimension | `Packed Array` (List) | Standard `HashTable` (Dictionary) |
| :--- | :--- | :--- |
| **Activation Condition** | Integer-only keys in strictly ascending order (`0, 1, 2...` or sparse ascending keys where `array_is_list() == false`) | String keys present or out-of-order integer keys (`[2 => 'a', 1 => 'b']`) |
| **Translation Table** | Degenerates to 2 dummy entries (`nTableMask = -2`), saving RAM | Full `nTableSize * 4` byte translation table |
| **Key Lookup `$arr[$i]`** | Direct offset `arData[$i]` in **1 CPU instruction** without hashing | Hash calculation $\rightarrow$ bitmask $\rightarrow$ collision chain traversal |
| **Memory Footprint** | ~1.5–2x smaller on large arrays | Full hash table metadata overhead |

::: warning Irreversible `Packed` $\rightarrow$ `HashTable` Conversion
As soon as you insert a string key (`$list['foo'] = 1`), assign an integer key smaller than the current maximum (`$list[0] = 'x'` after `$list[5]`), or call `array_unshift()`, a `Packed Array` converts permanently into a full `HashTable`, allocating the translation table and rebuilding hash indexes.
:::

---

## 3. Element Deletion & Rehashing

Calling `unset($arr['key'])` **does not shift** subsequent elements in `arData`, preserving $O(1)$ deletion complexity:
1. PHP writes the **`IS_UNDEF`** tombstone marker into `Bucket.val.u1.type`.
2. `nNumOfElements` decrements by 1, while **`nNumUsed` stays unchanged**.

### When Rehashing Triggers (`zend_hash_rehash`)
Once `nNumUsed` reaches `nTableSize`, PHP inspects the tombstone count (`nNumUsed - nNumOfElements`):
* **If many deleted holes exist:** PHP **does not allocate new memory**—it performs an **in-place compaction (`in-place rehash`)**, sliding live buckets left to close `IS_UNDEF` gaps and rebuilding the translation table.
* **If the array is genuinely full of live items:** PHP allocates a `2 * nTableSize` buffer (2x growth factor) and copies all live buckets in $O(N)$.

---

## 4. Big O Operation Complexity

| Operation | Function / Syntax | Complexity | Notes |
| :--- | :--- | :--- | :--- |
| Read / write by key | `$arr[$k]`, `isset($arr[$k])` | **$O(1)$** (amortized) | Worst-case $O(N)$ under crafted hash collisions (HashDoS) |
| Append to end | `$arr[] = $v`, `array_push()` | **$O(1)$** (amortized) | $O(N)$ when resizing `nTableSize * 2` |
| Delete by key | `unset($arr[$k])` | **$O(1)$** | Sets `IS_UNDEF` tombstone without shifting memory |
| Element count | `count($arr)` | **$O(1)$** | Reads `nNumOfElements` directly from header |
| Prepend / shift from start | `array_unshift()`, `array_shift()` | **$O(N)$** | Reindexes all integer keys and shifts `arData` |
| Search by value | `in_array()`, `array_search()` | **$O(N)$** | Linear bucket scan; convert to `isset($map[$val])` for hot lookups |
| Merge / diff | `array_merge()`, `array_diff()` | **$O(N + M)$** | Allocates a new `zend_array` and copies buckets (respecting CoW) |

::: tip HashDoS Attacks & PHP Defense
Because string keys are hashed with DJBX33A, an attacker can craft thousands of keys colliding into a single bucket, degrading `$_POST` / `$_GET` insertion to $O(N^2)$. PHP mitigates this in `php.ini` via `max_input_vars = 1000` (capping collision chain length during request parsing).
:::

---

## 5. Self-Check Mini-Blitz

::: details 1. Why is `isset($flippedArray[$value])` orders of magnitude faster than `in_array($value, $array, true)`?
`in_array()` performs an $O(N)$ linear scan across every bucket in `arData`, comparing each `zval`. `isset($flippedArray[$value])` hashes the key `$value` and looks up `h | nTableMask` in the translation table in $O(1)$ time.
:::

::: details 2. Why does `array_slice($arr, 0, 10)` reset numeric keys while preserving string keys?
The fourth parameter `$preserve_keys` defaults to `false`: PHP reindexes integer keys starting from `0` in the returned slice (keeping it in `Packed Array` format), whereas string keys cannot be reindexed and remain intact.
:::

::: tip Interview Practice
Worked "What will happen?" puzzles on PHP array internals (`Packed` vs `HashTable`, implicit key coercion collisions, `array_merge` vs `+`, and `in_array` without strict mode) are in [PHP Array Traps (`HashTable`, Key Coercion, `array_merge` vs `+`)](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-массивов-php-hashtable-приведение-ключей-array-merge-vs).
:::

