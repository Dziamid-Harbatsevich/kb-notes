---
title: "Live-Coding Refactoring Checklist (Code Smells -> Clean PHP 8.6)"
description: "Five-step live-coding refactoring workflow, Code Smell to Clean PHP 8.6 mapping table, and a complete Before/After refactoring example using SOLID, Value Objects, Strategy, clamp(), and PFA."
tags: ["php", "system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Live-Coding Refactoring Checklist (Code Smells -> Clean PHP 8.6)

## Live-Coding Refactoring Checklist (Code Smells -> Clean PHP 8.6)

During Mid-level and Senior **Live-Coding** rounds, interviewers frequently hand you a 60–100 line "spaghetti class" (a typical legacy controller or god service) and ask you to refactor it. They evaluate not typing speed, but your **reasoning process**, ability to decompose along SOLID principles, and command of modern PHP 8.2–8.6 syntax.

---

### Five-Step Live-Coding Workflow

1. **Verbalize Code Smells Before Editing Code (2 minutes):**
   * Do not start rewriting lines immediately. Scan top to bottom and call out **Code Smells**: SRP violations, tight coupling (`new`, statics, facades inside domain logic), *Primitive Obsession*, cyclomatic complexity (`if/else`), SQL injection or N+1 queries, and missing types.
2. **Establish Behavior Contracts (Characterization Tests):**
   * Clarify edge cases with the interviewer (what to return on empty inputs, which exceptions to throw) and note that in production you would write an integration/unit characterization test locking down existing behavior first.
3. **Fix Bugs & Security Vulnerabilities:**
   * String-concatenated SQL -> Prepared Statements; `float` for currency -> `int` minor units or a `Money` Value Object; balance deduction races -> atomic SQL or transaction.
4. **Separate Responsibilities (Decomposition):**
   * Extract input DTOs / Value Objects, isolate database/HTTP I/O behind interfaces (ports), and replace branching chains with `match`, Enums, or the **Strategy** pattern.
5. **Apply Idiomatic Modern PHP 8.2–8.6:**
   * `declare(strict_types=1);`, `final readonly class`, Constructor Property Promotion, named arguments, `clamp()`, `\SortDirection`, Partial Function Application (`?` / `...`), and the pipe operator (`|>`).

---

### Mapping Table: Code Smell -> Clean PHP 8.6 Solution

| Code Smell | Why It Hurts | Clean PHP 8.6 Refactoring |
| :--- | :--- | :--- |
| **God Class / Fat Controller** (everything in one method: validation, SQL, HTTP, email) | Violates SRP; impossible to unit-test in isolation. | Split into **Request DTO** -> **UseCase / Handler** -> **RepositoryInterface** -> **NotifierInterface**. |
| **Tight Coupling (`new Mailer()`, `DB::table()`, `$_POST`)** | Hidden dependencies; cannot be swapped in tests. | **Constructor Injection** of interfaces (`final readonly class`), passing inputs via typed DTOs. |
| **Primitive Obsession** (`array $data`, `float $price`, `string $status`) | No data validity guarantees, typo-prone array keys, floating-point money rounding bugs. | Introduce `final readonly class` **Value Objects** (`Money`, `Email`) and **Backed Enums** for statuses (`OrderStatus`). |
| **Sprawling `if / elseif / switch`** selecting algorithms or discounts | Violates Open/Closed Principle (OCP); high cyclomatic complexity. | Use `match` expressions for simple mapping; use the **Strategy** pattern (interface + `readonly` implementations) for complex rules. |
| **Manual Numeric Clamping** (`if ($limit > 100) $limit = 100; if ($limit < 1) ...`) | Noisy imperative code; easy to flip `<` and `>` signs. | Built-in PHP 8.6 function: **`$limit = clamp($limit, 1, 100);`**. |
| **Magic Sort Direction Strings** (`string $dir = 'asc'`) | SQL injection risk or invalid `'drop table'` inputs. | Built-in PHP 8.6 Enum **`\SortDirection`** (`\SortDirection::Ascending` / `Descending`) + `match`. |
| **Closure Boilerplate in Pipelines** (`fn($x) => trim($x, " \t")`) | Syntactic noise across collection pipelines. | **Partial Function Application (PHP 8.6):** `array_map(trim(?, " \t"), $items)` composed with `|>`. |
| **Deeply Nested `if` Blocks (Arrow Anti-Pattern)** | Obscures the happy path. | **Guard Clauses (Early Return):** reject invalid states upfront via `if (...) throw ...;`. |

---

### Canonical Refactoring Example (Before -> After)

#### ❌ BEFORE: Legacy Code with Typical Code Smells
*Issues:* no strict types, mixes HTTP/DB/business rules/email, uses `float` for money, `switch`/`elseif`, manual clamping, and hard-coded `new` dependencies.

```php
<?php

class OrderController
{
    public function checkout($requestData)
    {
        $pdo = new PDO('mysql:host=localhost;dbname=shop', 'root', ''); $items = $requestData['items']; discountType = requestData['discount'] ?? 'none'; $total = 0.0;

        foreach ($items as item) { total += item['price'] * item['qty'];
        }

        if ($discountType == 'vip') { total = total * 0.8; } elseif ( $discountType == 'promo100') {
            total = total - 100;
            if ($total < 0) { $total = 0;
            }
        }

        $stmt = $pdo->prepare("INSERT INTO orders (user_id, total) VALUES (?, ?)");
        $stmt->execute([$requestData['user_id'], $total]);

        $mailer = new SmtpMailer(); mailer->send(requestData['email'], 'Order created: ' . $total);

        return ['status' => 'ok', 'total' => $total];
    }
}
```

#### ✅ AFTER: Clean PHP 8.6 (SOLID, Value Objects, Strategy, `clamp()`, PFA)

```php
<?php

declare(strict_types=1);

// 1. Value Object for money (zero float usage!)
final readonly class Money
{
    public function __construct(public int $amountMinor)
    {
        if ($amountMinor < 0) {
            throw new \InvalidArgumentException('Amount cannot be negative.');
        }
    }

    public function add(self $other): self
    {
        return new self(this->amountMinor +other->amountMinor);
    }

    public function multiply(int $factor): self
    {
        return new self($this->amountMinor * $factor);
    }
}

// 2. Input DTO with validation (Guard Clauses)
final readonly class CheckoutCommand
{
    /** @param list<array{priceMinor: int, qty: int}> $items */
    public function __construct(
        public int $userId,
        public string $email,
        public array $items,
        public string $discountCode = 'none',
    ) {
        if ($this->items ===) {
            throw new \InvalidArgumentException('Cart cannot be empty.');
        }
    }
}

// 3. Strategy Pattern for discount rules (Open/Closed Principle)
interface DiscountStrategyInterface
{
    public function apply(Money $total): Money;
}

final readonly class VipDiscountStrategy implements DiscountStrategyInterface
{
    public function apply(Money $total): Money
    {
        return new Money((int) round($total->amountMinor * 0.8));
    }
}

final readonly class FixedDiscountStrategy implements DiscountStrategyInterface
{
    public function __construct(private int $discountMinor) {}

    public function apply(Money $total): Money
    {
        // PHP 8.6 clamp() guarantees total never drops below zero
        return new Money(clamp(total->amountMinor -this->discountMinor, 0, $total->amountMinor));
    }
}

final readonly class NoDiscountStrategy implements DiscountStrategyInterface
{
    public function apply(Money $total): Money
    {
        return $total;
    }
}

// 4. Infrastructure Ports (Interfaces)
interface OrderRepositoryInterface
{
    public function save(int $userId, Money $total): void;
}

interface OrderNotifierInterface
{
    public function notifyOrderCreated(string $email, Money $total): void;
}

// 5. Clean, testable Use-Case / Handler
final readonly class CheckoutHandler
{
    public function __construct(
        private OrderRepositoryInterface $orders,
        private OrderNotifierInterface $notifier,
    ) {}

    public function handle(CheckoutCommand $command): Money
    {
        $subtotal = array_reduce(
            $command->items,
            static fn(Money $acc, array $item): Money => $acc->add(
                (new Money($item['priceMinor']))->multiply($item['qty'])
            ),
            new Money(0)
        );

        $strategy = $this->resolveStrategy($command->discountCode);
        $finalTotal = $strategy->apply($subtotal);

        $this->orders->save($command->userId, $finalTotal);
        $this->notifier->notifyOrderCreated($command->email, $finalTotal);

        return $finalTotal;
    }

    private function resolveStrategy(string $code): DiscountStrategyInterface
    {
        return match ($code) {
            'vip'      => new VipDiscountStrategy(),
            'promo100' => new FixedDiscountStrategy(10_000), // 100.00 in minor units
            default    => new NoDiscountStrategy(),
        };
    }
}
```
