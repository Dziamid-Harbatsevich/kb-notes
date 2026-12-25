---
title: "Drupal Performance: Cache API, Dynamic Page Cache, and BigPipe"
description: "Drupal's caching architecture uses declarative invalidation via Cache Tags and contextual variation via Cache Contexts instead of manual key deletion or TTL expiration."
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Drupal Performance: Cache API, Dynamic Page Cache, and BigPipe

Drupal's caching system is one of the most sophisticated in the PHP ecosystem. Instead of manually purging keys by wildcard or waiting for TTL expiration, Drupal relies on **declarative invalidation via Cache Tags** and **contextual variation via Cache Contexts**.

---

## Three Dimensions of the Cache API (`#cache`)

Every Render Array or cacheable object is described by three metadata dimensions:

### 1. Cache Tags (WHEN to invalidate)
* Describe which underlying data dependencies a cached fragment relies on.
* Examples: `node:42` (specific entity), `node_list:product` (list of all products), `user:7`, `config:system.menu.main`.
* **How invalidation works:** When an editor saves product #42, Drupal core automatically calls `Cache::invalidateTags(['node:42', 'node_list:product'])`. All pages, blocks, and JSON:API responses carrying those tags (including upstream **Varnish** or **Cloudflare** via the `Cache-Tags` header) are invalidated **instantly and surgically** without purging unrelated pages.

### 2. Cache Contexts (FOR WHOM to vary)
* Describe which request parameters alter the rendered output (analogous to the HTTP `Vary` header).
* Examples: `url.path`, `url.query_args:page`, `user.roles` (per user role), `user` (per individual user — use with caution!), `languages:language_interface`, `theme`.
* *Hierarchical optimization:* If a block depends on both `user.roles` and `user`, Drupal automatically folds the contexts into the more specific one (`user`).

### 3. Cache `max-age` (HOW LONG to store)
* Number of seconds (`3600`), `Cache::PERMANENT` (`-1` — cache indefinitely until invalidated by a Cache Tag), or `0` (do not cache — triggers **Auto-placeholdering** for `#lazy_builder`).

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

1. **Internal Page Cache:** Caches full HTML pages **strictly for anonymous users** (keyed by full URL). Serves responses in ~5–15 ms without invoking the rendering pipeline (typically replaced in production by **Varnish** or an edge CDN in front of Nginx).
2. **Dynamic Page Cache (enabled by default):** Caches pages **for authenticated users as well**. It extracts uncacheable or personalized sections (`max-age: 0` or `user` / `session` contexts) into placeholders, caches the shared page skeleton in Redis, and injects only personalized fragments at request time.
3. **BigPipe (Facebook technology integrated into Drupal core):**
   * Accelerates perceived page load (TTFB / LCP) for authenticated users: the server **immediately flushes** the cached page skeleton from Dynamic Page Cache while keeping the HTTP connection open (`Transfer-Encoding: chunked`), then streams heavy `#lazy_builder` blocks as `<script type="application/vnd.drupal-ajax">` chunks that client-side JS swaps into placeholders on the fly.

---

## Queue API and Batch API (Background & Batch Processing)

* **Batch API:** Step-by-step execution of heavy operations triggered from the admin UI (e.g., importing 50,000 products from CSV) with a visual progress bar over a sequence of short AJAX requests (avoiding PHP's `max_execution_time`).
* **Queue API (`QueueWorker` plugin with the `#[QueueWorker]` attribute):** Asynchronous task queue (`$queue->createItem($data)`) processed via system cron or `drush queue:run my_queue` under Supervisor or a Kubernetes Worker.
