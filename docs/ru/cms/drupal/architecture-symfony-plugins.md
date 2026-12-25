---
title: "Архитектура Drupal 10/11: Ядро Symfony, DI, OOP Hooks и Plugin API"
description: "Начиная с Drupal 8 и в современных версиях Drupal 10 / 11 (на базе Symfony 6.4 / 7.x и PHP 8.3+), ядро Drupal построено поверх компонентов Symfony (HttpKernel, "
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Архитектура Drupal 10/11: Ядро Symfony, DI, OOP Hooks и Plugin API

Начиная с Drupal 8 и в современных версиях **Drupal 10 / 11** (на базе Symfony 6.4 / 7.x и PHP 8.3+), ядро Drupal построено поверх компонентов **Symfony** (`HttpKernel`, `DependencyInjection`, `EventDispatcher`, `Routing`, `Console`, `Twig`). Для разработчика, знающего Symfony, вход в архитектуру Drupal максимально органичен.

---

## Жизненный цикл HTTP-запроса и Ядро Symfony (`DrupalKernel`)

1. Входной файл `index.php` создаёт `Symfony\Component\HttpFoundation\Request` и передаёт его в `DrupalKernel::handle($request)`.
2. `DrupalKernel` загружает скомпилированный DI-контейнер (кэшируется в таблице `cache_container` / PHP-файлах), инициализирует включённые модули и передаёт управление в стандартный **`Symfony\Component\HttpKernel\HttpKernel`** (в обёртке `StackPHP` / HTTP Middleware).
3. Диспетчер событий **`EventDispatcher`** последовательно вызывает системные события Symfony:
   * `KernelEvents::REQUEST` (`kernel.request`) — маршрутизация (`RouterListener`), аутентификация, проверка прав доступа (`AccessListener`), проверка Page Cache.
   * `KernelEvents::CONTROLLER` — определение контроллера или формы, загрузка параметров маршрута (`ParamConverter` — например, автоматическое преобразование `{node}` из ID в объект `NodeInterface`).
   * `KernelEvents::VIEW` — если контроллер вернул **Render Array** (массив описания интерфейса), `MainContentViewSubscriber` преобразует его в HTML, JSON или AJAX-ответ.
   * `KernelEvents::RESPONSE` — добавление заголовков кэша (`X-Drupal-Cache-Tags`), финальная сериализация.
   * `KernelEvents::TERMINATE` — фоновые задачи после отправки ответа клиенту (запись логов в `dblog`, запуск встроенного cron).

---

## Services, Dependency Injection и `*.services.yml`

В Drupal все сервисы регистрируются в файле `<module_name>.services.yml` (поддерживается `autowire: true` и `autoconfigure: true` как в современном Symfony):

```yaml
services:
  _defaults:
    autowire: true
    autoconfigure: true

  Drupal\my_shop\Service\OrderCalculator: ~

  # Декорирование существующего сервиса ядра (паттерн Decorator в Symfony DI)
  Drupal\my_shop\Routing\CustomRouteSubscriber:
    tags:
      - { name: event_subscriber }
```

* **Золотое правило Senior в Drupal:** Никогда не используйте статический фасад `\Drupal::service(...)` или `\Drupal::entityTypeManager()` внутри классов сервисов, контроллеров, форм и плагинов — внедряйте зависимости через конструктор (`__construct`). Статические вызовы `\Drupal::...` допустимы только в процедурных файлах (`.module`, `.install`).

---

## Events vs Hooks и революция OOP Hooks в Drupal 11

В Drupal сосуществуют две системы расширения логики:

1. **Symfony Events (`EventSubscriberInterface`):**
   * Используются на уровне HTTP-запроса, маршрутизации, миграций и системных событий (например, `KernelEvents::REQUEST`). Позволяют управлять приоритетом подписчиков и останавливать распространение события (`$event->stopPropagation()`).
2. **Drupal Hooks (Классические процедурные vs OOP Hooks в Drupal 11.1+):**
   * Исторически хуки объявлялись как глобальные функции в файле `my_module.module` (`function my_module_entity_presave(EntityInterface $entity)`), куда невозможно было внедрить зависимости через DI-конструктор без `\Drupal::service()`.
   * **Нововведение Drupal 11.1+ — OOP Hooks на PHP-атрибутах (`#[Hook]`):** Хуки теперь пишутся как обычные методы внутри autowired-классов в `src/Hook/` с полноценным внедрением зависимостей через конструктор!

```php no-verify
getEntityTypeId() === 'node' && $entity->bundle() === 'order') {
            this->auditLogger->logChange(entity);
        }
    }
}
```

---

## Plugin API: расширение функциональности по контракту

**Plugins** в Drupal — это классы, реализующие общий интерфейс, которые обнаруживаются системой автоматически (паттерны Strategy + Abstract Factory). Блоки (`Block`), типы полей (`FieldType`), виджеты, фильтры Views, воркеры очередей (`QueueWorker`) — всё это плагины.

* **Эволюция метаданных плагинов (Annotations -> PHP Attributes):**
  * В Drupal 8–9 плагины описывались через DocBlock-аннотации Doctrine (`@Block(...)`).
  * В **Drupal 10.2+ и Drupal 11** стандартом стали нативные **PHP 8 Attributes** (`#[Block(...)]`):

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
            '#markup' => $this->t('Ваша корзина пуста'),
            '#cache'  => ['contexts' => ['user']],
        ];
    }
}
```
