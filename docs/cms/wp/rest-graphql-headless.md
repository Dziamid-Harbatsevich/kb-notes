---
title: "WP REST API, WPGraphQL, and Headless Architecture"
description: "In modern enterprise architectures, WordPress frequently acts as a Headless CMS serving Next.js, Astro, and Expo mobile clients via WP REST API or WPGraphQL."
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# WP REST API, WPGraphQL, and Headless Architecture

In modern enterprise projects, WordPress is frequently deployed as a **Headless CMS** (content source and editorial admin panel for Next.js, Astro, or Expo mobile applications), exposing data through its built-in REST API or GraphQL.

---

## Designing Custom Endpoints in the WP REST API

When registering custom routes on the `rest_api_init` hook, enforce three mandatory security and performance practices:

```php
add_action('rest_api_init', static function (): void {
    register_rest_route('shop/v1', '/orders/(?P<id>\d+)', [
        'methods'             => \WP_REST_Server::READABLE,
        'callback'            => 'shop_get_order_handler',
        // 1. Mandatory permission check! For intentionally public routes: '__return_true'
        'permission_callback' => static function (\WP_REST_Request $request): bool {
            return current_user_can('read_post', (int) $request['id']);
        },
        // 2. Declarative parameter validation and sanitization before invoking callback
        'args' => [
            'id' => [
                'required'          => true,
                'validate_callback' => static fn($param): bool => is_numeric($param) && (int) $param > 0,
                'sanitize_callback' => 'absint',
            ],
        ],
        // 3. Response JSON Schema (speeds up serialization and documents /options)
        'schema' => static fn(): array => [
            '$schema'    => 'http://json-schema.org',
            'title'      => 'order',
            'type'       => 'object',
            'properties' => [
                'id'     => ['type' => 'integer'],
                'status' => ['type' => 'string'],
            ],
        ],
    ]);
});
```

* **Optimizing WP REST API Latency:** On a standard REST request, WordPress still bootstraps every active plugin and the active theme (`functions.php`). For high-throughput endpoints, use `SHORTINIT` or an `mu-plugin` filter that unloads unnecessary plugins and theme render hooks when serving `/wp-json/...`.

---

## WPGraphQL vs WP REST API Comparison

| Dimension | WP REST API (Core) | WPGraphQL (Plugin) |
| :--- | :--- | :--- |
| **Data Fetching** | Fixed payload shape (`_embed` helps with relations partially but still over-fetches). | Client queries strictly the required fields in a **single round-trip** (eliminating over-fetching and under-fetching). |
| **CDN HTTP Caching** | Caches cleanly by URL at Nginx / Cloudflare (`GET` + `Cache-Control`). | Defaults to `POST` (requires **Persisted Queries** over `GET` for edge CDN caching). |
| **Frontend Typing** | Requires manual type definitions or an OpenAPI generator. | Strongly typed schema out of the box -> auto-generates TypeScript types and hooks (`GraphQL Codegen`). |
| **N+1 Problem** | Solved manually via `update_meta_cache()` / `_prime_post_caches()`. | Solved automatically via the built-in **DataLoader** batching pattern. |

---

## Headless WordPress (Next.js / Astro) & Authentication

1. **Cache Invalidation (On-Demand Revalidation):**
   * When an editor publishes or updates a post (`save_post` / `transition_post_status`), a WordPress hook dispatches an HMAC-signed webhook to Next.js (`/api/revalidate?tag=posts`), triggering `revalidateTag('posts')` to refresh cached pages immediately without a full site rebuild.
2. **Authentication in Headless Setups:**
   * **Cookie + Nonce (`wp_rest`):** Works only when the SPA is hosted on the exact same domain as WordPress.
   * **Application Passwords (Core since WP 5.6+):** Built-in per-user application credentials for Basic Auth over HTTPS (ideal for service-to-service integrations and CLI workers).
   * **JWT / OAuth 2.0 (via BFF):** Best for external mobile apps (Expo/Capacitor) and cross-domain frontends, keeping the Refresh Token inside an `HttpOnly` cookie on the Next.js BFF.
