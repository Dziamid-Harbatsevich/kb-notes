---
title: "CQRS and Event Sourcing in PHP"
description: "Separating read and write models with CQRS (Symfony Messenger, Laravel Bus) and storing immutable domain event streams with Event Sourcing (Projections, Snapshots, Upcasting, GDPR Crypto-shredding)."
tags: ["php", "architecture"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# CQRS and Event Sourcing in PHP

## CQRS (Command Query Responsibility Segregation)

**CQRS** is an architectural pattern popularized by Greg Young that separates write operations (state mutations) from read operations (queries) into two independent models.

### Core Components
1. **Command:**
   * Expresses a user's *intent* to mutate system state (named in the imperative mood: `RegisterUserCommand`, `PlaceOrderCommand`, `ChangeEmailCommand`).
   * Validated and handled by **strictly one handler** (**Command Handler**).
   * **Returns nothing** (or pragmatically returns only a generated entity identifier or queue dispatch acknowledgment).
2. **Query:**
   * Reads data from the system with zero side effects (`GetUserByIdQuery`, `FindOrdersByCustomerQuery`).
   * Dispatched to a **Query Handler**, returning view-optimized data (DTO, ReadModel, or associative array).

### How It Looks in PHP
Instead of a bloated `UserService` with dozens of methods, you build focused, single-purpose classes:
* `CreateUserCommand` (input DTO) -> `CreateUserHandler` (domain invariants and persistence)
* `GetUserProfileQuery` (ID DTO) -> `GetUserProfileHandler` (fast read projection)

In **Symfony**, this is idiomatic via [Symfony Messenger](https://symfony.com) configured with two separate buses: `command.bus` (wrapped in Doctrine transactional middleware) and `query.bus` (without database transactions). In **Laravel**, it maps cleanly onto the built-in Bus or dedicated CQRS packages.

### Benefits of CQRS
* **Independent Model Optimization:** The write side (**Command**) uses a rich domain model (DDD, Doctrine/Eloquent) enforcing business invariants. The read side (**Query**) bypasses ORM hydration and uses raw SQL, DQL, Query Builder, Redis, or Elasticsearch to eliminate expensive joins.
* **Independent Scaling:** Read traffic in web applications typically outnumbers write traffic by 10–100x. CQRS routes Query traffic to read replicas or caches while routing Commands to the primary database.
* **Cleaner Code & SRP Compliance:** Each handler owns a single use case.

---

## Event Sourcing (ES)

**Event Sourcing** persists application state as an immutable append-only sequence of domain events rather than overwriting only the latest state snapshot.

### Comparison with Classic State-Based CRUD
* **Classic State-Based CRUD:** An `accounts` table stores `id: 1, balance: 500`. Deposits and withdrawals execute `UPDATE accounts SET balance = ...`, permanently overwriting *how* and *why* the balance reached 500 unless separate audit logs are maintained.
* **Event Sourcing:** You never execute `UPDATE`. Instead, you append immutable past-tense domain facts to an event stream:
  1. `AccountCreated(id: 1, currency: 'BYN')`
  2. `MoneyDeposited(id: 1, amount: 1000)`
  3. `MoneyWithdrawn(id: 1, amount: 500)`
* Current entity state (**Aggregate**) is reconstituted in memory by sequentially **replaying** all historical events from version 1 to $N$.

### Core Event Sourcing Concepts
* **Event Store:** A specialized database (such as EventStoreDB) or an append-only PostgreSQL/MySQL table (`INSERT` only; `UPDATE` and `DELETE` forbidden). Each row stores `aggregate_id`, `version` (enforcing Optimistic Locking against concurrent writes), `payload`, and `occurred_at`.
* **Aggregate:** A cluster of domain objects serving as the unit of transactional consistency. An aggregate accepts a command, enforces business rules, and records new domain events (`$this->recordThat(new MoneyWithdrawn(...))`).
* **Projections:** Background consumers (**Projectors**) subscribing to the event stream to populate standard relational read tables, MongoDB documents, or Elasticsearch indexes for fast queries (**Read Model**). **This is where Event Sourcing connects directly to CQRS.**
* **Snapshots:** A read performance optimization. When a long-lived aggregate accumulates tens of thousands of events, replaying from event #1 on every request becomes slow. Periodically persisting a serialized aggregate snapshot (e.g., every 100 events) lets loaders hydrate the latest snapshot and replay only subsequent events.

---

## PHP Implementation Specifics for CQRS & Event Sourcing

Senior interviews regularly examine PHP runtime and infrastructure realities when running CQRS/ES in production:

1. **Async Projections & Long-Running Workers:**
   * Updating every read projection synchronously inside the HTTP request slows down responses. Events are persisted to the Event Store inside a single transaction (often paired with **Transactional Outbox**) and published to RabbitMQ, Apache Kafka, or Redis Streams.
   * Background consumers (managed by Supervisor or Kubernetes) process events and update read models.
   * *Critical PHP Caveat:* Long-running PHP workers suffer from memory leaks and stale database sockets. Always configure worker recycling limits (`--memory-limit`, `--time-limit`, `--limit` in Symfony Messenger or Laravel Horizon) and clear Doctrine's Identity Map (`$em->clear()`).
2. **Event Versioning & Upcasting:**
   * Events remain in the Event Store for years while PHP class schemas evolve (fields added, renamed, or retyped). Historical events must never be mutated in place.
   * During deserialization of legacy JSON events into PHP objects, **Upcasters** transform old payload arrays (v1) into the current schema (v2) on the fly before hydrating the PHP event class.
3. **Personal Data Compliance (GDPR / Crypto-Shredding):**
   * Because events cannot be deleted from an immutable Event Store, GDPR erasure requests use **Crypto-Shredding**: PII fields are encrypted with a per-user encryption key, and deleting the user's account deletes that key—rendering historical PII fields unreadable ciphertext.
4. **Popular PHP Ecosystem Libraries & Frameworks:**
   * **[Ecotone](https://ecotone.tech):** Modern PHP architectural framework (integrating natively with Symfony and Laravel) implementing DDD, CQRS, Event Sourcing, Sagas, and Outbox via PHP attributes.
   * **[Patchlevel Event Sourcing](https://patchlevel.dev):** Strongly typed library built on Doctrine DBAL and PHP 8.2+ attributes with built-in snapshots, upcasting, and crypto-shredding.
   * **[Prooph](https://getprooph.org) & [Broadway](https://github.com):** Battle-tested classic PHP CQRS and Event Sourcing libraries.

---

## Common Interview Questions & Pitfalls

### Question 1: Can You Use CQRS Without Event Sourcing?
**Answer:** Yes—and most production systems do exactly that. CQRS works cleanly over a standard relational database (writing through Doctrine ORM while reading via optimized SQL / Query Builder or Redis). Conversely, using Event Sourcing *without* CQRS is impractical: running filtered/sorted queries (like `SELECT * FROM orders WHERE status = 'paid' AND total > 100`) directly against raw event streams is infeasible without dedicated read projections.

### Question 2: What Is Eventual Consistency and How Do You Handle It?
**Answer:** Asynchronous projection updates introduce a replication lag (typically milliseconds, or seconds under heavy queue backlog) between committing an event to the Event Store and updating the Read table. If a user submits a profile update and immediately reloads the page, they may briefly see stale data.
*Mitigations:*
* **Frontend:** **Optimistic UI** (updating client state immediately without waiting for a follow-up `GET` request).
* **Backend:** Return the updated state or event version in the command response, or route critical *Read-your-own-writes* flows directly to the aggregate or primary database.

### Question 3: How Do You Fix a Historical Business-Logic Bug in Event Sourcing?
**Answer:** Never edit historical events in the Event Store. Deploy the bug fix and either append **compensating events** (accounting reversal entries) if domain state was wrong, or—if the bug affected only read-side formatting—truncate and rebuild the Read projection by replaying the historical event stream through the fixed Projector.

### Question 4: When Should You NOT Use CQRS and Event Sourcing?
**Answer:** Avoid them for standard CRUD apps, admin panels, blogs, and domains with straightforward business rules. Both patterns add significant operational and cognitive overhead (async queues, event schema versioning, eventual consistency UX, and higher team onboarding cost). Event Sourcing shines in fintech (banking, ledgers, billing), logistics, e-commerce order/inventory workflows, healthcare, and regulated domains requiring complete audit trails.

---

## Useful Resources & References

* **Classic GoF Patterns with PHP Examples:**
  * [Refactoring.Guru — Design Patterns in PHP](https://refactoring.guru) (theory, UML diagrams, and code examples).
  * [GitHub: RefactoringGuru/design-patterns-php](https://github.com) (repository with conceptual and real-world PHP implementations).
* **PHP CQRS & Event Sourcing Tooling:**
  * [Ecotone Framework — CQRS & Event Sourcing Docs](https://ecotone.tech)
  * [Patchlevel Event Sourcing Documentation](https://patchlevel.dev)
  * [Symfony Messenger — Command/Query Buses](https://symfony.com)
* **PHP Standards:**
  * [PHP-FIG (PSR Standards: PSR-11 Container, PSR-14 Event Dispatcher, PSR-15 HTTP Handlers)](https://php-fig.org)
* **PHP Internals & Debugging:**
  * [PHP Manual — Garbage Collection](https://php.net)
  * [PHP Internals Book — Zend Engine and zval](https://phpinternalsbook.com)
  * [Xdebug 3 Documentation](https://xdebug.org)
