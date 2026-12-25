---
title: "Testing and Code Quality in PHP"
description: "Designing a balanced PHP testing pyramid (Unit, Integration with Testcontainers, Functional/E2E), Test Doubles (Dummy, Stub, Spy, Mock, Fake), PHPStan/Psalm generics, Deptrac, PSR-20 Clock, and Infection mutation testing."
tags: ["php", "api", "security"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Testing and Code Quality in PHP

## Testing and Code Quality in PHP

Mid-level and Senior interviews evaluate not just PHPUnit or Pest syntax, but your ability to design a pragmatic testing pyramid, isolate dependencies without brittle mocks, and enforce architectural boundaries with static analysis.

---

### The Testing Pyramid

The testing pyramid balances execution speed, maintenance cost, and confidence in production behavior:

1. **Unit Tests (Foundation — ~60–70%):**
   * Verify isolated domain logic (Entities, Value Objects, Domain Services, Specifications) with zero database, filesystem, network, or framework dependencies.
   * Execute in milliseconds (thousands of tests in a few seconds).
2. **Integration Tests (Middle Tier — ~20–30%):**
   * Verify integration with real infrastructure: repository SQL queries, serialization, queue workers, and Redis caching.
   * **Two Database Isolation Strategies:**
     * *Transaction Rollback (`DAMA DoctrineTestBundle` in Symfony / `RefreshDatabase` in Laravel):* Wraps each test inside `BEGIN ... ROLLBACK`. Ultra-fast, though it misses bugs involving explicit transaction boundaries or async background workers.
     * *[Testcontainers](https://testcontainers.com) (Ephemeral Docker Containers):* Spins up real PostgreSQL, Redis, or RabbitMQ instances matching production versions during test runs—guaranteeing 100% behavioral parity (JSONB operators, index plans, isolation levels).
3. **Functional / E2E Tests (Apex — ~5–10%):**
   * Exercise the full HTTP pipeline (routing, validation, controller, database, and JSON response) via `WebTestCase` (Symfony) or HTTP feature tests in Laravel / **[Pest PHP](https://pestphp.com)**.
   * Slower and more brittle, so reserve them for critical business journeys (checkout, registration, payment capture).

---

### Test Doubles

Under Gerard Meszaros's classification, there are **5 distinct types of Test Doubles** (often loosely lumped together as "mocks"):

| Double Type | What It Does | When to Use | PHP Example |
| :--- | :--- | :--- | :--- |
| **Dummy** | Empty object passed solely to satisfy constructor/method type signatures and **never called**. | When the code path under test never invokes that dependency. | PSR-3 `new NullLogger()` in tests where logging is inactive. |
| **Stub** | Returns canned (hardcoded) answers to method calls without verifying how it was invoked. | Replacing reads from external data sources (DB, API, system clock). | `$repo->method('findById')->willReturn($user);` |
| **Spy** | Records call counts and arguments so assertions can inspect them **after** execution (Assert phase). | Verifying side effects occurred without coupling tests to rigid invocation ordering. | Custom `InMemoryMailerSpy` recording `$sentEmails[]` with `assertSentCount(1)`. |
| **Mock** | Object pre-configured with strict **expectations**: asserts a specific method is called $N$ times with exact arguments. | Verifying strict outbound contracts with external systems (e.g., charging a payment gateway). | `$gateway->expects($this->once())->method('charge')->with(1000);` |
| **Fake** | Lightweight yet **working implementation** of an interface unsuitable for production (typically in-memory). | Best replacement for heavy databases, filesystems, or brokers in fast test suites. | Array-backed `InMemoryOrderRepository` replacing Doctrine/Eloquent. |

```php
<?php

use PHPUnit\Framework\TestCase;

interface MailerInterface
{
    public function send(string $to, string $subject): void;
}

// Spy example: records invocations for post-execution assertions
final class SpyMailer implements MailerInterface
{
    /** @var list<array{to: string, subject: string}> */
    public array $sent = [];

    public function send(string $to, string $subject): void
    {
        $this->sent[] = ['to' => $to, 'subject' => $subject];
    }
}

final class RegistrationTest extends TestCase
{
    public function testWelcomeEmailIsSent(): void
    {
        $mailer = new SpyMailer(); $service = new UserRegistrationService($mailer); $service->register('dev@example.com');

        // Assert side effects after execution
        self::assertCount(1, $mailer->sent);
        self::assertSame('dev@example.com', $mailer->sent[0]['to']);
    }
}
```

* **Classical (Detroit) vs Mockist (London) Schools of Testing:**
  * *Classical School:* Mocks only external system boundaries (payment gateways, email, wall-clock time) while using real domain objects or **Fakes** for repositories. Tests survive internal refactoring without breaking.
  * *Mockist School:* Isolates every class and mocks all collaborators. Fast to write initially, but yields brittle tests tightly coupled to internal implementation details.

---

### Static Analysis & Architectural Tests

Modern PHP testing pairs runtime test suites with compile-time static type checking and architectural boundary enforcement in CI/CD.

#### Static Analysis ([PHPStan](https://phpstan.org) / [Psalm](https://psalm.dev))
* Catches type mismatches, calls to undefined methods, nullable dereferences, and dead code without executing the application.
* PHPStan defines levels **0 through 10** (commercial codebases standardize on level **8–9**).
* **Generics via PHPDoc:** Because PHP lacks native runtime generics, PHPStan and Psalm type collections and repositories via `@template` annotations:

```php
<?php

/**
 * @template T of object
 */
interface RepositoryInterface
{
    /**
     * @param string $id
     * @return T|null
     */
    public function find(string $id): ?object;
}

/**
 * @implements RepositoryInterface<Order>
 */
final class OrderRepository implements RepositoryInterface
{
    public function find(string $id): ?Order
    {
        // PHPStan guarantees this returns strictly Order|null
        return null;
    }
}
```

#### Architectural Tests ([Deptrac](https://github.com) / [PHPat](https://phpat.dev))
Automatically enforce the **Dependency Rule** (see Chapter 2) in CI pipelines: if an engineer imports a Doctrine ORM or Symfony HttpFoundation class inside the `Domain` layer, the build fails immediately.

```yaml
# Sample deptrac.yaml enforcing Hexagonal / Clean Architecture layer boundaries
deptrac:
  paths:
    - ./src
  layers:
    - name: Domain
      collectors:
        - type: directory
          value: src/Domain/.*
    - name: Application
      collectors:
        - type: directory
          value: src/Application/.*
    - name: Infrastructure
      collectors:
        - type: directory
          value: src/Infrastructure/.*
  ruleset:
    Domain: [] # Domain layer cannot depend on any outer layer!
    Application:
      - Domain
    Infrastructure:
      - Domain
      - Application
```

---

### Common Interview Questions on Testing

* **Question 1: How do you test code that depends on the current time (`new DateTimeImmutable()` or `time()`)?**
  * *Answer:* Inject the **[PSR-20 (`Psr\Clock\ClockInterface`)](https://php-fig.org)** clock abstraction. Pass `SystemClock` in production and `FrozenClock` / `MockClock` in tests so you can advance time deterministically (`$clock->modify('+1 day')`) to verify token or subscription expiration without `sleep()`.
* **Question 2: How do you test `final` and `readonly` classes when PHPUnit cannot dynamically subclass them for mocks?**
  * *Answer:* That constraint signals clean design! Mock **interfaces** (ports), not concrete `final` classes. `final readonly` entities and Value Objects are instantiated directly in memory and tested with real instances.
* **Question 3: What is Mutation Testing ([Infection PHP](https://github.com))?**
  * *Answer:* A tool that measures test suite effectiveness by injecting small artificial faults (**mutants**) into your source code (e.g., flipping `>` to `>=`, `+` to `-`, or removing a method call) and re-running tests. If the test suite still passes ("escaped mutant"), your assertions failed to cover that boundary condition—even if line coverage reports 100%.
