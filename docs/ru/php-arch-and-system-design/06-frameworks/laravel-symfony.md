---
title: "Практические паттерны Highload в Laravel и Symfony"
description: "На собеседованиях уровня Senior важно показать, как архитектурные паттерны (Transactional Outbox, идемпотентные очереди, оптимизация ORM, Repository / Unit of W"
tags: ["php-arch-and-system-design", "frameworks"]
tracked_components: ["laravel", "symfony"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Практические паттерны Highload в Laravel и Symfony

## Практические паттерны Highload в Laravel и Symfony

На собеседованиях уровня Senior важно показать, как архитектурные паттерны (Transactional Outbox, идемпотентные очереди, оптимизация ORM, Repository / Unit of Work) реализуются средствами популярных фреймворков без «магии» и скрытых узких мест.

---

### Laravel Highload: транзакции, `afterCommit`, идемпотентные воркеры и `lazyById`

#### Безопасная отправка событий в очередь (`afterCommit`) и ретраи при Deadlock
В Laravel часто допускают критическую ошибку: отправляют Job в очередь прямо внутри `DB::transaction()`. Воркер может подхватить задачу из Redis/RabbitMQ быстрее, чем MySQL/PostgreSQL сделает `COMMIT`, и упадет с `ModelNotFoundException` или прочитает старые данные.

```php
<?php

declare(strict_types=1);

namespace App\Services;

use App\Jobs\ProcessOrderPaymentJob;
use App\Models\Order;
use App\Models\OutboxEvent;
use Illuminate\Support\Facades\DB;

final class CheckoutService
{
    /**
     * Создание заказа с автоматическим повтором при Deadlock (3 попытки)
     * и гарантией отправки в очередь только ПОСЛЕ коммита транзакции.
     */
    public function createOrder(int $userId, array $items, string $idempotencyKey): Order
    {
        return DB::transaction(function () use ($userId, $items, $idempotencyKey): Order {
            // 1. Детерминированная блокировка товаров по возрастанию ID (защита от Deadlock)
            $productIds = collect($items)->pluck('product_id')->sort()->values()->all();

            $products = DB::table('products')
                ->whereIn('id', $productIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            foreach ($items as $item) {
                $product = $products->get($item['product_id']);
                if (!$product || $product->stock < $item['qty']) {
                    throw new \DomainException("Товар {$item['product_id']} недоступен");
                }

                DB::table('products')
                    ->where('id', $product->id)
                    ->decrement('stock', $item['qty']);
            }

            // 2. Сохраняем заказ
            $order = Order::create([
                'user_id'         => $userId,
                'idempotency_key' => $idempotencyKey,
                'status'          => 'pending',
            ]);

            // 3. Паттерн Transactional Outbox (гарантия доставки события при сбое брокера)
            OutboxEvent::create([
                'aggregate_type' => 'order',
                'aggregate_id'   => $order->id,
                'event_type'     => 'OrderCreated',
                'payload'        => ['order_id' => $order->id, 'user_id' => $userId],
            ]);

            // 4. afterCommit() гарантирует, что Job уйдет в брокер строго после COMMIT в БД
            ProcessOrderPaymentJob::dispatch($order->id)->afterCommit();

            return $order;
        }, attempts: 3); // Встроенный механизм Retry при SQLSTATE 40001 (Deadlock)
    }
}
```

#### Идемпотентный воркер (`ShouldBeUnique` + `WithoutOverlapping`)
* `ShouldBeUnique` не позволяет поставить дубликат задачи в очередь, пока предыдущая еще не обработана.
* `WithoutOverlapping` ставит распределенный мьютекс в Redis на время выполнения `handle()`, защищая от гонок, если два воркера одновременно подхватили ретрай одной задачи.

```php
<?php

declare(strict_types=1);

namespace App\Jobs;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;

final class ProcessOrderPaymentJob implements ShouldQueue, ShouldBeUnique
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 5;
    public array $backoff = [5, 15, 60]; // Exponential backoff при ошибках
    public int $uniqueFor = 3600;        // Блокировка дублей при постановке на 1 час

    public function __construct(
        public readonly int $orderId
    ) {}

    public function uniqueId(): string
    {
        return 'payment_order_' . $this->orderId;
    }

    public function middleware(): array
    {
        return [
            (new WithoutOverlapping((string) $this->orderId))->releaseAfter(30),
        ];
    }

    public function handle(): void
    {
        // Логика оплаты с идемпотентной проверкой текущего статуса заказа в БД
    }
}
```

#### Потоковая обработка больших таблиц (`lazyById` + отключение Query Log)
Метод `chunk()` использует `OFFSET` (деградирует на глубоких страницах), а `get()` загружает все модели в RAM. В Highload используют `lazyById()`, который работает через Keyset Pagination (`WHERE id > last_id`) и PHP-генератор (`yield`).

```php
<?php

use App\Models\Product;
use Illuminate\Support\Facades\DB;

// В долгоживущих Artisan-командах обязательно отключаем Query Log, иначе утечет память
DB::disableQueryLog();

Product::query()
    ->where('is_active', true)
    ->select(['id', 'sku', 'price']) // Выбираем только нужные колонки
    ->lazyById(chunkSize: 1000)      // Под капотом Keyset Pagination + Generator
    ->each(function (Product $product): void {
        // В памяти одновременно удерживается не более 1000 моделей
    });
```

---

### Symfony и Doctrine Highload: блокировки, Batch Processing и Messenger

#### Репозиторий с пессимистической блокировкой (`LockMode::PESSIMISTIC_WRITE`)
В Doctrine ORM блокировка `SELECT ... FOR UPDATE` задается на уровне объекта `Query` через `LockMode::PESSIMISTIC_WRITE` внутри явной транзакции.

```php
<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\ProductStock;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\DBAL\LockMode;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<ProductStock>
 */
final class ProductStockRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, ProductStock::class);
    }

    /**
     * Загружает и блокирует сущности строго в отсортированном порядке ID (Lock Ordering).
     *
     * @param int[] $productIds
     * @return array<int, ProductStock>
     */
    public function findAndLockSortedByIds(array $productIds): array
    {
        sort($productIds);

        $query = $this->createQueryBuilder('ps')
            ->where('ps.productId IN (:ids)')
            ->setParameter('ids', $productIds)
            ->orderBy('ps.productId', 'ASC')
            ->getQuery();

        $query->setLockMode(LockMode::PESSIMISTIC_WRITE);

        $result = [];
        foreach ($query->getResult() as $stock) {
            /** @var ProductStock $stock */
            $result[$stock->getProductId()] = $stock;
        }

        return $result;
    }
}
```

#### Пакетная обработка (Batch Processing) без утечки Identity Map
`EntityManager` в Doctrine кэширует все загруженные сущности в **Identity Map**. При обработке сотен тысяч записей без регулярного вызова `$em->clear()` скрипт гарантированно упадет по `memory_limit`.

```php
<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\Product;
use Doctrine\ORM\EntityManagerInterface;

final class MassPriceUpdater
{
    private const BATCH_SIZE = 500;

    public function __construct(
        private EntityManagerInterface $em
    ) {}

    public function recalculateAllPrices(float $multiplier): void
    {
        // Отключаем DBAL-логгеры/профайлеры на время тяжелой CLI-задачи
        $this->em->getConnection()->getConfiguration()->setMiddlewares([]);

        $query = $this->em->createQuery('SELECT p FROM App\Entity\Product p WHERE p.isActive = true');

        $i = 0;
        // toIterable() использует небуферизованный курсор и PHP-генератор (yield)
        foreach ($query->toIterable() as $product) {
            /** @var Product $product */
            $product->applyPriceMultiplier($multiplier);

            if ((++$i % self::BATCH_SIZE) === 0) {
                $this->em->flush(); // Сохраняем изменения батчем
                $this->em->clear(); // КРИТИЧНО: Очищаем Identity Map (освобождаем RAM)
                gc_collect_cycles();
            }
        }

        $this->em->flush();
        $this->em->clear();
    }
}
```

#### Symfony Messenger: Middleware идемпотентности консьюмеров
В Symfony Messenger паттерн *Transactional Outbox* поддерживается из коробки через `doctrine` транспорт (сообщения пишутся в таблицу `messenger_messages` в той же транзакции БД). Для защиты консьюмеров от дублей пишут кастомный `MiddlewareInterface`, проверяющий уникальный штамп (`StampInterface`):

```php
<?php

declare(strict_types=1);

namespace App\Messenger\Middleware;

use Psr\Cache\CacheItemPoolInterface;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\Middleware\MiddlewareInterface;
use Symfony\Component\Messenger\Middleware\StackInterface;
use Symfony\Component\Messenger\Stamp\ReceivedStamp;

final readonly class IdempotencyMiddleware implements MiddlewareInterface
{
    public function __construct(
        private CacheItemPoolInterface $redisCachePool
    ) {}

    public function handle(Envelope $envelope, StackInterface $stack): Envelope
    {
        // Проверяем только при получении сообщения консьюмером из брокера
        if ($envelope->last(ReceivedStamp::class) === null) {
            return $stack->next()->handle($envelope, $stack);
        }

        $idempStamp = $envelope->last(IdempotencyStamp::class);
        if ($idempStamp === null) {
            return $stack->next()->handle($envelope, $stack);
        }

        $cacheKey = 'messenger_idemp_' . $idempStamp->getKey();
        $item = $this->redisCachePool->getItem($cacheKey);

        if ($item->isHit()) {
            // Сообщение уже обработано ранее — пропускаем хендлер, Messenger отправит ACK
            return $envelope;
        }

        $resultEnvelope = $stack->next()->handle($envelope, $stack);
        $item->set(true);
        $item->expiresAfter(86400);
        $this->redisCachePool->save($item);

        return $resultEnvelope;
    }
}
```

