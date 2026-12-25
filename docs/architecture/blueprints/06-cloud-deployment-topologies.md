---
title: "Cloud Deployment Topologies & Cloudflare Edge DNS"
description: "Choosing a hosting topology depends on SLA requirements, traffic predictability, and budget constraints. Below are two complete production blueprints for the 3-"
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "redis", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Cloud Deployment Topologies & Cloudflare Edge DNS

Choosing a hosting topology depends on SLA requirements, traffic predictability, and budget constraints. Below are two complete production blueprints for the 3-tier ecosystem.

---

## Topology Comparison: Managed Production vs. Zero-Cost Cloud

| Tier | Option A: Managed Production (High SLA) | Option B: Zero-Cost Cloud (MVP / Pet Project) |
| :--- | :--- | :--- |
| **1. Presentation (`app.com`)** | **Vercel Pro / CloudFront + ECS** (Global Edge CDN + ISR). | **Vercel Hobby Tier** (Unlimited bandwidth, static SSG/ISR on Edge). |
| **2. Core API (`https://app.com`)** | **Laravel Forge + VPS (Hetzner / DigitalOcean / AWS)** with Nginx + PHP-FPM / Octane + Redis. | **Render / Railway Free Tier** (Git-push deploys + UptimeRobot 14-min keep-alive ping on `/api/health`). |
| **3. Database (`MySQL 8.4`)** | **Managed RDS / DigitalOcean Managed DB** (Automated backups, read replicas, ProxySQL). | **Aiven / TiDB Cloud Free Tier** (Isolated 1 GB managed MySQL instance over TLS). |
| **4. Headless CMS (`https://app.com`)** | **Dedicated/Co-located Forge VPS** with Redis Object Cache. | **Oracle Cloud (OCI) Always-Free ARM Instance** (Ampere A1 compute running Docker/LAMP). |

---

## Architectural Trade-Offs of the Zero-Cost Topology

1. **Cold-Start Mitigation (Sleep Workaround):**
   * Free container runtimes (such as Render) spin down after 15 minutes of inactivity, causing a 15–30 second cold start on the next request. Scheduling an external HTTP monitor (e.g., UptimeRobot) to hit `GET /api/health` every 14 minutes keeps the container warm.
2. **Synchronous vs. Asynchronous Queues:**
   * Because free web tiers do not guarantee persistent 24/7 background worker processes (`php artisan queue:work`), set `QUEUE_CONNECTION=sync` for lightweight tasks or trigger `php artisan queue:work --stop-when-empty` via external scheduled cron webhooks.
3. **Decoupled Storage:**
   * Never store MySQL data inside an ephemeral free app container—always connect over TLS to an external free database tier (Aiven / TiDB Cloud) so container restarts never wipe state.

---

## Unified Edge Routing via Cloudflare DNS (Zero-Cost Glue)

Using **Cloudflare (Free Tier)** as the authoritative DNS manager binds disparate hosting providers under a single root domain (`yourdomain.com`), enabling free SSL/TLS certificates and same-root Sanctum session cookies.

*(Note: Use a registered domain or modern developer subdomains such as `DuckDNS`, `js.org`, or `is-a.dev`; legacy providers like Freenom are defunct).*

### Cloudflare DNS Record Matrix

```text
Type    Name    Target / Value                      Proxy Status        Purpose
─────────────────────────────────────────────────────────────────────────────────────────────────
CNAME   @       https://vercel-dns.com                Proxied (Orange)    Next.js Edge Frontend
CNAME   app     https://onrender.com       Proxied (Orange)    Laravel Transactional API
A       cms     <Oracle Cloud VPS Public IPv4>      DNS Only (Grey)     Headless WPGraphQL Origin
```

### Critical Cloudflare Operational Rules
* **SSL/TLS Encryption Mode (`Full (Strict)`):** Always set Cloudflare's SSL/TLS mode to **Full** or **Full (Strict)** when upstream origins (Vercel, Render, Nginx with Let's Encrypt) already terminate HTTPS—using *Flexible* mode causes infinite `301` redirect loops (`ERR_TOO_MANY_REDIRECTS`).
* **DNS-Only (`Grey Cloud`) on `cms`:** Disabling Cloudflare's HTTP proxy on the CMS subdomain avoids edge timeout limits and WAF false-positives on large `WPGraphQL` introspection queries while Next.js fetches data server-to-server.
