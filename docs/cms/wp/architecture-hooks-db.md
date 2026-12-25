---
title: "WordPress Core, Request Lifecycle, Hooks, wpdb, and Custom Tables"
description: "Senior WordPress interviews evaluate core internals, HTTP request hook execution order, and architectural strategies for overcoming wp_postmeta EAV bottlenecks at scale."
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# WordPress Core, Request Lifecycle, Hooks, `wpdb`, and Custom Tables

Senior-level WordPress interviews test deep understanding of core internals, hook execution order during an HTTP request, and strategies for overcoming the classic `wp_postmeta` EAV bottleneck under highload.

---

## HTTP Request Lifecycle in WordPress

When a request hits `index.php`, WordPress executes a strict sequence of bootstrap stages:

```text
index.php ─► wp-blog-header.php ─► wp-load.php ─► wp-config.php ─► wp-settings.php
  ├─ 1. Load mu-plugins (Must-Use plugins — loaded first, cannot be disabled from wp-admin)
  ├─ 2. Load active regular plugins ─► `plugins_loaded` hook
  ├─ 3. Load active theme `functions.php` ─► `after_setup_theme` hook
  ├─ 4. Initialize current user and rewrite rules ─► `init` hook
  ├─ 5. Parse URL (`WP::parse_request`) and build main SQL query ─► `pre_get_posts` hook
  ├─ 6. Execute main `WP_Query` ─► `wp` hook
  └─ 7. Select theme template (`template-loader.php`) ─► `template_redirect` hook ─► Render HTML
```

* **Where to register Custom Post Types and Taxonomies:** Strictly on the **`init`** hook (no earlier, because `WP_Rewrite` permalink rules and the current user are not initialized before `init`).
* **Where to modify the main page query (e.g., excluding a category from the homepage):** On the **`pre_get_posts`** hook with a mandatory `if (!is_admin() && $query->is_main_query())` guard—otherwise you will corrupt admin list tables and navigation menu queries.

---

## Hook System (`Actions` and `Filters`) Under the Hood

* **`Action` (`do_action` / `add_action`):** Extension point for executing side effects (sending email, writing logs, purging cache). Returns nothing.
* **`Filter` (`apply_filters` / `add_filter`):** Data transformation pipeline. A callback **must** accept the value as its first argument and return the modified (or original) value, or it turns into `null` for downstream callbacks.
* **In-Memory Representation (`$wp_filter`):** All registered callbacks are stored in a global array of `WP_Hook` instances grouped by numeric priority (`10` by default—lower numbers execute earlier).
* **Closure Trap in Hooks:** If you pass an anonymous function to `add_action('save_post', function() { ... })`, third-party plugins or child themes **cannot unhook it** via `remove_action()` because the closure has no string identifier and its `Closure` reference is hidden. In public plugins, use named functions, static methods, or pass an object instance.

---

## Optimizing `WP_Query` and Solving the `wp_postmeta` (EAV) Bottleneck

### 1. Optimizing `WP_Query` Under Highload
By default, `WP_Query` runs 3–4 heavy SQL queries per invocation. For feeds, REST endpoints, and background jobs, disable unnecessary overhead:
```php
$query = new \WP_Query([
    'post_type'              => 'product',
    'posts_per_page'         => 50,
    'no_found_rows'          => true, // Skips SQL_CALC_FOUND_ROWS / COUNT(*) pagination count (2–5x speedup!)
    'update_post_meta_cache' => false, // Avoid loading all postmeta into memory when unused
    'update_post_term_cache' => false, // Avoid loading taxonomy terms
    'fields'                 => 'ids', // Return an array of int IDs instead of hydrating WP_Post objects
]);
```

### 2. Why `wp_postmeta` Degrades at Millions of Rows and How to Fix It
The `wp_postmeta (meta_id, post_id, meta_key, meta_value)` table implements the **EAV (Entity-Attribute-Value)** anti-pattern:
* The `meta_value` column is `LONGTEXT`, rendering standard B-Tree indexes ineffective for `meta_query` comparisons (`LIKE`, numeric price ranges, or `ORDER BY meta_value_num`).
* Filtering across 3 meta keys simultaneously causes `WP_Query` to generate 3 `INNER JOIN` clauses on the massive `wp_postmeta` table, triggering `Using temporary; Using filesort`.
* **Senior Architectural Solutions:**
  1. **Use Taxonomies Instead of Postmeta for Filtering:** Move low-cardinality attributes (color, brand, status, category) into non-public taxonomies (`public => false`), leveraging the compact composite indexes on `wp_term_relationships`.
  2. **Denormalized Custom Tables:** For high-volume entities (orders, ledger entries, audit logs, multi-faceted catalog indexes), create dedicated tables with proper column types (`DECIMAL`, `INT`, `DATETIME`) and composite B-Tree indexes (the exact architecture behind WooCommerce **HPOS**).

---

## Safe Database Queries with `wpdb`

When querying custom tables, always use the global `wpdb` object with strict parameterization:

```php no-verify
global $wpdb;

table = wpdb->prefix . 'order_ledger';

// Always use $wpdb->prepare() with placeholders (%d = int, %s = string, %f = float)
// WP 6.2+ added the %i placeholder to safely escape table and column identifiers!
sql = wpdb->prepare(
    'SELECT id, amount_minor FROM %i WHERE user_id = %d AND status = %s LIMIT %d',
    $table, $userId,
    'paid',
    20
);

$rows = $wpdb->get_results($sql, ARRAY_A);
```
