---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "ООП под капотом Zend Engine: zend_class_entry, zend_object, LSB и Traits"
description: "Внутреннее устройство классов и объектов в PHP 8.x: zend_class_entry, zend_object (O(1) доступ к свойствам по смещению), Late Static Binding (static::), Traits и Reflection."
tags: [php, zend-engine, oop, zend-object, late-static-binding, traits, reflection]
tracked_components: ["php"]
---

# ООП под капотом Zend Engine: `zend_class_entry`, `zend_object` и LSB

В PHP 7+ объектная модель была полностью переведена с медленных хеш-таблиц на **прямую адресацию по смещениям в памяти (offset-based layout)**, близкую к C++ и Java. Понимание того, как связаны класс (`zend_class_entry`) и экземпляр (`zend_object`), объясняет скорость доступа к типизированным свойствам, работу Late Static Binding (`static::`) и специфику трейтов.

---

## 1. `zend_class_entry` vs. `zend_object`

В памяти Zend Engine описание типа и конкретный экземпляр строго разделены:

```text
  zend_class_entry (в SHM OPcache)              zend_object (в куче запроса, emalloc)
+-----------------------------------+         +---------------------------------------+

| name: "App\Domain\Order"          |◄────────| ce (указатель на zend_class_entry)    |
| parent: *zend_class_entry         |         | gc: refcount = 1, type_info           |
| function_table (HashTable)        |         | handle: uint32_t (ID в EG(objects_store))|
| properties_info (HashTable)       |         | handlers: *zend_object_handlers       |
| default_properties_table[]        |         +---------------------------------------+
| default_static_members_table[]    |         | properties_table (zval)   ◄── id    |
+-----------------------------------+         | properties_table (zval)   ◄── total |

                                              | properties_table (zval)   ◄── status|
                                              | dynamic_properties: *HashTable (NULL) |
                                              +---------------------------------------+
```

### Ключевые оптимизации памяти в PHP 7/8
1. **Свойства объекта — это C-массив `zval[]`, а не `HashTable`:** Объявленные свойства класса (`public int $id`, `private string $status`) на этапе компиляции получают фиксированный числовой индекс (offset `0, 1, 2...`) в таблице `properties_info`. Обращение `$order->total` компилируется в опкод `FETCH_OBJ_R`, который при первом проходе кеширует смещение в **Polymorphic Inline Cache (`RUN_TIME_CACHE`)** и далее читает `zval` напрямую по адресу `(char*)obj + offset` за **1 инструкцию CPU**.
2. **Общий буфер памяти (`zend_object` + `properties_table`):** При `new Order()` ZendMM выделяет **один непрерывный кусок памяти** под заголовок `zend_object` и массив всех его объявленных свойств (`properties_table[]`).
3. **Динамические свойства (`#[AllowDynamicProperties]`):** Поле `HashTable *properties` внутри `zend_object` изначально равно `NULL` (не занимает память). Хеш-таблица аллоцируется только если объекту присвоить необъявленное свойство (в PHP 8.2+ это вызывает `Deprecated`, а в PHP 9.0 станет `Error` без атрибута `#[AllowDynamicProperties]`).

---

## 2. Вызов методов и полиморфизм (`ZEND_INIT_METHOD_CALL`)

В отличие от C++ (где виртуальные методы вызываются по индексу из `vtable`), в PHP у каждого `zend_class_entry` есть своя таблица методов **`function_table` (`HashTable`)**:
* При наследовании (`class B extends A`) Zend Engine при линковке класса копирует указатели `zend_function*` из `A->function_table` в `B->function_table` (увеличивая счётчик ссылок функции), а переопределённые методы перезаписывают соответствующие слоты в таблице дочернего класса.
* **Кеширование резолвинга (`RUN_TIME_CACHE`):** Чтобы не искать имя метода в `HashTable` при каждом вызове в цикле, опкод `INIT_METHOD_CALL` запоминает пару `(zend_class_entry*, zend_function*)` в runtime-кеше опкода. Если при следующем вызове класс объекта совпал (мономорфный вызов), поиск в хеш-таблице пропускается.
* **Магический `__call` / `__callStatic`:** Срабатывает только как fallback, когда поиск в `function_table` вернул `NULL` (поэтому магические вызовы в 5–10 раз медленнее прямых).

---

## 3. Late Static Binding (`static::` vs `self::`)

Обычный `self::` и `parent::` резолвятся **статически на этапе компиляции** — они жёстко привязаны к классу, в котором лексически написан код.

**Late Static Binding (`static::`)** работает динамически в рантайме через поле **`called_scope`** внутри текущего фрейма стека вызовов (`zend_execute_data`):

```php
abstract class BaseModel
{
    protected static string $table = 'base';

    public static function getTableSelf(): string
    {
        return self::table; // Всегда BaseModel::table ('base')
    }

    public static function getTableStatic(): string
    {
        return static::$table; // Читает EG(current_execute_data)->called_scope
    }
}

final class User extends BaseModel
{
    protected static string $table = 'users';
}

echo User::getTableSelf();   // 'base'
echo User::getTableStatic(); // 'users'
```

### Главная ловушка `static::` — Forwarding vs Non-Forwarding Calls
Передача `called_scope` по цепочке вызовов зависит от того, является ли вызов **перенаправляющим (forwarding)**:
* **Forwarding-вызовы** (`self::foo()`, `parent::foo()`, `static::foo()`, `forward_static_call()`): сохраняют исходный `called_scope` (`User`).
* **Non-forwarding вызовы** (явное указание имени класса `BaseModel::foo()` или вызов на экземпляре `$otherObj->foo()`): **перезаписывают `called_scope`** на класс `BaseModel` (или класс `$otherObj`), обрывая цепочку Late Static Binding.

---

## 4. Как устроены `Traits` на уровне компилятора

В Zend Engine **трейты не существуют в рантайме как самостоятельные сущности с наследованием** — это механизм **компиляторного copy-paste (flattening)** при сборке `zend_class_entry`:

1. При подключении `use Loggable;` ядро копирует методы и свойства из `zend_class_entry` трейта прямо в таблицы `function_table` и `properties_info` целевого класса.
2. **Приоритет резолвинга методов (от высшего к низшему):**
   $$\text{Методы самого класса} > \text{Методы из Trait} > \text{Методы родительского класса (extends)}$$
   *(Трейт переопределяет метод родителя, а метод самого класса переопределяет метод трейта).*
3. **Разрешение конфликтов:** При коллизии имён из двух трейтов компилятор требует явного `insteadof` (иначе `Fatal error: Trait method ... has not been applied`). Оператор `as` не переименовывает метод, а **создаёт второй алиас** в `function_table`, оставляя исходный метод доступным.
4. **Статические свойства и переменные в трейтах:** У каждого класса, использующего трейт, создаётся **собственная изолированная копия** `static`-свойств трейта и `static`-переменных внутри его методов.

---

## 5. `Reflection` и PHP 8 Attributes: цена в продакшене

* **Reflection API (`ReflectionClass`, `ReflectionMethod`):** Создаёт обёртки вокруг внутренних структур `zend_class_entry` и `zend_function`, выделяя объекты и массивы в памяти запроса (`emalloc`). В PHP-FPM массовый вызов рефлексии на каждый HTTP-запрос (без кеширования метаданных) даёт заметную просадку CPU и памяти.
* **Ленивость PHP 8 Attributes (`#[Route(...)]`):** В отличие от PHPDoc-парсеров, нативные атрибуты компилируются в AST-структуры внутри SHM OPcache. Пока вы не вызовете `$reflection->getAttributes()` и `$attr->newInstance()`, **объект класса-атрибута не инстанцируется** и не тратит память запроса.

::: tip Архитектурное правило для Highload
В DI-контейнерах, роутерах, сериалайзерах и ORM используйте Reflection **только на этапе сборки/прогрева кеша (`cache:warmup`)** или при старте воркера (RoadRunner/FrankenPHP/Swoole), компилируя метаданные в обычный PHP-код (сгенерированные фабрики/мапперы), который затем попадает в OPcache SHM.
:::

---

## 6. Мини-блиц для самопроверки

::: details 1. Почему `readonly`-свойство в PHP 8.1+ нельзя инициализировать повторно даже внутри того же класса, и как PHP отслеживает факт его инициализации?
У каждого объявленного свойства в `zend_property_info` есть флаг `ZEND_ACC_READONLY`. Когда свойство ещё не инициализировано, в его слоте `properties_table[offset]` лежит специальное служебное значение **`IS_UNDEF`** (не `null`!). При первой записи `IS_UNDEF` заменяется на реальный `zval`, а при любой повторной попытке записи движок видит, что тип в слоте уже не `IS_UNDEF`, и выбрасывает `Error: Cannot modify readonly property`.
:::

::: details 2. Почему в PHP 8.1+ запретили объявление `static`-переменных внутри методов трейта (или объявили deprecated в 8.1 / изменение поведения в 8.3)?
В PHP 8.1 использование `static $var` внутри метода трейта получило статус `Deprecated`, так как порождало неочевидную путаницу с разделением состояния между классами-наследниками и классами, использующими трейт. В **PHP 8.3** поведение стандартизировали (RFC *Saner static variables in traits*): каждый класс, использующий трейт, получает свою независимую статическую переменную (как и для `static`-свойств).
:::

::: tip Практика и смежные разделы ядра
* Задачи в формате «What will happen?» по `static::` vs `self::` (non-forwarding calls), приоритету `Trait` vs `extends`, `private`-методам при наследовании и `readonly`-свойствам см. в разделе [Ловушки ООП в PHP (`static::`, `Traits`, `readonly` и visibility)](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-ооп-в-php-static-traits-readonly-и-visibility).
* Примеры практического использования атрибутов `#[Attribute]`, ковариантности/контравариантности и DNF-типов см. в [Стандартная библиотека PHP (SPL) и система типов](./types-spl.md), а новые объектные возможности PHP 8.4–8.6 (Property Hooks, Asymmetric Visibility, `clone($obj, [...])` и дефолты для `readonly`) — в [Современный PHP 8.4–8.6 и Security Hardening](./modern-php-hardening.md).
:::
