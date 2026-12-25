---
title: "Enterprise WordPress (Bedrock, WP-CLI) and Tricky Interview Questions"
description: "Classic WordPress layouts mixing core, plugins, and uploads in one directory are unsuitable for CI/CD. Enterprise teams standardize on Roots Bedrock, Composer, and WP-CLI."
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Enterprise WordPress (Bedrock, WP-CLI) and Tricky Interview Questions

A classic WordPress installation—dumping core, third-party plugins, and user uploads into a single directory with live `wp-admin` updates—is unacceptable for team engineering and CI/CD. The enterprise standard is Composer dependency management paired with WP-CLI automation.

---

## Enterprise Architecture with Roots Bedrock

**[Bedrock](https://roots.io)** brings 12-Factor App principles and modern PHP repository structure (mirroring Laravel and Symfony) into the WordPress ecosystem:

1. **Clean Directory Layout & Perimeter Isolation:**
   * The web server `DocumentRoot` points strictly to an isolated **`web/`** directory, while sensitive files (`.env`, `config/application.php`, `vendor/`) live one level above and are unreachable over HTTP.
   * WordPress core is installed as a Composer package under `web/wp/`, and `wp-content` is renamed to `web/app/`.
2. **Managing Core & Plugins via Composer (`WPackagist`):**
   * All plugins and themes are pinned in `composer.json` and `composer.lock` (public plugins from `wpackagist.org`, private packages from internal Git/Satis). Git tracks **only custom project code**, never core or third-party plugin source files.
3. **Environment-Specific Configuration (`config/environments/`):**
   * Separate configuration files for `development.php`, `staging.php`, and `production.php` (e.g., production automatically enforces `DISALLOW_FILE_MODS` and disables `WP_DEBUG_DISPLAY`).

---

## Advanced WP-CLI for Operations & Migrations

* **Safe Domain Replacement During Database Migrations (`search-replace`):**
  * Never run raw SQL `UPDATE wp_options SET option_value = REPLACE(...)`—it corrupts PHP-serialized strings (`s:19:"https://example.com"`) whenever the byte length changes.
  * Always use **`wp search-replace 'https://old-domain.com' 'https://new-domain.com' --all-tables --precise`**—WP-CLI safely unserializes payloads, replaces URLs, and recalculates string byte lengths.
* **Writing Custom CLI Commands:**
  * Register custom commands via `WP_CLI::add_command('shop sync-stock', ...)` inside an `if (defined('WP_CLI') && WP_CLI)` guard. When batch-processing hundreds of thousands of rows in CLI workers, periodically reset `$wpdb->queries = []` and call `wp_cache_flush_runtime()` to prevent PHP `memory_limit` exhaustion.

---

## Tricky WordPress Interview Questions & Code Traps

### 1. Infinite Recursion on the `save_post` Hook
* **Question:** You attach `add_action('save_post', 'update_custom_slug')` and call `wp_update_post(['ID' => $post_id, ...])` inside the handler. Why does the site crash with `502` / memory exhaustion?
* **Root Cause:** `wp_update_post()` internally invokes `wp_insert_post()`, which fires `save_post` again, creating an infinite loop.
* **Fix:** Temporarily unhook the callback via `remove_action('save_post', 'update_custom_slug')` right before calling `wp_update_post()`, then re-register it immediately afterward (or update the column directly via `$wpdb->update()`).

### 2. Calling Conditional Tags (`is_single()`, `is_page()`, `is_user_logged_in()`) Too Early
* **Question:** A developer calls `if (is_page('checkout')) { ... }` directly at the top level of `functions.php` or inside `init`. Why does it always evaluate to `false` (and log `Notice: is_page was called incorrectly`)?
* **Root Cause:** During `functions.php` (`after_setup_theme`) and `init`, WordPress has not yet parsed the incoming URL or executed the main `WP_Query`. Routing conditional tags only become reliable starting at the **`wp`** hook (or **`template_redirect`**).

### 3. Overwriting Global `$post` Without `wp_reset_postdata()`
* **Question:** On a product page, you render a "Related Products" widget using a secondary `new \WP_Query(...)` loop (`while ($related->have_posts()) { $related->the_post(); ... }`). Afterward, the main "Add to Cart" button lower on the page adds the last related product instead of the main product. Why?
* **Root Cause:** `$related->the_post()` overwrote `global $post` and `$wp_query->post` with the secondary loop's post object.
* **Fix:** Always call **`wp_reset_postdata()`** immediately after finishing any secondary `WP_Query` loop to restore the main query's global `$post`.

### 4. Difference Between `get_template_part()` and `include` / `require`
* **Answer:** `get_template_part('template-parts/card', 'product', ['badge' => 'Hit'])` resolves files across the **Child Theme -> Parent Theme** hierarchy, fails gracefully without a fatal error if the template file is missing, exposes `get_template_part_{$slug}` hooks, and (since WP 5.5+) passes scoped `$args` without polluting global variables.
