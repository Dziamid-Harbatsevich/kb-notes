---
title: "Frontend in Drupal: Twig, Render API, SDC, and Experience Builder"
description: "Drupal's presentation layer is built on declarative Render Arrays, auto-escaped Twig templates, and Single Directory Components (SDC)."
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Frontend in Drupal: Twig, Render API, SDC, and Experience Builder

Drupal's presentation layer (Theming) is built on declarative **Render Arrays**, the **Twig** templating engine with automatic escaping, and the modern component architecture **Single Directory Components (SDC)**.

---

## Render API, Render Arrays, and `#lazy_builder`

Controllers and blocks in Drupal return a nested associative array (**Render Array**) rather than a raw HTML string, deferring actual rendering until the end of the request lifecycle so Drupal can:
1. Alter the structure via `hook_page_attachments()` and `preprocess` functions.
2. Bubble cache metadata (`#cache`: tags, contexts, `max-age`) upward across the entire element tree (Bubbleable Metadata).
3. Attach JS/CSS asset libraries surgically via `#attached => ['library' => ['my_shop/cart_widget']]`.

### Isolating Dynamic Blocks with `#lazy_builder`
When a catalog page cached for all users contains a personalized widget such as `"Welcome back, Alex (3 items in cart)"`, isolate it inside a **`#lazy_builder`**:
```php
return [
    '#lazy_builder' => ['my_shop.user_greeting:renderGreeting', [$userId]],
    '#create_placeholder' => true, // Drupal replaces this node with a placeholder and caches the rest of the page!
];
```
* The placeholder is evaluated at the last possible moment or streamed via **BigPipe** without invalidating the surrounding page cache.

---

## Single Directory Components (SDC — in Core since Drupal 10.1+)

**SDC** is Drupal's standard component architecture (analogous to Storybook components), co-locating all files for a UI component inside an isolated directory `components/product-card/`:

```text
themes/custom/shop_theme/components/product-card/
├── product-card.component.yml   # JSON Schema for component input props and slots
├── product-card.twig            # Markup template
├── product-card.css             # Styles (auto-attached only when the component renders!)
└── product-card.js              # Component scripts
```

* **Prop Type Validation (`product-card.component.yml`):** When `twig.config: debug: true` is enabled, Drupal validates variables passed into Twig against the JSON Schema at runtime (throwing a clear exception if a string is passed where an `integer` is expected).
* **Twig Invocation:** `{% include 'shop_theme:product-card' with { title: node.label, price: 199 } %}` or via `{% embed %}` to populate slots (`{% block badge %}...{% endblock %}`).

---

## Experience Builder (Drupal Starshot / Drupal 11)

**Experience Builder** is Drupal's next-generation visual page builder (replacing legacy *Layout Builder* and *Paragraphs* under the Drupal CMS / Starshot initiative):
* Built on top of **Single Directory Components (SDC)** and a React editing interface for content authors.
* Enables marketers to assemble pages from strictly typed SDC components without writing code while preserving a clean structured data model and full Configuration Management versioning.
