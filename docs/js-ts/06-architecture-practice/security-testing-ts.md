---
title: "Security (XSS, Cookies, Zod) and Testing in JS/TS"
description: "Protecting user sessions from XSS and CSRF with HttpOnly SameSite cookies, CSP, DOMPurify, runtime contract validation via Zod/Valibot, and the Vitest/RTL/MSW/Playwright pyramid."
tags: ["js", "ts", "architecture-practice"]
tracked_components: ["nodejs", "typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Security (XSS, Cookies, Zod) and Testing in JS/TS

Senior-level interviews evaluate your ability to protect user sessions against XSS and CSRF, validate API contracts at the network boundary, and design a reliable automated testing pyramid.

---

## Frontend & BFF Security

### 1. Token Storage: `localStorage` vs `HttpOnly` Cookies
* **Why `localStorage` Is Unsafe for Access/Refresh Tokens:** Any JavaScript running on the page (including an XSS vulnerability or a compromised third-party analytics script) has full read access to `localStorage.getItem('token')` and can exfiltrate tokens.
* **Security Standard (BFF + Cookies):** Store session identifiers or Refresh Tokens inside cookies configured with **`HttpOnly`** (inaccessible to `document.cookie`), **`Secure`** (HTTPS-only), and **`SameSite=Lax`** (or `Strict`—mitigating CSRF).

### 2. Defending Against XSS, CSP, and Prototype Pollution
* **XSS (Cross-Site Scripting):** React and Vue auto-escape interpolated strings by default, whereas `dangerouslySetInnerHTML` and `v-html` open script-injection vectors. Always sanitize user-supplied HTML with **[DOMPurify](https://github.com)** before rendering.
* **CSP (Content Security Policy):** Configure HTTP headers such as `Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-...'` to block inline script execution and unauthorized external origins even if an XSS vector slips into markup.
* **Prototype Pollution (Browser & Node.js):** Polluting `Object.prototype` via unsafe deep-merges of untrusted JSON (`{"__proto__": {"isAdmin": true}}`). Mitigate by using `Object.create(null)` for lookup maps, `Map`, or strict schema validation.

---

## Runtime Contract Validation at the Network Boundary (Zod / Valibot)

TypeScript checks types **exclusively at compile time**—if a backend changes a field shape or returns `null` instead of an array, compile-time types offer zero runtime protection. Validate untrusted network responses with **Zod** or lightweight tree-shakable **[Valibot](https://valibot.dev)**:

```ts
import { z } from 'zod';

// Single source of truth: runtime validation schema + inferred TypeScript type!
const OrderSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['pending', 'paid', 'cancelled']),
  amountMinor: z.number().int().nonnegative(),
  items: z.array(z.object({ sku: z.string(), qty: z.number().positive() })).min(1),
});

export type Order = z.infer<typeof OrderSchema>;

export async function fetchOrder(id: string): Promise<Order> {
  const res = await fetch(`/api/v1/orders/${id}`);
  const rawData: unknown = await res.json();
  // Throws a structured ZodError if the API response violates the contract
  return OrderSchema.parse(rawData);
}
```

---

## Frontend & Node.js Testing Pyramid

```text
          ▲
         / \         E2E (Playwright) — 10%: critical business flows in real browsers
        /───\
       /     \       Integration (React Testing Library + MSW) — 30%: components + mocked network
      /───────\
     /         \     Unit & Static (Vitest + TypeScript + ESLint) — 60%: stores, utilities, hooks
    /───────────\
```

1. **Unit Tests ([Vitest](https://vitest.dev)):** Instant startup (native ESM and TypeScript support powered by Vite) for testing pure functions, MobX/Zustand stores, and custom hooks.
2. **Integration Tests ([React Testing Library](https://testing-library.com) + [MSW](https://mswjs.io)):**
   * **Core RTL Principle:** Test the application the way a real user interacts with it (`getByRole('button', { name: 'Pay now' })`, `userEvent.click()`), rather than internal implementation details (`state` or CSS class names).
   * **MSW (Mock Service Worker):** Intercepts outbound `fetch` / `axios` requests at the Service Worker / Node.js network layer without stubbing your HTTP client code.
3. **E2E Tests ([Playwright](https://playwright.dev)):** End-to-end user journeys across Chromium, Firefox, and WebKit with auto-waiting locators, step tracing (`Trace Viewer`), and visual screenshot diffs.
