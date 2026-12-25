---
title: "GoF Design Patterns and Related Idioms in PHP"
description: "Core Gang of Four (GoF) Creational, Structural, and Behavioral design patterns alongside Specification and Null Object idioms with modern PHP 8.4–8.6 implementations."
tags: ["php", "architecture"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# GoF Design Patterns and Related Idioms in PHP

## Core GoF Design Patterns and Related Idioms

Interviewers rarely ask you to recite all 23 patterns from the *Gang of Four* book, but they expect solid command of the most widely used patterns in web engineering, their trade-offs, and concrete examples from production PHP codebases.

---

### Creational Patterns
Control flexible object instantiation without coupling business logic to concrete classes.

#### Singleton
Ensures a class has only one instance and provides a global access point to it.
* **Interview Focus:** How to implement it in PHP? (Private `__construct()`, forbid cloning via `private function __clone()`, forbid unserialization via `public function __unserialize(array $data)` throwing an exception). Why is it considered an anti-pattern? (Hides dependencies, complicates unit testing via global state, violates the Single Responsibility Principle).
* **Modern Replacement:** Use a **Dependency Injection Container (DIC)** configured with shared/singleton service scope (`shared: true`).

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
> **Note:** Starting in PHP 8.5, the legacy `__wakeup()` magic method is deprecated in favor of `__unserialize(array $data): void`.

#### Factory Method
Defines a common interface for object creation while letting subclasses or dedicated factories decide which concrete class to instantiate based on configuration or runtime input.
* **Example:** Payment gateway or logger factory returning an implementation of `PaymentGatewayInterface`.

```php
<?php

interface PaymentGatewayInterface
{
    public function charge(int $amountMinor): string;
}

final readonly class StripeGateway implements PaymentGatewayInterface
{
    public function charge(int $amountMinor): string { return "stripe_tx_{ $amountMinor}"; }
}

final readonly class BepaidGateway implements PaymentGatewayInterface
{
    public function charge(int $amountMinor): string { return "bepaid_tx_{ $amountMinor}"; }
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

#### Abstract Factory
Creates families of related or dependent objects without coupling callers to concrete classes.
* **Interview Focus:** How does it differ from Factory Method? (Factory Method creates a *single* product via inheritance/overriding, whereas Abstract Factory creates a *family* of cohesive products via composition—such as UI widgets `Button` + `Checkbox` per OS or database driver suites `Connection` + `QueryBuilder`).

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

#### Builder
Constructs complex objects with numerous optional parameters step-by-step, eliminating telescoping constructors.
* **Example:** SQL Query Builders in Doctrine DBAL or Laravel Eloquent (`$query->select()->where()->orderBy()->get()`), HTTP request builders, or report configurators.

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
        this->columns = columns;
        return $this;
    }

    public function sortBy(\SortDirection $direction): self
    {
        this->sort = direction;
        return $this;
    }

    public function includeArchived(): self
    {
        $this->includeArchived = true;
        return $this;
    }

    public function build(): ReportConfig
    {
        return new ReportConfig(this->title, this->columns, this->sort, this->includeArchived);
    }
}
```

#### Prototype
Creates new objects by cloning an existing prototype instance.
* **PHP Specifics:** Implemented via `clone` and `__clone()` (remember to deep-clone nested mutable objects because `clone` performs a shallow copy by default). PHP 8.5+ also adds `clone($obj, ['prop' => $newVal])` for cloning `readonly` objects while updating selected properties.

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
        // Reset unique fields when cloning a template
        $this->number = 'DRAFT-' . bin2hex(random_bytes(4));
        $this->createdAt = new \DateTimeImmutable();
    }
}

$base = new InvoiceTemplate('INV-001', new \DateTimeImmutable(), ['Hosting']);
copy = clone base; // Triggers __clone()
```

---

### Structural Patterns
Organize objects and classes into larger flexible structures while keeping them decoupled.

#### Adapter
Allows classes with incompatible interfaces to work together by wrapping a third-party class behind your domain contract.
* **Interview Focus:** Difference between Adapter and Decorator? (Adapter *changes* the wrapped object's interface to match your contract, whereas Decorator *preserves* the exact same interface while adding behavior).
* **Example:** League Flysystem adapting AWS S3, local disk, and FTP SDKs behind a unified `FilesystemOperator` interface.

```php
<?php

// Target domain interface
interface SmsSenderInterface
{
    public function send(string phone, string text): void;
}

// Third-party SDK with an incompatible interface
final class LegacySmsProvider
{
    public function dispatchMessage(array $payload): bool { return true; }
}

// Adapter
final readonly class LegacySmsAdapter implements SmsSenderInterface
{
    public function __construct(private LegacySmsProvider $provider) {}

    public function send(string phone, string text): void
    {
        $this->provider->dispatchMessage(['to' => phone, 'body' => text]);
    }
}
```

#### Decorator
Dynamically attaches additional responsibilities to an object by wrapping it in decorators implementing the same interface.
* **Example:** Layering caching, logging, or metrics around a repository or HTTP client.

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
        $key = "user_{ $id}";
        if (this->cache->has(key)) {
            return this->cache->get(key);
        }

        user = this->inner->findById($id); $this->cache->set(key, user, 300);

        return $user;
    }
}
```

#### Facade
Provides a simplified, unified interface to a complex subsystem of classes, libraries, or frameworks.
* **Interview Nuance:** A classic GoF Facade encapsulates subsystem complexity behind a clean API. By contrast, Laravel's `Facades` are technically syntactic sugar over the **Service Locator** pattern (proxying static calls to DI container services via `__callStatic`). Mentioning this distinction always lands well in Senior interviews.

#### Proxy
Provides a surrogate or placeholder object controlling access to an underlying target object.
* **Example:** Doctrine ORM Lazy Loading proxies, access-control wrappers, and caching proxies. PHP 8.4+ adds native language-level lazy objects via `ReflectionClass::newLazyGhost()` and `newLazyProxy()`.

#### Composite
Composes objects into tree structures so clients can treat individual items and nested groups uniformly.
* **Example:** Product category trees, form field hierarchies, filesystems (files and directories), and shopping cart bundle pricing.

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
        return array_sum(array_map(static fn(PriceableInterface $i) => i->getPrice(), this->children));
    }
}
```

---

### Behavioral Patterns and Related Design Idioms

Define effective communication, responsibility distribution, and business-rule encapsulation across objects.

#### Strategy
Defines a family of interchangeable algorithms, encapsulates each in its own class, and lets callers swap strategies dynamically.
* **Example:** Choosing shipping calculation rules or discount engines—directly enforcing the **Open/Closed Principle (SOLID)**.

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

#### Observer
Establishes a subscription mechanism allowing objects to react to events published by other objects.
* **PHP Implementation:** Built-in `SplSubject` / `SplObserver` interfaces, and in modern practice **PSR-14 (Event Dispatcher)**, Symfony `EventDispatcher`, and Laravel Events.

#### Command
Encapsulates a request or action as a standalone object carrying all parameters required for execution.
* **Example:** Background queue jobs (Laravel Jobs, Symfony Messenger messages), CLI commands (Symfony Console), CQRS command buses, and Undo/Redo stacks.

#### Template Method
Defines the skeleton of an algorithm in a base class while deferring concrete step implementations to subclasses without altering the overall sequence.
* **Example:** Base data-importer class (`parse() -> validate() -> save()`) where subclasses override only `parse()` for CSV or XML formats.

#### State
Allows an object to alter its behavior when its internal state changes, replacing sprawling `if/else` or `switch/case` blocks across order or ticket lifecycles.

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
    public function ship(Order $order): void { throw new \DomainException('Cannot ship an unpaid order.'); }
}

final class PaidOrderState implements OrderStateInterface
{
    public function pay(Order $order): void { throw new \DomainException('Order is already paid.'); }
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

#### Chain of Responsibility
Passes a request sequentially along a chain of handlers, where each handler decides whether to process the request or delegate it to the next handler.
* **Example:** HTTP Middleware (**PSR-15**) in Laravel, Symfony, Slim, or Yii.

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

        // Pass request downstream to the next handler in the chain
        return $handler->handle($request);
    }
}
```

#### Specification
A tactical DDD pattern (described by Eric Evans and Martin Fowler) encapsulating business filtering and eligibility predicates into composable classes combined via boolean operators (`AND`, `OR`, `NOT`).
* **Why It Matters:** Prevents repository method explosion (`findActivePremiumUsersWithVerifiedEmail()`) and eliminates duplicating filter rules across domain logic and SQL queries.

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
        this->specs = specs;
    }

    public function isSatisfiedBy(User $user): bool
    {
        return array_all($this->specs, static fn(UserSpecificationInterface $spec) => $spec->isSatisfiedBy($user));
    }
}
```

#### Null Object
Replaces `null` with a neutral stub object implementing the same interface and performing safe no-op behavior.
* **Why It Matters:** Eliminates repetitive `if ($logger !== null)` or `if ($discount !== null)` checks across callers and prevents `Call to a member function ... on null` errors.
* **Example:** `Psr\Log\NullLogger` from PSR-3.

```php
<?php

interface NotifierInterface
{
    public function notify(string $message): void;
}

final class EmailNotifier implements NotifierInterface
{
    public function notify(string $message): void { /* send email */ }
}

// Null Object: safe no-op stub for tests or disabled notifications
final class NullNotifier implements NotifierInterface
{
    public function notify(string $message): void
    {
        // Intentionally no-op
    }
}

final readonly class CheckoutService
{
    public function __construct(
        private NotifierInterface $notifier = new NullNotifier(),
    ) {}

    public function complete(): void
    {
        // No if ($this->notifier !== null) guard needed
        $this->notifier->notify('Order placed successfully');
    }
}
```
