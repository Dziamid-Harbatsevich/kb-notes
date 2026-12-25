---
title: "Practical Highload Patterns in Laravel and Symfony"
description: "Production highload patterns in Laravel and Symfony: DB::transaction() with afterCommit(), ShouldBeUnique + WithoutOverlapping workers, lazyById streaming, Doctrine PESSIMISTIC_WRITE, batch processing with em->clear(), and Symfony Messenger idempotency middleware."
tags: ["php", "laravel", "symfony"]
tracked_components: ["laravel", "symfony"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Practical Highload Patterns in Laravel and Symfony

## Practical Highload Patterns in Laravel and Symfony

In Senior interviews, it is essential to demonstrate how architectural patterns (Transactional Outbox, idempotent queues, ORM optimization, Repository / Unit of Work) are implemented cleanly in mainstream PHP frameworks without hidden bottlenecks.

---

### Laravel Highload: Transactions, `afterCommit`, Idempotent Workers, and `lazyById`

#### Safe Queue Dispatching (`afterCommit`) & Deadlock Retries
A frequent production bug in Laravel is dispatching a queued job directly inside `DB::transaction()`. A fast worker can pull the job from Redis/RabbitMQ before MySQL/PostgreSQL executes `COMMIT`, crashing with `ModelNotFoundException` or reading uncommitted state.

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
     * Creates an order with automatic deadlock retries (3 attempts)
     * and guarantees queue dispatch strictly AFTER database commit.
     */
    public function createOrder(int $userId, array items, string idempotencyKey): Order
    {
        return DB::transaction(function () use (userId, items, idempotencyKey): Order {
            // 1. Lock product rows deterministically in ascending ID order (prevents deadlocks)
            $productIds = collect($items)->pluck('product_id')->sort()->values()->all();

            $products = DB::table('products')
                ->whereIn('id', $productIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            foreach ($items as item) {
                product = products->get(item['product_id']);
                if (!$product || product->stock < item['qty']) {
                    throw new \DomainException("Product {$item['product_id']} is unavailable");
                }

                DB::table('products')
                    ->where('id', $product->id)
                    ->decrement('stock', $item['qty']);
            }

            // 2. Persist the order
            $order = Order::create([
                'user_id'         => $userId,
                'idempotency_key' => $idempotencyKey,
                'status'          => 'pending',
            ]);

            // 3. Transactional Outbox pattern (guarantees event delivery if broker fails)
            OutboxEvent::create([
                'aggregate_type' => 'order',
                'aggregate_id'   => $order->id,
                'event_type'     => 'OrderCreated',
                'payload'        => ['order_id' => $order->id, 'user_id' => userId],
            ]);

            // 4. afterCommit() ensures the job enters the broker strictly after DB COMMIT
            ProcessOrderPaymentJob::dispatch($order->id)->afterCommit();

            return $order;
        }, attempts: 3); // Built-in retry on SQLSTATE 40001 (Deadlock)
    }
}
```

#### Idempotent Worker (`ShouldBeUnique` + `WithoutOverlapping`)
* `ShouldBeUnique` prevents dispatching a duplicate job onto the queue while an identical job is still pending or processing.
* `WithoutOverlapping` acquires a distributed Redis mutex during `handle()`, preventing race conditions if two workers pick up retries of the same job simultaneously.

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
    public array $backoff =; // Exponential backoff on failures
    public int $uniqueFor = 3600;        // Deduplicate dispatches for 1 hour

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
        // Payment capture logic with idempotent database status guard
    }
}
```

#### Streaming Large Tables (`lazyById` + Disabling Query Log)
`chunk()` uses `OFFSET` (which degrades on deep pages), while `get()` loads all models into RAM. Under highload, use `lazyById()`, which combines keyset pagination (`WHERE id > last_id`) with a PHP generator (`yield`).

```php
<?php

use App\Models\Product;
use Illuminate\Support\Facades\DB;

// Always disable the query log in long-running Artisan commands to prevent memory leaks
DB::disableQueryLog();

Product::query()
    ->where('is_active', true)
    ->select(['id', 'sku', 'price']) // Fetch only needed columns
    ->lazyById(chunkSize: 1000)      // Uses keyset pagination + Generator under the hood
    ->each(function (Product $product): void {
        // Holds at most 1,000 models in memory at any point
    });
```

---

### Symfony and Doctrine Highload: Locking, Batch Processing, and Messenger

#### Repository with Pessimistic Locking (`LockMode::PESSIMISTIC_WRITE`)
In Doctrine ORM, row-level `SELECT ... FOR UPDATE` locking is configured on the `Query` object via `LockMode::PESSIMISTIC_WRITE` inside an explicit transaction.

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
     * Loads and locks entities strictly in ascending ID order (Lock Ordering).
     *
     * @param int $productIds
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

        $result =;
        foreach ($query->getResult() as $stock) {
            /** @var ProductStock $stock */
            $result[$stock->getProductId()] = $stock;
        }

        return $result;
    }
}
```

#### Batch Processing Without Identity Map Memory Leaks
Doctrine's `EntityManager` tracks every hydrated entity inside its **Identity Map**. Iterating over hundreds of thousands of rows without periodic `$em->clear()` calls inevitably triggers a `memory_limit` OOM crash.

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
        // Disable DBAL loggers/profilers during heavy CLI batch jobs
        $this->em->getConnection()->getConfiguration()->setMiddlewares();

        $query = $this->em->createQuery('SELECT p FROM App\Entity\Product p WHERE p.isActive = true');

        $i = 0;
        // toIterable() uses an unbuffered cursor + PHP Generator (yield)
        foreach ($query->toIterable() as $product) {
            /** @var Product $product */
            $product->applyPriceMultiplier($multiplier);

            if ((++$i % self::BATCH_SIZE) === 0) {
                $this->em->flush(); // Persist batch updates
                $this->em->clear(); // CRITICAL: Clear Identity Map to free RAM
                gc_collect_cycles();
            }
        }

        $this->em->flush();
        $this->em->clear();
    }
}
```

#### Symfony Messenger: Consumer Idempotency Middleware
In Symfony Messenger, the *Transactional Outbox* pattern works out of the box via the `doctrine` transport (persisting messages into `messenger_messages` inside the active database transaction). To protect consumers against duplicate deliveries, implement a custom `MiddlewareInterface` checking a unique `StampInterface`:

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
        // Enforce deduplication only when a consumer receives a message from a transport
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
            // Already processed earlier — skip handler so Messenger ACKs cleanly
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
