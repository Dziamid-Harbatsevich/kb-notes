---
title: "Cross-Domain Authentication & Perimeter Security"
description: "Securing a decoupled architecture where the presentation UI (app.com), transactional API (https://app.com), and CMS (https://app.com) run on distinct subdomains"
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Cross-Domain Authentication & Perimeter Security

Securing a decoupled architecture where the presentation UI (`app.com`), transactional API (`https://app.com`), and CMS (`https://app.com`) run on distinct subdomains requires aligning browser cookie policies, CSRF protection, and edge security headers.

---

## Same-Root Subdomain Cookie Topology (Laravel Sanctum)

Storing JWTs in `localStorage` exposes user sessions to any Cross-Site Scripting (XSS) vulnerability on the page. Placing all services under a single root domain (`*.app.com`) allows **Laravel Sanctum** to use encrypted, **`HttpOnly`**, **`Secure`**, **`SameSite=Lax`** session cookies seamlessly across subdomains.

### Laravel Environment Configuration (`backend-api/.env`)
```dotenv
APP_URL=http://app.test
FRONTEND_URL=http://app.test

# Scopes the session cookie to the parent domain (.app.test) so both app.test and api.app.test share it
SESSION_DOMAIN=.app.test
SESSION_SECURE_COOKIE=true
SESSION_SAME_SITE=lax

# Whitelists stateful SPA origins for Sanctum cookie authentication
SANCTUM_STATEFUL_DOMAINS=app.test,localhost:3000

# Authorizes cross-origin browser requests with credentials
CORS_ALLOWED_ORIGINS=http://app.test
```

### SPA Authentication Handshake Flow
1. **CSRF Initialization:** Before submitting credentials, the Next.js client calls `GET https://app.com` with `credentials: 'include'`. Laravel sets an encrypted `XSRF-TOKEN` cookie scoped to `.app.com`.
2. **Login Mutation:** Next.js sends `POST https://app.com` with `credentials: 'include'` and attaches the decrypted `X-XSRF-TOKEN` header.
3. **Authenticated Requests:** Laravel validates the CSRF token, issues an `HttpOnly` `laravel_session` cookie, and authenticates all subsequent API calls automatically without exposing tokens to JavaScript.

---

## Defense-in-Depth Perimeter Security

| Layer | Security Control | Implementation Rule |
| :--- | :--- | :--- |
| **Browser Edge (Next.js / Cloudflare)** | **Content Security Policy (CSP)** | Enforce strict `default-src 'self'`, `script-src` with cryptographic nonces, and `connect-src 'self' https://app.com` to neutralize XSS payloads. |
| **Reverse Proxy (Nginx / Cloudflare)** | **Trusted Proxies & Headers** | Configure Laravel's `TrustProxies` middleware strictly with Cloudflare/Nginx CIDR ranges (never `*`) to prevent `X-Forwarded-For` spoofing and Host Header Injection. |
| **CMS Perimeter (`https://app.com`)** | **Endpoint Hardening** | Block `/xmlrpc.php` and `/wp-json/wp/v2/users` enumeration at the edge; enforce `DISALLOW_FILE_EDIT` and `DISALLOW_FILE_MODS` in production. |
| **Server-to-Server (Next.js BFF / Laravel)** | **SSRF Prevention** | When fetching external webhooks or media URLs, validate resolved IPs against private/loopback/link-local CIDRs (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`). |
