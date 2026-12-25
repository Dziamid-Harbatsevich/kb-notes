---
title: "Frontend Architecture (FSD), Storybook, and Core Web Vitals"
description: "Organizing large frontend codebases with Feature-Sliced Design (FSD), Storybook design systems, Critical Rendering Path, Core Web Vitals (LCP, INP, CLS), and browser workers."
tags: ["js", "ts", "architecture-practice"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Frontend Architecture (FSD), Storybook, and Core Web Vitals

Senior Frontend / FullStack interviews evaluate not only framework syntax, but also your ability to structure large codebases so teams ship independently without cross-coupling while keeping the UI fast and responsive.

---

## Feature-Sliced Design (FSD) & Monorepos

Grouping files strictly by technical role (`components/`, `hooks/`, `stores/`, `api/`) in large SPAs quickly tangles into cyclic cross-imports. The modern modular frontend standard is **[Feature-Sliced Design (FSD)](https://feature-sliced.design)**:

### Seven FSD Layers (Strict Top-Down Import Rule)

An upper layer may import **only** from layers below it (upward imports or cross-imports between slices on the same layer are forbidden and enforced by `@feature-sliced/steiger`):

1. **`app/`:** Application initialization, routing, global providers, global styles, and MobX/Query client setup.
2. **`processes/`:** *(deprecated layer)* Multi-page cross-cutting flows (such as complex checkout wizards).
3. **`pages/`:** Composes widgets and features into route screens (`OrderPage`, `ProfilePage`).
4. **`widgets/`:** Self-contained macro UI blocks (`Header`, `OrderSummaryCard`, `ProductCatalogGrid`).
5. **`features/`:** Reusable user business actions delivering direct value (`AddToCartButton`, `AuthByEmailForm`, `ApplyPromoCode`).
6. **`entities/`:** Domain business entities (`User`, `Product`, `Order`)—models, stores, entity cards, and API methods.
7. **`shared/`:** Reusable infrastructure code with zero domain coupling (`shared/ui` UI kit, `shared/api` HTTP client, `shared/lib` helpers).

* **Slice Public API:** Each slice exports only what is explicitly re-exported from its `index.ts`—internal slice modules remain encapsulated against deep imports.
* **Monorepos (Turborepo / Nx + pnpm workspaces):** Co-locate web apps (Next.js/React), mobile apps (Expo), shared UI kits (`@org/ui`), and shared API contracts (`@org/contracts`) with cached builds and tests.

---

## Design Systems, Storybook, and Accessibility (a11y)

* **[Storybook](https://js.org):** Isolated sandbox for developing, documenting, and visually testing UI components decoupled from backend state and business logic (verifying every button/form state: `loading`, `error`, `disabled`, long text overflow, RTL).
* **Design Tokens:** Single source of truth for colors, spacing, and typography (synced Figma -> JSON -> CSS Custom Properties `--color-bg-primary`).
* **Accessibility (a11y) & WCAG:** Semantic HTML (`<button>`, `<label for>`), accurate `aria-*` attributes (`aria-expanded`, `aria-live` for toast notifications), modal focus management (`Focus Trap`), and color contrast compliance.

---

## Critical Rendering Path (CRP) & Core Web Vitals (LCP, INP, CLS)

### How the Browser Renders a Frame (Critical Rendering Path)

```text
HTML ──► DOM Tree ───┐
                     ├──► Render Tree ──► Layout (Reflow) ──► Paint (Repaint) ──► Composite (GPU)
CSS  ──► CSSOM Tree ─┘
```
* **Layout (Reflow):** Computes element geometry and positions (triggered by mutating `width`, `height`, `top`, `left`, or reading `offsetHeight` immediately after a DOM write—*Forced Synchronous Layout*). Most expensive pipeline step!
* **Paint (Repaint):** Rasterizes pixels (colors, shadows, borders).
* **Composite (GPU):** Composites layers on the GPU. Animating **`transform`** and **`opacity`** runs **strictly in the Composite stage**, bypassing Layout and Paint to sustain smooth 60–120 FPS.

### Three Core Web Vitals Metrics

| Metric | What It Measures | Target Threshold | How to Optimize |
| :--- | :--- | :---: | :--- |
| **LCP** *(Largest Contentful Paint)* | Render time of the largest visible viewport element (hero banner, H1 heading). | **< 2.5 s** | Preload hero assets (`<link rel="preload" fetchpriority="high">`), serve **WebP/AVIF**, use SSR/SSG, eliminate render-blocking `<script>` tags in `<head>`. |
| **INP** *(Interaction to Next Paint)* | Interface responsiveness (latency from click/keypress to next painted frame; replaced FID). | **< 200 ms** | Break up **Long Tasks (> 50 ms)** via `scheduler.yield()` / `setTimeout`, use `useTransition`, and apply **List Virtualization (Windowing — `@tanstack/react-virtual`)**: for 1,000+ SKU catalogs or long order histories, mount only visible viewport rows plus a small overscan buffer (20–30 DOM nodes instead of tens of thousands), slashing Layout/Paint cost to keep INP < 200 ms. |
| **CLS** *(Cumulative Layout Shift)* | Visual stability (unexpected layout jumps as images, fonts, and banners load). | **< 0.1** | Always declare explicit `width` and `height` (or `aspect-ratio`) on `<img>` and video elements, reserve skeleton/ad slot dimensions, and configure `font-display: swap` with `size-adjust`. |

---

## Browser Workers, Service Workers, and Client Storage

### 1. Web Workers vs Service Workers
* **Web Worker (`new Worker(...)`):** Dedicated OS thread for offloading CPU-heavy tasks (parsing large CSV/JSON files, cryptography, `OffscreenCanvas` rendering) off the UI main thread. Communicates via `postMessage()`; transfer large byte buffers with zero memory copying via **Transferable Objects** (`ArrayBuffer`).
* **Service Worker:** Programmable network proxy sitting between the browser and network (runs even when tabs are closed). Powers **Offline-first** PWAs, background sync, and Web Push.
  * *Lifecycle:* `register` -> `install` (precaching static assets into Cache API) -> `waiting` (waits for existing tabs to close or `self.skipWaiting()`) -> `activate` (`clients.claim()`).
  * *Caching Strategies:* **Cache First** (hashed fonts and icons), **Network First** (fresh API payloads with offline cache fallback), **Stale-While-Revalidate** (instant cached response + background refresh).

### 2. Browser Client Storage Comparison

| Storage | Capacity | Access (Sync / Async) | Data Types & Intended Use |
| :--- | :--- | :---: | :--- |
| **`localStorage` / `sessionStorage`** | ~5–10 MB | Synchronous (blocks main thread!) | Strings (`string`) only. UI theme preferences, drafts (never store auth tokens due to XSS!). |
| **IndexedDB** | Hundreds of MB – GB (disk-quota bound) | Asynchronous (transactional NoSQL DB) | Structured JS objects, `Blob`, `File`, and secondary indexes. Offline storage for complex SPAs. |
| **Cache API** | Tens/hundreds of MB | Asynchronous | `Request -> Response` pairs. Used by Service Workers to store HTTP responses and static assets. |
