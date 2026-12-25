---
title: "Производительность Drupal: Cache API, Dynamic Page Cache и BigPipe"
description: "Система кэширования в Drupal — одна из самых продуманных в индустрии PHP. Вместо ручного удаления ключей по маске или ожидания истечения TTL Drupal использует д"
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Производительность Drupal: Cache API, Dynamic Page Cache и BigPipe

Система кэширования в Drupal — одна из самых продуманных в индустрии PHP. Вместо ручного удаления ключей по маске или ожидания истечения TTL Drupal использует **декларативную инвалидацию по тегам (Cache Tags)** и **вариативность по контекстам (Cache Contexts)**.

---

## Три измерения Cache API (`#cache`)

Каждый Render Array или объект кэша описывается тремя метаданными:

### 1. Cache Tags (Теги кэша — КОГДА инвалидировать)
* Описывают, от каких данных зависит закэшированный фрагмент.
* Примеры: `node:42` (конкретный материал), `node_list:product` (список всех товаров), `user:7`, `config:system.menu.main`.
* **Как работает инвалидация:** Когда редактор сохраняет товар №42, ядро автоматически вызывает `Cache::invalidateTags(['node:42', 'node_list:product'])`. Все страницы, блоки и JSON:API ответы, содержащие эти теги (включая внешний **Varnish** или **Cloudflare** через заголовок `Cache-Tags`), инвалидируются **мгновенно и точечно**, не затрагивая остальные страницы сайта.

### 2. Cache Contexts (Контексты кэша — ДЛЯ КОГО варьировать)
* Описывают, от каких параметров запроса зависит отображение блока (аналог HTTP-заголовка `Vary`).
* Примеры: `url.path`, `url.query_args:page`, `user.roles` (по ролям пользователей), `user` (персонально для каждого пользователя — использовать осторожно!), `languages:language_interface`, `theme`.
* *Иерархическая оптимизация:* Если блок зависит и от `user.roles`, и от `user`, Drupal автоматически схлопнет контексты до более специфичного (`user`).

### 3. Cache `max-age` (Время жизни — СКОЛЬКО хранить)
* Количество секунд (`3600`), `Cache::PERMANENT` (`-1` — хранить вечно, пока не сработает Cache Tag) или `0` (не кэшировать вообще — запускает **Auto-placeholdering** для `#lazy_builder`).

```php
return [
    '#theme' => 'featured_products',
    '#items' => $products,
    '#cache' => [
        'tags'     => ['node_list:product', 'config:my_shop.settings'],
        'contexts' => ['languages:language_interface', 'user.roles'],
        'max-age'  => \Drupal\Core\Cache\Cache::PERMANENT,
    ],
];
```

---

## Page Cache vs Dynamic Page Cache vs BigPipe

1. **Internal Page Cache:** Кэширует целиком HTML-страницы **только для анонимных пользователей** (по полному URL). Отдаёт ответ за ~5–15 мс без запуска рендеринга (в продакшене обычно заменяется на **Varnish** или CDN перед Nginx).
2. **Dynamic Page Cache (включён по умолчанию):** Кэширует страницы **и для авторизованных пользователей**! Он вырезает из страницы некэшируемые/персональные участки (`max-age: 0` или контекст `user` / `session`) в плейсхолдеры, кэширует общий каркас страницы в Redis, а при запросе подставляет только персональные фрагменты.
3. **BigPipe (технология Facebook, в ядре Drupal):**
   * Ускоряет воспринимаемую загрузку страницы (TTFB / LCP) для авторизованных пользователей: сервер **мгновенно отправляет браузеру** закэшированный каркас страницы из Dynamic Page Cache, не закрывая HTTP-соединение (`Transfer-Encoding: chunked`), и по мере готовности тяжёлых `#lazy_builder` блоков досылает их в виде `<script type="application/vnd.drupal-ajax">`, которые JS на лету вставляет на место плейсхолдеров.

---

## Queue API и Batch API (Фоновая и пакетная обработка)

* **Batch API:** Пошаговое выполнение тяжёлых операций из браузера админки (импорт 50 000 товаров из CSV) с визуальным прогресс-баром через серию коротких AJAX-запросов (защита от `max_execution_time` PHP).
* **Queue API (`QueueWorker` плагин с атрибутом `#[QueueWorker]`):** Асинхронная очередь задач (`$queue->createItem($data)`), обрабатываемая по системному cron или через CLI-команду `drush queue:run my_queue` в Supervisor / Kubernetes Worker.
