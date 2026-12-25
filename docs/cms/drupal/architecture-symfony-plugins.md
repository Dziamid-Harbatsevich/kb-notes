---
title: "Drupal 10/11 Architecture: Symfony Core, DI, OOP Hooks, and Plugin API"
description: "Since Drupal 8 and across modern Drupal 10/11 (built on Symfony 6.4/7.x and PHP 8.3+), Drupal core runs on Symfony components including HttpKernel, DependencyInjection, and EventDispatcher."
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Drupal 10/11 Architecture: Symfony Core, DI, OOP Hooks, and Plugin API

Since Drupal 8 and across modern **Drupal 10 / 11** (built on Symfony 6.4 / 7.x and PHP 8.3+), Drupal core is built directly on top of **Symfony** components (`HttpKernel`, `DependencyInjection`, `EventDispatcher`, `Routing`, `Console`, `Twig`). For any developer familiar with Symfony, Drupal's architecture feels immediately natural.

---

## HTTP Request Lifecycle & Symfony Core (`DrupalKernel`)

1. The entry script `index.php` instantiates `Symfony\Component\HttpFoundation\Request` and passes it to `DrupalKernel::handle($request)`.
2. `DrupalKernel` loads the compiled DI container (cached in the `cache_container` table / compiled PHP files), initializes enabled modules, and delegates execution to standard **`Symfony\Component\HttpKernel\HttpKernel`** (wrapped in `StackPHP` / HTTP Middleware).
3. **`EventDispatcher`** dispatches Symfony's lifecycle events in sequence:
   * `KernelEvents::REQUEST` (`kernel.request`) — routing (`RouterListener`), authentication, access checks (`AccessListener`), and Page Cache lookup.
   * `KernelEvents::CONTROLLER` — resolves the controller or form and upcasts route parameters (`ParamConverter` — e.g., converting `{node}` from a numeric ID into a `NodeInterface` object).
   * `KernelEvents::VIEW` — when a controller returns a **Render Array**, `MainContentViewSubscriber` transforms it into an HTML, JSON, or AJAX response.
   * `KernelEvents::RESPONSE` — attaches cache headers (`X-Drupal-Cache-Tags`) and performs final serialization.
   * `KernelEvents::TERMINATE` — runs post-response background tasks after flushing output to the client (writing `dblog` entries, running built-in cron).

---

## Services, Dependency Injection, and `*.services.yml`

All services in Drupal are registered in `<module_name>.services.yml` (supporting `autowire: true` and `autoconfigure: true` just like modern Symfony):

```yaml
services:
  _defaults:
    autowire: true
    autoconfigure: true

  Drupal\my_shop\Service\OrderCalculator: ~

  # Decorating an existing core service (Symfony DI Decorator pattern)
  Drupal\my_shop\Routing\CustomRouteSubscriber:
    tags:
      - { name: event_subscriber }
```

* **Senior Golden Rule in Drupal:** Never call static service locators like `\Drupal::service(...)` or `\Drupal::entityTypeManager()` inside service classes, controllers, forms, or plugins—inject dependencies via constructor injection (`__construct`). Static `\Drupal::...` calls are acceptable only in legacy procedural files (`.module`, `.install`).

---

## Events vs Hooks and the OOP Hooks Revolution in Drupal 11

Drupal provides two complementary extension mechanisms:

1. **Symfony Events (`EventSubscriberInterface`):**
   * Used for HTTP request lifecycle hooks, routing, migrations, and system events (such as `KernelEvents::REQUEST`). Supports subscriber priorities and stopping propagation (`$event->stopPropagation()`).
2. **Drupal Hooks (Procedural Hooks vs OOP Hooks in Drupal 11.1+):**
   * Historically, hooks were declared as global procedural functions inside `my_module.module` (`function my_module_entity_presave(EntityInterface $entity)`), preventing constructor DI without calling `\Drupal::service()`.
   * **Drupal 11.1+ OOP Hooks via PHP Attributes (`#[Hook]`):** Hooks can now be written as regular methods on autowired classes under `src/Hook/` with full constructor Dependency Injection:

```php no-verify
getEntityTypeId() === 'node' && $entity->bundle() === 'order') {
            this->auditLogger->logChange(entity);
        }
    }
}
```

---

## Plugin API: Contract-Based Extensibility

**Plugins** in Drupal are classes implementing a shared interface that are auto-discovered by the system (combining the Strategy and Abstract Factory patterns). Blocks (`Block`), field types (`FieldType`), field widgets, Views filters, and queue workers (`QueueWorker`) are all plugins.

* **Plugin Metadata Evolution (Annotations -> PHP Attributes):**
  * In Drupal 8–9, plugins were annotated with Doctrine DocBlocks (`@Block(...)`).
  * In **Drupal 10.2+ and Drupal 11**, native **PHP 8 Attributes** (`#[Block(...)]`) are the standard:

```php no-verify
<?php

declare(strict_types=1);

namespace Drupal\my_shop\Plugin\Block;

use Drupal\Core\Block\Attribute\Block;
use Drupal\Core\Block\BlockBase;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Symfony\Component\DependencyInjection\ContainerInterface;

#[Block(
    id: 'my_shop_cart_summary',
    admin_label: new TranslatableMarkup('Cart Summary Block'),
    category: new TranslatableMarkup('My Shop'),
)]
final class CartSummaryBlock extends BlockBase implements ContainerFactoryPluginInterface
{
    public static function create(ContainerInterface container, array configuration, $plugin_id, $plugin_definition): static
    {
        return new static($configuration, $plugin_id, $plugin_definition);
    }

    public function build(): array
    {
        return [
            '#markup' => $this->t('Your cart is empty'),
            '#cache'  => ['contexts' => ['user']],
        ];
    }
}
```

