---
title: "Architectural Patterns, DDD, and PHP Specifics"
description: "Layered, Hexagonal (Ports & Adapters), and Clean/Onion architectures alongside tactical DDD building blocks (Entity, Value Object, Aggregate, Domain Events) and Strangler Fig."
tags: ["php", "architecture"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Architectural Patterns, DDD, and PHP Specifics

## Architectural Patterns (Mid-Level / Senior)

### Core Architectural Patterns

* **MVC / MVP / MVVM:** Separates responsibilities across data (Model), presentation (View), and user input handling (Controller / Presenter / ViewModel). Modern PHP backends frequently use **ADR (Action-Domain-Responder)** for REST and GraphQL APIs.
* **Active Record vs Data Mapper:**
  * **Active Record** (Laravel Eloquent, Yii2 ActiveRecord): The model instance knows how to persist itself (`$user->save()`), and class properties mirror database table columns directly. *Pros:* rapid CRUD delivery and minimal boilerplate. *Cons:* tight coupling between domain logic and persistence, harder to unit-test without a database.
  * **Data Mapper** (Doctrine ORM, Cycle ORM): An Entity is a Plain Old PHP Object (POPO) unaware of database storage; a separate mapper layer (`EntityManager`) handles persistence and hydration. *Pros:* pure domain model (ideal for DDD) and straightforward unit testing. *Cons:* higher learning curve and upfront code volume.
* **Repository:** Encapsulates data-store access behind a collection-like domain interface (`findById()`, `save()`, `findActiveUsers()`).
* **Dependency Injection (DI) & DI Container (DIC):** Injects dependencies externally (primarily via Constructor Injection) rather than instantiating them inside classes with `new`. Standardized by [PSR-11 (Container Interface)](https://php-fig.org).
* **CQRS & Event Sourcing:** Advanced architectural patterns for domains with complex business rules, read/write scaling asymmetry, or strict auditability requirements (see [CQRS and Event Sourcing in PHP](./cqrs-event-sourcing.md)).

### Layered Architectures: Layered vs Hexagonal (Ports & Adapters) vs Clean / Onion

Senior-level interviews evaluate how you define module boundaries and prevent infrastructure details (frameworks, ORMs, HTTP transport) from leaking into core business logic.

| Approach | Dependency Direction | Core Idea | Pros & Cons |
| :--- | :--- | :--- | :--- |
| **Layered Architecture** | Top-down: `Presentation -> Application -> Domain -> Infrastructure` | Classic separation by technical layers. | **Pro:** Simple to adopt initially. **Con:** Domain often depends on Infrastructure (repositories tied to ORM), diluting business logic. |
| **Hexagonal (Ports & Adapters)** | Outside-in (toward the application core) | The core communicates with external systems exclusively via **Ports** (interfaces). External drivers attach via **Adapters** (Primary: HTTP controllers, CLI; Secondary: DB repositories, API clients). | **Pro:** Complete domain isolation; trivial to swap databases or transports in tests. **Con:** More interfaces and DTO mappers. |
| **Clean / Onion Architecture** | Strictly inward (**Dependency Rule**: inner rings know nothing of outer rings) | Concentric rings: `Entities (Domain) -> Use Cases (Application) -> Interface Adapters -> Frameworks & Drivers`. | **Pro:** Ideal for long-lived, complex domains and DDD. **Con:** High boilerplate for simple CRUD apps. |

* **Golden Dependency Rule:** Source code dependencies must point **strictly inward**—from infrastructure toward business logic. `OrderRepositoryInterface` lives in the **Domain** layer, while its implementation `DoctrineOrderRepository` lives in **Infrastructure**.

---

### Tactical Patterns of Domain-Driven Design (DDD)

* **Entity:** An object defined by its **unique identity (`ID`)** rather than its attributes. Two users with identical names but distinct UUIDs are different entities. Entities have a lifecycle and mutable state.
* **Value Object:** An **immutable** object with no identity of its own, defined purely by its attribute values (`Money`, `Email`, `DateRange`, `Coordinates`).
  * *PHP Implementation Rules:* `final readonly class`, invariant validation inside `__construct()`, mutator methods returning a **new instance** (`withAmount()`), and value equality via `equals(self $other): bool`.
* **Aggregate & Aggregate Root:** A cluster of domain entities and value objects treated as a single consistency boundary during state transitions.
  * *Example:* `Order` (Aggregate Root) + `OrderLine` (child entities) + `Money` (Value Object).
  * *Rules:* External code may hold references **only to the Aggregate Root** and mutate child entities strictly through root methods (such as `$order->addItem(...)` to recalculate totals and enforce limits). One database transaction = one aggregate mutation.
* **Domain Service:** A stateless class housing domain logic that does not naturally belong to a single entity or spans multiple aggregates (such as `CurrencyConverter` or `TransferService` moving funds between two accounts).
* **Domain Events:** Immutable past-tense facts recording significant business occurrences (`OrderPaid`, `SubscriptionExpired`). Decouple aggregates and trigger side effects (emails, loyalty points) after transaction commit.

```php
<?php

// Canonical Value Object implementation in PHP 8.2+
final readonly class Money
{
    public function __construct(
        public int $amountMinor, // Store in minor units (cents/kopecks), never float!
        public string $currency,
    ) {
        if ($amountMinor < 0) {
            throw new \InvalidArgumentException('Amount cannot be negative.');
        }
        if (strlen($currency) !== 3) {
            throw new \InvalidArgumentException('Currency code must conform to ISO 4217.');
        }
    }

    public function add(self $other): self
    {
        if (this->currency !==other->currency) {
            throw new \DomainException('Cannot add amounts in different currencies.');
        }

        return new self(this->amountMinor +other->amountMinor, $this->currency);
    }

    public function equals(self $other): bool
    {
        return this->amountMinor ===other->amountMinor && this->currency ===other->currency;
    }
}
```

### Monolith Decomposition & Bounded Contexts (E-Commerce Example)

When decomposing a monolith into microservices or a modular monolith, draw service boundaries along DDD **Bounded Contexts** rather than technical layers:

* **Catalog & Search:** 95% read traffic—extracted into an Elasticsearch / OpenSearch-backed service with aggressive caching.
* **Cart & Checkout:** High write concurrency and strict availability requirements.
* **Pricing & Loyalty:** Complex discount, promotion, and loyalty rules requiring frequent releases without redeploying the entire store.
* **Inventory:** Requires strong consistency when reserving stock units.

#### Strangler Fig Migration Pattern
A safe incremental strategy to retire a legacy monolith without a risky "Big Bang Rewrite":
1. Place an **API Gateway** (Nginx, Kong, Envoy, FrankenPHP) in front of the monolith.
2. Build new features or extracted domains (e.g., shipping or customer portal) as isolated services.
3. Shift traffic gradually at the API Gateway routing layer (starting with 5% canary traffic up to 100%) until legacy monolith modules are completely decommissioned.

---

## PHP-Specific Considerations to Remember

1. **PHP Application Lifecycle (Shared-Nothing Architecture):**
   * In a classic **Nginx + PHP-FPM** stack, the application boots on each HTTP request and tears down completely once the response is sent.
   * Consequently, a classic `Singleton` lives for a single request and **does not retain state across requests**.
   * Under **Long-Running runtimes** (Swoole, RoadRunner, FrankenPHP, ReactPHP), the process stays in memory across requests: a `Singleton` or static property can trigger memory leaks and cross-user data leaks!
2. **Connecting Design Patterns to SOLID Principles:**
   * Interviewers frequently ask how patterns uphold SOLID:
     * **Strategy / Decorator / Factory** -> Open/Closed Principle (OCP).
     * **Adapter / Facade** -> Interface Segregation Principle (ISP) & Dependency Inversion Principle (DIP).
     * **Proxy / Decorator** -> Liskov Substitution Principle (LSP).
3. **Ecosystem Anchoring:**
   * Prepare 1–2 concrete production examples from your primary framework (Symfony / Laravel) for each core pattern.
4. **Practical SOLID & Dependency Injection in PHP 8.2+:**
   * **Single Responsibility (SRP):** Split 1,500-line "God Services" (`OrderManager` handling validation, pricing, PDF invoices, and emails) into single-use-case `final readonly` Action classes (`CreateOrderAction`, `GenerateInvoicePdfAction`).
   * **Open/Closed (OCP):** Replace growing `switch`/`match` blocks on payment or discount types with a Strategy interface wired via **Tagged Services** (`#[AutoconfigureTag('app.discount')]` + `#[AutowireIterator('app.discount')]` in Symfony, or `$this->app->tag([...], 'discounts')` in Laravel).
   * **Liskov Substitution (LSP):** Subtypes/decorators must honor parent contract preconditions and postconditions—never narrow input types, strengthen preconditions, or throw unexpected checked/domain exceptions not declared by the interface.
   * **Interface Segregation (ISP):** Split fat repository interfaces into `OrderReaderInterface` (used by read-only queries/dashboards) and `OrderWriterInterface` (used by write commands) so read consumers do not depend on persistence methods.
   * **Dependency Inversion (DIP):** Keep `PaymentGatewayInterface` inside `Domain` and bind concrete `StripePaymentGateway` in `Infrastructure` via Constructor Injection (never calling static facades or `app()` service locators inside domain classes).
