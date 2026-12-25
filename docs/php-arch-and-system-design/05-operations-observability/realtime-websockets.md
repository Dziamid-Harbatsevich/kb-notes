---
title: "Real-Time Architecture in PHP: SSE, WebSockets, Laravel Reverb, and Centrifugo"
description: "Scaling real-time delivery in PHP beyond PHP-FPM Shared-Nothing: Short/Long Polling vs SSE vs WebSockets, Laravel Reverb, Mercure, Centrifugo, and Redis Pub/Sub."
tags: ["php", "devops", "observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Real-Time Architecture in PHP: SSE, WebSockets, Laravel Reverb, and Centrifugo

Because classic **PHP-FPM** operates on a *Shared-Nothing* process-per-request model, holding 50,000 persistent WebSocket connections inside PHP-FPM is impossible. Senior interviews test your understanding of real-time transport protocols and how to scale them alongside a PHP stack.

---

## Real-Time Delivery Approaches Comparison

| Approach | Communication Direction | Transport | Pros & Cons | When to Choose |
| :--- | :--- | :--- | :--- | :--- |
| **Short Polling** | Client -> Server (every $N$ seconds) | HTTP/1.1–2 | **Pro:** trivial to implement.<br>**Con:** heavy empty-request overhead and polling latency. | Infrequent background checks (every 30–60s) where instant delivery is unnecessary. |
| **Long Polling** | Client -> Server (server holds request open until an event occurs) | HTTP/1.1–2 | **Pro:** works through restrictive proxies.<br>**Con:** ties up a worker while waiting. | Legacy corporate proxies that block WebSockets. |
| **SSE (Server-Sent Events)** | **Unidirectional:** Server -> Client | Standard HTTP/2 | **Pro:** native browser auto-reconnect (`EventSource`), multiplexes over HTTP/2 with no protocol upgrade.<br>**Con:** client cannot send messages on the same stream. | Live activity feeds, order status tracking, LLM token streaming, live tickers. |
| **WebSockets** | **Bidirectional (Full-Duplex):** Client <-> Server | `ws://` / `wss://` (HTTP/1.1 Upgrade) | **Pro:** ultra-low latency and minimal framing overhead (2 bytes).<br>**Con:** stateful connections, harder to load-balance and scale. | Chat apps, multiplayer games, collaborative editing, courier GPS tracking. |

---

## Implementation & Horizontal Scaling in the PHP Ecosystem

### 1. Three Architectural Options for PHP
1. **[Laravel Reverb](https://laravel.com):** Official high-performance WebSocket server for Laravel written in pure PHP (built on a non-blocking Event Loop). Natively supports the Pusher protocol as well as private and presence channels authorized via standard Laravel Policies/Gates.
2. **[Mercure](https://mercure.rocks) (Standard for Symfony & FrankenPHP):** Protocol built on **SSE** and embedded directly into Caddy / FrankenPHP. The PHP backend simply dispatches a standard HTTP `POST` to the Mercure hub, and the hub pushes events to thousands of subscribers with JWT authorization and missed-event replay (`Last-Event-ID`).
3. **[Centrifugo](https://centrifugal.dev):** Standalone real-time messaging server written in Go. Sustains **hundreds of thousands** of concurrent WebSocket/SSE connections on a single node, offloading persistent connection state completely from PHP.

### 2. Horizontal Scaling Across a WebSocket Cluster
When running **4 WebSocket server instances** (e.g., 4 Laravel Reverb containers) behind a load balancer (Nginx / AWS ALB):
* User A connects to **Node 1**, while User B connects to **Node 3**.
* When a PHP queue worker dispatches an event intended for User B, it publishes the message to a shared **Redis Pub/Sub** channel (`REVERB_SCALING_ENABLED=true`).
* All 4 nodes subscribe to Redis Pub/Sub: Node 3 receives the event and immediately pushes it down User B's open socket.

### 3. Production Pitfalls
* **OS File Descriptor Limit (`ulimit -n`):** Every WebSocket connection consumes one open socket descriptor. Raise the container/Linux `nofile` limit from the default `1024` to `65536+` on WebSocket nodes.
* **Thundering Herd on Server Restart:** If 20,000 connected clients disconnect simultaneously during a WebSocket server deploy and reconnect in the exact same millisecond—flooding PHP-FPM with channel authorization requests—they can overwhelm the backend. Always configure client reconnection with **Exponential Backoff + Jitter**.
