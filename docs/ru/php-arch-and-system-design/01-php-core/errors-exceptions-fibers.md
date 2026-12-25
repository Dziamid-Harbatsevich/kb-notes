---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Обработка ошибок и исключений в PHP 8.x: Throwable, Error vs Exception и Fiber"
description: "Иерархия Throwable в PHP 8.x, устройство Zend Exceptions (EG(exception)), конвертация Warning/Notice через set_error_handler, неперехватываемые Fatal Errors и кооперативные корутины Fiber."
tags: [php, zend-engine, exceptions, throwable, error-handling, fibers, concurrency]
tracked_components: ["php"]
---

# Обработка ошибок, исключений и `Fiber` в PHP 8.x

В PHP 7+ система обработки сбоев была унифицирована вокруг интерфейса **`Throwable`**, который разделил пользовательские/прикладные исключения (`Exception`) и внутренние ошибки движка (`Error`). А начиная с PHP 8.1 в ядро добавили **`Fiber`** — легковесные кооперативные корутины со своим стеком вызовов, ставшие фундаментом для современных асинхронных фреймворков (RevoltPHP, Amp v3, ReactPHP).

---

## 1. Иерархия `Throwable`: `Error` vs `Exception`

Пользовательские классы **не могут** напрямую реализовывать интерфейс `Throwable` (попытка `class MyErr implements Throwable` вызовет `Fatal error`) — наследоваться можно только от `Exception` или `Error`.

```text
                        Throwable (interface)
                       /                     \
                      /                       \
                 Exception                   Error
                /    |    \                 /  |  \
   RuntimeException  |  LogicException     /   |   \

          |          |        |      TypeError | ParseError
     PDOException    |   InvalidArgument-      |
                     |      Exception     ArithmeticError
               ErrorException                  |
           (мост для set_error_handler)  DivisionByZeroError
```

### Ключевые классы семейства `Error` (ошибки Zend Engine)
* **`TypeError`:** Несоответствие типа аргумента, возвращаемого значения или типизированного свойства (включая `strict_types=1`).
* **`ValueError` (PHP 8.0+):** Тип аргумента верный, но значение некорректно (например, `json_decode($json, depth: -1)` или `array_rand([])`).
* **`ParseError`:** Синтаксическая ошибка в коде, подключаемом через `require` / `include` или `eval()`.
* **`AssertionError`:** Провал проверки `assert()` при включённом `zend.assertions = 1` и `assert.exception = 1`.
* **`UnhandledMatchError` (PHP 8.0+):** Ни одна ветка выражения `match` не совпала и отсутствует ветка `default`.

### Что НЕ ловится через `catch (\Throwable $e)`
Даже блок `catch (\Throwable $e)` бессилен против критических сбоев, разрушающих состояние самого Zend Engine или превышающих системные лимиты:
1. **`E_ERROR` (классический Fatal Error):**
   * Исчерпание памяти: `Allowed memory size of ... bytes exhausted` (OOM).
   * Превышение времени выполнения: `Maximum execution time of ... seconds exceeded`.
   * Ошибки линковки классов: `Cannot declare class X, because the name is already in use` или несовместимость сигнатур при наследовании на этапе компиляции.
2. **`E_PARSE` / `E_COMPILE_ERROR`:** Синтаксическая ошибка в **основном** (точке входа) файле скрипта ещё до начала фазы исполнения.
3. **`E_CORE_ERROR`:** Сбой инициализации C-расширений на фазе `MINIT`.

::: tip Как перехватить Fatal Error (OOM / Timeout) для логирования
Единственная точка, куда попадает управление после `E_ERROR` — это функция, зарегистрированная через **`register_shutdown_function()`**, в связке с **`error_get_last()`**. При OOM внутри shutdown-функции памяти уже нет, поэтому в продакшене заранее резервируют буфер (`$reserve = str_repeat('x', 1024 * 64);`) и освобождают его (`unset($reserve)`) в начале обработчика, чтобы хватило RAM на сериализацию и отправку лога в Sentry/stderr.
:::

---

## 2. Как исключения работают внутри Zend VM (`EG(exception)`)

В C-ядре PHP исключение — это не `longjmp` по C-стеку, а **смена состояния виртуальной машины**:
1. Опкод `THROW` записывает указатель на объект исключения в глобальный слот исполнителя **`EG(exception)`** и переводит `opline` на специальный опкод `HANDLE_EXCEPTION`.
2. Если текущий фрейм вызова (`zend_execute_data`) находится внутри `try`-блока, таблица исключений функции (`try_catch_array`) перенаправляет `opline` на подходящий `catch` или `finally`.
3. Если подходящего `catch` нет, Zend VM раскручивает фрейм (уничтожает локальные переменные, вызывая их `__destruct()`, и выполняет `finally` текущего фрейма) и поднимается на уровень выше по стеку вызовов.
4. **Цена исключений:** Создание объекта `new Exception()` само по себе дорогое, так как конструктор в C (`zend_fetch_debug_backtrace`) проходит по всему стеку вызовов `EG(current_execute_data)`, собирая имена файлов, строки, имена методов и аргументы для `getTrace()`. Поэтому исключения нельзя использовать для штатного управления потоком (control flow) в горячих циклах.

---

## 3. Классические ошибки (`Warning`, `Notice`, `Deprecated`) и `set_error_handler`

Традиционные ошибки PHP (`E_WARNING`, `E_NOTICE`, `E_DEPRECATED`, `E_USER_*`) не прерывают выполнение скрипта и не перехватываются через `try / catch`. В современных фреймворках (Laravel, Symfony) их конвертируют в `ErrorException` через `set_error_handler()`:

```php no-verify
set_error_handler(function (int severity, string message, string file, int line): bool {
    // Учитываем оператор подавления ошибок @ (в PHP 8.0+ error_reporting() возвращает маску подавляемых ошибок)
    if (!(error_reporting() & $severity)) {
        return false;
    }

    throw new \ErrorException(message, 0, severity, file, line);
});
```

::: warning Оператор `@` (Error Control Operator) в PHP 8.x
В PHP 7 оператор `@` временно устанавливал `error_reporting()` в `0`. В **PHP 8.0+** `@` больше не глушит фатальные ошибки (`E_ERROR`, `E_PARSE`, `E_CORE_ERROR`) и устанавливает `error_reporting()` в битовую маску `E_ERROR | E_CORE_ERROR | E_COMPILE_ERROR | E_USER_ERROR | E_RECOVERABLE_ERROR | E_PARSE` (равную `4437`), а не в `0`. Поэтому проверка `!(error_reporting() & $severity)` внутри `set_error_handler` остаётся единственным корректным способом уважать `@`.
:::

---

## 4. `Fiber` (PHP 8.1+): кооперативная многозадачность

**`Fiber`** — это примитив виртуальной машины с **собственным стеком вызовов (`zend_fiber_stack`)**, который можно приостановить (`Fiber::suspend()`) из любой глубины вложенных функций и возобновить (`$fiber->resume()`) позже с сохранением всех локальных переменных и состояния.

### Отличие от генераторов (`Generator` / `yield`)
* **Генераторы (`yield`) — stackless:** `yield` приостанавливает только ту функцию, в которой написан. Чтобы пробросить ожидание на 5 уровней вверх по стеку, приходится превращать в генераторы всю цепочку вызовов (`yield from`).
* **Файберы (`Fiber`) — stackful:** У каждого `Fiber` есть свой C-стек (по умолчанию 2 МБ виртуальной памяти, `fiber.stack_size`). Вы можете вызвать `Fiber::suspend()` глубоко внутри драйвера PostgreSQL/Redis, а внешний Event Loop переключит процессор на другой `Fiber`, не меняя сигнатуры бизнес-кода.

```php no-verify
fiber = new Fiber(function (string url): string {
    echo "1. Start fetching $url\n";

    // Приостанавливаем файбер и отдаём управление наружу (в Event Loop)
    $rawBody = Fiber::suspend(['wait_socket' => $url]);

    echo "3. Resumed with payload\n";
    return strtoupper($rawBody);
});

// Запуск файбера до первого Fiber::suspend()
event = fiber->start('https://example.com');
echo "2. Event loop received task: {$event['wait_socket']}\n";

// Возобновляем файбер, передавая результат I/O внутрь suspend()
finalResult = fiber->resume('{"status":"ok"}');
echo "4. Final result: $finalResult\n";
```

### Важные ограничения `Fiber`
1. **Кооперативность (нет вытеснения):** Пока внутри `Fiber` не вызван `Fiber::suspend()`, он монопольно занимает поток CPU. Вычисления `while (true) {}` заблокируют весь процесс.
2. **Нельзя делать `suspend()` внутри деструктора (`__destruct`) и callback-ов `ob_start`:** Ядро запрещает переключение стека во время фаз разрушения объектов или обработки буфера вывода (выбросится `FiberError`).
3. **Проброс исключений (`$fiber->throw($e)`):** Event Loop может разбудить приостановленный файбер не значением, а исключением — оно будет выброшено прямо из точки `Fiber::suspend()` внутри стека файбера.

---

## 5. Мини-блиц для самопроверки

::: details 1. В чём разница между `catch (\Throwable $e)` и `catch (\Exception $e)` при вызове несуществующего метода `$obj->missing()`?
В PHP 7/8 вызов несуществующего метода, передача `null` в аргумент `string` или деление на ноль выбрасывают наследников **`\Error`** (`Error`, `TypeError`, `DivisionByZeroError`), которые **не наследуются** от `\Exception`. Блок `catch (\Exception $e)` их пропустит, и скрипт упадёт с Uncaught Error. Для глобального перехватчика исключений всегда используйте `catch (\Throwable $e)`.
:::

::: details 2. Сработает ли блок `finally`, если внутри `try` вызван `exit()` или `die()`?
**Нет.** Вызов `exit()` / `die()` немедленно прерывает исполнение виртуальной машины и переводит процесс напрямую в фазу `RSHUTDOWN` (выполняя только `register_shutdown_function()` и `__destruct()`), минуя блок `finally`.
:::

::: tip Практика и смежные разделы ядра
* Задачи в формате «What will happen?» по `try / catch / finally` (приоритет `return` в `finally`, `exit`), подавлению `@` и `Fiber::throw()` см. в разделе [Ловушки исключений (`finally`), `@` и `Fiber`](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-исключений-finally-и-fiber).
* Сравнение стековых файберов (`Fiber`, stackful) с бесстековыми генераторами (`Generator`, stackless, `send()`, `yield from`) см. в модуле [Zend Engine, OPcache, JIT и Генераторы](./internals-generators.md), а использование файберов поверх нативного Event Loop (`Io\Poll`) и современных раннеров — в [Асинхронный PHP и серверы приложений](./async-runners.md).
:::
