---
title: "Database Schema Design Patterns: SQL Trees, SCD Type 2, and JSONB vs EAV"
description: "Designing relational schemas for non-trivial domain requirements: hierarchical trees in SQL, non-overlapping price/plan history (SCD Type 2 with tstzrange), and JSONB vs EAV."
tags: ["php", "databases", "distributed-systems"]
tracked_components: ["postgres"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Database Schema Design Patterns: SQL Trees, SCD Type 2, and `JSONB` vs EAV

Senior architectural interviews test your ability to model relational schemas for non-trivial business requirements: arbitrarily nested category trees, non-overlapping price/subscription history, and thousands of dynamic product attributes.

---

## Storing Hierarchical Structures (Trees) in SQL

| Pattern | Table Layout | Operation Complexity | When to Use |
| :--- | :--- | :--- | :--- |
| **Adjacency List** | Column `parent_id REFERENCES categories(id)`. | **Write / move branch:** $O(1)$.<br>**Read subtree:** recursive CTE `WITH RECURSIVE`. | Default choice for most product catalogs and org charts (up to 10–15 nesting levels). |
| **Materialized Path** | Column `path VARCHAR` (e.g., `'1/14/89/'`) or PostgreSQL's **`ltree`** extension. | **Read all descendants:** fast prefix scan `WHERE path LIKE '1/14/%'` via B-Tree / GiST index.<br>**Move branch:** requires updating `path` on all descendants. | When subtree and breadcrumb reads outnumber tree restructuring by 100x. |
| **Closure Table** | Dedicated table `category_paths (ancestor_id, descendant_id, depth)` storing every ancestor-descendant pair. | **Read subtree & ancestors:** single indexed `JOIN` without recursion in $O(1)$.<br>**Storage:** $O(N^2)$ worst case (deep linear chain). | Complex permission graphs and role-inheritance hierarchies in B2B platforms. |
| **Nested Sets** | Columns `lft` and `rgt` (depth-first traversal boundaries). | **Read subtree:** instantaneous (`WHERE lft BETWEEN 10 AND 45`).<br>**Insert / move:** recalculates `lft`/`rgt` across half the table (heavy locks!). | Static reference taxonomies (such as country/region hierarchies) that almost never mutate. |

---

## Change History & Data Versioning (SCD Type 2)

In fintech, billing, and e-commerce, you cannot simply overwrite product prices or subscription plans with `UPDATE`—you must know the exact price active when an order was placed last month (**Slowly Changing Dimension Type 2**).

* **Clean Schema Using PostgreSQL Range Types (`tstzrange`) & Exclusion Constraints:**
  Instead of separate `valid_from` and `valid_to` columns (which invite overlapping active-price bugs), PostgreSQL pairs `tstzrange` with an **`EXCLUDE USING gist`** constraint:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE product_prices (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id  BIGINT NOT NULL,
    price_minor BIGINT NOT NULL CHECK (price_minor >= 0),
    valid_range TSTZRANGE NOT NULL,

    -- Database-enforced guarantee: a single product_id cannot have two overlapping price intervals!
    CONSTRAINT no_overlapping_prices EXCLUDE USING gist (
        product_id WITH =,
        valid_range WITH &&
    )
);

-- Fast lookup for the active price at any historical point in time:
SELECT price_minor
FROM product_prices
WHERE product_id = 42
  AND valid_range @> '2026-10-15 14:30:00+00'::timestamptz;
```

---

## Dynamic Product Attributes: EAV vs `JSONB` (PostgreSQL)

In marketplaces, a laptop has attributes like "CPU, RAM, Screen Size," whereas sneakers have "Size, Material, Season."

1. **Why Classic EAV (Entity-Attribute-Value) Is an Anti-Pattern Under Highload:**
   * A table `product_attribute_values (product_id, attribute_id, value_string, value_int, ...)` swells to hundreds of millions of rows.
   * Filtering by 5 attributes simultaneously requires **5 self-joins (`SELF JOIN`)** on that massive table, crippling the query planner and buffer pool.
2. **Modern Approach — `JSONB` + GIN Index (PostgreSQL):**
   * Core shared attributes (`id`, `sku`, `price_minor`, `category_id`, `is_active`) live in strictly typed relational columns.
   * Category-specific attributes live in `attributes JSONB NOT NULL DEFAULT '{}'` (e.g., `{"ram_gb": 16, "cpu": "M4", "color": "black"}`).
   * **Indexing:** Add `CREATE INDEX idx_products_attrs ON products USING GIN (attributes jsonb_path_ops);`—containment queries using `@>` (`WHERE category_id = 5 AND attributes @> '{"ram_gb": 16, "color": "black"}'`) execute in milliseconds with zero joins.
   * *Note:* For multi-faceted catalog filtering with numeric range sliders, typo tolerance, and per-facet counts, layer **Elasticsearch / OpenSearch** or **Meilisearch** on top of the primary database.
