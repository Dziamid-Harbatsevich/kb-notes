---
title: "Case Study: Social News Feed & Timeline (Hybrid Fan-Out)"
description: "Designing a personalized social news feed (like X/Twitter, Instagram, or LinkedIn) centers on solving the asymmetric Fan-Out Problem: distributing a single post"
tags: ["architecture", "system-design"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Social News Feed & Timeline (Hybrid Fan-Out)

Designing a personalized social news feed (like X/Twitter, Instagram, or LinkedIn) centers on solving the asymmetric **Fan-Out Problem**: distributing a single post from an author to millions of followers while keeping feed read latency under **100 ms (`p99`)**.

---

## Requirements & Back-of-the-Envelope Estimation

* **Functional:** Users publish posts (text, media links), follow/unfollow other users, and view a reverse-chronological (or ranked) home timeline.
* **Scale:** `100M` DAU; `20M` new posts/day (`~230 posts/sec` average, `~1,000 posts/sec` peak); each user checks their feed `5 times/day` (`500M` feed reads/day \(\approx \mathbf{5\,800\text{ reads/sec}}\) average, **15,000+ RPS** peak).
* **Social Graph Skew:** Average user has `200` followers, while celebrity accounts have `10M–50M+` followers.

---

## Fan-Out on Write (Push) vs. Fan-Out on Read (Pull)

| Dimension | Fan-Out on Write (Push Model) | Fan-Out on Read (Pull Model) |
| :--- | :--- | :--- |
| **How It Works** | When User A publishes a post, async workers immediately push `(post_id, timestamp)` into the precomputed Redis timeline list of **every follower**. | Feeds are computed dynamically at read time by querying posts from all accounts the user follows and merging them (`K-way merge`). |
| **Read Latency** | **Ultra-fast O(1) (`< 10 ms`)** — reads directly from a pre-materialized Redis list (`LRANGE`). | **Slow O(K) (`200–800 ms`)** — requires querying K followees and sorting at read time. |
| **Write Amplification** | **Severe for celebrities** — one post by an account with 20M followers triggers 20M Redis writes (**Hotspot / Celebrity Problem**). | **Zero write amplification** — publishing a post is a single database insert. |
| **Wasted Work** | Pushes updates to inactive users who rarely open the app. | Computes feeds only for active users currently requesting their timeline. |

---

## The Hybrid Fan-Out Architecture (Production Standard)

Modern platforms combine both models based on follower count thresholds (e.g., `followers > 10,000`):

```text
[ Author Publishes Post ] ──► [ Post Service ] ──► [ Primary DB (Posts) ]
                                    │
                                    ▼ (Async Event via Kafka)
                          [ Fan-Out Coordinator ]
                             │               │
      (Regular User < 10k)   │               │   (Celebrity >= 10k)
                             ▼               ▼
              [ Fan-Out Workers ]      [ Skip Push! Keep in Celebrity Cache ]
                     │                                   │
                     ▼                                   │
        [ Redis Precomputed Feeds ]                      │
        (feed:{user_id} -> ZSET/List)                    │
                     │                                   │
                     └───────────────┬───────────────────┘
                                     ▼ (Merged on Read!)
                     [ Feed Reader Service ] ──► [ Hydrate Post Details ] ──► [ Client ]
```

### How Read-Time Merging Works
1. When User X opens their feed, the **Feed Reader Service** fetches the top 50 `post_id`s from User X's precomputed Redis feed (`feed:{user_id}`).
2. Simultaneously, it checks which **celebrity accounts** User X follows (usually a tiny subset, e.g., 5–15 accounts) and fetches their recent posts from a dedicated in-memory **Celebrity Posts Cache**.
3. The service merges both sorted lists in memory, deduplicates, applies ML ranking if required, and hydrates full post objects (`text`, `media_urls`, `author_profile`, `like_counts`) via batch lookups (`MGET` / DataLoader).

---

## Deep-Dive Optimizations

1. **Storing Only IDs in Feed Caches:**
   * Never store full JSON post payloads inside millions of follower lists—store only lightweight `(post_id, created_at)` pairs (`16 bytes` per entry). Storing `1,000` post IDs per active user for `100M` DAU takes $100\text{M} \times 1\,000 \times 16\text{ bytes} \approx \mathbf{1.6\text{ TB RAM}}$ across a Redis cluster, and editing/deleting a post only requires updating the single canonical post record.
2. **Inactive User Pruning:**
   * Fan-out workers check a lightweight `last_active_at` bitmap/cache and skip pushing to users inactive for > 30 days; if an inactive user returns, their feed is rebuilt on demand via the Pull path.
3. **Cursor-Based Pagination:**
   * Because new posts continuously arrive at the top of a timeline, offset pagination (`LIMIT 20 OFFSET 20`) causes duplicate items. Always paginate using a cursor `(created_at, post_id) < (:cursor_ts, :cursor_id)`.
