---
title: "Задачи «Что выведет этот код?» (Ловушки PHP 8.x и Laravel)"
description: "На технических скринингах и Live-Coding секциях кандидатам на Senior PHP Developer часто показывают короткие фрагменты кода с вопросом: «Что выведет этот скрипт"
tags: ["php-arch-and-system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Задачи «Что выведет этот код?» (Ловушки PHP 8.x и Laravel)

На технических скринингах и Live-Coding секциях кандидатам на Senior PHP Developer часто показывают короткие фрагменты кода с вопросом: **«Что выведет этот скрипт / где здесь скрыт баг?»**. Ниже собраны 10 самых популярных ловушек языка и фреймворка.

---

## 1. Классическая ловушка ссылки в `foreach` без `unset()`

```php
$items = [1, 2, 3];

foreach ($items as &$item) { $item *= 10;
}

foreach ($items as $item) {
    // Ничего не делаем
}

var_dump($items);
```
* **Что выведет:** `[10, 20, 20]`!
* **Почему:** После первого цикла переменная `$item` осталась ссылкой (`&`) на последний элемент массива (`$items[2]`). Во втором цикле на каждой итерации в `$item` (то есть в `$items[2]`) перезаписывалось текущее значение: сначала `10`, потом `20`, а на последней итерации `$items[2]` присвоилось само себе (`20`).
* **Решение:** Всегда делайте `unset($item);` сразу после `foreach` по ссылке (или используйте `array_map`).

---

## 2. Блок `finally` и перезапись `return` из `try`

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
* **Что выведет:** `20`.
* **Почему:** Блок `finally` выполняется **всегда** перед фактическим выходом из функции, и если внутри `finally` есть свой `return` (или `throw`), он перехватывает и перезаписывает возвращаемое значение (или исключение) из `try` / `catch`.

---

## 3. Отложенное выполнение генератора (`yield`)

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
echo "Генератор создан\n";
foreach ($gen as $num) {
    echo $num;
}
```
* **Что произойдёт:** Сначала выведется строка **`Генератор создан`**, и **только потом** (при старте `foreach`) выбросится `InvalidArgumentException`.
* **Почему:** В PHP тело функции, содержащей `yield`, не начинает выполняться в момент вызова — она мгновенно возвращает объект `\Generator`. Код до первого `yield` исполняется только при первом обращении к итератору (`rewind()` / `current()`).

---

## 4. Приоритет логических операторов (`=` против `and` / `or`)

```php
$a = false || true;
$b = false or true;

var_dump($a, $b);
```
* **Что выведет:** `bool(true)` и `bool(false)`!
* **Почему:** У оператора присваивания `=` приоритет **выше**, чем у словесных операторов `and` / `or`, но **ниже**, чем у символьных `&&` / `||`. Выражение `$b = false or true` парсится как `($b = false) or true`. В современном PHP всегда используйте `&&` и `||`.

---

## 5. Ловушка `empty('0')`, `isset()` и `array_key_exists()`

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
* **Что выведет:** `bool(true)`, `bool(false)`, `bool(true)`.
* **Почему:** Строка `'0'` считается в PHP пустой (`empty('0') === true` — частый баг при валидации текстовых полей или SMS-кодов). Конструкция `isset()` возвращает `false`, если значение ключа равно `null`.

---

## 6. Инкремент булевых значений и строк в PHP 8.x

```php
$flag = true;
$flag++;

$str = 'z'; $str++;

var_dump($flag, $str);
```
* **Что выведет:** `bool(true)` (инкремент/декремент не меняет `bool`) и `string(2) "aa"` (алфавитный сдвиг Perl-стиля; в PHP 8.3+ строковый инкремент не-числовых строк объявлен `E_DEPRECATED`, используйте `str_increment()`).

---

## 7. Поверхностная иммутабельность `readonly` с объектами внутри

```php
final readonly class Event
{
    public function __construct(
        public string $name,
        public \DateTime $startsAt,
    ) {}
}

$event = new Event('Conf', new \DateTime('2026-11-27 10:00:00')); $event->startsAt->modify('+2 hours');

echo $event->startsAt->format('H:i');
```
* **Что выведет:** `12:00` (ошибка не выбросится!).
* **Почему:** Модификатор `readonly` запрещает перезаписывать само свойство (`$event->startsAt = ...`), но **не делает глубоко иммутабельным** вложенный мутабельный объект. В `readonly` классах всегда используйте `\DateTimeImmutable`.

---

## 8. `array_merge()` vs оператор `+` (Union) для массивов

```php
$a = [0 => 'a', 'key' => 'old']; $b = [0 => 'b', 'key' => 'new'];

var_dump($a + $b);
var_dump(array_merge($a, $b));
```
* **Что выведет:**
  1. `$a + $b` -> `[0 => 'a', 'key' => 'old']` (оператор `+` **не перезаписывает** существующие ключи — ни числовые, ни строковые, оставляя значения из левого массива).
  2. `array_merge($a, $b)` -> `[0 => 'a', 1 => 'b', 'key' => 'new']` (перенумеровывает числовые ключи и перезаписывает строковые значениями из правого массива).

---

## 9. Позднее статическое связывание (`self::` vs `static::`)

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
* **Что выведет:** `base / orders`.
* **Почему:** `self::` разрешается на этапе компиляции в класс, где метод объявлен (`BaseModel`), а `static::` (Late Static Binding) разрешается в рантайме в класс, на котором метод был вызван (`OrderModel`).

---

## 10. Ловушка Eloquent: связь как свойство vs метод и `Collection::filter()`

```php
// 1. В чём разница между двумя строками?
$active1 = $user->orders->where('status', 'paid');
$active2 = $user->orders()->where('status', 'paid')->get();
```
* **Разбор:**
  * `$user->orders` (свойство) загрузит из БД **все** заказы пользователя в RAM и отфильтрует их в PHP на уровне `Illuminate\Support\Collection` (плюс сохранит ключи оригинальной коллекции!).
  * `$user->orders()` (метод) вернёт `HasMany` Query Builder и выполнит фильтрацию `WHERE user_id = ? AND status = 'paid'` на стороне СУБД с использованием индекса.

---

## 11. Ловушки конструкций вывода (`echo` / `print`) и приоритета операторов {#ловушки-конструкций-вывода-echo-print-и-приоритета-операторов}

> Подробный разбор опкодов `ZEND_ECHO` vs `ZEND_PRINT`, работы с памятью и полной таблицы приоритетов см. в разделе [Конструкции вывода PHP: `echo` vs. `print`](/php-arch-and-system-design/01-php-core/echo-vs-print).

### Задача 1. `print` в связке с `&&` и `and`
Что выведет следующий код?

```php
print "Hello " && print "World";
echo PHP_EOL;
print "Hello " and print "World";
```

::: details Ответ и разбор
**Вывод:**
```text
World1
Hello World
```

**Почему так происходит:**
У оператора `&&` приоритет **выше**, чем у `print`, а у текстового `and` — **ниже**.
1. Первая строка парсится как `print ("Hello " && (print "World"));`:
   * Сначала выполняется внутренний `print "World"` — он выводит `World` и возвращает `1`.
   * Выражение `"Hello " && 1` вычисляется в `true` (при приведении к строке даёт `"1"`).
   * Внешний `print` выводит `"1"`. Итог: `World1`.
2. Вторая строка парсится как `(print "Hello ") and (print "World");`:
   * Левый `print` выводит `Hello ` и возвращает `1` (truthy).
   * Оператор `and` переходит к правому операнду, который выводит `World`. Итог: `Hello World`.
:::

---

### Задача 2. Цепочка `print` через конкатенацию (`.`)
Что выведет этот фрагмент?

```php
print "A" . print "B";
```

::: details Ответ и разбор
**Вывод:** `BA1`

**Почему так происходит:**
Оператор конкатенации `.` имеет более высокий приоритет, чем `print`, поэтому выражение разбирается как:
```php
print ("A" . (print "B"));
```
1. Сначала вычисляются операнды конкатенации — срабатывает внутренний `print "B"`, выводя `B` и возвращая `1`.
2. Затем выполняется `"A" . 1`, что даёт строку `"A1"`.
3. Внешний `print` выводит `"A1"`.
:::

---

### Задача 3. Конкатенация и Null Coalescing (`??`) внутри `echo` / `print`
Что появится на экране?

```php
$user = null;
print "User: " . $user ?? "Guest";
```

::: details Ответ и разбор
**Вывод:** `User: ` (без слова `Guest`)

**Почему так происходит:**
У конкатенации `.` приоритет выше, чем у `??` (и тернарного оператора `? :`), поэтому PHP группирует выражение так:
```php
print (("User: " . $user) ?? "Guest");
```
Результат `"User: " . null` — это непустая строка `"User: "` (она не равна `null`), поэтому правая часть `?? "Guest"` отбрасывается. Чтобы получить `User: Guest`, нужны скобки: `print "User: " . ($user ?? "Guest");`.
:::

---

### Задача 4. Присваивание (`=`) в комбинации с `print` и `and`
Что выведет код и чему будет равна переменная `$res`?

```php
$res = print "Init" and print " done";
var_dump($res);
```

::: details Ответ и разбор
**Вывод:**
```text
Init doneint(1)
```

**Почему так происходит:**
Приоритет убывает в порядке `=` $\rightarrow$ `print` $\rightarrow$ `and`. Парсер строит следующее дерево:
```php
($res = (print "Init")) and (print " done");
```
1. Выполняется `print "Init"` (выводит `Init`, возвращает `1`).
2. Единица записывается в `$res` (`$res === 1`).
3. Так как `$res` truthy, `and` выполняет правую часть `print " done"`.
:::

---

## 12. Ловушки Output Buffering (`ob_start`, `exit`, CLI vs FPM) {#ловушки-output-buffering-ob-start-exit-cli-vs-fpm}

> Подробный разбор стека буферов `OG(handlers)`, пайплайна `zend_write` $\rightarrow$ SAPI и стадий `php_request_shutdown` см. в разделе [Output Buffering в PHP: от `zend_write` до SAPI](/php-arch-and-system-design/01-php-core/output-buffering).

### Задача 1. `exit` внутри незакрытого `ob_start()`
Что выведет этот скрипт при запуске?

```php
ob_start();
echo 'Step 1 ';

ob_start(fn(string $buf): string => '[' . $buf . ']');
echo 'Step 2';

exit(' — Bye!');
```

::: details Ответ и разбор
**Вывод:** `Step 1 [Step 2 — Bye!]`

**Почему так происходит:**
1. Вызов `exit(' — Bye!')` сначала отправляет переданную строку в текущий активный (верхний) буфер вывода, а затем запускает фазу завершения запроса **`php_request_shutdown()`**.
2. Во время `php_request_shutdown()` ядро PHP **не уничтожает** открытые буферы (`clean`), а принудительно сбрасывает (`flush`) их сверху вниз по стеку LIFO:
   * Верхний буфер содержит `'Step 2 — Bye!'`, прогоняет строку через callback (`'[Step 2 — Bye!]'`) и передаёт результат в нижележащий буфер.
   * Нижний буфер объединяет `'Step 1 '` и `'[Step 2 — Bye!]'` и отправляет итоговую строку в SAPI.
:::

---

### Задача 2. Разница `ob_get_level()` в CLI и PHP-FPM
Что выведет код при запуске в консоли (`php script.php`) и через веб-сервер (PHP-FPM с дефолтным `php.ini`)?

```php
var_dump(ob_get_level());
ob_start();
var_dump(ob_get_level());
```

::: details Ответ и разбор
**Вывод:**
* **В CLI:** `int(0)` и `int(1)`
* **В PHP-FPM (дефолт):** `int(1)` и `int(2)`

**Почему так происходит:**
* В **CLI** директива `output_buffering` жёстко сброшена в `0` самим SAPI на этапе инициализации, поэтому стек `OG(handlers)` изначально пуст (`0`).
* В **PHP-FPM** по умолчанию задано `output_buffering = 4096` (4 КБ), поэтому ядро автоматически открывает системный буфер первого уровня ещё до выполнения первой строчки скрипта (`1`).
* **Практический вывод:** Никогда не пишите `while (ob_get_level()) { ob_end_clean(); }` в библиотечном коде без сохранения исходного уровня `$initialLevel = ob_get_level();` — иначе в FPM вы случайно закроете системный буфер SAPI.
:::

---

### Задача 3. Вызов `ob_*` или `print_r()` внутри callback-функции `ob_start`
Что произойдёт при выполнении следующего фрагмента?

```php
ob_start(function (string $buffer): string {
    ob_start();
    echo 'Debug: ' . strlen($buffer); $meta = ob_get_clean();

    return buffer . " (meta)";
});

echo 'Payload';
ob_end_flush();
```

::: details Ответ и разбор
**Результат:** `Fatal error: Uncaught Error: ob_start(): Cannot use output buffering in output buffering display handlers` (в PHP 8+ выбрасывается как `Error` / `Fatal error`).

**Почему так происходит:**
* Во время выполнения обработчика буфера ядро устанавливает внутренний флаг блокировки (`PHP_OUTPUT_HANDLER_PROCESSED` / защиту от реентерабельности в `php_output_op`).
* Любая попытка изменить стек буферов (`ob_start`, `ob_get_clean`, `ob_end_flush`) или вызвать функцию, которая неявно использует `ob_start` под капотом (например, `print_r($arr)` без второго аргумента `$return = true`), приводит к фатальной ошибке.
* **Как исправить:** Не использовать `ob_*` внутри callback-а; вместо `print_r($arr)` всегда передавать второй аргумент `print_r($arr, true)` (или `var_export($arr, true)`), который собирает строку напрямую в `smart_str` без буфера вывода.
:::

---

## 13. Ловушки памяти: `zval`, Copy-on-Write, `foreach (&)` и GC {#ловушки-памяти-zval-copy-on-write-foreach-и-gc}

> Подробный разбор устройства `zval` (16 байт), счётчика ссылок `refcount`, деградации Copy-on-Write и алгоритма сборщика циклов Bacon-Rajan см. в разделе [Память в PHP: `zval`, Reference Counting, CoW и GC](/php-arch-and-system-design/01-php-core/zval-refcount-cow-gc).

### Задача 1. Забытый `unset()` после `foreach` по ссылке (`&`)
Что выведет этот классический код?

```php no-verify
$arr =;

foreach ($arr as &$item) {
    // Ничего не меняем
}

foreach (arr as item) {
    // Просто читаем
}

echo implode(',', $arr);
```

::: details Ответ и разбор
**Вывод:** `1,2,2`

**Почему так происходит:**
1. После завершения первого `foreach` переменная `$item` **не уничтожается** и продолжает оставаться `zend_reference` (ссылкой) на последний элемент массива `$arr[2]`.
2. Во втором цикле `foreach ($arr as $item)` PHP на каждой итерации записывает очередное значение массива в переменную `$item` (то есть в `$arr[2]`):
   * Итерация 0: `$item = 1` $\rightarrow$ массив становится `[1, 2, 1]`.
   * Итерация 1: `$item = 2` $\rightarrow$ массив становится `[1, 2, 2]`.
   * Итерация 2: `$item = $arr[2]` (уже `2`) $\rightarrow$ массив остаётся `[1, 2, 2]`.
3. **Как защититься:** Всегда делать `unset($item);` сразу после `foreach` по ссылке.
:::

---

### Задача 2. Ловушка `debug_zval_dump()` и `refcount` при передаче массива
Что покажет `refcount` для массива `$a` и массива `$b` в этом скрипте (PHP 8.x)?

```php no-verify
$a =;
b = a;

debug_zval_dump($a);

$c = &$b;
debug_zval_dump($b);
```

::: details Ответ и разбор
**Вывод:**
1. Для `$a`: `array(3) refcount(3){ ... }`
2. Для `$b`: `array(3) refcount(2){ ... }`

**Почему так происходит:**
1. Изначально `$a` и `$b` указывают на один общий `zend_array` (`refcount = 2`). При передаче `$a` по значению в `debug_zval_dump($a)` счётчик временно увеличивается на `+1` на время вызова функции $\rightarrow$ `refcount(3)`.
2. Когда выполняется `$c = &$b`, создаётся промежуточный контейнер `zend_reference` (`refcount = 2`), который **не может** делить один `zend_array` с обычной переменной `$a`.
3. Поэтому Copy-on-Write срабатывает **мгновенно в момент взятия ссылки**: `$b` получает собственный клон `zend_array` с `refcount = 1` (и `+1` при вызове `debug_zval_dump($b)` $\rightarrow$ `refcount(2)`).
:::

---

### Задача 3. Почему `memory_get_usage()` не падает после `unset()`?
Этот код выполняется в долгоживущем воркере (Laravel Octane / RoadRunner / CLI-демон). Почему память после `unset($a, $b)` не освобождается сразу и когда она реально вернётся в пул?

```php
function createLeak(): void {
    $a = new stdClass(); $b = new stdClass();
    a->partner = b;
    b->partner = a;
    // Выход из функции: локальные переменные a и b уничтожаются
}

$before = memory_get_usage();
createLeak();
$after = memory_get_usage();

var_dump(after > before); // bool(true) — утечка!
```

::: details Ответ и разбор
**Почему память остаётся занятой:**
1. При выходе из `createLeak()` локальные `zval` переменных `$a` и `$b` уничтожаются, уменьшая `refcount` каждого `stdClass` с `2` до `1`.
2. Так как `refcount` не упал до `0` (объекты держат друг друга через свойства `->partner`), обычный Reference Counting их не удаляет.
3. Оба объекта помечаются как `GC_PURPLE` и попадают в корневой буфер сборщика циклов (`gc_root_buffer`).
4. **Когда память освободится:**
   * Автоматически — только когда в `gc_root_buffer` накопится **10 000** подозрительных корней (по умолчанию) и запустится синхронный проход Cycle Collector (алгоритм Bacon-Rajan).
   * Принудительно — после явного вызова `gc_collect_cycles()`.
   * На уровне ОС (`memory_get_usage(true)`) — менеджер памяти Zend (`ZendMM`) удерживает освобождённые страницы в своём кэше для переиспользования и возвращает их ОС только при превышении порога свободных чанков или завершении процесса.
:::

---

### Задача 4. Изменение массива во время `foreach` (CoW в PHP 7/8)
Что выведет этот код в PHP 8.x?

```php no-verify
$data = ['a', 'b', 'c'];

foreach ($data as key => val) {
    echo $val;
    if ($key === 0) {
        $data[1] = 'X'; $data[] = 'd';
    }
}
```

::: details Ответ и разбор
**Вывод:** `abc` (изменения `$data[1] = 'X'` и `$data[] = 'd'` не попадут в цикл)

**Почему так происходит:**
* В PHP 7/8 обычный `foreach` по значению работает через внутренний указатель итерации (HashPointer) и **не увеличивает `refcount`** массива, но при первой же модификации `$data` внутри цикла срабатывает Copy-on-Write: цикл продолжает итерироваться по неизменённой копии исходного `zend_array` (`['a', 'b', 'c']`), а все записи идут в новый `zend_array`, привязанный к переменной `$data`.
* **Отличие от `foreach ($data as &$val)`:** при итерации по ссылке массив не клонируется на записи — цикл работает с живым массивом, поэтому вывелось бы `aXcd`.
:::

---

## 14. Ловушки массивов PHP (`HashTable`, приведение ключей, `array_merge` vs `+`) {#ловушки-массивов-php-hashtable-приведение-ключей-array-merge-vs}

> Подробный разбор структуры `zend_array`, оптимизации `Packed Array`, таблицы трансляции `nTableMask` и рехеширования см. в разделе [Устройство массивов PHP: `HashTable`, `Packed Array` и сложность операций](/php-arch-and-system-design/01-php-core/hashtable-and-packed-arrays).

### Задача 1. Неявное приведение ключей массива (Key Casting)
Какой размер (`count`) и какое содержимое будет у массива `$arr` в PHP 8.x?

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

::: details Ответ и разбор
**Вывод:**
```text
int(2)
array(2) {
  [1]=>
  string(1) "d"
  ["01"]=>
  string(1) "e"
}
```

**Почему так происходит:**
В `zend_array` ключами могут быть только `zend_ulong` (`int`) или `zend_string` (`string`). При вставке PHP приводит ключи по строгим внутренним правилам:
1. `'1'` (строка, содержащая валидное десятичное целое без ведущих нулей и пробелов) приводится к `int(1)` и перезаписывает `'a'` на `'b'`.
2. `1.9` (`float`) отбрасывает дробную часть (усечение к нулю, без округления!) → `int(1)`, перезаписывает `'b'` на `'c'`. В PHP 8.1+ это также генерирует `Deprecated: Implicit conversion from float 1.9 to int loses precision`.
3. `true` (`bool`) приводится к `int(1)`, перезаписывает `'c'` на `'d'`.
4. `'01'` имеет ведущий ноль, поэтому не считается каноническим целым числом и остаётся строковым ключом `'01'`.
:::

---

### Задача 2. `array_merge()` против оператора объединения массивов (`+`)
Что выведет этот скрипт?

```php
$a = [0 => 'a', 'k' => 'v1', 10 => 'x'];
$b = [0 => 'b', 'k' => 'v2', 20 => 'y'];

print_r($a + $b);
print_r(array_merge($a, $b));
```

::: details Ответ и разбор
**Вывод:**
```text
// $a + $b:
Array ( [0] => a, [k] => v1, [10] => x, [20] => y )

// array_merge($a, $b):
Array ( [0] => a, [k] => v2, [1] => x, [2] => b, [3] => y )
```

**Почему так происходит:**
* **Оператор `+` (Array Union):** Сохраняет ключи левого операнда (`$a`) и дописывает из `$b` **только те ключи (как числовые, так и строковые), которых ещё нет в `$a`**. Значения существующих ключей (`0` и `'k'`) не перезаписываются.
* **`array_merge()`:**
  * **Строковые ключи** перезаписываются значениями из правого массива (`'k' => 'v2'`).
  * **Числовые ключи** не сравниваются друг с другом — все числовые элементы из обоих массивов заново переиндексируются подряд с `0` (`0, 1, 2, 3`), чтобы на выходе получился компактный `Packed Array` для списочной части.
:::

---

### Задача 3. Поведение `array_is_list()` и `json_encode()` после `unset()`
Что выведет код в PHP 8.1+?

```php
$items = ['first', 'second', 'third'];
unset($items[1]);

var_dump(array_is_list($items));
echo json_encode($items);
```

::: details Ответ и разбор
**Вывод:**
```text
bool(false)
{"0":"first","2":"third"}
```

**Почему так происходит:**
1. При `unset($items[1])` PHP ставит в `arData[1]` надгробие `IS_UNDEF` и **не переиндексирует** оставшиеся ключи (`0` и `2`).
2. Функция `array_is_list()` проверяет, что ключи массива строго идут подряд от `0` до `count($arr) - 1`. Из-за «дыры» на индексе `1` массив перестаёт быть списком (`false`).
3. `json_encode()` ориентируется на ту же проверку: если массив — список, он сериализуется в JSON-массив `[...]`, если в ключах есть пропуски — в JSON-объект `{"0":...,"2":...}`.
4. **Как исправить:** После удаления элемента из списка всегда вызывайте `$items = array_values($items);`, чтобы восстановить непрерывную индексацию и вернуть `Packed Array`.
:::

---

### Задача 4. Нестрогий `in_array()` в PHP 8.x
Что вернут эти три проверки в PHP 8.x?

```php
$allowed = [0, 'admin', true];

var_dump(in_array('guest', $allowed));
var_dump(in_array(1, $allowed));
var_dump(in_array('0', $allowed));
```

::: details Ответ и разбор
**Вывод:**
```text
bool(true)
bool(true)
bool(true)
```

**Почему так происходит:**
По умолчанию третий параметр `in_array($needle, $haystack, bool $strict = false)` выключен, и PHP использует нестрогое сравнение `==`:
1. `'guest' == 0`: В PHP 8.0+ нечисловая строка при сравнении с числом приводится к числу **только если строка числовая**, иначе число `0` приводится к строке `'0'` (`'guest' == '0'` $\rightarrow$ `false`). **Но** в массиве `$allowed` есть `true`! При нестрогом сравнении с `bool` любой непустой string (`'guest'`) приводится к `true` (`true == true` $\rightarrow$ `true`).
2. `1 == true`: `1` приводится к `true` $\rightarrow$ `true`.
3. `'0' == 0`: Числовая строка `'0'` приводится к `0` (`0 == 0` $\rightarrow$ `true`).
4. **Правило продакшена:** Всегда передавать `true` третьим аргументом (`in_array($x, $arr, true)`) или использовать ассоциативный словарь `isset($allowedMap[$x])`.
:::

---

## 15. Ловушки строк PHP (`zend_string`, UTF-8, инкремент и нестрогий `switch`) {#ловушки-строк-php-zend-string-utf-8-инкремент-и-нестрогий-switch}

> Подробный разбор структуры `zend_string`, интернированных строк в OPcache SHM, оптимизации `ROPE` и различий между байтовыми функциями и `mbstring` см. в разделе [Строки в PHP: `zend_string`, Interned Strings и `mbstring`](/php-arch-and-system-design/01-php-core/zend-string-and-encodings).

### Задача 1. Запись по индексу за пределами длины строки (`$str[5] = 'x'`)
Что выведет этот фрагмент и какой длины будет строка?

```php
$str = 'abc';
$str = 'xyz';

var_dump(strlen($str), $str);
```

::: details Ответ и разбор
**Вывод:**
```text
int(6)
string(6) "abc  x"
```

**Почему так происходит:**
1. В отличие от `zend_array`, структура `zend_string` представляет собой непрерывный C-буфер `char val[]` и **не может быть разреженной**. При записи по смещению больше `len` PHP автоматически расширяет буфер, заполняя промежуточные байты (индексы `3` и `4`) символами пробела (`0x20`).
2. При присваивании по смещению одного символа (`$str[5] = ...`) записывается **ровно первый байт** правой строки (`'x'`), а остаток (`'yz'`) отбрасывается (с предупреждением `Warning: Only the first byte will be assigned to the string offset` в PHP 8+).
:::

---

### Задача 2. Алфавитный инкремент строк (`$s = 'z'; $s++;`) в PHP 8.x
Что выведет этот код и как изменилось поведение в PHP 8.3+?

```php
$s = 'z';
$s++;
echo $s . PHP_EOL;

$numStr = '9e0';
$numStr++;
var_dump($numStr);
```

::: details Ответ и разбор
**Вывод:**
```text
aa
float(10)
```

**Почему так происходит:**
1. В PHP исторически реализован перловый алфавитно-цифровой инкремент строк (`increment_function` в `Zend/zend_operators.c`): `'z'` переходит в `'aa'`, `'Z9'` — в `'AA0'` (а вот декремент `$s--` для строк не работает и оставляет строку без изменений). В **PHP 8.3+** инкремент нечисловых строк объявлен **Deprecated** (вместо него добавлена функция `str_increment()`).
2. Строка `'9e0'` распознаётся парсером чисел PHP как валидная научная запись числа (9 × 10⁰ = 9.0), поэтому `++` переводит её в тип `float(10)` вместо алфавитного `'9e1'`.
:::

---

### Задача 3. Нестрогое сравнение в `switch ('1abc')` и `switch (0)`
Какая ветка `case` сработает в PHP 8.x?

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

::: details Ответ и разбор
**Вывод:** `Exact match` (в PHP 8.0+), тогда как в **PHP 7.4** вывелось бы `One`!

**Почему так происходит:**
1. Оператор `switch` внутри Zend VM использует **нестрогое сравнение (`==`)**.
2. В **PHP 7.x** при сравнении числа `1` со строкой `'1abc'` строка приводилась к числу (`(int)'1abc' === 1`), поэтому `1 == '1abc'` давало `true` и срабатывал `case 1:`.
3. В **PHP 8.0+** правила `string == int/float` были исправлены (RFC *Saner string to number comparisons*): если строка **не является строго числовой**, то не строка приводится к числу, а **число приводится к строке** (`'1' == '1abc'` → `false`). Поэтому управление доходит до `case '1abc':`.
4. **Правило продакшена:** Для строгого сравнения без приведения типов всегда используйте выражение `match ($input)` (оно работает через `===`).
:::

---

### Задача 4. Разрезание UTF-8 строки через `substr()` и `json_encode()`
Что произойдёт при передаче обрезанной кириллической строки в `json_encode()`?

```php
$title = 'Привет'; // 6 символов, 12 байт в UTF-8
$cut = substr($title, 0, 3);

var_dump(strlen($cut), json_encode($cut));
```

::: details Ответ и разбор
**Вывод:**
```text
int(3)
bool(false)
```

**Почему так происходит:**
1. В UTF-8 каждый кириллический символ занимает **2 байта** (`'П'` = `\xD0\x9F`, `'р'` = `\xD1\x80`).
2. Вызов `substr($title, 0, 3)` отрезает ровно 3 байта (`\xD0\x9F\xD1`), разрезая букву `'р'` ровно посередине и оставляя висячий стартовый байт `\xD1` без байта продолжения.
3. Функция `json_encode()` требует строго валидный UTF-8 на входе: встретив битую последовательность байт, она молча возвращает **`false`** (и ставит `json_last_error() === JSON_ERROR_UTF8`).
4. **Как исправить:** Использовать `mb_substr($title, 0, 3, 'UTF-8')` (вернёт `'При'`, 6 байт).
:::

---

## 16. Ловушки OPcache, Preloading и JIT в PHP 8.x {#ловушки-opcache-preloading-и-jit-в-php-8-x}

> Подробный разбор пайплайна компиляции (AST → Opcodes → SHM), работы Preloading и режимов Tracing vs Function JIT см. в разделе [OPcache, Preloading и JIT-компилятор в PHP 8.x](/php-arch-and-system-design/01-php-core/opcache-preloading-jit).

### Задача 1. Разделяемая память OPcache (SHM) и статические свойства в PHP-FPM
На сервере запущен PHP-FPM с 10 воркерами и включённым OPcache. Два параллельных HTTP-запроса попадают на **разные** воркеры. Увидит ли второй запрос данные, записанные первым запросом в `Config::$cache`?

```php no-verify
final class Config
{
    public static array $cache =;
}

// Запрос #1 (воркер PID 101):
Config::$cache['rate_limit'] = 500;

// Запрос #2 (воркер PID 102, спустя 10 мс):
var_dump(Config::$cache);
```

::: details Ответ и разбор
**Вывод в запросе #2:** `array(0) {}` (данные **не разделяются** между воркерами).

**Почему так происходит:**
1. OPcache размещает в разделяемой памяти (SHM) только **неизменяемый байт-код** (`zend_op_array`), структуру классов (`zend_class_entry`) и интернированные строки.
2. Таблица значений статических свойств класса (`default_static_members_table`) при старте запроса копируется из SHM в **локальную heap-память конкретного процесса-воркера** (`static_members_table`).
3. Поэтому изменение `Config::$cache` в воркере `PID 101` затрагивает только его собственную память (и очистится на фазе `RSHUTDOWN` по окончании запроса). Для общего состояния между FPM-воркерами нужны Redis, APCu или Memcached.
:::

---

### Задача 2. Почему `opcache_reset()` не обновляет код в проде с Preloading?
После деплоя новой версии кода через симлинк (`current -> release_v2`) инженер вызвал `opcache_reset()` через FPM-скрипт, но старый код продолжил выполняться (или упал с `Fatal error: Cannot redeclare class`). В чём причина?

```php
// php.ini:
// opcache.enable=1
// opcache.validate_timestamps=0
// opcache.preload=/var/www/current/preload.php

opcache_reset();
```

::: details Ответ и разбор
**Причины (сразу две):**
1. **Preloading вшит в память мастер-процесса:** Классы, загруженные через `opcache.preload`, компилируются один раз при старте мастер-процесса PHP-FPM и живут в глобальной таблице классов на протяжении всего времени жизни процесса. Функция `opcache_reset()` помечает обычный SHM-кеш как устаревший, но **не выгружает и не перезагружает preloaded-классы**.
2. **Асинхронная перекомпиляция в FPM:** Даже без Preloading вызов `opcache_reset()` сбрасывает кеш для новых запросов, но уже работающие воркеры могут держать ссылки на старые скомпилированные файлы, а при смене симлинка без `realpath_cache_clear()` PHP ещё до 120 секунд (`realpath_cache_ttl`) продолжает резолвить старый путь `release_v1`.
3. **Как правильно деплоить с Preloading:** Только через перезапуск / graceful reload мастер-процесса PHP-FPM (`kill -USR2 <master_pid>` или рестарт контейнера в Kubernetes).
:::

---

### Задача 3. Включение Xdebug в контейнере с активным JIT (`opcache.jit=tracing`)
Разработчик подключил расширение `xdebug.so` в `php.ini` при включённом `opcache.jit=tracing` и `opcache.jit_buffer_size=128M`, чтобы пошагово отладить медленный алгоритм. Что произойдёт при запуске PHP?

```ini
zend_extension=opcache.so
zend_extension=xdebug.so
opcache.enable_cli=1
opcache.jit=tracing
opcache.jit_buffer_size=128M
```

::: details Ответ и разбор
**Результат:** PHP запустится без ошибок, но **JIT будет автоматически отключён** (в лог/stderr упадёт предупреждение `Xdebug: [Config] The setting 'opcache.jit' has been disabled` / JIT деактивируется модулем Zend).

**Почему так происходит:**
* Tracing JIT компилирует цепочки опкодов в нативный машинный код (`x86_64` / `ARM64`), минуя стандартный цикл диспетчеризации Zend VM (`zend_execute_ex`).
* Xdebug для пошаговой отладки, точек останова (breakpoints) и сбора покрытия кода (code coverage) перехватывает выполнение именно на уровне опкодов Zend VM.
* Поэтому в PHP 8.x при активном режиме отладки Xdebug (или PCOV / phpdbg) JIT принудительно отключается, чтобы гарантировать корректность трассировки стека и инспекции переменных.
:::

---

### Задача 4. Почему `opcache.save_comments=0` ломает Symfony / Laravel / Doctrine?
Для экономии памяти OPcache в `php.ini` выставили `opcache.save_comments=0`. Почему после этого перестали работать роутинг, валидация или маппинг сущностей ORM, даже если проект использует нативные **PHP 8 Attributes** (`#[Route('/api')]`), а не старые PHPDoc-аннотации (`@Route`)?

```php
#[Route('/users', methods: ['GET'])]
final class UserController
{
    public function index(): Response { /* ... */ }
}
```

::: details Ответ и разбор
**Причина:**
1. На первый взгляд кажется, что `opcache.save_comments=0` вырезает только `/** PHPDoc */` комментарии, а атрибуты PHP 8 (`#[...]`) являются частью синтаксиса AST.
2. **Однако** многие библиотеки в экосистеме (Symfony Serializer/Validator, Doctrine ORM, Swagger/OpenAPI генераторы, пакеты гибридного парсинга) в рантайме одновременно проверяют и атрибуты через `ReflectionClass::getAttributes()`, и fallback-аннотации в `getDocComment()`, либо внутренние парсеры упадут с ошибкой при получении `false` из `getDocComment()` (или при работе с `opcache.load_comments=0` в старых конфигах).
3. Кроме того, нативные атрибуты PHP 8 являются ленивыми (AST-узлы хранятся в SHM OPcache и инстанцируются только при вызове `$attr->newInstance()`), поэтому экономия RAM от выключения `save_comments` ничтожна по сравнению с риском поломать рефлексию фреймворка. В продакшене всегда оставляйте `opcache.save_comments=1`.
:::

---

## 17. Ловушки жизненного цикла PHP и Worker Mode {#ловушки-жизненного-цикла-php-и-worker-mode}

> Подробный разбор фаз `MINIT` / `RINIT` / `RSHUTDOWN` / `MSHUTDOWN`, очистки памяти в `ZendMM` и архитектуры `PHP-FPM` vs `RoadRunner` / `FrankenPHP` / `Swoole` см. в разделе [Жизненный цикл PHP и модели исполнения SAPI](/php-arch-and-system-design/01-php-core/request-lifecycle-and-sapi).

### Задача 1. `exit` внутри `register_shutdown_function()`
Что выведет этот скрипт при запуске?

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

::: details Ответ и разбор
**Вывод:** `Main -> Shutdown 1 -> Early exit -> `

**Почему так происходит:**
1. После завершения основного тела скрипта PHP переходит в фазу **`RSHUTDOWN`**, где поочерёдно (в порядке регистрации FIFO) запускает колбэки из очереди `register_shutdown_function()`.
2. Вызов `exit()` внутри первого shutdown-обработчика **немедленно прерывает обход оставшихся shutdown-функций**: вторая функция (`Shutdown 2`) никогда не выполнится.
3. При этом деструкторы объектов (`__destruct()`) и сброс открытых буферов `ob_start()` сработают уже после завершения (или прерывания) очереди shutdown-функций.
:::

---

### Задача 2. Утечка данных пользователя через Singleton / `static` в RoadRunner или Laravel Octane
Приложение перенесли с PHP-FPM на Laravel Octane (RoadRunner) с 4 воркерами. Первый запрос от администратора (`user_id = 1`) проходит успешно. Второй запрос на тот же воркер приходит от анонимного гостя без токена (`Authorization` header отсутствует). Что вернёт код?

```php no-verify
final class AuthContext
{
    private static ?int $userId = null;

    public static function setUserId(int $id): void
    {
        self::userId = id;
    }

    public static function getUserId(): ?int
    {
        return self::$userId;
    }
}

// Обработчик запроса в Worker Mode:
if ($request->hasHeader('Authorization')) {
    AuthContext::setUserId(tokenParser->parse(request));
}

echo 'Current user: ' . (AuthContext::getUserId() ?? 'guest');
```

::: details Ответ и разбор
**Вывод для анонимного гостя:** `Current user: 1` (критическая уязвимость — утечка сессии администратора).

**Почему так происходит:**
1. В PHP-FPM после каждого запроса запускается фаза `RSHUTDOWN`, которая уничтожает `static_members_table` процесса и сбрасывает `AuthContext::$userId` обратно в `null`.
2. В Worker Mode (`RoadRunner`, `FrankenPHP`, `Laravel Octane`) скрипт воркера крутится в бесконечном цикле `while ($req = $worker->waitRequest())`, и фаза `RSHUTDOWN` **не вызывается** между запросами.
3. Статическое свойство `self::$userId` сохраняет значение `1` от предыдущего запроса на этом воркере.
4. **Как исправить:** Не хранить состояние запроса в `static`-свойствах; регистрировать контекст как `scoped`-сервис в DI-контейнере фреймворка (который сбрасывается после каждого ответа) или явно вызывать `AuthContext::reset()` в блоке `finally`.
:::

---

### Задача 3. Гонка данных (Race Condition) в статическом свойстве под Swoole
В Swoole HTTP-сервере (`1 воркер`, корутины включены) одновременно приходят два запроса:
* Запрос **A** (`$id = 100`) уходит в медленный SQL-запрос (`sleep` / I/O `50 мс`).
* Запрос **B** (`$id = 200`) приходит через `5 мс` и уходит в SQL на `10 мс`.

Что выведет Запрос **A** после пробуждения из I/O?

```php no-verify
$server->on('Request', function (request, response): void {
    RequestTracker::currentId = (int) request->get['id'];

    // Неблокирующий I/O (Swoole переключит корутину на другую задачу!)
    $db->query('SELECT pg_sleep(0.05)');

    $response->end('Handled ID: ' . RequestTracker::$currentId);
});
```

::: details Ответ и разбор
**Вывод для Запроса A:** `Handled ID: 200` (вместо `100`).

**Почему так происходит:**
1. В отличие от RoadRunner/FrankenPHP (где 1 PHP-поток = 1 запрос одновременно), в **Swoole** один процесс-воркер мультиплексирует сотни корутин в едином адресном пространстве.
2. Как только Запрос A вызывает сетевой I/O (`$db->query`), планировщик Swoole приостанавливает корутину A и передаёт управление корутине B.
3. Корутина B перезаписывает общее статическое свойство `RequestTracker::$currentId = 200`. Когда Запрос A просыпается, он читает уже чужое значение.
4. **Как исправить:** Хранить контекст запроса в локальном хранилище корутины `Swoole\Coroutine::getContext()` — оно автоматически изолировано для каждой корутины и очищается при её завершении.
:::

---

### Задача 4. Почему `unset($pdo)` не закрывает персистентное соединение с БД?
В PHP-FPM скрипте используется `PDO::ATTR_PERSISTENT => true`. Разработчик явно обнулил объект `$pdo = null;` перед тяжёлой обработкой отчёта, чтобы освободить слот в PostgreSQL, но `pg_stat_activity` всё равно показывает активное `idle`-соединение от этого воркера. Почему?

```php no-verify
pdo = new PDO(dsn, user, pass, [
    PDO::ATTR_PERSISTENT => true,
]);

// Работа с БД завершена
$pdo = null;

// Далее 30 секунд генерации PDF без обращения к БД...
generateHeavyPdfReport();
```

::: details Ответ и разбор
**Причина:**
1. Обычный `PDO`-объект выделяется в локальной памяти запроса (`emalloc`), и при `$pdo = null` его `refcount` падает до `0` (удаляется сам PHP-объект-обёртка).
2. Однако сам сетевой сокет и структура соединения при флаге `PDO::ATTR_PERSISTENT` создаются через **`pemalloc()` (Persistent Memory)** и регистрируются в глобальном персистентном списке расширений (`EG(persistent_list)`), привязанном к процессу воркера PHP-FPM.
3. Этот сокет переживает и `unset($pdo)`, и фазу `RSHUTDOWN`, оставаясь открытым вплоть до завершения процесса воркера (`MSHUTDOWN`) или разрыва по таймауту со стороны сервера БД.
:::

---

## 18. Ловушки исключений (`finally`), `@` и `Fiber` {#ловушки-исключений-finally-и-fiber}

> Подробный разбор иерархии `Throwable`, внутреннего устройства `EG(exception)`, работы `@` в PHP 8.x и кооперативных корутин `Fiber` см. в разделе [Обработка ошибок, исключений и `Fiber` в PHP 8.x](/php-arch-and-system-design/01-php-core/errors-exceptions-fibers).

### Задача 1. Конфликт `return` и исключений в `try / catch / finally`
Что вернёт вызов функции `test()` и что произойдёт с выброшенным исключением?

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

::: details Ответ и разбор
**Вывод:** `from_finally`

**Почему так происходит:**
1. Блок `finally` в Zend VM гарантированно выполняется перед выходом из фрейма функции — даже если в `try` или `catch` встретился `return` или выброшено неперехваченное исключение.
2. Когда в `catch` выполняется `return 'from_catch'`, опкод `FAST_CALL` сохраняет возвращаемое значение во временный слот и передаёт управление в `finally`.
3. `return 'from_finally'` внутри `finally` **перезаписывает** результат `return` из `try`/`catch`.
4. **Ещё более опасный эффект:** Если в `try` выброшено исключение (и `catch` отсутствует или пробрасывает `throw $e` дальше), то `return` внутри `finally` **молча поглощает (подавляет) исключение**, и функция штатно возвращает значение из `finally`! Поэтому писать `return` внутри `finally` в продакшене категорически запрещено.
:::

---

### Задача 2. Вызов `exit()` внутри `try` и наличие `finally` + `__destruct()`
Что выведет этот скрипт при запуске?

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

::: details Ответ и разбор
**Вывод:** `1. Try -> 2. Exit -> 4. Destructor -> ` (`3. Finally -> ` **не выполнится**)

**Почему так происходит:**
1. В Zend VM оператор `exit` / `die` компилируется в опкод `ZEND_EXIT`, который **не является исключением** (в отличие от Python `SystemExit`). Он немедленно завершает цикл исполнения VM и переводит движок в фазу **`RSHUTDOWN`**.
2. Раскрутка `try / finally` происходит только при штатном выходе из блока или при механизме `EG(exception)`, поэтому блок `finally` при `exit()` **пропускается**.
3. Однако на этапе `RSHUTDOWN` Zend Engine уничтожает таблицу символов `EG(symbol_table)` и освобождает все объекты, поэтому деструктор `__destruct()` анонимного класса `$guard` сработает.
:::

---

### Задача 3. Оператор подавления ошибок `@` и `set_error_handler()` в PHP 8.x
В приложении зарегистрирован стандартный обработчик ошибок из Laravel/Symfony, превращающий ошибки в `ErrorException`. Что произойдёт при вызове `@file_get_contents('/non_existent')` в PHP 8.x?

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

::: details Ответ и разбор
**Вывод:**
```text
Handler called! Level: 4437
bool(false)
```

**Почему так происходит:**
1. Оператор `@` **не отключает вызов пользовательского `set_error_handler()`** — обработчик вызывается всегда, независимо от `@`.
2. В **PHP 7.x** оператор `@` временно ставил `error_reporting()` в `0`. В **PHP 8.0+** `@` больше не подавляет фатальные ошибки (`E_ERROR`, `E_PARSE`, `E_CORE_ERROR` и др.) и временно меняет `error_reporting()` на маску `4437` (`E_ERROR | E_CORE_ERROR | E_COMPILE_ERROR | E_USER_ERROR | E_RECOVERABLE_ERROR | E_PARSE`).
3. Так как `E_WARNING` (`2`) не входит в маску `4437`, условие `!(error_reporting() & $severity)` даёт `true`, обработчик возвращает `false` без выброса `ErrorException`, а `file_get_contents()` штатно возвращает `bool(false)`.
:::

---

### Задача 4. Проброс исключения внутрь приостановленного `Fiber` (`$fiber->throw()`)
Что выведет этот код в PHP 8.1+?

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

::: details Ответ и разбор
**Вывод:** `A -> Outside -> Caught: Timeout -> Done`

**Почему так происходит:**
1. `$fiber->start()` запускает файбер до вызова `Fiber::suspend()` (выводится `A -> `) и возвращает управление в основной поток (выводится `Outside -> `).
2. Вызов `$fiber->throw(new RuntimeException('Timeout'))` возобновляет стек файбера и **выбрасывает переданное исключение прямо из точки `Fiber::suspend()`** внутри его стека вызовов.
3. Поскольку точка `Fiber::suspend()` обёрнута в `try / catch (RuntimeException $e)` внутри самого файбера, управление переходит в `catch` (строка `echo 'Caught: Timeout -> '`), строчка `echo 'B -> '` пропускается, файбер штатно завершается с возвратом `'Done'`, и это значение возвращается из метода `$fiber->throw()` в `$result`.
:::

---

## 19. Ловушки ООП в PHP (`static::`, `Traits`, `readonly` и visibility) {#ловушки-ооп-в-php-static-traits-readonly-и-visibility}

> Подробный разбор структуры `zend_class_entry`, `zend_object`, механизма `called_scope` для Late Static Binding, компиляторного flattening трейтов и маркера `IS_UNDEF` для `readonly`-свойств см. в разделе [ООП под капотом Zend Engine: `zend_class_entry`, `zend_object` и LSB](/php-arch-and-system-design/01-php-core/oop-zend-internals).

### Задача 1. `static::` против `self::` и Non-Forwarding Call
Что выведет этот код в PHP 8.x?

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

::: details Ответ и разбор
**Вывод:** `A B A A A A `

**Почему так происходит:**
1. При вызове `B::run()` текущий `called_scope` устанавливается в `B`.
2. **`parent::test()`** — это **forwarding call** (перенаправляющий вызов): он передаёт `called_scope = B` внутрь `A::test()`:
   * `self::who()` статически привязан к `A` → выводит `A`.
   * `static::who()` берёт текущий `called_scope` (`B`) → выводит `B`.
   * `A::who()` — явное имя класса (**non-forwarding call**), сбрасывает `called_scope` в `A` → выводит `A`.
3. **`A::test()`** — это **non-forwarding call**: он перезаписывает `called_scope` на `A` ещё до входа в `test()`, поэтому внутри все три вызова (`self::who()`, `static::who()`, `A::who()`) выводят `A`.
:::

---

### Задача 2. Приоритет методов: `Trait` против наследования (`extends`)
Что выведет следующий скрипт?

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

::: details Ответ и разбор
**Вывод:** `Trait -> GrandChild`

**Почему так происходит:**
1. В Zend Engine трейт компилируется методом copy-paste (flattening) прямо в таблицу методов `function_table` класса `Child` **поверх** унаследованных методов `Base`.
2. Иерархия приоритета методов при сборке класса:
   Методы самого класса > Методы из Trait > Методы родительского класса
3. Поэтому в `Child` метод `say()` из `HelloTrait` перезаписывает `Base::say()`. Когда `GrandChild` вызывает `parent::say()`, он обращается к `Child::say()`, которым теперь является реализация из `HelloTrait`.
:::

---

### Задача 3. Полиморфизм и `private`-методы при наследовании
Что выведет этот фрагмент?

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

::: details Ответ и разбор
**Вывод:** `ParentSecret`

**Почему так происходит:**
1. Методы с модификатором `private` **не участвуют в виртуальной диспетчеризации (полиморфизме)** — в `ChildClass` создаётся совершенно независимый метод `ChildClass::secret`, не переопределяющий `ParentClass::secret`.
2. Когда метод `reveal()` объявлен и скомпилирован внутри `ParentClass`, вызов `$this->secret()` внутри него привязан к области видимости (`scope`) класса `ParentClass`. Даже если `$this` является экземпляром `ChildClass`, Zend VM ищет приватный метод именно в `zend_class_entry` класса `ParentClass`.
:::

---

### Задача 4. Неинициализированное `readonly`-свойство, `isset()` и наследование
Что выведет код и что произойдёт при попытке изменить `readonly`-свойство из дочернего класса?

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

::: details Ответ и разбор
**Вывод:**
```text
bool(false)
bool(true)
string(5) "Alice"
```

**Почему так происходит (и где скрыта ловушка):**
1. До инициализации в слоте `properties_table` для `readonly`-свойства лежит не `null`, а специальный внутренний маркер **`IS_UNDEF`** (обращение `$u->name` до записи выбросит `Error: Typed property Entity::$name must not be accessed before initialization`, а `isset($u->name)` безопасно вернёт `false`).
2. Вызов `$u->init('Alice')` из класса `User` **сработает успешно** только потому, что свойство объявлено как **`public readonly`** (или `protected readonly`).
3. **Ловушка на собеседовании:** Если бы свойство было объявлено как **`private readonly ?string $name`** в `Entity`, то попытка инициализировать его даже в конструкторе дочернего класса `User::__construct()` выбросила бы `Error: Cannot initialize private property Entity::$name from scope User` — `readonly`-свойство можно записать **только из той области видимости (scope), в которой оно объявлено**.
:::
