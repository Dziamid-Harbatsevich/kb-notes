---
title: "Decomposition, API Gateway & Service Mesh"
description: "Transitioning from a monolith to microservices requires incremental migration strategies, clear edge aggregation boundaries, and explicit separation between ext"
tags: ["architecture", "theory", "microservices-resiliency"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Decomposition, API Gateway & Service Mesh

Transitioning from a monolith to microservices requires incremental migration strategies, clear edge aggregation boundaries, and explicit separation between external client-facing traffic (**North-South**) and internal service-to-service traffic (**East-West**).

---

## Incremental Decomposition: The Strangler Fig Pattern

Rewriting a large legacy monolith from scratch (*Big Bang Rewrite*) almost always fails due to shifting business requirements and parity gaps. Instead, use Martin Fowler's **Strangler Fig Pattern**:

1. **Intercept at the Edge:** Place an API Gateway or Reverse Proxy (Nginx, Envoy, Kong) in front of the legacy monolith.
2. **Extract One Bounded Context:** Build a new isolated service (e.g., `billing-service` in Go or `notification-service`) with its own database.
3. **Shadow & Canary Route:** Route matching paths (`/api/v2/billing/*`) to the new service while all remaining traffic continues hitting the legacy monolith.
4. **Sync via Anti-Corruption Layer (ACL) / CDC:** Keep legacy and new schemas synchronized asynchronously until legacy code paths can be safely deleted.

---

## Edge & Internal Routing: API Gateway vs. BFF vs. Service Mesh

```text
[ Mobile App ] ──► [ Mobile BFF ] ──┐
                                    ├──► [ API Gateway (North-South) ] ──► [ Service Mesh (East-West) ]
[ Web SPA ]    ──► [ Web BFF ]    ──┘      (Auth, Rate Limit, TLS)           (mTLS, Retries, Tracing)
```

| Component | Traffic Direction | Primary Responsibilities | What NOT to Put Here |
| :--- | :---: | :--- | :--- |
| **API Gateway** (Kong, Envoy, AWS API Gateway) | **North-South** (External clients $\rightarrow$ Cluster) | TLS termination, JWT/OAuth validation, global rate limiting, request routing, WAF. | Complex domain business logic or heavy multi-service payload orchestration. |
| **Backend-for-Frontend (BFF)** | **North-South** (Tailored per client type) | Aggregating multiple internal gRPC/REST calls into UI-specific payloads (e.g., lean payloads for Mobile vs. rich tables for Web), cookie management. | Shared core domain rules (keep BFF thin and focused on presentation shaping). |
| **Service Mesh** (Istio, Linkerd, Cilium) | **East-West** (Service $\leftrightarrow$ Service) | Zero-trust **mTLS** encryption, automated retries, circuit breaking, canary traffic splitting (`95% v1 / 5% v2`), and L7 telemetry without changing app code. | Business validation or external public ingress routing. |

### Sidecar vs. Ambient (Sidecarless) Service Mesh
* **Traditional Sidecar Model (Istio Classic / Linkerd):** Injects an Envoy proxy container into *every* Kubernetes pod, intercepting traffic via `iptables`. *Trade-off:* Adds ~50–100 MB RAM overhead per pod and extra network hops.
* **Ambient / eBPF Model (Istio Ambient / Cilium):** Moves L4 mTLS to a shared per-node daemon (`ztunnel` / eBPF kernel sockets) and deploys L7 Envoy proxies only for namespaces that require L7 policies—cutting memory overhead by 70–90%.

---

## Synchronous vs. Asynchronous Communication Trade-Offs

* **Synchronous (REST / gRPC):**
  * *Use when:* The caller immediately needs the result to proceed (e.g., validating a promo code at checkout, checking real-time user authentication).
  * *Risk:* Temporal coupling—if downstream Service B slows down, upstream Service A's worker threads block and fail (*Cascading Failure*).
* **Asynchronous (Kafka / RabbitMQ):**
  * *Use when:* Triggering side effects, cross-domain state propagation, or long-running jobs (sending receipts, updating search indexes, analytics).
  * *Benefit:* Decouples availability and absorbs traffic spikes via queue buffering (*Load Leveling*).
