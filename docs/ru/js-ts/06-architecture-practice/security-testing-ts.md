---
title: "Безопасность (XSS, Cookies, Zod) и Тестирование в JS/TS"
description: "На собеседованиях Senior-уровня проверяют умение защищать пользовательские сессии от XSS/CSRF, валидировать контракты API на границе сети и строить надёжную пир"
tags: ["js", "ts", "architecture-practice"]
tracked_components: ["nodejs", "typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Безопасность (XSS, Cookies, Zod) и Тестирование в JS/TS

На собеседованиях Senior-уровня проверяют умение защищать пользовательские сессии от XSS/CSRF, валидировать контракты API на границе сети и строить надёжную пирамиду автоматизированного тестирования.

---

## Безопасность фронтенда и BFF

### 1. Хранение токенов: `localStorage` vs `HttpOnly` Cookies

* **Почему `localStorage` опасен для Access/Refresh токенов:** Любой JS-код на странице (включая уязвимость XSS или скомпрометированный npm-пакет аналитики) имеет полный доступ к `localStorage.getItem('token')` и может украсть токен.
* **Эталон безопасности (BFF + Cookies):** Хранить сессию или Refresh-токен в куке с флагами **`HttpOnly`** (недоступна из `document.cookie`), **`Secure`** (только HTTPS) и **`SameSite=Lax`** (или `Strict` — защита от CSRF).


### 2. Защита от XSS, CSP и Prototype Pollution

* **XSS (Cross-Site Scripting):** React/Vue по умолчанию экранируют строки в JSX/шаблонах, но использование `dangerouslySetInnerHTML` / `v-html` открывает дыру для инъекции скриптов. Любой пользовательский HTML перед вставкой обязан проходить санитизацию через **[DOMPurify](https://github.com/cure53/DOMPurify)**.
* **CSP (Content Security Policy):** HTTP-заголовок `Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-...'`, запрещающий браузеру выполнять inline-скрипты и загружать ресурсы с неизвестных доменов даже при наличии XSS в коде.
* **Prototype Pollution (в JS и Node.js):** Модификация `Object.prototype` через небезопасное глубокое слияние объектов из JSON (`{"__proto__": {"isAdmin": true}}`). Защита: использовать `Object.create(null)` для словарей, `Map` или валидировать входные схемы.

---

## Валидация контрактов на границе сети (Zod / Valibot)

TypeScript проверяет типы **только во время компиляции** — если бэкенд изменил формат поля или прислал `null` вместо массива, TS в рантайме не спасёт. Для валидации внешних данных используют библиотеки **Zod** или лёгкий tree-shakable **[Valibot](https://valibot.dev)**:

```ts
import { z } from 'zod';

// Единый источник правды: и схема рантайм-валидации, и TypeScript-тип!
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
  // Выбросит понятную ошибку ZodError, если контракт API нарушен
  return OrderSchema.parse(rawData);
}
```

---

## Пирамида тестирования во фронтенде и Node.js

```text
          ▲
         / \         E2E (Playwright) — 10%: критические бизнес-пути в реальном браузере
        /───\
       /     \       Integration (React Testing Library + MSW) — 30%: компоненты + мок сети
      /───────\
     /         \     Unit & Static (Vitest + TypeScript + ESLint) — 60%: сторы, утилиты, хуки
    /───────────\
```

1. **Unit-тесты ([Vitest](https://vitest.dev)):** Мгновенный запуск (нативная поддержка ESM и TypeScript через Vite), тестирование чистых функций, сторов MobX/Zustand и кастомных хуков.
2. **Интеграционные тесты ([React Testing Library](https://testing-library.com) + [MSW](https://mswjs.io)):**
   * **Главный принцип RTL:** Тестируйте приложение так, как им пользуется реальный человек (`getByRole('button', { name: 'Оплатить' })`, `userEvent.click()`), а не детали внутренней реализации (`state` или имена CSS-классов).
   * **MSW (Mock Service Worker):** Перехватывает исходящие `fetch` / `axios` запросы на уровне Service Worker / Node.js-перехватчика без подмены самого HTTP-клиента в коде.
3. **E2E-тесты ([Playwright](https://playwright.dev)):** Сквозные сценарии в реальных движках Chromium, Firefox и WebKit с автоожиданием элементов, трассировкой шагов (`Trace Viewer`) и визуальным сравнением скриншотов.
