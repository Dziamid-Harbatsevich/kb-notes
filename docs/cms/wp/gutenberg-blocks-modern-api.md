---
title: "Modern Gutenberg: block.json, Block Bindings, Interactivity, and Abilities API"
description: "Modern WordPress (6.7–6.9+) replaces legacy PHP templates and jQuery with declarative blocks, no-React Block Bindings, Preact Signals reactivity, and the Abilities API."
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Modern Gutenberg: `block.json`, Block Bindings, Interactivity, and Abilities API

Modern WordPress (branches 6.7–6.9+) has moved far beyond classic PHP templates and jQuery: its frontend and editor foundation rests on declarative blocks, data binding without custom React builds, and lightweight client-side reactivity.

---

## Gutenberg Block Architecture: Static vs Dynamic and `block.json`

1. **Metadata in `block.json`:**
   * Single block manifest (`my-plugin/product-card`, attributes, asset entrypoints `editorScript`, `viewScriptModule`, `render`).
   * Allows WordPress to lazy-load block CSS and JS **only on pages where the block actually appears** (critical for Core Web Vitals).
2. **Static Blocks (`save()` in JS) vs Dynamic Blocks (`render.php`):**
   * *Static block:* Serializes rendered HTML markup directly into `post_content` in the database. *Drawback:* changing markup later triggers block validation errors on existing posts unless you write `deprecated` migrations.
   * *Dynamic block (SSR):* Stores only a JSON-attributed block delimiter comment in `post_content` (`<!-- wp:my-plugin/price {"id":42} /-->`) and renders fresh HTML at request time via `render.php` (ideal for prices, inventory counts, recent posts, and widgets).

---

## Block Bindings API: Connecting Post Meta Without Writing React

The **Block Bindings API** (introduced in WP 6.5 and expanded in 6.7+) connects core block attributes (Heading, Paragraph, Image, Button) directly to data sources (`post_meta` fields or custom PHP callbacks) **without building a custom React block**:

```php no-verify
// Register a custom Block Bindings data source
add_action('init', static function (): void {
    register_block_bindings_source('shop/product-data', [
        'label'              => 'Product Data',
        'get_value_callback' => static function (array $sourceArgs, \WP_Block $blockInstance): ?string {
            postId = blockInstance->context['postId'] ?? get_the_ID();
            if (($sourceArgs['key'] ?? '') === 'formatted_price') {
                $price = (int) get_post_meta($postId, '_price_minor', true);
                return number_format($price / 100, 2, '.', ' ') . ' BYN';
            }
            return null;
        },
        'uses_context' => ['postId'],
    ]);
});
```
* Inside block markup, this appears as a declarative binding (`"metadata":{"bindings":{"content":{"source":"shop/product-data","args":{"key":"formatted_price"}}}}`), preserving the clean native editor UI for content managers.

---

## Interactivity API: Reactive Frontends Without Heavy SPA Bundles

The **Interactivity API** is WordPress core's official lightweight reactive framework (powered by **Preact Signals**, ~10 KB), replacing jQuery for interactive frontend components (mini-carts, live search, tabs, likes, and SPA-like pagination):

* Uses declarative `data-wp-*` HTML directives (inspired by Alpine.js and Vue):
  * `data-wp-interactive="shop/cart"` — binds a DOM subtree to a namespaced store.
  * `data-wp-context='{"productId": 42, "inCart": false}'` — local state scoped to a specific block instance.
  * `data-wp-on--click="actions.toggleCart"` — event listener binding.
  * `data-wp-text="state.itemsCount"` / `data-wp-bind--disabled="state.isLoading"` — reactive text and attribute updates.
* **SSR Advantage:** Initial state (`wp_interactivity_state()`) is rendered directly in PHP on the server, ensuring instant first paint with zero layout shift (`CLS = 0`) and full HTML compatibility.

---

## Abilities API and WordPress Integration with AI Agents (WP 6.9+)

Modern WordPress (6.9+) introduces the **Abilities API**—a standardized capability registry (`wp_register_ability()`) describing core and plugin actions with JSON Schema input/output contracts and permission checks (`permission_callback`).

* **Practical Impact:** Registered Abilities are automatically exposed over the REST API and via the official **MCP (Model Context Protocol)** adapter, allowing external AI agents (Claude, OpenAI, internal LLM workers) to safely discover and invoke permitted WordPress actions (drafting posts, querying catalogs, managing orders) while strictly enforcing WordPress user roles and capabilities.
