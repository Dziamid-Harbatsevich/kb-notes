---
title: "Примеры расширений Markdown"
description: "Справочные примеры расширений Markdown в VitePress: кастомные контейнеры, таблицы, подсветка строк в блоках кода, группы вкладок и формулы LaTeX."
tags: ["vitepress", "reference"]
verifiedVersion: "1.6.4"
status: "needs-review"
lastUpdated: "2026-12-22"
---

# Примеры расширений Markdown

Эта страница демонстрирует встроенные расширения синтаксиса Markdown, поддерживаемые в **VitePress**.

## Синтаксис заголовков и оглавления

Заголовки уровней `##` и `###` автоматически попадают в правое оглавление страницы (`On this page` / `На этой странице`) и получают якорные ссылки.

### Кастомный якорь заголовка {#custom-anchor}

Вы можете задать явный ID якоря в конце заголовка: `### Заголовок {#custom-anchor}`.

## Кастомные контейнеры (Callouts)

::: info Информация
Это информационный блок `::: info`.
:::

::: tip Совет
Это блок с рекомендацией `::: tip`.
:::

::: warning Внимание
Это блок предупреждения `::: warning`.
:::

::: danger Опасность
Это блок критического предупреждения `::: danger`.
:::

::: details Подробности (сворачиваемый блок)
Содержимое внутри `::: details` скрыто по умолчанию и раскрывается по клику.
:::

## Таблицы GitHub Flavored Markdown

| Компонент | Назначение | Статус |
| :--- | :--- | :---: |
| `VitePress` | Генератор статической документации | Активен |
| `MathJax 3` | Рендеринг математических формул | Включён |
| `MiniSearch` | Локальный полнотекстовый поиск | Включён |

## Подсветка строк и группы кода

### Подсветка строк в блоке кода

```ts {2,5-6}
export function calculateLatency(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b)
  const index = Math.floor(sorted.length * 0.99)

  // Подсвеченный диапазон строк
  return sorted[index] ?? 0
}
```

### Группы вкладок (`::: code-group`)

::: code-group

```php [PHP 8.6]
<?php

declare(strict_types=1);

$status = 'ok';
```

```go [Go 1.27]
package main

const status = "ok"
```

```rust [Rust 2024]
const STATUS: &str = "ok";
```

:::

## Математические формулы (LaTeX)

Встроенная формула: сложность бинарного поиска составляет $O(\log N)$.

Блочная формула:

$$
\text{pm.max\_children} = \left\lfloor \frac{\text{Available RAM}}{\text{Average Worker RSS}} \right\rfloor
$$
