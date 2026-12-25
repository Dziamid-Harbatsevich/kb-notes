---
title: "Углублённый Laravel и Symfony: DI-контейнеры, Жизненный цикл и Компоненты"
description: "На собеседованиях уровней Senior и Tech Lead недостаточно знать, как вызвать Model::with() или создать контроллер. Интервьюеры проверяют понимание того, как уст"
tags: ["php-arch-and-system-design", "frameworks"]
tracked_components: ["laravel", "symfony"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Углублённый Laravel и Symfony: DI-контейнеры, Жизненный цикл и Компоненты

На собеседованиях уровней Senior и Tech Lead недостаточно знать, как вызвать `Model::with()` или создать контроллер. Интервьюеры проверяют понимание того, как устроены **DI-контейнеры** обоих фреймворков под капотом, как избегать утечек состояния в **Laravel Octane** и как использовать стандартные промышленные компоненты вместо «велосипедов».

---

## Сравнение DI-контейнеров: Laravel Service Container vs Symfony DI

| Критерий | Laravel Service Container | Symfony DependencyInjection |
| :--- | :--- | :--- |
| **Модель работы** | **Runtime Reflection:** разрешает зависимости «на лету» во время выполнения запроса с помощью `ReflectionClass` и кэширует метаданные в памяти процесса. | **Compiled Container:** на этапе прогрева кэша (`cache:warmup`) анализирует все сервисы и компилирует их в один высокооптимизированный PHP-класс в `var/cache/` без использования Reflection в продакшене. |
| **Регистрация сервисов** | Императивно в `ServiceProvider::register()` через `$this->app->bind()`, `singleton()`, `scoped()`. | Декларативно через `services.yaml` + **Autowiring** и **Autoconfigure** (автоматическая привязка по интерфейсам и атрибутам). |
| **Расширение и модификация** | События разрешения (`resolving()`), `extend()`, Contextual Binding (`when()->needs()->give()`). | **Compiler Passes (`CompilerPassInterface`)** — граф сервисов (`ContainerBuilder`) можно программно перестроить до компиляции в PHP-код. |
| **Декорирование сервисов** | `$this->app->extend(Interface::class, fn($inner, $app) => new Decorator($inner))`. | Нативный атрибут **`#[AsDecorator(decorates: ServiceInterface::class)]`** с автоматической инъекцией внутреннего сервиса через `#[AutowireDecorated]`. |

---

## Углублённый Laravel: `scoped()`, Contextual Binding, Pipelines и Octane

### 1. Три времени жизни сервиса (`bind` vs `singleton` vs `scoped`) и ловушка Octane
* **`bind()`:** Новый экземпляр создаётся при каждом обращении к контейнеру.
* **`singleton()`:** Один экземпляр на весь жизненный цикл приложения. **Внимание:** в **Laravel Octane** (FrankenPHP / RoadRunner / Swoole) процесс живёт тысячами запросов — `singleton` сохраняет состояние между разными HTTP-запросами!
* **`scoped()`:** Создаёт один экземпляр **на время одного HTTP-запроса** (или одной задачи в очереди), а после завершения запроса автоматически сбрасывается. Идеально для `TenantContext`, корзины или текущего пользователя в Octane.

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
        // Безопасно для Laravel Octane: сбрасывается после каждого HTTP-запроса
        $this->app->scoped(TenantContext::class, static fn(): TenantContext => new TenantContext());

        // Contextual Binding: разным контроллерам/сервисам подставляем разные реализации одного интерфейса
        $this->app->when(B2BPaymentController::class)
            ->needs(PaymentGatewayInterface::class)
            ->give(BepaidGateway::class);

        $this->app->bind(PaymentGatewayInterface::class, StripeGateway::class);
    }
}
```

### 2. Паттерн Pipeline (`Illuminate\Pipeline\Pipeline`) для бизнес-логики
Под капотом HTTP Middleware в Laravel реализованы через `Pipeline` (паттерн *Chain of Responsibility*). Его удобно использовать для сложных многошаговых расчётов (например, расчёт итоговой цены корзины с налогами, промокодами и бонусами):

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

### 3. Продвинутый Eloquent: `forUpdate()->skipLocked()` и Subquery Selects
* **Очереди на базе БД без блокировок:** В Laravel метод `->lock('for update skip locked')` позволяет нескольким воркерам параллельно забирать свободные задачи из таблицы без взаимного ожидания.
* **Избегаем лишних JOIN через `addSelect`:** Если нужно получить список пользователей и дату их последнего заказа без загрузки всех заказов в память, используют подзапрос в `addSelect()`:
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

## Углублённый Symfony: Compiler Passes, Voters, Lock и Workflow

### 1. Compiler Pass и тегированные сервисы (`#[AutoconfigureTag]` + `#[AutowireIterator]`)
В Symfony паттерн **Strategy** реализуется декларативно без ручной правки конфигов при добавлении нового класса:
1. Помечаем интерфейс атрибутом `#[AutoconfigureTag('app.discount_strategy')]`.
2. Все классы, реализующие этот интерфейс, автоматически получают тег при сборке контейнера.
3. В сервис-агрегатор инжектируем ленивую коллекцию всех стратегий через `#[AutowireIterator('app.discount_strategy')]` (объекты инстанцируются только при реальном переборе в `foreach`!).
4. Если нужна сложная модификация (например, автоматическая регистрация хендлеров в шине или проверка атрибутов классов), пишем класс, реализующий `CompilerPassInterface` (`process(ContainerBuilder $container)`), который выполняется один раз при компиляции кэша.

### 2. Гранулярная авторизация через Security Voters (Защита от IDOR)
Вместо размазывания проверок прав (`if ($invoice->getOwnerId() !== $user->getId())`) по контроллерам и сервисам в Symfony используют **Voters** — изолированные классы, отвечающие на вопрос, имеет ли текущий пользователь право выполнить действие (`VIEW`, `EDIT`, `REFUND`) над конкретным объектом:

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

    protected function supports(string $attribute, mixed $subject): bool
    {
        return in_array($attribute, [self::VIEW, self::PAY], true) && $subject instanceof Invoice;
    }

    protected function voteOnAttribute(string $attribute, mixed $subject, TokenInterface $token): bool
    {
        $user = $token->getUser();
        if (!$user instanceof User) {
            return false;
        }

        // Проверяем принадлежность объекта текущему пользователю или тенанту
        return $subject->getOwnerId() === $user->getId()
            && $subject->getTenantId() === $user->getTenantId();
    }
}
```

### 3. Конечные автоматы (`symfony/workflow`) и распределённые блокировки (`symfony/lock`)
* **`symfony/workflow`:** Декларативное описание статусов (`places`) и допустимых переходов (`transitions`) заказа, платежа или тикета в YAML с автоматической генерацией событий (`workflow.order.guard.ship`, `workflow.order.completed`). Полностью исключает невалидные переходы статусов (например, возврат неоплаченного заказа).
* **`symfony/lock`:** Готовый промышленный компонент распределённых блокировок поверх Redis (на атомарных Lua-скриптах), PostgreSQL Advisory Locks или Memcached с поддержкой автоматического продления TTL (`$lock->refresh()`) для долгих задач.

---

## Каверзные вопросы интервьюера по Laravel и Symfony

* **Вопрос 1: В чём опасность полиморфных связей (`morphTo` / `morphMany`) в Laravel Eloquent на больших проектах?**
  * *Разбор:* Полиморфная связь использует две колонки (`commentable_id` и `commentable_type`), поэтому на уровне реляционной БД (PostgreSQL / MySQL) **невозможно создать внешний ключ (`FOREIGN KEY`)** на родительские таблицы. Это нарушает ссылочную целостность (при удалении сущности в БД остаются «осиротевшие» записи), усложняет построение составных индексов и мешает аналитическим SQL-запросам.
* **Вопрос 2: Почему в Symfony при работе с `ResetInterface` и долгоживущими раннерами (FrankenPHP / RoadRunner) нельзя инжектировать `RequestStack::getCurrentRequest()` в конструктор синглтон-сервиса?**
  * *Разбор:* В момент создания сервиса текущего HTTP-запроса ещё нет (`getCurrentRequest()` вернёт `null`), либо в него попадёт первый запрос, который навсегда «залипнет» в свойстве сервиса для всех последующих клиентов. В сервисы нужно инжектировать сам `RequestStack` и вызывать `$this->requestStack->getCurrentRequest()` непосредственно внутри метода во время обработки запроса.
