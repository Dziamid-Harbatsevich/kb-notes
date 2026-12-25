---
title: "Case Study: AI Inference Gateway & Distributed RAG Platform"
description: "Designing a multi-tenant AI Inference Gateway and Retrieval-Augmented Generation (RAG) platform requires solving token-based capacity throttling, semantic cachi"
tags: ["architecture", "system-design"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: AI Inference Gateway & Distributed RAG Platform

Designing a multi-tenant AI Inference Gateway and Retrieval-Augmented Generation (RAG) platform requires solving **token-based capacity throttling**, **semantic caching**, **KV-cache-aware GPU routing**, and **low-latency hybrid vector/lexical retrieval**.

---

## Requirements & Capacity Estimation

* **Functional:** Unified OpenAI-compatible API gateway routing requests across multiple LLM providers/self-hosted GPU clusters (`vLLM` / `TensorRT-LLM`), streaming responses via SSE, semantic caching, and enterprise document RAG ingestion/querying.
* **Scale:** `5M` DAU; `50M` inference requests/day (\(\approx \mathbf{580\text{ RPS}}\) average, `2,000 RPS` peak); average prompt `1,500 tokens`, average completion `500 tokens` (\(\approx \mathbf{1.16\text{M tokens/sec}}\) average, `4M tokens/sec` peak).
* **Vector Index Footprint:** `500M` document chunks × `1536` float32 dimensions (`6 KB` raw, `~1.5 KB` with Scalar/Product Quantization) ≈ **750 GB – 3 TB** across sharded vector nodes.

---

## High-Level AI Gateway & RAG Architecture

```text
[ Client App ] ──(SSE Stream)──► [ AI Inference Gateway ]
                                       │
                  ┌────────────────────┼────────────────────┐
                  ▼ (1. Quota Check)   ▼ (2. Cache Lookup)  ▼ (3. Context Retrieval)
        [ Redis Token Limiter ]  [ Semantic Cache ]   [ Hybrid RAG Service ]
         (TPM & RPM Windows)      (Qdrant / Redis)      ├─► Dense Vector (HNSW)
                                                        └─► Sparse BM25 (OpenSearch)
                                       │
                                       ▼ (4. Prefix-Affinity Routing)
                              [ vLLM / GPU Worker Pool ]
                              (Shared System-Prompt KV Cache)
```

---

## Deep-Dive Core Mechanics

### 1. Token-Based Rate Limiting (RPM & TPM)
* Standard HTTP rate limiting (`requests/min`) fails for LLMs because a single 100K-token prompt consumes 1,000x more GPU compute than a 100-token prompt.
* **Two-Phase Token Bucket (Reserve & Reconcile):**
  1. **Pre-Flight Estimation:** Before forwarding the request, estimate input tokens (`len(text) / 4`) + `max_tokens` reservation and deduct atomically via a Redis Lua Token Bucket (`TPM` — Tokens Per Minute).
  2. **Post-Stream Reconciliation:** Once the LLM finishes streaming, read exact `usage.total_tokens` from the final SSE chunk and refund any unused reserved tokens back to the tenant's bucket.

### 2. Semantic Caching (Cutting Latency & GPU Cost by 30–50%)
* Exact string matching misses semantically identical queries (*"How do I reset my password?"* vs. *"Forgot password steps"*).
* **Mechanics:** Compute a fast lightweight embedding (e.g., `bge-small` in `< 5 ms`) of the user's normalized prompt, query a low-latency vector store (`Redis VSS` / `Qdrant`), and if **cosine similarity $\ge 0.95$** (within the same tenant/permission scope), return the cached response immediately without invoking the LLM.

### 3. KV-Cache Prefix-Aware GPU Routing
* In transformer inference, computing the Key-Value (KV) attention matrices for long system prompts and RAG context (**Prefill Phase**) is heavily compute-bound.
* **Optimization:** Use **Consistent Hashing on the prompt prefix** (first 512–2,048 tokens) at the AI Gateway load balancer so requests sharing the same system prompt or RAG document hit the **exact same GPU worker** (`vLLM` Automatic Prefix Caching), reusing precomputed KV blocks in VRAM and cutting **Time-To-First-Token (TTFT)** by up to 80%.

### 4. Hybrid RAG Retrieval & Reciprocal Rank Fusion (RRF)
* **Ingestion Pipeline:** Async Kafka workers parse documents $\rightarrow$ semantic chunking (`512 tokens` with `15% overlap`) $\rightarrow$ generate dense embeddings + sparse lexical tokens $\rightarrow$ upsert into sharded Vector DB (`HNSW` index) and inverted index (`BM25`).
* **Query Pipeline:** Execute dense vector search and sparse keyword search in parallel, merge top-50 candidates using **Reciprocal Rank Fusion (RRF)**, and pass the top-10 pairs through a **Cross-Encoder Reranker** before injecting the top-5 chunks into the LLM prompt.
