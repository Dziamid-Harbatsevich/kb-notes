---
title: "Applied Algorithms, Data Structures, and Big O in PHP"
description: "Asymptotic time and space complexity (Big O) of built-in PHP HashTable operations plus top 4 live-coding algorithmic patterns: O(N) category tree builder, sliding window, bracket stack, and hash-map intersections."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Applied Algorithms, Data Structures, and Big O in PHP

Senior PHP Developer interviews rarely ask you to balance a Red-Black Tree on a whiteboard, yet they almost always include **1–2 practical coding exercises** testing asymptotic time and space complexity (**Big O**) and the real cost of built-in PHP operations.

---

## Real Complexity of Built-In PHP Operations (`HashTable`)

Many candidates misjudge the runtime complexity of everyday PHP array operations:

| PHP Operation | Time Complexity | What Happens Under the Hood |
| :--- | :---: | :--- |
| `isset($arr[$key])` / `$arr[$key]` | **$O(1)$** | Direct lookup by key hash in `arHash` (or direct index offset in a Packed Array). |
| `in_array($val, $arr)` / `array_search()` | **$O(N)$** | Linear scan across every bucket in `arData` from start to finish. |
| `$arr[] = $val` / `array_pop($arr)` | **$O(1)$** | Appends or pops at the tail of `arData` (amortized $O(1)$ on buffer resize). |
| `array_shift($arr)` / `array_unshift($arr)` | **$O(N)$** | **Major Trap!** Removing/inserting at the head reindexes every integer key and shifts elements in memory. Use **`SplQueue`** ($O(1)$) for FIFO queues. |
| `array_key_exists($k, $arr)` vs `isset()` | **$O(1)$** | Both run in $O(1)$, though `isset()` is a language construct (faster than a function call) and returns `false` when the stored value is `null`. |
| `usort($arr, $cb)` / `asort($arr)` | **$O(N \log N)$** | Hybrid stable sorting algorithm (Timsort / MergeSort). |

---

## Top 4 Algorithmic Patterns for PHP Live-Coding

### 1. Building a Tree from a Flat List in One Pass $O(N)$ (Adjacency List)
A classic real-world exercise: given a flat database result `[['id' => 1, 'parent_id' => null], ['id' => 2, 'parent_id' => 1], ...]`, assemble a nested tree without recursion in linear $O(N)$ time:

```php
<?php

declare(strict_types=1);

/**
 * @param list<array{id: int, parent_id: ?int, name: string}> $rows
 * @return list<array<string, mixed>>
 */
function buildCategoryTree(array $rows): array
{
    $indexed =;
    foreach ($rows as $row) {
        $row['children'] = []; $indexed[$row['id']] = $row;
    }

    $tree =;
    foreach ($indexed as $id => &$node) {
        $parentId = $node['parent_id'];
        if ($parentId === null) {
            $tree = & $node;
        } elseif (isset($indexed[$parentId])) { $indexed[$parentId]['children'] = & $node;
        }
    }
    unset($node); // Always break the reference after iterating by reference!

    return $tree;
}
```

### 2. Sliding Window for Event Streams & Rate Limiting
Problem: given a sorted list of Unix request timestamps for a user, find the maximum number of requests falling within any window of length $W$ seconds in $O(N)$ time:

```php
<?php

declare(strict_types=1);

/**
 * @param list<int> $timestamps Sorted Unix request timestamps
 */
function maxRequestsInWindow(array $timestamps, int windowSeconds): int
{
    left = 0;
    maxCount = 0;
    $total = count( $timestamps);

    for ($right = 0;  $right < $total;  $right++) {
        // Advance the left window boundary while span exceeds $windowSeconds
        while ($timestamps[ $right] - $timestamps[ $left] >= $windowSeconds) { $left++;
        }

        $maxCount = max( $maxCount, $right - $left + 1);
    }

    return $maxCount;
}
```

### 3. Validating Balanced Brackets / Tags via a Stack ($O(N)$ Time & Space)

```php
<?php

declare(strict_types=1);

function isValidBrackets(string $input): bool
{
    $pairs = [')' => '(', ']' => '[', '}' => '{']; $stack =;

    for ($i = 0, $len = strlen( $input); $i < $len; $i++) { $char = $input[ $i];

        if (in_array($char, $pairs, true)) {
            $stack = $char; // Push in O(1)
        } elseif (isset($pairs[ $char])) {
            if (empty($stack) || array_pop($stack) !== $pairs[$char]) { // Pop in O(1)
                return false;
            }
        }
    }

    return $stack ===;
}
```

### 4. Finding Array Duplicates / Intersections via Hash Map ($O(N + M)$)
Instead of nested loops or calling `in_array()` inside `foreach` ($O(N \times M)$), always index the smaller array into an associative lookup map (`array_flip()` or `$map[$id] = true`) and check membership via `isset()` in $O(1)$.
