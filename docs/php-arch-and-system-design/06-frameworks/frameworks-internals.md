---
title: "Deep Dive Laravel and Symfony: DI Containers, Lifecycle, and Components"
description: "Under the hood of Laravel Service Container vs Symfony Compiled DI Container, Laravel Octane scoped() lifecycles, Pipelines, Eloquent skipLocked(), Symfony Compiler Passes, Voters, and Workflow."
tags: ["php", "laravel", "symfony"]
tracked_components: ["laravel", "symfony"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Deep Dive Laravel and Symfony: DI Containers, Lifecycle, and Components

For Senior and Tech Lead roles, knowing how to call `Model::with()` or write a controller is only the baseline. Interviewers test how **DI containers** work under the hood in both frameworks, how to avoid state leaks in **Laravel Octane**, and how to leverage battle-tested framework components instead of custom boilerplate.

---

## DI Container Comparison: Laravel Service Container vs Symfony DI

| Dimension | Laravel Service Container | Symfony DependencyInjection |
| :--- | :--- | :--- |
| **Execution Model** | **Runtime Reflection:** resolves dependencies on the fly during request execution via `ReflectionClass` and caches reflection metadata in process memory. | **Compiled Container:** analyzes all services during cache warmup (`cache:warmup`) and compiles the dependency graph into a single flat PHP class inside `var/cache/` with zero runtime Reflection in production. |
| **Service Registration** | Imperative inside `ServiceProvider::register()` via `$this->app->bind()`, `singleton()`, and `scoped()`. | Declarative via `services.yaml` + **Autowiring** and **Autoconfigure** (automatic tagging by implemented interfaces and PHP attributes). |
| **Extension & Graph Mutation** | Resolution callbacks (`resolving()`), `extend()`, and Contextual Binding (`when()->needs()->give()`). | **Compiler Passes (`CompilerPassInterface`)** — mutate the `ContainerBuilder` service graph programmatically before compiling to PHP code. |
| **Service Decoration** | `$this->app->extend(Interface::class, fn($inner, $app) => new Decorator($inner))`. | Native **`#[AsDecorator(decorates: ServiceInterface::class)]`** attribute with automatic inner service injection via `#[AutowireDecorated]`. |

---

## Deep Dive Laravel: `scoped()`, Contextual Binding, Pipelines, and Octane

### 1. Three Service Lifetimes (`bind` vs `singleton` vs `scoped`) & the Octane Trap
* **`bind()`:** Instantiates a fresh object on every container resolution.
* **`singleton()`:** Creates a single instance for the entire application lifetime. **Warning:** in **Laravel Octane** (FrankenPHP / RoadRunner / Swoole), the worker process stays alive across thousands of requests—a `singleton` persists state across different HTTP users!
* **`scoped()`:** Creates a single instance **per HTTP request** (or per queue job) and automatically flushes it once the request completes. Ideal for `TenantContext`, shopping carts, or active request context in Octane.

```php
<?php

declare(strict_types=1);

namespace App\Providers;

use App\Contracts\PaymentGatewayInterface;
use App\Services\BepaidGateway;
use App\Services\StripeGateway;
use App\Services\TenantContext;
use App\Http\Controllers\B2BPaymentController;
use Illuminate\Support\ServiceProvider;

final class BillingServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Octane-safe: automatically reset after every HTTP request
        $this->app->scoped(TenantContext::class, static fn(): TenantContext => new TenantContext());

        // Contextual Binding: inject different implementations for specific consumers
        $this->app->when(B2BPaymentController::class)
            ->needs(PaymentGatewayInterface::class)
            ->give(BepaidGateway::class);

        $this->app->bind(PaymentGatewayInterface::class, StripeGateway::class);
    }
}
```

### 2. The `Pipeline` Pattern (`Illuminate\Pipeline\Pipeline`) for Business Workflows
Under the hood, Laravel HTTP Middleware runs on `Illuminate\Pipeline\Pipeline` (*Chain of Responsibility*). It is equally effective for multi-step domain calculations (such as computing final cart totals across tier discounts, promo codes, VAT, and loyalty points):

```php
<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Pipeline;

final readonly class CartPricingCalculator
{
    public function calculate(CartContext $context): CartContext
    {
        return Pipeline::send($context)
            ->through([
                ApplyTierDiscountPipe::class,
                ApplyPromoCodePipe::class,
                CalculateVatPipe::class,
                ApplyBonusPointsPipe::class,
            ])
            ->thenReturn();
    }
}
```

### 3. Advanced Eloquent: `forUpdate()->skipLocked()` and Subquery Selects
* **Lock-Free Database Queues:** Using `->lock('for update skip locked')` lets concurrent workers claim available rows in parallel without blocking on locked rows.
* **Avoiding Heavy Joins via `addSelect`:** Fetch a list of users alongside their latest order timestamp without loading all orders into memory:
  ```php
  $users = User::query()
      ->addSelect([
          'last_order_at' => Order::select('created_at')
              ->whereColumn('user_id', 'users.id')
              ->latest()
              ->limit(1),
      ])
      ->get();
  ```

---

## Deep Dive Symfony: Compiler Passes, Voters, Lock, and Workflow

### 1. Compiler Passes & Tagged Services (`#[AutoconfigureTag]` + `#[AutowireIterator]`)
In Symfony, the **Strategy** pattern is wired declaratively without touching configuration files whenever a new strategy class is added:
1. Annotate the strategy interface with `#[AutoconfigureTag('app.discount_strategy')]`.
2. Every class implementing that interface automatically receives the tag at container build time.
3. Inject a lazy collection of all tagged strategies into the aggregator service via `#[AutowireIterator('app.discount_strategy')]` (instances are created lazily only when iterated inside `foreach`!).
4. For deeper container graph mutations (such as auto-registering bus handlers or validating class attributes), implement `CompilerPassInterface` (`process(ContainerBuilder $container)`), which executes once during container compilation.

### 2. Granular Authorization via Security Voters (IDOR Defense)
Rather than scattering ownership checks (`if ($invoice->getOwnerId() !== $user->getId())`) across controllers and services, Symfony centralizes resource authorization in **Security Voters**—isolated classes deciding whether the current user can perform an action (`VIEW`, `EDIT`, `REFUND`) on a specific domain object:

```php
<?php

declare(strict_types=1);

namespace App\Security\Voter;

use App\Entity\Invoice;
use App\Entity\User;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Authorization\Voter\Voter;

/**
 * @extends Voter<string, Invoice>
 */
final class InvoiceVoter extends Voter
{
    public const VIEW = 'INVOICE_VIEW';
    public const PAY  = 'INVOICE_PAY';

    protected function supports(string attribute, mixed subject): bool
    {
        return in_array($attribute, [self::VIEW, self::PAY], true) && $subject instanceof Invoice;
    }

    protected function voteOnAttribute(string $attribute, mixed subject, TokenInterface token): bool
    {
        user = token->getUser();
        if (!$user instanceof User) {
            return false;
        }

        // Verify ownership by the authenticated user and tenant
        return subject->getOwnerId() === user->getId()
            && subject->getTenantId() === user->getTenantId();
    }
}
```

### 3. Finite State Machines (`symfony/workflow`) & Distributed Locks (`symfony/lock`)
* **`symfony/workflow`:** Declaratively defines valid states (`places`) and allowed transitions (`transitions`) for orders, payments, or tickets in YAML, emitting lifecycle guard/transition events (`workflow.order.guard.ship`, `workflow.order.completed`) and preventing illegal state jumps (such as refunding an unpaid order).
* **`symfony/lock`:** Production-ready distributed locking component backed by Redis (atomic Lua scripts), PostgreSQL Advisory Locks, or Memcached with automatic TTL extension (`$lock->refresh()`) for long-running jobs.

---

## Tricky Interview Questions on Laravel and Symfony

* **Question 1: What is the danger of polymorphic relationships (`morphTo` / `morphMany`) in Laravel Eloquent on large-scale databases?**
  * *Explanation:* A polymorphic relationship relies on two columns (`commentable_id` and `commentable_type`), making it **impossible to enforce a relational `FOREIGN KEY` constraint** at the PostgreSQL/MySQL layer. This sacrifices referential integrity (leaving orphaned rows when parent records are deleted), complicates composite indexing, and degrades analytical SQL queries.
* **Question 2: Why must you never inject `RequestStack::getCurrentRequest()` into a singleton service constructor in Symfony under long-running runners (FrankenPHP / RoadRunner)?**
  * *Explanation:* When the service is instantiated at worker startup, no active HTTP request exists (`getCurrentRequest()` returns `null`), or the very first request gets captured permanently inside the singleton's property for all subsequent clients. Always inject `RequestStack` itself and call `$this->requestStack->getCurrentRequest()` inside methods at request execution time.
