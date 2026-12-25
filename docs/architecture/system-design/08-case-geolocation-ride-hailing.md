---
title: "Case Study: Geospatial Systems & Ride-Hailing (Uber / Yandex Go)"
description: "Designing a real-time proximity and dispatch service (like Uber, Yandex Go, or Wolt) requires indexing continuously moving coordinates in memory, executing fast"
tags: ["architecture", "system-design"]
tracked_components: ["postgres", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Geospatial Systems & Ride-Hailing (Uber / Yandex Go)

Designing a real-time proximity and dispatch service (like Uber, Yandex Go, or Wolt) requires indexing continuously moving coordinates in memory, executing fast radius/k-nearest-neighbor queries, and preventing double-booking of drivers.

---

## Requirements & Back-of-the-Envelope Estimation

* **Functional:** Active drivers broadcast GPS coordinates every `3–4 seconds`; riders view nearby drivers on a map and request a ride; dispatch matches the optimal nearby driver atomically.
* **Scale:** `1M` active drivers online simultaneously; `20M` daily riders.
* **Write QPS (Location Ingestion):** \(1\,000\,000\text{ drivers} / 4\text{ sec} = \mathbf{250\,000\text{ GPS updates/sec}}\) sustained!
* **Storage Footprint:** `1M drivers × 64 bytes` (`driver_id`, `lat`, `lon`, `h3_index`, `timestamp`, `status`) \(\approx \mathbf{64\text{ MB RAM}}\) — the entire active fleet's live state fits completely in RAM!

---

## Spatial Indexing Algorithms Compared

Querying `WHERE lat BETWEEN ... AND lon BETWEEN ...` in SQL scans two separate B-Tree indexes poorly. Geospatial systems project 2D `(lat, lon)` coordinates onto 1D space-filling curves or hierarchical grids:

| Spatial Index | Geometry & Mechanics | Strengths | Trade-Offs |
| :--- | :--- | :--- | :--- |
| **Geohash** | Recursively divides world map into rectangular grid cells encoded as Base32 strings (shared prefix = spatial proximity). | Simple prefix queries (`LIKE 'u9ed%'` or Redis `GEORADIUS` / `GEOSEARCH`). | **Edge & Pole Distortion:** Rectangular cells stretch near poles; two physically close points across a meridian boundary may share **zero prefix** (requires querying 8 neighboring cells). |
| **QuadTree** | Dynamically subdivides 2D space into 4 quadrants whenever a node exceeds K points (e.g., 500 drivers). | **Adapts to population density** (tiny cells in dense downtown Minsk, huge cells in rural areas). | In-memory pointer tree; slower to update at `250k writes/sec` due to frequent tree rebalancing/locking. |
| **Google S2** | Projects sphere onto a cube and maps cells along a **Hilbert Curve** into 64-bit integers. | Minimizes area distortion globally; fast integer range scans. | Square cells still have non-uniform distances from center to edges vs. corners. |
| **Uber H3** *(Modern Standard)* | Hierarchical **hexagonal** grid indexing the globe into 64-bit integer cell IDs across 16 resolutions. | **Uniform adjacency:** Every hexagon has **6 equidistant neighbors** (no corner distortion), making radius expansion (`kRing`) and surge-pricing zones mathematically clean. | Hexagons do not subdivide into exact smaller hexagons (minor parent-child area approximation). |

---

## High-Level Location Ingestion & Dispatch Architecture

```text
[ Driver App (GPS / 4s) ] ══(WSS/UDP)══► [ Location Ingestion Service ]
                                                │
                         ┌──────────────────────┴──────────────────────┐
                         ▼ (Hot Current State)                         ▼ (Async Audit/ML Stream)
            [ Redis GEO / Sharded In-Memory Grid ]              [ Apache Kafka ] ──► [ ClickHouse ]
            (Partitioned by City / H3 Resolution 4)
                         ▲
                         │ (Query H3 k-Ring cells)
[ Rider App ] ──► [ Dispatch & Matching Service ] ──(Atomic Lock)──► [ Driver App Offer ]
```

---

## Deep-Dive Core Mechanics

### 1. High-Throughput Location Ingestion (`250k writes/sec`)
* Persistent WebSocket/gRPC streams send compact binary/Protobuf GPS packets (`driver_id`, `lat`, `lon`, `heading`, `speed`).
* The ingestion service computes the driver's **H3 cell ID** (e.g., Resolution 8, `~0.7 km²`), updates the sharded in-memory spatial index (partitioned by `city_id` / region), and publishes raw telemetry asynchronously to Kafka for trip replay, ETA ML models, and billing audit.

### 2. K-Ring Radius Search & ETA Ranking
1. When a rider requests a car at `(lat, lon)`, the Dispatch Service computes the rider's H3 cell and expands outward in concentric rings (`gridDisk(originCell, k=2)` — center cell + 6 neighbors + 12 outer neighbors).
2. It collects all available drivers inside those cells (`~20–50` candidates) and passes them to an **ETA Service** (which computes actual road-network driving time using contraction hierarchies / OSRM rather than straight-line distance).

### 3. Atomic Driver Matching (Preventing Double Dispatch)
* Two concurrent riders might be matched to the exact same closest driver within milliseconds.
* **Solution:** Before sending a ride offer to `driver_42`, the Dispatch Service acquires a short-lived atomic lock in Redis (`SET driver_lock:42 {trip_id} NX PX 15000`). Only the winning trip transitions the driver's state to `OFFER_PENDING`; if the driver declines or times out after 15 seconds, the lock expires and the matcher moves to the next candidate.
