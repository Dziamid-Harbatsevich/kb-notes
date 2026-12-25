---
title: "Entity API, Field API, EntityQuery, and Views Under the Hood"
description: "Drupal's data model is built around the typed Entity API and Typed Data API, providing a unified interface for storage, validation, access control, and REST / JSON:API serialization."
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Entity API, Field API, EntityQuery, and Views Under the Hood

Drupal's data layer is built on the strongly typed **Entity API** and **Typed Data API**, providing a uniform interface for persistence, validation, access control, and automatic exposure via REST and JSON:API.

---

## Content Entities vs Config Entities

| Dimension | Content Entities (`ContentEntityBase`) | Config Entities (`ConfigEntityBase`) |
| :--- | :--- | :--- |
| **Purpose** | User-generated and domain data (`Node` articles, `User` accounts, taxonomy `Term` items, `Media`, orders). | Structural site configuration (`NodeType` content types, `Role` definitions, `View` queries, image styles). |
| **Persistence** | Relational database tables (`node`, `node_field_data`, `node__field_price`) with revision and translation support. | Stored in the `config` database table and **exported to YAML files in Git** (`drush cex`). |
| **Fields (Field API)** | Support attaching custom configurable fields via UI or code (`field_*`). | Fixed property schema defined in `*.schema.yml`. |
| **Identifiers** | Auto-increment `int` ID + `UUID`. | Machine name (`string` ID, e.g., `article`). |

---

## Field API, Base Fields, and Revisions

* **Base Fields vs Configurable Fields:**
  * *Base Fields* are declared in code (`baseFieldDefinitions()`) and stored directly in the base data table `node_field_data` (e.g., `title`, `status`, `created`, `uid`).
  * *Configurable Fields* (added via the admin UI or config) generate **two dedicated database tables per field**: `node__field_price` (current values) and `node_revision__field_price` (full revision history).
* **Typed Data API (Reading and Mutating Field Values in Code):**
  * Every entity field is a `FieldItemListInterface` collection where each item implements `FieldItemInterface`:
    ```php
    // Reading a scalar field value
    price = (float) node->get('field_price')->value;
    // Accessing a referenced entity (Entity Reference) without manual load()
    categoryTerm = node->get('field_category')->entity;

    // Mutating and saving
    $node->set('field_price', 199.90); $node->save();
    ```

---

## `EntityQuery` and the Critical `accessCheck()` Trap

Always query entity IDs via `EntityQuery` rather than raw SQL against field tables so translation, revision, and access rules are respected:

```php
storage = this->entityTypeManager->getStorage('node');

// Since Drupal 10, calling ->accessCheck(true|false) is MANDATORY (omitting it throws an exception)!
nids = storage->getQuery()
    ->accessCheck(true) // Enforce current user permissions (node_access grants)
    ->condition('type', 'product')
    ->condition('status', 1)
    ->condition('field_price', 100, '>=')
    ->sort('created', 'DESC')
    ->range(0, 20)
    ->execute();

// Batch-load entities in a single query (prevents N+1!)
$nodes = storage->loadMultiple(nids);
```

* **`accessCheck(true)` Trap in Cron / QueueWorker:** Background queue workers and CLI scripts execute as the anonymous user (`uid = 0`) by default. Calling `->accessCheck(true)` inside a background worker filters out unpublished or restricted entities. Always specify `->accessCheck(false)` explicitly in system background jobs.

---

## Views Under the Hood & Highload Query Optimization

* **How Views Works:** Views is a visual SQL query builder (backed by `views_data` plugins) that compiles a `Select` query (`Database API`), enforces `node_access` grants, handles pagination, and renders output through Drupal's caching layer.
* **When Views Becomes a Bottleneck Under Highload:**
  * Adding 5+ complex filters across distinct `field_*` tables causes Views to generate 5 `LEFT JOIN` clauses against `node__field_*`, degrading query plans.
  * **Senior-Level Mitigations:**
    1. Offload faceted catalog search to **Search API + Elasticsearch / OpenSearch / Solr** instead of multi-join Views SQL queries.
    2. Enable Views-level caching (tag-based or time-based) and use `hook_views_query_alter()` to optimize generated SQL surgically.

