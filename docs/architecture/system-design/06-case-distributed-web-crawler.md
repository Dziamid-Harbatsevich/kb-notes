---
title: "Case Study: Distributed Web Crawler & Search Indexing"
description: "Designing a large-scale web crawler (for search engines, price aggregators, or AI RAG corpus ingestion) tests distributed queue scheduling, politeness rate-limi"
tags: ["architecture", "system-design"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Distributed Web Crawler & Search Indexing

Designing a large-scale web crawler (for search engines, price aggregators, or AI RAG corpus ingestion) tests **distributed queue scheduling, politeness rate-limiting per host, probabilistic deduplication at scale, and fault-tolerant HTML parsing**.

---

## Requirements & Capacity Estimation

* **Functional:** Crawl `1B` web pages per month starting from seed URLs, extract text and outgoing links, respect `robots.txt` and crawl-delay politeness rules, and avoid infinite crawler traps.
* **Scale:** \(10^9\text{ pages} / (30 \times 10^5\text{ sec}) \approx \mathbf{400\text{ pages/sec}}\) average (`1,200 pages/sec` peak).
* **Storage:** Average compressed HTML page size `~100 KB` \(\implies 1\text{B} \times 100\text{ KB} = \mathbf{100\text{ TB/month}}\) stored in Object Storage (S3/MinIO) with metadata in a distributed KV store.

---

## High-Level Distributed Crawler Architecture

```text
[ Seed URLs ] ──► [ URL Frontier (Priority + Politeness Queues) ]
                           │
                           ▼ (Respects per-domain rate limit)
                  [ Distributed Fetcher Workers ] ◄──► [ DNS Cache & robots.txt Cache ]
                           │
                           ▼
                  [ Content Parser & Extractor ]
                     │                   │
       (Page Content)│                   │(Extracted Links)
                     ▼                   ▼
        [ SimHash Deduplicator ]   [ Bloom Filter (URL Seen?) ]
                     │                   │
                     ▼                   ▼
        [ Object Storage (S3) ]    [ Back to URL Frontier ]
```

---

## Deep-Dive Core Components

### 1. The URL Frontier (Priority + Politeness Architecture)
A naive single FIFO queue fails because millions of consecutive URLs belonging to `example.com` would cause thousands of workers to hammer one domain simultaneously (acting as a DDoS attack).
* **Front Queues (Prioritization):** Route URLs into priority buckets (`High`, `Medium`, `Low`) based on PageRank, domain authority, and update frequency.
* **Back Queues (Politeness Enforcement):** Maintain **one dedicated FIFO queue per domain/host** (`example.com`, `wikipedia.org`). A mapping table assigns each active host queue to a single worker thread at a time, enforcing a strict delay (`e.g., 1 request every 2 seconds per domain`) between consecutive fetches.

### 2. URL & Content Deduplication at Billion-URL Scale
* **URL Deduplication (Bloom Filter):** Storing `10B` visited URLs (`~100 bytes` each) in a hash set requires `1 TB` of RAM. A **Bloom Filter** (probabilistic bit array with $k$ hash functions) stores `10B` URLs with a `< 0.1%` false-positive rate in **~18 GB of RAM** (with zero false negatives—never re-crawls an unseen URL).
* **Near-Duplicate Content Detection (SimHash / MinHash):** Many distinct URLs serve identical content (mirrors, session ID query params, print views). Compute a 64-bit **SimHash** fingerprint of extracted text; if the **Hamming distance** between two documents' fingerprints is $\le 3$ bits, skip indexing the duplicate.

### 3. Defense Against Crawler Traps & Malicious Payloads
* **Infinite Calendar / Dynamic Query Traps:** Dynamically generated URLs (`/calendar/2099/12/31` or endless query permutations `?sort=a&filter=b&...`) can trap crawlers infinitely. Enforce maximum URL length (`2,048` chars), maximum directory depth, and per-domain crawl quotas.
* **DNS Resolution Bottleneck:** Standard `getaddrinfo()` blocks OS threads and limits throughput. Run a local caching DNS resolver (`Unbound` / `CoreDNS`) on every crawler node.
