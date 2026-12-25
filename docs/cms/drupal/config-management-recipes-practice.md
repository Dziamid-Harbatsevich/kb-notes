---
title: "Configuration Management (CMI), Recipes, Drush, and Tricky Questions"
description: "Drupal's Configuration Management Initiative (CMI) stores site settings, fields, roles, and Views declaratively as YAML files in Git for reproducible CI/CD deployments."
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Configuration Management (CMI), Recipes, Drush, and Tricky Questions

A core architectural strength of Drupal for team workflows and CI/CD is declarative **Configuration Management (CMI)**, where site settings, fields, roles, and Views are tracked in Git as YAML files.

---

## Configuration Management Initiative (CMI) & Config Split

1. **Configuration Deployment Workflow:**
   * A developer modifies configuration locally (e.g., adding a field or Views route) -> runs **`drush config:export` (`drush cex`)** -> YAML files are written to `config/sync/*.yml` -> commit to Git -> Pull Request -> Code Review.
   * During production deployment, **`drush deploy`** runs sequentially: `drush updatedb` (database schema updates) -> `drush cache:rebuild` -> **`drush config:import` (`drush cim`)** -> `drush deploy:hook`.
2. **Environment Overrides (`Config Split` & `settings.php`):**
   * Development modules (`devel`, `stage_file_proxy`, `views_ui`) and debug flags must stay disabled in production. **Config Split** keeps shared configuration in `config/sync` while isolating environment overrides in `config/envs/dev` and `config/envs/prod`.
   * Secrets (API keys, encryption keys) are **never committed to `config/sync/*.yml`**—override them in `settings.php` from environment variables:
     ```php
     $config['my_shop.payment_gateway']['api_key'] = getenv('PAYMENT_API_KEY');
     ```

---

## Drupal Recipes (Modern Composable Model in Drupal 10.3+ / 11)

* **Limitation of Legacy Installation Profiles:** An installation profile could only be selected once at initial site creation and could not be applied to an existing project.
* **Drupal Recipes:** Lightweight declarative packages (`recipe.yml`) that can be applied to any existing site at any time (`php core/scripts/drupal recipe recipes/contrib/seo_starter`). A recipe enables required modules, imports configuration fragments, and optionally creates starter content **without leaving an ongoing module dependency** (once applied, the recipe does not lock down future customization).

---

## Security (Access Control) & Essential Drush Commands

* **Route & Entity Access Control:**
  * Define access requirements in `*.routing.yml` (`_permission: 'administer orders'` or custom `_custom_access: '\Drupal\my_shop\Access\OrderAccessCheck::access'`).
  * Twig auto-escaping is enabled by default (`{{ variable }}`). Raw HTML output (`{{ variable|raw }}`) is permitted only after sanitization via `Xss::filterAdmin()`.
* **Must-Know Drush Commands:**
  * `drush cr` (`cache:rebuild`) — full cache flush and DI container recompilation.
  * `drush uli` (`user:login`) — generate a one-time administrator login link without a password.
  * `drush cex` / `drush cim` — export and import configuration YAML.
  * `drush sql:sanitize` — anonymize user PII and reset passwords when cloning a production database dump to dev/stage.

---

## Tricky Drupal Interview Questions & Code Traps

### 1. Missing Cache Context Trap in Custom Blocks or Controllers
* **Question:** You build a block that reads `?promo=VIP` from `Request` (`$request->query->get('promo')`) and displays a 20% discount banner. In production, the first visitor lands with `?promo=VIP`, and afterward **all** visitors (even without the query parameter) see the 20% discount. Why?
* **Root Cause:** You omitted the corresponding Cache Context in `#cache`. Dynamic Page Cache cached the default render output without knowing it varies by that query parameter.
* **Fix:** Add `'contexts' => ['url.query_args:promo']` to the block's `#cache` array.

### 2. `max-age = 0` Inside a Page for Anonymous Visitors
* **Question:** Inside a cached catalog page, you return a Render Array with `'#cache' => ['max-age' => 0]` expecting the block to recompute on every request, yet anonymous visitors still receive a cached response. Why?
* **Root Cause:** **Internal Page Cache** (for anonymous traffic) intercepts requests early at `KernelEvents::REQUEST` (before component rendering) and ignores nested `max-age` values until a **Cache Tag** invalidates the page—unlike **Dynamic Page Cache** (for authenticated users), which honors `max-age = 0` via Auto-placeholdering.

### 3. Difference Between `hook_entity_presave()` and `hook_entity_insert()` / `hook_entity_update()`
* **Answer:** `hook_entity_presave()` runs **before** the entity is persisted to the database (you can mutate field values via `$entity->set(...)` without calling `$entity->save()`, and new entities do not yet have an `id()`). `insert` and `update` fire **after** persistence (`id()` is populated, and calling `$entity->save()` inside them triggers infinite recursion).

### 4. Why Calling `$node->save()` Inside `hook_node_update()` Causes Infinite Recursion
* **Answer:** Calling `$node->save()` re-enters the entity save lifecycle and fires `hook_node_update()` again endlessly. To mutate fields cleanly, either modify them **before** persistence in `hook_entity_presave()`, guard with a transient flag on the entity object (`$node->my_module_updating = true`), or defer the update to a `QueueWorker`.
