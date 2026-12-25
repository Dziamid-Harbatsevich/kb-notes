---
title: "Architectural Styles: Modular Monolith, Hexagonal & Clean Architecture"
description: "Choosing an application architecture is about managing coupling, testability, and cognitive load over a system's lifespan. Moving directly to microservices too "
tags: ["architecture", "theory", "architectural-styles-ddd"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Architectural Styles: Modular Monolith, Hexagonal & Clean Architecture

Choosing an application architecture is about managing **coupling, testability, and cognitive load** over a system's lifespan. Moving directly to microservices too early creates distributed complexity before domain boundaries are even understood.

---

## Internal Application Architectures (In-Process Boundaries)

### 1. Classic Layered Architecture (N-Tier)
* **Structure:** `Presentation (Controllers)` $\rightarrow$ `Business Logic (Services)` $\rightarrow$ `Data Access (Repositories/ORM)` $\rightarrow$ `Database`.
* **Flaw:** Dependencies flow **downward toward the database**. Over time, ORM entities and SQL schema concerns leak upward into business logic, turning the domain into a thin wrapper around database tables (*Database-Driven Design*).

### 2. Hexagonal Architecture (Ports & Adapters — Alistair Cockburn)
* **Core Principle:** Isolates the core business domain from all external delivery mechanisms and infrastructure (HTTP, gRPC, CLI, SQL, Redis, Stripe) using **Dependency Inversion (DIP)**.
* **Primary (Driving) Ports & Adapters:** External actors calling *into* the application (e.g., REST controllers, GraphQL resolvers, Kafka consumers) invoke **Input Ports** (Use Case interfaces).
* **Secondary (Driven) Ports & Adapters:** The domain calls *out* to infrastructure through **Output Ports** (repository interfaces, payment gateway contracts) implemented by **Driven Adapters** in the outer layer.

### 3. Onion & Clean Architecture (Robert C. Martin)
* **The Dependency Rule:** Source code dependencies must point **strictly inward**. Inner circles (`Entities` $\rightarrow$ `Use Cases`) know nothing about outer circles (`Interface Adapters` $\rightarrow$ `Frameworks & Drivers`).
* **Practical Benefit:** You can swap PostgreSQL for MySQL, migrate from REST to gRPC, or run full domain test suites in milliseconds without booting a framework or database.

---

## Macro-Architecture: Monolith vs. Modular Monolith vs. Microservices

| Dimension | Big Ball of Mud (Unstructured Monolith) | Modular Monolith | Microservices |
| :--- | :--- | :--- | :--- |
| **Deployment Unit** | Single deployable artifact. | Single deployable artifact (or selectively extracted services). | Dozens of independently deployed services. |
| **Module Boundaries** | None; arbitrary cross-imports and shared mutable tables. | **Strict compile-time / linter-enforced boundaries** (`internal/` in Go, `Deptrac` in PHP, `Nx` boundaries in TS). | Physical network boundaries (HTTP/gRPC/Kafka) and separate databases. |
| **Data Consistency** | Local ACID transactions. | Local ACID transactions within a module's owned tables; async events across modules. | Eventual consistency (Sagas, Outbox); no cross-service joins. |
| **Operational Overhead** | Low. | Low (single CI/CD pipeline, simple observability). | High (Kubernetes, Service Mesh, distributed tracing, network latency). |
| **Best Fit** | Throwaway prototypes. | **Default starting choice for 90% of new products** and medium-sized teams (5–30 engineers). | Large organizations (50+ engineers) needing independent team autonomy, heterogeneous tech stacks, or extreme isolated scaling. |

> **The Golden Rule of Decomposition:** A **Modular Monolith** is the safest stepping stone to microservices. Once module interfaces and data ownership are cleanly decoupled in code, extracting a high-load module into a standalone Go or PHP microservice becomes a mechanical refactoring rather than a risky rewrite.
