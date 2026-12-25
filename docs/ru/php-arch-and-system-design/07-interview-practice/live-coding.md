---
title: "Live-Coding рефакторинг (Code Smells -> Clean PHP 8.6)"
description: "На секции Live-Coding уровней Middle/Senior вам часто дают «спагетти-класс» на 60–100 строк (типичный контроллер или сервис из легаси) и просят провести его реф"
tags: ["php-arch-and-system-design", "interview-practice"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Live-Coding рефакторинг (Code Smells -> Clean PHP 8.6)

## Чек-лист для Live-Coding рефакторинга (Code Smells -> Clean PHP 8.6)

На секции **Live-Coding** уровней Middle/Senior вам часто дают «спагетти-класс» на 60–100 строк (типичный контроллер или сервис из легаси) и просят провести его рефакторинг. Интервьюер оценивает не скорость печати, а **ход рассуждений**, умение декомпозировать код по SOLID и владение современным синтаксисом PHP 8.2–8.6.

---

### Алгоритм прохождения Live-Coding (5 шагов)

1. **Проговорите проблемы вслух до правки кода (2 минуты):**
   * Не бросайтесь сразу переписывать строки. Пройдитесь сверху вниз и назовите **Code Smells** (запахи кода): нарушение SRP, жёсткая связность (`new`, статика, фасады внутри домена), *Primitive Obsession*, цикломатическая сложность (`if/else`), SQL-инъекции или N+1, отсутствие типов.
2. **Зафиксируйте поведение (Characterization Tests / Контракты):**
   * Уточните у интервьюера граничные случаи (что возвращать при пустых данных, какие исключения бросать) и скажите, что в реальном проекте перед рефакторингом вы бы написали интеграционный/юнит-тест, фиксирующий текущее поведение.
3. **Устраните баги и уязвимости безопасности:**
   * Конкатенация в SQL -> Prepared Statements; `float` для денег -> `int` (минимальные единицы) или `Value Object`; гонки при списании -> атомарный запрос или транзакция.
4. **Разделите ответственность (Декомпозиция):**
   * Выделите DTO/Value Objects для входных данных, вынесите работу с БД/HTTP в интерфейсы (порты), замените ветвления на `match`, Enum или паттерн **Strategy**.
5. **Примените современный идиоматичный PHP 8.2–8.6:**
   * `declare(strict_types=1);`, `final readonly class`, Constructor Property Promotion, именованные аргументы, `clamp()`, `\SortDirection`, Partial Function Application (`?` / `...`) и pipe-оператор (`|>`).

---

### Таблица соответствия: Code Smell -> Чистое решение на PHP 8.6

| Code Smell (Запах кода) | В чём проблема | Как рефакторим на современном PHP 8.6 |
| :--- | :--- | :--- |
| **God Class / Fat Controller** (всё в одном методе: валидация, SQL, HTTP, email) | Нарушение SRP, невозможно покрыть Unit-тестами. | Разделяем на **Request DTO** -> **UseCase / Handler** -> **RepositoryInterface** -> **NotifierInterface**. |
| **Tight Coupling (`new Mailer()`, `DB::table()`, `$_POST`)** | Скрытые зависимости, невозможно подменить в тестах. | **Constructor Injection** интерфейсов (`final readonly class`), передача входных данных через типизированный DTO. |
| **Primitive Obsession** (`array $data`, `float $price`, `string $status`) | Нет гарантии валидности данных, опечатки в ключах массивов, ошибки округления денег. | Создаём `final readonly class` для **Value Objects** (`Money`, `Email`) и **Backed Enum** для статусов (`OrderStatus`). |
| **Громоздкие `if / elseif / switch`** при выборе алгоритма или скидки | Нарушение Open/Closed Principle (OCP), высокая цикломатическая сложность. | Для простого маппинга — выражение `match`; для сложной логики — паттерн **Strategy** (интерфейс + набор `readonly`-реализаций). |
| **Ручные границы чисел** (`if ($limit > 100) $limit = 100; if ($limit < 1) ...`) | Шумный императивный код, легко ошибиться в знаках `<` и `>`. | Встроенная функция PHP 8.6: **`$limit = clamp($limit, 1, 100);`**. |
| **Магические строки сортировки** (`string $dir = 'asc'`) | Риск SQL-инъекции или невалидного значения `'drop table'`. | Встроенный Enum PHP 8.6 **`\SortDirection`** (`\SortDirection::Ascending` / `Descending`) + `match`. |
| **Бойлерплейт замыканий в пайплайнах** (`fn($x) => trim($x, " \t")`) | Лишний синтаксический шум при обработке коллекций. | **Partial Function Application (PHP 8.6):** `array_map(trim(?, " \t"), $items)` и композиция через `|>`. |
| **Глубокая вложенность `if` (Arrow Anti-Pattern)** | Сложно читать основной сценарий («счастливый путь»). | **Guard Clauses (Ранний возврат):** отсекаем ошибки в самом начале метода через `if (...) throw ...;`. |

---

### Эталонный пример рефакторинга (До -> После)

#### ❌ ДО: Легаси-код с типичными проблемами (Code Smells)
*Проблемы:* нет строгой типизации, смешение HTTP/БД/бизнес-логики/почты, `float` для денег, `switch`, ручной `min/max`, неэкранированная сортировка и жёсткие зависимости через `new`.

```php
<?php

class OrderController
{
    public function checkout($requestData)
    {
        $pdo = new PDO('mysql:host=localhost;dbname=shop', 'root', ''); $items = $requestData['items']; $discountType = $requestData['discount'] ?? 'none'; $total = 0.0;

        foreach ($items as $item) { $total += $item['price'] * $item['qty'];
        }

        if ($discountType == 'vip') { $total = $total * 0.8; } elseif ( $discountType == 'promo100') {
            $total = $total - 100;
            if ($total < 0) { $total = 0;
            }
        }

        $stmt = $pdo->prepare("INSERT INTO orders (user_id, total) VALUES (?, ?)");
        $stmt->execute([$requestData['user_id'], $total]);

        $mailer = new SmtpMailer(); $mailer->send($requestData['email'], 'Order created: ' . $total);

        return ['status' => 'ok', 'total' => $total];
    }
}
```

#### ✅ ПОСЛЕ: Clean PHP 8.6 (SOLID, Value Objects, Strategy, `clamp()`, PFA)

```php
<?php

declare(strict_types=1);

// 1. Value Object для денег (никакого float!)
final readonly class Money
{
    public function __construct(public int $amountMinor)
    {
        if ($amountMinor < 0) {
            throw new \InvalidArgumentException('Сумма не может быть отрицательной.');
        }
    }

    public function add(self $other): self
    {
        return new self($this->amountMinor + $other->amountMinor);
    }

    public function multiply(int $factor): self
    {
        return new self($this->amountMinor * $factor);
    }
}

// 2. Входной DTO с валидацией (Guard Clauses)
final readonly class CheckoutCommand
{
    /** @param list<array{priceMinor: int, qty: int}> $items */
    public function __construct(
        public int $userId,
        public string $email,
        public array $items,
        public string $discountCode = 'none',
    ) {
        if ($this->items === []) {
            throw new \InvalidArgumentException('Корзина не может быть пустой.');
        }
    }
}

// 3. Паттерн Strategy для расчёта скидок (Open/Closed Principle)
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
        // PHP 8.6 clamp() гарантирует, что сумма не уйдёт в минус
        return new Money(clamp($total->amountMinor - $this->discountMinor, 0, $total->amountMinor));
    }
}

final readonly class NoDiscountStrategy implements DiscountStrategyInterface
{
    public function apply(Money $total): Money
    {
        return $total;
    }
}

// 4. Порты (интерфейсы) инфраструктуры
interface OrderRepositoryInterface
{
    public function save(int $userId, Money $total): void;
}

interface OrderNotifierInterface
{
    public function notifyOrderCreated(string $email, Money $total): void;
}

// 5. Чистый тестируемый Use-Case / Handler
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
            'promo100' => new FixedDiscountStrategy(10_000), // 100.00 в копейках
            default    => new NoDiscountStrategy(),
        };
    }
}
```
