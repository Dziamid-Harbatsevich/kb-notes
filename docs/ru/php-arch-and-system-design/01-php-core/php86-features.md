---
title: "Новые возможности PHP 8.6"
description: "Релиз PHP 8.6 продолжает курс на развитие функционального стиля программирования, улучшение стандартной библиотеки (SPL / ext-standard), повышение безопасности "
tags: ["php-arch-and-system-design", "php-core"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Новые возможности PHP 8.6

## Новые возможности PHP 8.6 (Подробный обзор с примерами)

Релиз **PHP 8.6** продолжает курс на развитие функционального стиля программирования, улучшение стандартной библиотеки (SPL / ext-standard), повышение безопасности типов и предоставление нативных инструментов для высоконагруженного асинхронного ввода-вывода.

---

### Partial Function Application (Частичное применение функций)
* **RFC:** [Partial Function Application v2](https://wiki.php.net/rfc/partial_function_application_v2)
* **Суть:** Позволяет зафиксировать часть аргументов при вызове функции, метода или конструктора с помощью плейсхолдеров (`?` для одного аргумента и `...` для вариативного списка оставшихся аргументов), возвращая новое замыкание (`Closure`).
* **Зачем нужно:** Избавляет от громоздкого шаблонного кода с анонимными функциями (`fn($x) => ...`), особенно в комбинации с пайп-оператором (`|>`, появившимся в PHP 8.5) и функциями высшего порядка (`array_map`, `array_filter`).

```php
<?php

// Пример 1: Фиксация аргументов в стандартных функциях
$toJsonPretty = json_encode(?, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
echo $toJsonPretty(['status' => 'ok', 'city' => 'Минск']);

// Пример 2: Использование с array_map и плейсхолдером ... (variadic)
function formatPrice(string $currency, float $amount, int $decimals = 2): string
{
    return number_format($amount, $decimals, '.', ' ') . ' ' . $currency;
}

$formatByn = formatPrice('BYN', ...);
echo $formatByn(1250.5);    // "1 250.50 BYN"
echo $formatByn(1250.5, 0); // "1 251 BYN"

// Пример 3: Именованные аргументы + частичное применение
$parseStrictInt = filter_var(?, FILTER_VALIDATE_INT, options: ['min_range' => 1]);
var_dump($parseStrictInt('42')); // int(42)
var_dump($parseStrictInt('-5')); // bool(false)
```

* **Важно для собеседования:** Под капотом Zend Engine оптимизирует статическое частичное применение без захвата контекста (stateless closures) и кэширует их в памяти, снижая накладные расходы при вызове в циклах.

---

### Новый класс `\Time\Duration`
* **RFC:** [Time\Duration](https://wiki.php.net/rfc/time_duration) (или стандартный модуль времени). **Note:** В актуальном ядре PHP 8.6 пространство имен и методы нужно сверять с финальной документацией релиза.
* **Суть:** В ядро PHP добавлен неизменяемый (immutable) value-object `\Time\Duration` для точного представления временных интервалов с наносекундной точностью, свободный от проблем переполнения `float` и путаницы между секундами и миллисекундами (`sleep()` vs `usleep()`).
* **Зачем нужно:** Убирает двусмысленность в сигнатурах методов (`int $timeout` — это секунды или миллисекунды?) и упрощает арифметику интервалов, таймаутов и ретраев.

```php
<?php

use Time\Duration;

// Создание интервалов через фабричные методы
$timeout = Duration::fromMilliseconds(250);
$backoff = Duration::fromSeconds(2);
$nano    = Duration::fromNanoseconds(500_000);

// Неизменяемая арифметика (возвращает новый объект Duration)
$totalWait = $timeout->add($backoff); // 2.25 секунды

echo $totalWait->inMilliseconds(); // 2250
echo $totalWait->inSeconds();      // 2 (целые секунды)
echo $totalWait->toFloatSeconds(); // 2.25

// Сравнение интервалов
if ($totalWait->greaterThan(Duration::fromSeconds(1))) {
    // Безопасная передача в API с поддержкой Duration
}
```

---

### Нативный Polling API (`Io\Poll`)
* **RFC:** [Polling API](https://wiki.php.net/rfc/poll_api)
* **Суть:** Встроенный кроссплатформенный API для неблокирующего мультиплексирования ввода-вывода (`epoll` на Linux, `kqueue` на macOS/BSD, `WSAPoll` на Windows), приходящий на смену устаревшему `stream_select()`.
* **Зачем нужно:** `stream_select()` имеет жесткое системное ограничение `FD_SETSIZE = 1024` файловых дескриптора и линейную сложность $O(N)$ на каждый вызов. `Io\Poll` работает за $O(1)$ по готовым событиям, масштабируется на десятки тысяч соединений и служит фундаментом для Event Loop в AMPHP, ReactPHP и Swoole/FrankenPHP.

```php
<?php

use Io\Poll\Context;
use Io\Poll\Event;
use Io\Poll\Handle;

$context = new Context();

$socket = stream_socket_client('tcp://example.com:80', $errno, $errstr, flags: STREAM_CLIENT_ASYNC_CONNECT);
stream_set_blocking($socket, false);

// Регистрируем дескриптор в контексте опроса
$handle  = Handle::fromStream($socket);
$watcher = $context->add($handle, [Event::Write]);

// Ожидаем готовности сокета с таймаутом 1 секунда
$events = $context->wait(\Time\Duration::fromSeconds(1));

foreach ($events as $readyWatcher) {
    if ($readyWatcher === $watcher) {
        fwrite($socket, "GET / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n");
        // Переключаем наблюдение на чтение ответа
        $watcher->modify([Event::Read]);
    }
}
```

---

### Новая функция `clamp()`
* **RFC:** [Add clamp() function](https://wiki.php.net/rfc/clamp)
* **Суть:** В стандартную библиотеку добавлена функция `clamp(int|float $value, int|float $min, int|float $max): int|float`, ограничивающая число заданным диапазоном `[$min, $max]`.
* **Зачем нужно:** Заменяет нечитаемые вложенные конструкции `min($max, max($min, $value))` и явно выбрасывает `\ValueError`, если `$min > $max` или передан `NAN`.

```php
<?php

// Классический подход до PHP 8.6 (легко перепутать min и max местами):
$pageOld = min(100, max(1, $userInputPage));

// В PHP 8.6:
$page = clamp($userInputPage, 1, 100);

var_dump(clamp(150, 1, 100));  // int(100)
var_dump(clamp(-5, 1, 100));   // int(1)
var_dump(clamp(42, 1, 100));   // int(42)
var_dump(clamp(0.75, 0.0, 1.0)); // float(0.75)

// Защита от логических ошибок:
// clamp(10, 50, 20); -> Выбросит \ValueError: clamp(): Argument #2 ($min) must be less than or equal to argument #3 ($max)
```

---

### Новый стандартный Enum `SortDirection`
* **RFC:** [SortDirection Enum](https://wiki.php.net/rfc/sort_direction_enum)
* **Суть:** В глобальное пространство имен добавлен встроенный Enum `\SortDirection` со значениями `SortDirection::Ascending` и `SortDirection::Descending`.
* **Зачем нужно:** Раньше каждый фреймворк, ORM и библиотека изобретали собственные константы или строковые флаги (`'asc'` / `'desc'`, `SORT_ASC` / `SORT_DESC`, `Criteria::ASC`). Стандартный `SortDirection` унифицирует сигнатуры методов пагинации, репозиториев и построителей запросов.

```php
<?php

// Унифицированная сигнатура в репозиториях и сервисах без сторонних зависимостей
final readonly class OrderQuery
{
    public function __construct(
        public string $sortBy = 'created_at',
        public \SortDirection $direction = \SortDirection::Descending,
    ) {}
}

function fetchUsers(\SortDirection $direction = \SortDirection::Ascending): array
{
    $sqlDirection = match ($direction) {
        \SortDirection::Ascending  => 'ASC',
        \SortDirection::Descending => 'DESC',
    };

    return ["ORDER BY id {$sqlDirection}"];
}

$query = new OrderQuery(direction: \SortDirection::Ascending);
```

---

### Значения по умолчанию для `readonly`-свойств (Readonly Property Defaults)
* **RFC:** [Readonly property default values](https://wiki.php.net/rfc/readonly_property_defaults)
* **Суть:** Снято ограничение, запрещавшее объявлять значения по умолчанию для не-promoted `readonly`-свойств класса.
* **Зачем нужно:** До PHP 8.6 значение по умолчанию для `readonly`-свойства можно было задать *только* через Constructor Property Promotion (`public readonly string $status = 'new'`). При обычном объявлении свойства в теле класса это приводило к `Fatal error: Readonly property cannot have default value`, вынуждая дублировать инициализацию в конструкторе.

```php
<?php

final class PaymentTransaction
{
    // В PHP 8.6 теперь разрешено задавать значение по умолчанию напрямую:
    public readonly string $currency = 'BYN';
    public readonly int $attempts = 0;

    // Если свойство не перезаписано в конструкторе, оно сохранит значение по умолчанию
    // и останется защищенным от дальнейших изменений снаружи.
    public function __construct(
        public readonly string $id,
        ?string $currency = null,
    ) {
        if ($currency !== null) {
            $this->currency = $currency; // Разрешена однократная перезапись в конструкторе
        }
    }
}

$tx1 = new PaymentTransaction('tx_01');
echo $tx1->currency; // "BYN"
// $tx1->currency = 'USD'; // Error: Cannot modify readonly property PaymentTransaction::$currency

$tx2 = new PaymentTransaction('tx_02', 'EUR');
echo $tx2->currency; // "EUR"
```

---

### Сводная таблица фич PHP 8.6 для быстрого повторения перед интервью

| Возможность | Синтаксис / Класс | Какую проблему решает |
| :--- | :--- | :--- |
| **Partial Function Application** | `fn(?, $arg, ...)` | Убирает бойлерплейт замыканий, идеально сочетается с pipe-оператором `\|>`. |
| **`\Time\Duration`** | `Duration::fromMilliseconds(500)` | Типобезопасное представление интервалов времени с наносекундной точностью. |
| **Polling API** | `Io\Poll\Context` | Масштабируемый I/O мультиплексинг (`epoll`/`kqueue`) без лимита `FD_SETSIZE = 1024`. |
| **`clamp()`** | `clamp($val, $min, $max)` | Читаемое ограничение числа в диапазоне с валидацией границ (`ValueError`). |
| **`SortDirection`** | `\SortDirection::Ascending` | Единый стандартный Enum для направления сортировки вместо строк и `SORT_ASC`. |
| **Readonly Defaults** | `public readonly int $v = 1;` | Позволяет задавать дефолтные значения обычным `readonly`-свойствам в теле класса. |

