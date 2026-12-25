---
title: "Паттерны проектирования GoF и смежные шаблоны"
description: "Интервьюеры редко спрашивают все 23 паттерна из книги «Банды четырёх» (Gang of Four), но ожидают уверенного владения наиболее востребованными в веб-разработке ш"
tags: ["php-arch-and-system-design", "architecture-patterns"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Паттерны проектирования GoF и смежные шаблоны

## Базовый набор паттернов GoF и смежные шаблоны

Интервьюеры редко спрашивают все 23 паттерна из книги «Банды четырёх» (Gang of Four), но ожидают уверенного владения наиболее востребованными в веб-разработке шаблонами, понимания их отличий и примеров из реальных проектов.

---

### Порождающие (Creational)
Отвечают за гибкое и контролируемое создание объектов без привязки к конкретным классам.

#### Singleton (Одиночка)
Гарантирует, что у класса есть только один экземпляр, и предоставляет к нему глобальную точку доступа.
* **Что спрашивают:** Как реализовать в PHP? (Приватный `__construct()`, запрет клонирования через `private function __clone()`, запрет десериализации через `public function __unserialize(array $data)` с выбросом исключения). Почему считается антипаттерном? (Скрывает зависимости, усложняет unit-тестирование из-за глобального состояния, нарушает Single Responsibility Principle).
* **Современная замена:** В современном PHP вместо Singleton используют **Dependency Injection Container (DIC)** с настройкой `shared: true`.

```php
<?php

final class AppConfig
{
    private static ?self $instance = null;

    private function __construct(
        public readonly string $env = 'prod',
    ) {}

    public static function getInstance(): self
    {
        return self::$instance ??= new self();
    }

    private function __clone() {}

    public function __unserialize(array $data): never
    {
        throw new \LogicException('Cannot unserialize a singleton.');
    }
}
```
**Note:** Начиная с PHP 8.5, магический метод __wakeup() объявлен устаревшим (deprecated) в пользу `__unserialize(array $data): void`

#### Factory Method (Фабричный метод)
Определяет общий интерфейс для создания объектов в суперклассе, позволяя подклассам или фабрикам изменять тип создаваемых объектов в зависимости от конфигурации или входных данных.
* **Пример:** Фабрика платежных шлюзов или логгеров, возвращающая объект, реализующий `PaymentGatewayInterface`.

```php
<?php

interface PaymentGatewayInterface
{
    public function charge(int $amountMinor): string;
}

final readonly class StripeGateway implements PaymentGatewayInterface
{
    public function charge(int $amountMinor): string { return "stripe_tx_{$amountMinor}"; }
}

final readonly class BepaidGateway implements PaymentGatewayInterface
{
    public function charge(int $amountMinor): string { return "bepaid_tx_{$amountMinor}"; }
}

final class PaymentGatewayFactory
{
    public function create(string $currency): PaymentGatewayInterface
    {
        return match ($currency) {
            'BYN'   => new BepaidGateway(),
            default => new StripeGateway(),
        };
    }
}
```

#### Abstract Factory (Абстрактная фабрика)
Позволяет создавать семейства взаимосвязанных объектов, не привязываясь к конкретным классам.
* **Что спрашивают:** Чем отличается от Factory Method? (Factory Method создает *один* продукт через наследование и переопределение метода, а Abstract Factory создает *семейство* связанных продуктов через композицию — например, UI-элементы `Button` + `Checkbox` для разных ОС или набор драйверов БД `Connection` + `QueryBuilder`).

```php
<?php

interface ConnectionInterface { public function query(string $sql): array; }
interface QueryBuilderInterface { public function select(string $table): string; }

interface DatabaseDriverFactoryInterface
{
    public function createConnection(): ConnectionInterface;
    public function createQueryBuilder(): QueryBuilderInterface;
}

final class PostgresDriverFactory implements DatabaseDriverFactoryInterface
{
    public function createConnection(): ConnectionInterface { /* return new PgConnection(); */ throw new \LogicException('Not implemented'); }
    public function createQueryBuilder(): QueryBuilderInterface { /* return new PgQueryBuilder(); */ throw new \LogicException('Not implemented'); }
}
```

#### Builder (Строитель)
Позволяет пошагово конструировать сложные объекты с множеством опциональных параметров, избавляя от «телескопических» конструкторов.
* **Пример:** SQL Query Builder в Doctrine DBAL или Laravel Eloquent (`$query->select()->where()->orderBy()->get()`), сборка HTTP-запросов или сложных отчетов.

```php
<?php

final readonly class ReportConfig
{
    public function __construct(
        public string $title,
        public array $columns,
        public \SortDirection $sort = \SortDirection::Ascending, // PHP 8.6 Enum
        public bool $includeArchived = false,
    ) {}
}

final class ReportBuilder
{
    private array $columns = ['id', 'created_at'];
    private \SortDirection $sort = \SortDirection::Ascending;
    private bool $includeArchived = false;

    public function __construct(private readonly string $title) {}

    public function withColumns(string ...$columns): self
    {
        $this->columns = $columns;
        return $this;
    }

    public function sortBy(\SortDirection $direction): self
    {
        $this->sort = $direction;
        return $this;
    }

    public function includeArchived(): self
    {
        $this->includeArchived = true;
        return $this;
    }

    public function build(): ReportConfig
    {
        return new ReportConfig($this->title, $this->columns, $this->sort, $this->includeArchived);
    }
}
```

#### Prototype (Прототип)
Создает новые объекты путем копирования (клонирования) существующего объекта-прототипа.
* **Особенность в PHP:** Реализуется через ключевое слово `clone` и магический метод `__clone()` (важно помнить о глубоком копировании вложенных объектов — Deep Copy, так как по умолчанию `clone` делает поверхностную копию Shallow Copy). В PHP 8.5+ также появился функциональный синтаксис `clone($obj, ['prop' => $newVal])` для удобного копирования `readonly`-объектов с изменением отдельных свойств.

```php
<?php

final class InvoiceTemplate
{
    public function __construct(
        public string $number,
        public \DateTimeImmutable $createdAt,
        public array $items = [],
    ) {}

    public function __clone(): void
    {
        // Сбрасываем уникальные поля при клонировании шаблона
        $this->number = 'DRAFT-' . bin2hex(random_bytes(4));
        $this->createdAt = new \DateTimeImmutable();
    }
}

$base = new InvoiceTemplate('INV-001', new \DateTimeImmutable(), ['Hosting']);
$copy = clone $base; // Вызовет __clone()
```

---

### Структурные (Structural)
Объясняют, как собирать объекты и классы в более крупные структуры, сохраняя их гибкость и эффективность.

#### Adapter (Адаптер)
Позволяет объектам с несовместимыми интерфейсами работать вместе, оборачивая сторонний класс под интерфейс вашего приложения.
* **Что спрашивают:** Разница между Adapter и Decorator? (Adapter *меняет* интерфейс оборачиваемого объекта под нужный нам контракт, а Decorator *сохраняет* тот же интерфейс, добавляя новое поведение).
* **Пример:** Библиотека League Flysystem, где единый интерфейс файловой системы адаптируется под AWS S3, локальный диск или FTP.

```php
<?php

// Наш целевой интерфейс
interface SmsSenderInterface
{
    public function send(string $phone, string $text): void;
}

// Сторонний SDK с несовместимым интерфейсом
final class LegacySmsProvider
{
    public function dispatchMessage(array $payload): bool { return true; }
}

// Адаптер
final readonly class LegacySmsAdapter implements SmsSenderInterface
{
    public function __construct(private LegacySmsProvider $provider) {}

    public function send(string $phone, string $text): void
    {
        $this->provider->dispatchMessage(['to' => $phone, 'body' => $text]);
    }
}
```

#### Decorator (Декоратор)
Динамически добавляет объекту новую функциональность, оборачивая его в объекты-обертки с тем же интерфейсом.
* **Пример:** Добавление кэширования, логирования или метрик поверх репозитория или HTTP-клиента.

```php
<?php

interface UserRepositoryInterface
{
    public function findById(int $id): ?array;
}

final readonly class CachingUserRepository implements UserRepositoryInterface
{
    public function __construct(
        private UserRepositoryInterface $inner,
        private \Psr\SimpleCache\CacheInterface $cache,
    ) {}

    public function findById(int $id): ?array
    {
        $key = "user_{$id}";
        if ($this->cache->has($key)) {
            return $this->cache->get($key);
        }

        $user = $this->inner->findById($id);
        $this->cache->set($key, $user, 300);

        return $user;
    }
}
```

#### Facade (Фасад)
Предоставляет простой и лаконичный интерфейс к сложной подсистеме классов, библиотек или фреймворков.
* **Важный нюанс на собеседовании:** Классический Фасад GoF инкапсулирует сложную логику под капотом. А вот `Facades` в Laravel технически являются синтаксическим сахаром поверх паттерна **Service Locator** (проксирование статических вызовов к объектам из DI-контейнера через `__callStatic`). Упоминание этого факта всегда производит хорошее впечатление.

#### Proxy (Заместитель)
Подставляет вместо реального объекта специальный объект-заменитель, который перехватывает вызовы к оригиналу.
* **Пример:** Lazy Loading (ленивая загрузка связей) в Doctrine ORM, контроль прав доступа, кэширующий прокси. В PHP 8.4+ появилась нативная поддержка ленивых объектов на уровне языка (`ReflectionClass::newLazyGhost()` и `newLazyProxy()`).

#### Composite (Компоновщик)
Позволяет сгруппировать множество объектов в древовидную структуру и работать с ней так, как будто это единичный объект.
* **Пример:** Дерево категорий товаров, элементы формы, файловая система (папки и файлы), расчет стоимости корзины с вложенными наборами (бандлами).

```php
<?php

interface PriceableInterface
{
    public function getPrice(): int;
}

final readonly class ProductItem implements PriceableInterface
{
    public function __construct(private int $price) {}
    public function getPrice(): int { return $this->price; }
}

final class ProductBundle implements PriceableInterface
{
    /** @var PriceableInterface[] */
    private array $children = [];

    public function add(PriceableInterface $item): void { $this->children[] = $item; }

    public function getPrice(): int
    {
        return array_sum(array_map(static fn(PriceableInterface $i) => $i->getPrice(), $this->children));
    }
}
```

---

### Поведенческие (Behavioral) и смежные паттерны проектирования

Определяют эффективное взаимодействие, распределение обязанностей и инкапсуляцию бизнес-правил между объектами.

#### Strategy (Стратегия)
Определяет семейство схожих алгоритмов, инкапсулирует каждый из них в отдельный класс и делает их взаимозаменяемыми на лету.
* **Пример:** Выбор способа расчета доставки или скидки. Помогает соблюдать **Open/Closed Principle (SOLID)**.

```php
<?php

interface DiscountStrategyInterface
{
    public function apply(int $amountMinor): int;
}

final readonly class FixedDiscount implements DiscountStrategyInterface
{
    public function __construct(private int $discountMinor) {}

    public function apply(int $amountMinor): int
    {
        return clamp($amountMinor - $this->discountMinor, 0, $amountMinor); // PHP 8.6 clamp()
    }
}

final readonly class PercentageDiscount implements DiscountStrategyInterface
{
    public function __construct(private int $percent) {}

    public function apply(int $amountMinor): int
    {
        return (int) round($amountMinor * (100 - $this->percent) / 100);
    }
}
```

#### Observer (Наблюдатель)
Создает механизм подписки, позволяющий одним объектам следить и реагировать на события, происходящие в других объектах.
* **Реализация в PHP:** Встроенные интерфейсы `SplSubject` / `SplObserver`, а на практике — стандартизированный PSR-14 (Event Dispatcher), Symfony EventDispatcher и Laravel Events.

#### Command (Команда)
Превращает запросы или действия в самостоятельные объекты со всей необходимой информацией для выполнения.
* **Пример:** Очереди фоновых задач (Jobs в Laravel, Messages в Symfony Messenger), консольные команды (Symfony Console), шина команд в CQRS, реализация отмены операций (Undo/Redo).

#### Template Method (Шаблонный метод)
Определяет скелет алгоритма в базовом классе, перекладывая реализацию отдельных шагов на подклассы без изменения общей структуры алгоритма.
* **Пример:** Базовый класс импорта данных (`parse() -> validate() -> save()`), где наследники переопределяют только шаг `parse()` для CSV или XML.

#### State (Состояние)
Позволяет объекту менять свое поведение в зависимости от внутреннего состояния (избавляет от громоздких `if/else` или `switch/case` при смене статусов заказа, тикета и т.д.).

```php
<?php

interface OrderStateInterface
{
    public function pay(Order $order): void;
    public function ship(Order $order): void;
}

final class DraftOrderState implements OrderStateInterface
{
    public function pay(Order $order): void { $order->setState(new PaidOrderState()); }
    public function ship(Order $order): void { throw new \DomainException('Нельзя отправить неоплаченный заказ.'); }
}

final class PaidOrderState implements OrderStateInterface
{
    public function pay(Order $order): void { throw new \DomainException('Заказ уже оплачен.'); }
    public function ship(Order $order): void { $order->setState(new ShippedOrderState()); }
}

final class Order
{
    private OrderStateInterface $state;

    public function __construct() { $this->state = new DraftOrderState(); }
    public function setState(OrderStateInterface $state): void { $this->state = $state; }
    public function pay(): void { $this->state->pay($this); }
    public function ship(): void { $this->state->ship($this); }
}
```

#### Chain of Responsibility (Цепочка обязанностей)
Позволяет передавать запросы последовательно по цепочке обработчиков. Каждый обработчик решает, может ли он обработать запрос сам и стоит ли передавать его дальше.
* **Пример:** HTTP Middleware (PSR-15) в Laravel, Symfony, Slim или Yii.

```php
<?php

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

final class AuthMiddleware implements MiddlewareInterface
{
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        if (!$request->hasHeader('Authorization')) {
            throw new \RuntimeException('Unauthorized', 401);
        }

        // Передаем запрос дальше по цепочке обработчиков
        return $handler->handle($request);
    }
}
```

#### Specification (Спецификация)
Паттерн из арсенала DDD (описан Эриком Эвансом и Мартином Фаулером), позволяющий инкапсулировать бизнес-правила фильтрации и проверки объектов в отдельные переиспользуемые классы и комбинировать их логическими операторами (`AND`, `OR`, `NOT`).
* **Зачем нужно:** Избавляет репозитории от взрывного роста методов вроде `findActivePremiumUsersWithVerifiedEmail()` и не дает дублировать одни и те же условия проверки в доменной логике и SQL-запросах.

```php
<?php

interface UserSpecificationInterface
{
    public function isSatisfiedBy(User $user): bool;
}

final readonly class ActiveUserSpecification implements UserSpecificationInterface
{
    public function isSatisfiedBy(User $user): bool
    {
        return $user->isActive && $user->emailVerifiedAt !== null;
    }
}

final readonly class AndSpecification implements UserSpecificationInterface
{
    /** @var UserSpecificationInterface[] */
    private array $specs;

    public function __construct(UserSpecificationInterface ...$specs)
    {
        $this->specs = $specs;
    }

    public function isSatisfiedBy(User $user): bool
    {
        return array_all($this->specs, static fn(UserSpecificationInterface $spec) => $spec->isSatisfiedBy($user));
    }
}
```

#### Null Object (Пустой объект)
Заменяет `null` специальным объектом-заглушкой, который реализует тот же интерфейс, но выполняет нейтральное поведение («ничего не делает»).
* **Зачем нужно:** Избавляет клиентский код от постоянных проверок `if ($logger !== null)` или `if ($discount !== null)` и предотвращает ошибки `Call to a member function ... on null`.
* **Пример:** `Psr\Log\NullLogger` из стандарта PSR-3.

```php
<?php

interface NotifierInterface
{
    public function notify(string $message): void;
}

final class EmailNotifier implements NotifierInterface
{
    public function notify(string $message): void { /* отправка письма */ }
}

// Null Object: безопасная заглушка для тестов или отключенных уведомлений
final class NullNotifier implements NotifierInterface
{
    public function notify(string $message): void
    {
        // Намеренно ничего не делаем
    }
}

final readonly class CheckoutService
{
    public function __construct(
        private NotifierInterface $notifier = new NullNotifier(),
    ) {}

    public function complete(): void
    {
        // Никаких проверок if ($this->notifier !== null)
        $this->notifier->notify('Заказ успешно оформлен');
    }
}
```

