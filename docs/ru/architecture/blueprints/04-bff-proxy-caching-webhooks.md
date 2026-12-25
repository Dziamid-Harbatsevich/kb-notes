---
title: "BFF GraphQL Proxy, On-Demand ISR и Webhooks"
description: "Маршрутизация запросов данных фронтенда через паттерн Backend-for-Frontend (BFF) в Next.js устраняет проблемы с CORS и скрывает внутренний WordPress."
tags: ["architecture", "blueprints"]
tracked_components: ["redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# BFF GraphQL Proxy, On-Demand ISR и Webhooks

Маршрутизация запросов данных фронтенда через паттерн **Backend-for-Frontend (BFF)** в Next.js устраняет сложности с браузерным Cross-Origin Resource Sharing (CORS), скрывает внутреннюю инфраструктуру WordPress от публичного доступа и обеспечивает гранулярное edge-кэширование.

---

## Двойная топология получения данных в Next.js App Router

1. **Server Components (RSC) — прямой внутренний Fetch:**
   * Публичные маркетинговые страницы, статьи блога и продуктовые лендинги запрашивают данные напрямую из WordPress по внутренней сети Docker или приватной VPC (`INTERNAL_WP_GRAPHQL_URL`), оставляя эндпоинты CMS скрытыми от браузера.
2. **Client Components — относительный BFF Proxy (`/api/cms-graphql`):**
   * Интерактивные клиентские виджеты (живой поиск, пагинация архивов, авторизованный предпросмотр черновиков) вызывают относительный same-origin маршрут (`/api/cms-graphql`). Next.js пересылает GraphQL-payload в режиме server-to-server, полностью обходя браузерные CORS preflight-проверки (`OPTIONS`).

---

## Серверный маршрут GraphQL-прокси (`src/app/api/cms-graphql/route.ts`)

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

## Универсальный клиент GraphQL с учётом окружения (`src/utils/wp-client.ts`)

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

## Событийная инвалидация кэша (HMAC Webhooks + `revalidateTag`)

Вместо ожидания в течение 1 часа (`revalidate: 3600`), пока опубликованные правки в WordPress появятся на фронтенде, запускайте **On-Demand Incremental Static Regeneration (ISR)** через криптографически подписанный Webhook:

1. **Хук публикации в WordPress (`save_post`):** отправляет `POST`-запрос на `https://app.com` с телом `{"tag":"post:my-slug"}` и заголовком `X-Webhook-Signature: sha256=<hmac>`.
2. **Обработчик ревалидации в Next.js (`src/app/api/revalidate/route.ts`):** проверяет подпись с помощью сравнения за константное время (`crypto.timingSafeEqual`) для защиты от timing-атак, а затем сбрасывает только затронутый тег кэша:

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

## Сценарий Live-Preview редакторских черновиков

Чтобы позволить редакторам WordPress просматривать неопубликованные черновики внутри Next.js без раскрытия контента публично:
1. WordPress генерирует короткоживущую подписанную ссылку предпросмотра: `https://app.com<token>&slug=new-article`.
2. Next.js валидирует токен, включает **Draft Mode** (`(await draftMode()).enable()` — устанавливает зашифрованную `HttpOnly` bypass-cookie) и перенаправляет на `/blog/new-article`.
3. Когда `draftMode().isEnabled` возвращает `true`, функция `fetchFromWordPress` обходит статический кэш (`cache: 'no-store'`) и прикрепляет заголовок `Authorization` с WordPress Application Password или JWT, чтобы получить узлы со статусом `status: DRAFT`.
