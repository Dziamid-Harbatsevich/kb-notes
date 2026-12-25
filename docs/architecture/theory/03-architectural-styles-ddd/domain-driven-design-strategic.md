---
title: "Strategic Domain-Driven Design (DDD) & Bounded Contexts"
description: "While Tactical DDD focuses on code-level building blocks (Entities, Value Objects, Aggregates), Strategic DDD solves the harder macro-architectural problem: whe"
tags: ["architecture", "theory", "architectural-styles-ddd"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Strategic Domain-Driven Design (DDD) & Bounded Contexts

While Tactical DDD focuses on code-level building blocks (`Entities`, `Value Objects`, `Aggregates`), **Strategic DDD** solves the harder macro-architectural problem: **where to draw service and module boundaries** so software mirrors real business capabilities.

---

## Subdomain Classification (Where to Invest Engineering Effort)

Not every part of a system deserves custom Clean Architecture and bespoke engineering:

1. **Core Domain (Competitive Advantage):**
   * The unique business capability that differentiates the company in the market (e.g., dynamic surge pricing, personalized recommendation engine, proprietary logistics routing).
   * *Strategy:* Build in-house with your strongest senior engineers, rich domain models, and highest test coverage.
2. **Supporting Subdomain (Necessary Custom Logic):**
   * Custom business workflows required to support the core, but not a market differentiator (e.g., vendor onboarding portal, internal warehouse catalog tools).
   * *Strategy:* Build cleanly in-house using straightforward CRUD / Transaction Script patterns; avoid over-engineering.
3. **Generic Subdomain (Solved Problems):**
   * Commodity capabilities identical across industries (authentication/IAM, email/SMS delivery, payment processing, CMS).
   * *Strategy:* **Buy or adopt off-the-shelf SaaS / open-source** (Auth0/Keycloak, Stripe, WordPress/Drupal) rather than reinventing the wheel.

---

## Ubiquitous Language & Bounded Contexts

* **Ubiquitous Language:** A shared, unambiguous vocabulary used identically by domain experts, product managers, and engineers in conversations, tickets, class names, and database schemas.
* **Bounded Context:** An explicit semantic boundary within which a specific domain model and Ubiquitous Language apply consistently.
  * *Classic Example:* The word **"Product"** means completely different things in different contexts:
    * In **Catalog Context:** Title, rich description, SEO slug, images, categories.
    * In **Pricing & Billing Context:** Base price, tax rate, discount rules, currency.
    * In **Warehouse / Fulfillment Context:** SKU, weight, dimensions, aisle location, stock count.
  * Trying to merge all of these into a single `Product` god-class creates massive coupling. Instead, each Bounded Context owns its own lean representation linked by a shared `ProductId`.

---

## Context Mapping Patterns (Integrating Bounded Contexts)

When two Bounded Contexts communicate, **Context Mapping** defines their power dynamic and integration contract:

```text
[ Upstream Context ] ──(Publishes Events / API)──► [ Anti-Corruption Layer (ACL) ] ──► [ Downstream Context ]
```

| Pattern | Relationship | How It Works |
| :--- | :--- | :--- |
| **Anti-Corruption Layer (ACL)** | Defensive Downstream | Downstream builds a translation adapter that converts an upstream or legacy system's messy data model into its own clean domain model—preventing legacy debt from polluting new code. |
| **Open Host Service (OHS) + Published Language** | Provider-Driven | Upstream exposes a well-documented, versioned public protocol (OpenAPI, Protobuf, AsyncAPI) designed for many downstream consumers. |
| **Customer-Supplier** | Collaborative | Downstream teams act as internal customers; upstream schedules API changes around downstream delivery needs. |
| **Conformist** | Submissive Downstream | Downstream adopts the upstream model directly without translation (used when integrating with dominant external standards or SaaS platforms where you have zero influence). |
| **Shared Kernel** | Tightly Coupled | Two teams share a small, versioned library of core Value Objects/events; changes require joint coordination. |
