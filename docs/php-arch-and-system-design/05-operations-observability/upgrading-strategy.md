---
title: "Upgrading and Migrating Large PHP Projects (Upgrading Strategy)"
description: "Seven-step incremental zero-downtime upgrade playbook for large PHP codebases (PHP 8.1/8.2 to PHP 8.6): CI matrix builds, PHPStan baseline, Rector AST refactoring, E_DEPRECATED telemetry, Expand-Migrate-Contract DB migrations, Canary rollouts, and instant rollback."
tags: ["php", "devops", "observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Upgrading and Migrating Large PHP Projects (Upgrading Strategy)

**Senior** and **Tech Lead** interviews frequently feature a practical scenario: *"We have a 500,000-line legacy codebase running PHP 8.1 and an older framework version. The business cannot freeze feature development for a month. How do you plan and execute a safe, zero-downtime migration to PHP 8.6?"*

---

## Why "Big Bang" Upgrades Fail

Attempting to upgrade everything inside a long-lived `feature/php86-upgrade` branch over two months almost always fails:
* The branch accumulates hundreds of daily merge conflicts against `main`.
* Accumulated changes touch thousands of files—when deployed, pinpointing which change broke production becomes nearly impossible.
* Business velocity stalls, and any critical regression forces rolling back two months of work at once.

**The proven strategy is an incremental, step-by-step migration directly on `main`.**

---

## Seven Stages of a Safe Upgrade to PHP 8.6

### Stage 1. Dependency Audit & Infrastructure Preparation
1. **Check Package Compatibility:**
   ```bash
   # Identify which vendor packages block installing PHP 8.6
   composer why-not php 8.6.0
   ```
   Replace abandoned packages lacking PHP 8.4–8.6 support with maintained alternatives, fork them internally, or isolate them behind a domain interface (**Adapter** pattern).
2. **Parallel CI Matrix Builds:**
   Configure a build matrix in GitHub Actions / GitLab CI: keep your primary pipeline blocking on the current runtime (e.g., PHP 8.2) while adding a parallel **PHP 8.6** test job (initially `allow_failure: true`, later promoted to a mandatory gate).
3. **Track Runtime End-of-Life (EOL) Dates for Business Buy-In:**
   * Each PHP minor branch receives active bugfix support for **2 years** followed by **2 years** of security-only fixes.
   * For example, **PHP 8.2 reaches End of Life on December 31, 2026**—after that date, the branch receives no upstream patches for critical RCE vulnerabilities (CVSS 9.0+). Running unsupported branches without commercial LTS backports creates direct breach exposure and compliance audit failures (PCI DSS / ISO 27001).

### Stage 2. Static Analysis & PHPStan Baseline
Before switching runtimes, enable a static analyzer (**PHPStan** or **Psalm**) at a strict level (Level 8–9).
* If the legacy codebase reports 4,000 existing errors, do not fix them all upfront—generate a **Baseline** file:
  ```bash
  vendor/bin/phpstan analyse --level=8 --generate-baseline phpstan-baseline.neon
  ```
* **The Ratchet Rule:** All new code must pass PHPStan with **zero new errors** (adding entries to `phpstan-baseline.neon` is forbidden in code review), while existing baseline errors are burned down incrementally whenever a file is touched (*Boy Scout Rule*).

### Stage 3. Automated AST Refactoring with Rector
**[Rector](https://getrector.com)** performs automated AST-based refactoring (`nikic/php-parser`). It upgrades syntax incrementally across PHP 8.1 -> 8.2 -> 8.3 -> 8.4 -> 8.5 -> 8.6, adds strict type declarations, and migrates Symfony / Laravel / PHPUnit rules.

* **How to Run Rector Safely on Large Repositories:**
  * Never run every rule set across the entire repository in one pass.
  * Enable **one rule or one targeted set** at a time (`LevelSetList::UP_TO_PHP_84`, then `UP_TO_PHP_86`), run Rector on a single bounded directory (`src/Domain`), review the diff, run tests, and merge into `main` in small, predictable PRs of 20–30 files.

```php
<?php

declare(strict_types=1);

use Rector\Config\RectorConfig;
use Rector\Set\ValueObject\LevelSetList;
use Rector\Set\ValueObject\SetList;

return RectorConfig::configure()
    ->withPaths([
        __DIR__ . '/src',
        __DIR__ . '/tests',
    ])
    ->withSets([
        LevelSetList::UP_TO_PHP_86, // Step-by-step syntax upgrade to PHP 8.6
        SetList::DEAD_CODE,          // Remove dead code
        SetList::TYPE_DECLARATION,   // Infer strict parameter and return types
    ]);
```

### Stage 4. Capturing `E_DEPRECATED` Telemetry in Production Without Failing Requests
Many cross-version changes (dynamic properties in 8.2, implicitly nullable parameters `function foo(string $a = null)` in 8.4, `__wakeup()` deprecation in 8.5) first emit `E_DEPRECATED` notices.
* Keep `display_errors = Off` in production, and attach a custom error handler (or Monolog / Sentry processor) that forwards deduplicated `E_DEPRECATED` events to **Sentry / OpenSearch**.
* Within 1–2 weeks of real production traffic, you uncover 100% of hidden deprecation hotspots that automated tests missed.

### Stage 5. Backward-Compatible Database Migrations (Zero-Downtime Schema Evolution)
During canary rollouts and framework upgrades, old and new PHP code run concurrently against the same database. Every schema change (renaming columns, moving attributes to `JSONB`, changing storage formats) must follow **Expand — Migrate — Contract**:
1. **Expand:** Add the new column/table alongside the old one without dropping or locking existing structures.
2. **Dual-Write & Backfill:** Application code writes to both structures while a background batch job (`lazyById` / `toIterable`) backfills historical rows.
3. **Contract:** Only after 100% of traffic runs on the new version and metrics look healthy, drop the legacy column in a separate follow-up release.

### Stage 6. Dual-Runtime Verification & Canary Rollout
Once tests and static analysis pass cleanly on PHP 8.6, roll out to production in two phases:
1. **Deploy PHP-8.6-Compatible Code on Old PHP 8.2 First:** The codebase is already 8.6-ready while running on the battle-tested 8.2 runtime (zero runtime risk).
2. **Switch Runtime Container Image to PHP 8.6 via Canary Release:**
   * Spin up 1–2 Kubernetes pods running `php:8.6-fpm` (or `frankenphp`) receiving **5% of live traffic** (via Ingress / Istio / Nginx upstream weights).
   * Monitor Grafana dashboards over 24–48 hours: **p95/p99 latency**, worker **RSS memory footprint**, **5xx error rates**, and `E_WARNING` / `E_DEPRECATED` volume.
   * Once metrics confirm stability (PHP 8.6 typically reduces CPU and RSS usage via Zend VM optimizations), roll out the new image to 100% of pods.

### Stage 7. Instant Rollback Plan
Rollback must take **under 1 minute** without database rollbacks: because `main` maintained backward compatibility throughout the migration, any anomaly is mitigated immediately by reverting the Kubernetes Deployment image tag back to `php:8.2` (`kubectl rollout undo`).
