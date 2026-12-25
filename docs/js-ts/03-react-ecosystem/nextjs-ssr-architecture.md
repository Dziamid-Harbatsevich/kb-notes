---
title: "Next.js, Astro (Islands Architecture), and Rendering Strategies (SSR/SSG/RSC)"
description: "Comparing CSR, SSR, SSG, and ISR rendering models alongside Next.js 15/16 App Router (RSC, Server Actions, 'use cache', Turbopack), Hydration Mismatch debugging, and Astro Islands."
tags: ["js", "ts", "react-ecosystem"]
tracked_components: ["nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Next.js, Astro (Islands Architecture), and Rendering Strategies (SSR/SSG/RSC)

Selecting the right rendering strategy directly governs SEO indexing, Largest Contentful Paint (LCP), Node.js/BFF server load, and client-side interactivity.

---

## Rendering Strategy Comparison: CSR vs SSR vs SSG vs ISR

| Strategy | Where & When HTML Is Generated | Pros | Cons & Trade-Offs |
| :--- | :--- | :--- | :--- |
| **CSR (Client-Side Rendering)** | In the user's browser by executing a JS bundle (classic Vite SPA). | Zero server rendering load; instant client-side transitions after initial load. | Poor SEO without prerendering; slow blank screen on low-end devices (high LCP). |
| **SSR (Server-Side Rendering)** | On the server (Node.js / Edge) **on every incoming HTTP request**. | Always fresh data; strong SEO; fast First Contentful Paint (FCP). | Higher TTFB and server CPU load; requires client-side Hydration. |
| **SSG (Static Site Generation)** | Once at build time (`next build` / `astro build`) into static HTML files on a CDN. | Instant TTFB (< 20 ms from edge CDN), maximum fault tolerance. | Full site rebuild on content changes (impractical for millions of dynamic pages). |
| **ISR (Incremental Static Regeneration)** | Static HTML served from CDN, revalidated in the background via timer (`revalidate: 60`) or webhook (`revalidateTag`). | Static speed + fresh data without full site rebuilds. | The first visitor after TTL expiration may briefly see stale content (Stale-While-Revalidate). |

---

## Next.js App Router: React Server Components (RSC) and Server Actions

In modern Next.js (App Router), components default to **Server Components (RSC)**:

1. **React Server Components (RSC):**
   * Execute **exclusively on the server** (never re-render in the browser).
   * Query databases, Redis, internal microservices, and read server secrets directly without building an intermediate REST API.
   * **Zero client JS bundle cost:** Markdown parsers, date formatters, or validation libraries imported solely inside Server Components are never shipped to the browser.
   * *Constraints:* Cannot use `useState`, `useEffect`, browser globals (`window`), or DOM event handlers (`onClick`).
2. **Client Components (`'use client'`):**
   * Interactive components using React hooks and event listeners.
   * **Architectural Rule (Leaf Nodes):** Push `'use client'` boundaries as far down the component tree as possible toward interactive leaves (buttons, forms, modals), passing Server Components inside Client Components via the `children` prop.
3. **Server Actions (`'use server'`):**
   * Async server functions for data mutations (form submissions, order creation) that Next.js compiles into secured POST endpoints integrated with `revalidatePath()` / `revalidateTag()` to refresh on-screen cache in a single network round-trip.
4. **Streaming SSR (`<Suspense>`):**
   * Immediately flushes the page shell (header, navigation, skeletons) to the browser and streams heavy sections (recommendations, reviews) over a single HTTP connection as database queries resolve.
5. **Next.js 15 / 16 Caching Model & Turbopack:**
   * Unlike Next.js 13–14 (where `fetch` and GET route handlers cached implicitly by default), starting in Next.js 15 **requests are uncached by default (`no-store`)**—caching is strictly explicit (*opt-in*).
   * The **`'use cache'`** directive (paired with `cacheLife('hours')` and `cacheTag('products')`) caches not only HTTP fetches but entire Server Components or database query functions with surgical invalidation via `revalidateTag()`.
   * **Turbopack** (written in Rust) replaces Webpack as the default bundler engine for `next dev` and `next build`.

### Diagnosing & Fixing Hydration Mismatches in SSR

* **Root Cause:** HTML rendered on the server during SSR diverges from the initial client render pass in the browser (e.g., reading `window.innerWidth`, `localStorage` cart state, or locale-dependent date formatting without a pinned timezone).
* **Fixes:**
  1. **HTTP Cookies as Shared Source of Truth:** Store personalized context (selected city, currency, cart session ID) in Cookies so the SSR server reads them from request headers and renders identical HTML to the client.
  2. **Deferred Client-Only Rendering:** Move browser-API-dependent logic into `useEffect` and render a neutral skeleton/placeholder during the initial render pass.

---

## Islands Architecture: Astro, Nuxt, and React Router

* **[Astro](https://astro.build) (Islands Architecture):**
  * Ideal for content sites, landing pages, blogs, documentation, and e-commerce storefronts where 90% of the page is static.
  * Astro renders pages to pure HTML with **0 KB of JavaScript by default**, hydrating interactive widgets (cart drawer, carousel, search bar) as isolated islands (`client:load`, `client:visible`, `client:idle`) built with React, Vue, or Svelte.
* **Comparable Frameworks in Other Ecosystems:**
  * **Nuxt 3 (Vue):** File-based routing, hybrid rendering (`routeRules` configuring SSR/SSG/CSR per route), and the Nitro server engine.
  * **React Router v7 (formerly Remix):** Built on standard Web Platform APIs (`Request`/`Response`, native `<form>`), parallel route `loader`s, and `action` mutations without complex implicit cache magic.
