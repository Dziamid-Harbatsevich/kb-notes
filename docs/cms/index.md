---
title: "Enterprise CMS: WordPress and Drupal (Architecture & Highload)"
description: "Knowledge base covering the two leading PHP CMS platforms for Senior FullStack / Backend Engineer interviews: modern WordPress (6.7–6.9+) and Drupal (10 / 11) built on Symfony."
tags: ["cms"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Enterprise CMS: WordPress and Drupal (Architecture & Highload)

Knowledge base covering the two leading PHP CMS platforms for **Senior FullStack / Backend Engineer** interviews: modern **WordPress (6.7–6.9+)** and **Drupal (10 / 11)** built on Symfony core.

---

## Architectural Comparison: WordPress vs Drupal

Interviews frequently ask you to compare these two systems and justify selecting one for a concrete business workload:

| Dimension | WordPress (6.7–6.9+) | Drupal (10 / 11) |
| :--- | :--- | :--- |
| **Architectural Foundation** | Event-driven procedural/object-oriented core (**Hooks**: Actions & Filters). | Strict OOP architecture built on **Symfony** components (`HttpKernel`, DI container, EventDispatcher, Twig). |
| **Data Model** | EAV-style schema (`wp_posts` + `wp_postmeta`), taxonomies (`wp_terms`), plus custom tables for highload (e.g., WooCommerce HPOS). | Strongly typed **Entity API** (`ContentEntity` vs `ConfigEntity`), normalized tables per field (`node__field_*`), and the **Views** query builder. |
| **Configuration Management** | Stored in the database (`wp_options` with `autoload`), migrated via code, WP-CLI, or ACF JSON. | **Configuration Management Initiative (CMI)** — all site configuration exports cleanly to YAML files in Git (`drush cex` / `drush cim`). |
| **Caching** | Page Cache (Nginx/Varnish) + Persistent Object Cache (**Redis / Memcached**) + Transients API. | Granular out-of-the-box **Cache API** (**Cache Tags**, **Cache Contexts**, `max-age`), **Dynamic Page Cache**, and **BigPipe**. |
| **Frontend & Editor** | React-powered **Gutenberg (Block Editor)**, **Block Bindings API**, and **Interactivity API** (client-side reactivity). | **Twig**, **Single Directory Components (SDC)**, **Experience Builder**, and core Headless support (`JSON:API`). |
| **When to Choose** | Content-driven sites, media, marketing portals, rapid e-commerce (WooCommerce), and custom Headless backends. | Complex enterprise portals, public sector platforms, and multi-site ecosystems with granular RBAC and structured data models. |

---

## Branch Navigation

* **[WordPress Branch (`./wp/`)](./wp/index.md)** — core internals, hooks, `$wpdb` and `wp_postmeta` optimization, modern Gutenberg (Interactivity & Block Bindings API), WooCommerce HPOS, security, Bedrock/WP-CLI, and tricky interview questions.
* **[Drupal Branch (`./drupal/`)](./drupal/index.md)** — Symfony integration, OOP Hooks (Drupal 11), Plugin API, Entity/Field API, Single Directory Components (SDC), Cache Tags/Contexts, BigPipe, Drupal Recipes, and tricky interview questions.
