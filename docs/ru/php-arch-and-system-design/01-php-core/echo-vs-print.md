---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Конструкции вывода PHP: echo vs. print, опкоды Zend VM и приоритет операторов"
description: "Разница между echo и print на уровне опкодов Zend Engine (ZEND_ECHO vs ZEND_PRINT), использование в выражениях и правила приоритета операторов."
tags: [php, zend-engine, opcodes, operator-precedence]
tracked_components: ["php"]
---

# Конструкции вывода PHP: `echo` vs. `print`

Обе конструкции (`echo` и `print`) являются **языковыми конструкциями**, а не функциями:
* Не требуют круглых скобок при вызове.
* Не могут вызываться динамически как variable functions (`$fn = 'echo'; $fn();` выбросит `Fatal error: Uncaught Error: Call to undefined function echo()`).

---

## 1. Ключевые отличия и опкоды Zend VM

| Критерий | `echo` | `print` |
| :--- | :--- | :--- |
| **Опкод Zend VM** | `ZEND_ECHO` (`void`) | `ZEND_PRINT` (возвращает `IS_LONG` `1`) |
| **Возвращаемое значение** | Нет (`void`) | Всегда `1` (`int`) |
| **Аргументы** | Несколько через запятую | Строго один аргумент |
| **Контекст выражений** | Запрещён (`ParseError`) | Разрешён в любом месте, где ожидается значение |
| **Короткий тег** | `<?= $var ?>` | Отсутствует |

### Физика памяти и компиляция в опкоды

Проверить сгенерированные опкоды можно через CLI:
```bash
php -d opcache.enable_cli=1 -d opcache.opt_debug_level=0x10000 script.php
```

* **Потоковый вывод (`echo`):** Передача аргументов через запятую генерирует серию независимых опкодов `ECHO`, отправляющих данные напрямую в SAPI (`zend_write`) без аллокации промежуточной строки в куче (heap).
  ```php
  echo 'Hello, ', $name, '!';
  // Opcodes:
  // ECHO string("Hello, ")
  // ECHO CV0($name)
  // ECHO string("!")
  ```

* **Промежуточная аллокация (`print`):** Так как `PRINT` принимает ровно один операнд, конкатенация вынуждает компилятор генерировать `FAST_CONCAT` (выделение нового `zend_string` в памяти) и временный слот `T3` под возвращаемую единицу.
  ```php
  print 'Hello, ' . $name . '!';
  // Opcodes:
  // T1 = FAST_CONCAT string("Hello, ") CV0($name)
  // T2 = FAST_CONCAT T1 string("!")
  // T3 = PRINT T2
  // FREE T3  <-- Удаляется оптимизатором OPcache DCE в PHP 8+, если результат не используется
  ```

::: warning Ловушка круглых скобок
Одиночный аргумент можно обернуть в скобки: `echo('A');` и `print('A');` валидны. Попытка передать несколько аргументов в скобках вызовет `ParseError`:
```php no-verify
echo 'A', 'B';   // OK
echo('A', 'B');  // ParseError: syntax error, unexpected token ","
```
:::

---

## 2. Использование `print` внутри выражений

Поскольку `print` всегда вычисляется в `1` (truthy `int`), его можно встраивать туда, где `echo` вызывает синтаксическую ошибку:

```php
// 1. Ветки тернарного оператора (обе ветки обязаны возвращать значение)
$isAdmin ? print 'Granted' : print 'Denied';

// 2. Short-circuit логика и фолбэки
$debug && print "Debug active\n";
$conn = mysqli_connect($h, u, p) or print 'Connection failed';

// 3. Стрелочные функции (одно выражение после =>)
$log = fn(string $msg): int => print "[LOG] $msg\n";

// 4. Выражения match (PHP 8.0+)
$status = match ($code) { 200 => print 'OK', 404 => print 'Not Found', default => print 'Error', }; // $status === 1
```

---

## 3. Приоритет операторов вокруг `print`

`print` находится почти в самом низу таблицы приоритетов PHP — **ниже**, чем `.` (конкатенация), `&&`, `||`, `??`, `? :` и `=`, но **выше**, чем текстовые логические операторы `and`, `xor`, `or`. Из-за этого `print` жадно поглощает всё выражение справа от себя вплоть до `;` или `and`/`or`/`xor`.

**Цепочка приоритетов (от высшего к низшему):**
`.` $\rightarrow$ `&&` $\rightarrow$ `||` $\rightarrow$ `??` $\rightarrow$ `? :` $\rightarrow$ `=` $\rightarrow$ **`print`** $\rightarrow$ `and` $\rightarrow$ `xor` $\rightarrow$ `or`

| Выражение | Как группирует парсер PHP | Особенность |
| :--- | :--- | :--- |
| `print "A" && print "B"` | `print ("A" && (print "B"))` | `&&` связывает сильнее `print`; правый `print` выполнится первым |
| `print "A" and print "B"` | `(print "A") and (print "B")` | `and` ниже `print`; оба вызова выполнятся строго слева направо |
| `print "A" . print "B"` | `print ("A" . (print "B"))` | `.` связывает сильнее `print`; сначала выведется `B`, затем `A1` |
| `print "User: " . $x ?? "Guest"` | `print (("User: " . $x) ?? "Guest")` | `.` выше `??`; левая часть станет не-null строкой, нужны скобки `($x ?? "Guest")` |
| `$a = print "Hi" and print "!"` | `($a = (print "Hi")) and (print "!")` | `=` выше `print`, а `print` выше `and`; в `$a` запишется `1` |

::: tip Практика на собеседовании
Разобранные задачи в формате «What will happen?» по этим конструкциям вынесены в раздел [Ловушки конструкций вывода (`echo` / `print`) и приоритета операторов](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-конструкций-вывода-echo-print-и-приоритета-операторов).
:::
