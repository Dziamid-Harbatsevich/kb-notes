---
title: "Case Study: Real-Time Chat & Presence System"
description: "Designing a messaging platform (like WhatsApp, Telegram, or Slack) introduces stateful bidirectional connections, strict per-conversation message ordering, grou"
tags: ["architecture", "system-design"]
tracked_components: ["postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Real-Time Chat & Presence System

Designing a messaging platform (like WhatsApp, Telegram, or Slack) introduces **stateful bidirectional connections**, **strict per-conversation message ordering**, **group fan-out**, and **reliable offline delivery**.

---

## Requirements & Capacity Estimation

* **Functional:** 1:1 direct messaging, group chats (up to 500 members), delivery receipts (`Sent`, `Delivered`, `Read`), online/last-seen presence, and offline push notifications.
* **Scale:** `50M` DAU; `5B` messages/day (\(\approx \mathbf{58\,000\text{ messages/sec}}\) average, **150,000+ msg/sec** peak); `20M` concurrent active WebSocket connections.
* **Storage:** `5B messages/day × 200 bytes` \(\approx \mathbf{1\text{ TB/day}}\) (≈ 1.8 PB over 5 years) \(\implies\) requires a write-optimized **LSM-Tree** store (`Cassandra`, `ScyllaDB`, or `DynamoDB`).

---

## High-Level Stateful WebSocket Architecture

Unlike stateless HTTP services, WebSocket servers hold persistent TCP sockets in RAM (`~20 KB` kernel/app memory per connection \(\implies 20\text{M connections} \approx 400\text{ GB RAM}\) across `~200` gateway nodes with 100k connections each).

```text
[ Sender App ] ══(WSS)══► [ Chat Gateway #1 ]
                                 │
                   1. Persist & Assign ID (Snowflake)
                                 ▼
                  [ Message Service ] ──► [ ScyllaDB / Cassandra ]
                          │
            2. Lookup Recipient Gateway via Redis
                          ▼
                  [ Session Registry (Redis) ]  (user_42 -> gateway_node_7)
                          │
         ┌────────────────┴────────────────┐
         ▼ (Online)                        ▼ (Offline)
[ Chat Gateway #7 ] ══(WSS)══► [ Recipient ]   [ Push Queue (Kafka) ] ──► [ APNs / FCM ]
```

---

## Core Deep-Dive Challenges & Solutions

### 1. Causal Message Ordering (Without Wall-Clock Skew)
* **Problem:** Two users send messages at nearly the same instant, or a sender's two rapid messages hit different gateway threads—relying on client timestamps causes messages to render out of order.
* **Solution:**
  * Assign a **per-conversation monotonically increasing sequence number (`seq_id`)** (generated via a partitioned sequencer or Snowflake/HLC timestamp scoped to `conversation_id`).
  * Clients sort messages strictly by `(conversation_id, seq_id)` and detect gaps (e.g., receiving `seq_id = 105` after `103` triggers an immediate sync request for `104`).

### 2. Idempotency & At-Least-Once Delivery
* Clients attach a client-generated **`client_msg_id` (UUIDv7)** to every outgoing message. If a mobile client loses cellular signal before receiving the server `ACK` and retries sending, the Message Service deduplicates via `(conversation_id, client_msg_id)` so the recipient never sees duplicate messages.

### 3. Group Chat Fan-Out (Small vs. Large Channels)
* **Small Groups (< 500 members):** When a message arrives, the **Group Fan-Out Worker** reads the member list from cache, queries the Session Registry for online members' gateway nodes, and pushes the message to each active gateway; offline members receive APNs/FCM push notifications and pull missed messages via `GET /messages?after_seq_id=...` upon reconnect.
* **Massive Broadcast Channels (100k+ subscribers):** Switch from push fan-out to **pull/pub-sub subscription** on active regional edge brokers so a single post does not trigger 100k individual session lookups.

### 4. Presence & Heartbeat Thundering Herd Prevention
* Clients send lightweight WebSocket `PING` heartbeats every `30 seconds`. The gateway updates `SET presence:{user_id} online EX 45` in Redis.
* **Preventing Fan-Out Storms on Reconnect:** If a user with 1,000 friends toggles Airplane Mode repeatedly, broadcasting status changes to all 1,000 friends creates massive traffic. Instead, presence updates are **pulled lazily** only for users currently visible in the open chat list, and disconnect broadcasts are debounced by `5–10 seconds`.
