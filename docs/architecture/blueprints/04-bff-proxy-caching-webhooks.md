---
title: "BFF GraphQL Proxy, On-Demand ISR & Webhooks"
description: "Routing frontend data requests through a Backend-for-Frontend (BFF) pattern in Next.js eliminates browser Cross-Origin Resource Sharing (CORS) friction, hides i"
tags: ["architecture", "blueprints"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# BFF GraphQL Proxy, On-Demand ISR & Webhooks

Routing frontend data requests through a **Backend-for-Frontend (BFF)** pattern in Next.js eliminates browser Cross-Origin Resource Sharing (CORS) friction, hides internal WordPress infrastructure from public exposure, and enables granular edge caching.

---

## Dual Data-Fetching Topology in Next.js App Router

1. **Server Components (RSC) — Direct Internal Fetch:**
   * Public marketing pages, blog posts, and product landings fetch data directly from WordPress over the internal Docker/private network (`INTERNAL_WP_GRAPHQL_URL`), keeping CMS endpoints hidden from the browser.
2. **Client Components — Relative BFF Proxy (`/api/cms-graphql`):**
   * Interactive client widgets (live search, paginated archives, authenticated draft previews) call a relative same-origin route (`/api/cms-graphql`). Next.js forwards the GraphQL payload server-to-server, bypassing browser CORS preflight checks (`OPTIONS`) entirely.

---

## Server-Side GraphQL Proxy Route (`src/app/api/cms-graphql/route.ts`)

```typescript
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const wordpressEndpoint =
      process.env.INTERNAL_WP_GRAPHQL_URL || 'http://app.test';

    const authHeader = request.headers.get('authorization');

    const response = await fetch(wordpressEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeader ? { Authorization: authHeader } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000), // Prevent hanging Node.js workers on slow upstream
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Upstream CMS gateway error: ${response.statusText}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal proxy failure';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
```

---

## Universal Environment-Aware GraphQL Client (`src/utils/wp-client.ts`)

```typescript
interface GraphQLPayload {
  query: string;
  variables?: Record<string, unknown>;
  tags?: string[];
  revalidate?: number | false;
}

export async function fetchFromWordPress<TData>({
  query,
  variables,
  tags = ['wp-content'],
  revalidate = 3600,
}: GraphQLPayload): Promise<TData> {
  const isServer = typeof window === 'undefined';

  const targetUrl = isServer
    ? process.env.INTERNAL_WP_GRAPHQL_URL || 'http://app.test'
    : '/api/cms-graphql';

  const response = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    ...(isServer ? { next: { revalidate, tags } } : {}),
  });

  const json = await response.json();

  if (json.errors) {
    throw new Error(`GraphQL execution error: ${JSON.stringify(json.errors)}`);
  }

  return json.data as TData;
}
```

---

## Event-Driven Cache Invalidation (HMAC Webhooks + `revalidateTag`)

Instead of waiting 1 hour (`revalidate: 3600`) for published WordPress edits to appear on the frontend, trigger **On-Demand Incremental Static Regeneration (ISR)** via a cryptographically signed webhook:

1. **WordPress Publisher Hook (`save_post`):** Sends a `POST` request to `https://app.com` with payload `{"tag":"post:my-slug"}` and header `X-Webhook-Signature: sha256=<hmac>`.
2. **Next.js Revalidation Handler (`src/app/api/revalidate/route.ts`):** Verifies the signature using constant-time comparison (`crypto.timingSafeEqual`) to prevent timing attacks, then purges only the affected cache tag:

```typescript
import crypto from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-webhook-signature') || '';
  const secret = process.env.WP_WEBHOOK_SECRET || '';

  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  const sigBuffer = Buffer.from(signature);
  const expBuffer = Buffer.from(expected);

  if (sigBuffer.length !== expBuffer.length || !crypto.timingSafeEqual(sigBuffer, expBuffer)) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const { tag, immediate } = JSON.parse(rawBody) as { tag?: string; immediate?: boolean };
  if (tag) {
    // Next.js 16+ signature: 'max' serves stale content while regenerating in background;
    // { expire: 0 } forces immediate cache invalidation for critical updates (e.g., pricing/stock)
    revalidateTag(tag, immediate ? { expire: 0 } : 'max');
  }

  return NextResponse.json({ revalidated: true, tag });
}
```

---

## Editorial Draft Live-Preview Flow

To let WordPress editors preview unpublished drafts inside Next.js without exposing draft content publicly:
1. WordPress generates a short-lived signed preview URL: `https://app.com<token>&slug=new-article`.
2. Next.js validates the token, enables **Draft Mode** (`(await draftMode()).enable()` — sets an encrypted `HttpOnly` bypass cookie), and redirects to `/blog/new-article`.
3. When `draftMode().isEnabled` is `true`, `fetchFromWordPress` bypasses static cache (`cache: 'no-store'`) and attaches a WordPress Application Password / JWT `Authorization` header to fetch `status: DRAFT` nodes.
