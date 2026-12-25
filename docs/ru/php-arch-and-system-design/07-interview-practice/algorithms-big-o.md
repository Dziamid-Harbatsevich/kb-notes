---
title: "Прикладные алгоритмы, структуры данных и Big O в PHP"
description: "На собеседованиях Senior PHP Developer редко просят балансировать красно-чёрное дерево на доске, но почти всегда дают 1–2 прикладные задачи на оценку асимптотич"
tags: ["php-arch-and-system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Прикладные алгоритмы, структуры данных и Big O в PHP

На собеседованиях Senior PHP Developer редко просят балансировать красно-чёрное дерево на доске, но почти всегда дают **1–2 прикладные задачи** на оценку асимптотической сложности (**Big O**) по времени и памяти и знание реальной стоимости встроенных операций PHP.

---

## Реальная сложность встроенных операций PHP (`HashTable`)

Многие кандидаты ошибаются в оценке сложности привычных функций работы с массивами:

| Операция в PHP | Сложность по времени | Почему так устроено под капотом |
| :--- | :---: | :--- |
| `isset($arr[$key])` / `$arr[$key]` | **$O(1)$** | Прямой поиск по хешу ключа в `arHash` (или по смещению в Packed Array). |
| `in_array($val, $arr)` / `array_search()` | **$O(N)$** | Линейный перебор всех бакетов в `arData` с начала до конца. |
| `$arr[] = $val` / `array_pop($arr)` | **$O(1)$** | Добавление или удаление с конца `arData` (амортизированное $O(1)$ при расширении буфера). |
| `array_shift($arr)` / `array_unshift($arr)` | **$O(N)$** | **Опасная ловушка!** Удаление/вставка в начало заставляет PHP заново переиндексировать все числовые ключи и сдвигать элементы в памяти. Для очередей FIFO используйте **`SplQueue`** ($O(1)$). |
| `array_key_exists($k, $arr)` vs `isset()` | **$O(1)$** | Обе работают за $O(1)$, но `isset()` является языковой конструкцией (быстрее вызова функции) и возвращает `false`, если значение ключа равно `null`. |
| `usort($arr, $cb)` / `asort($arr)` | **$O(N \log N)$** | Гибридная стабильная сортировка (Timsort / MergeSort). |

---

## Топ-4 алгоритмических паттерна на Live-Coding в PHP

### 1. Построение дерева из плоского списка за один проход $O(N)$ (Adjacency List)
Классическая задача из реальной практики: из БД получена плоская таблица категорий `[['id' => 1, 'parent_id' => null], ['id' => 2, 'parent_id' => 1], ...]`. Нужно собрать вложенное дерево без рекурсии и за линейное время $O(N)$:

```php
<?php

declare(strict_types=1);

/**
 * @param list<array{id: int, parent_id: ?int, name: string}> $rows
 * @return list<array<string, mixed>>
 */
function buildCategoryTree(array $rows): array
{
    $indexed = [];
    foreach ($rows as $row) {
        $row['children'] = []; $indexed[$row['id']] = $row;
    }

    $tree = [];
    foreach ($indexed as $id => & $node) {
        $parentId = $node['parent_id'];
        if ($parentId === null) {
            $tree[] = & $node;
        } elseif (isset($indexed[$parentId])) { $indexed[$parentId]['children'][] = & $node;
        }
    }
    unset($node); // Обязательно разрываем ссылку после foreach по ссылке!

    return $tree;
}
```

### 2. Скользящее окно (Sliding Window) для потоков событий и Rate Limiting
Задача: дан отсортированный по времени массив таймстемпов запросов пользователя; найти максимальное количество запросов, попавших в любое окно длиной $W$ секунд, за $O(N)$:

```php
<?php

declare(strict_types=1);

/**
 * @param list<int> $timestamps Отсортированные Unix-метки запросов
 */
function maxRequestsInWindow(array $timestamps, int $windowSeconds): int
{
    $left = 0;
    $maxCount = 0;
    $total = count( $timestamps);

    for ($right = 0;  $right < $total;  $right++) {
        // Сдвигаем левую границу окна, пока разница превышает $windowSeconds
        while ($timestamps[ $right] - $timestamps[ $left] >= $windowSeconds) { $left++;
        }

        $maxCount = max( $maxCount, $right - $left + 1);
    }

    return $maxCount;
}
```

### 3. Валидация парных скобок / тегов через Стек ($O(N)$ по времени и памяти)

```php
<?php

declare(strict_types=1);

function isValidBrackets(string $input): bool
{
    $pairs = [')' => '(', ']' => '[', '}' => '{']; $stack = [];

    for ($i = 0, $len = strlen( $input); $i < $len; $i++) { $char = $input[ $i];

        if (in_array($char, $pairs, true)) {
            $stack[] = $char; // Push за O(1)
        } elseif (isset($pairs[ $char])) {
            if (empty($stack) || array_pop($stack) !== $pairs[$char]) { // Pop за O(1)
                return false;
            }
        }
    }

    return $stack === [];
}
```

### 4. Поиск дубликатов / пересечений массивов через Hash Map ($O(N + M)$)
Вместо вложенных циклов или `in_array()` внутри `foreach` ($O(N \times M)$) всегда индексируем меньший массив в ассоциативную карту (`array_flip()` или `$map[$id] = true`) и проверяем наличие через `isset()` за $O(1)$.
