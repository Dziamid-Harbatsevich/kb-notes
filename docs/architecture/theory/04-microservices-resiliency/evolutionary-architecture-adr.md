---
title: "Evolutionary Architecture, ADRs & SLO Governance"
description: "Software architecture is never \"finished\"—business requirements, traffic profiles, and team structures evolve continuously. Evolutionary Architecture guides inc"
tags: ["architecture", "theory", "microservices-resiliency"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Evolutionary Architecture, ADRs & SLO Governance

Software architecture is never "finished"—business requirements, traffic profiles, and team structures evolve continuously. **Evolutionary Architecture** guides incremental change while protecting critical architectural invariants.

---

## Architecture Decision Records (ADRs)

An **ADR** is a short, immutable Markdown document stored directly in the repository (`docs/adr/0004-use-transactional-outbox.md`) capturing the *why* behind a significant technical decision.

### Standard ADR Template (Michael Nygard Format)
1. **Title & Status:** `Proposed` | `Accepted` | `Deprecated` | `Superseded by ADR-XXXX`.
2. **Context:** The business drivers, traffic constraints, and technical forces at play.
3. **Decision:** The chosen architectural approach stated clearly in active voice.
4. **Considered Alternatives:** What else was evaluated (e.g., 2PC vs. Saga) and why it was rejected.
5. **Consequences:** Both positive outcomes and accepted trade-offs/risks (e.g., *"Requires idempotent consumers and monitoring of outbox table lag"*).

---

## Architectural Fitness Functions

Coined by Neal Ford, Rebecca Parsons, and Patrick Kua, a **Fitness Function** is an automated test or metric check executed in CI/CD or production that verifies an architectural characteristic has not degraded:

* **Dependency & Layer Isolation (Static):** `Deptrac` (PHP), `go vet` / `depguard` (Go), `eslint-plugin-boundaries` / `Steiger` (TS/FSD) failing the CI build if domain code imports infrastructure or forbidden cross-module dependencies appear.
* **Performance & Bundle Budgets (CI):** Automated Lighthouse CI failing PRs if `INP > 200ms` or JS bundle size grows by > 10%, or `k6` load tests verifying `p99 < 150ms`.
* **Schema & Contract Compatibility:** `buf breaking` (Protobuf) or OpenAPI diff checks blocking backward-incompatible API changes in CI.
* **Chaos Engineering (Dynamic):** Controlled fault injection in staging/production (latency injection, pod termination) verifying circuit breakers and failover behavior.

---

## Reliability Governance: SLI, SLO, SLA & Error Budgets

```text
SLI (Measured Reality) ──► compared against ──► SLO (Internal Target) ──► defines ──► Error Budget
```

1. **SLI (Service Level Indicator):** A concrete quantitative metric measuring user-facing behavior (e.g., *proportion of valid HTTP requests returning non-5xx responses in < 250 ms*).
2. **SLO (Service Level Objective):** The internal reliability target agreed upon by Engineering and Product (e.g., *99.9% availability over a rolling 30-day window*).
3. **SLA (Service Level Agreement):** A legally binding contract with external customers specifying financial penalties or service credits if a looser threshold (e.g., *99.5%*) is breached.
4. **Error Budget (`100% - SLO`):**
   * For a `99.9%` SLO over 30 days (43,200 minutes), the allowed downtime/error budget is **43.2 minutes** (or `0.1%` failed requests).
   * **Operational Policy:** As long as Error Budget remains, product teams can ship features rapidly. If a bad release burns through the Error Budget, feature releases freeze automatically and engineering capacity shifts 100% to reliability, observability, and tech-debt remediation until the budget recovers.
