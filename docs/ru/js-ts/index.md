---
title: "JavaScript, TypeScript, Node.js и Frontend архитектура: Карта подготовки"
description: "База знаний для подготовки к техническим собеседованиям уровня Senior FullStack / Frontend Engineer: от внутреннего устройства движка V8, Event Loop и продвинут"
tags: ["js", "ts"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# JavaScript, TypeScript, Node.js и Frontend архитектура: Карта подготовки

База знаний для подготовки к техническим собеседованиям уровня **Senior FullStack / Frontend Engineer**: от внутреннего устройства движка V8, Event Loop и продвинутой системы типов TypeScript (`tsgo`) до React 19 (Hooks, MobX), Next.js 15/16 / Astro, Vue/Angular, мобильной разработки (Expo/Capacitor/PWA), сборщиков (Vite/Rolldown/Webpack) и оптимизации Core Web Vitals.

---

## Маршруты подготовки под вашу цель

| Сценарий подготовки | Куда идти в первую очередь | Ориентировочное время |
| :--- | :--- | :--- |
| **Экспресс-повторение перед звонком** | [Задачи «Что выведет консоль?» и Блиц](./06-architecture-practice/interview-puzzles-cheatsheet.md) -> [Event Loop и Promises](./01-js-v8-runtime/event-loop-promises.md) -> [TypeScript Utility & Mapped Types](./02-typescript/ts-advanced-patterns.md) | 45–60 минут |
| **Фокус на React, MobX и Next.js / SSR** | [React Fiber, Hooks и React 19](./03-react-ecosystem/react-internals-hooks.md) -> [MobX vs TanStack Query](./03-react-ecosystem/state-mobx-query.md) -> [Next.js 15/16 (`'use cache'`), Astro и SSR](./03-react-ecosystem/nextjs-ssr-architecture.md) -> [FSD, Storybook и Web Vitals](./06-architecture-practice/frontend-arch-webvitals.md) | 2–3 часа |
| **FullStack / Node.js и Инфраструктура** | [Движок V8 и Утечки памяти](./01-js-v8-runtime/v8-memory-performance.md) -> [Node.js Streams, Workers и BFF](./05-nodejs-tooling/nodejs-streams-architecture.md) -> [Vite (Rolldown), Webpack и Babel](./05-nodejs-tooling/bundlers-vite-webpack-babel.md) -> [Безопасность и Тесты](./06-architecture-practice/security-testing-ts.md) | 2–3 часа |

---

## Полная карта разделов стека JS / TS

### 1. Ядро JavaScript, V8 и Event Loop

* [Типы данных, Hoisting/TDZ, замыкания, `this`, прототипы, `structuredClone` и `using`](./01-js-v8-runtime/types-closures-prototypes.md)
* [Event Loop (Браузер vs Node.js `libuv`), Microtasks/Macrotasks и Promise API](./01-js-v8-runtime/event-loop-promises.md)
* [Движок V8 (Ignition, TurboFan, Hidden Classes), GC и поиск утечек (Heap Snapshots)](./01-js-v8-runtime/v8-memory-performance.md)

### 2. Продвинутый TypeScript

* [Система типов (Structural Typing, `unknown`/`never`), Type Guards, Generics и Variance](./02-typescript/ts-types-generics.md)
* [Conditional & Mapped Types, `infer`, `satisfies`, `tsconfig` и компилятор `tsgo`](./02-typescript/ts-advanced-patterns.md)

### 3. React, State Management и SSR / SSG

* [React под капотом: Fiber, Hooks (`useTransition`), React 19, `AbortController` и Error Boundaries](./03-react-ecosystem/react-internals-hooks.md)
* [Управление состоянием: MobX, Zustand, TanStack Query, Нормализация и URL State](./03-react-ecosystem/state-mobx-query.md)
* [Next.js 15/16 (`'use cache'`, Turbopack, Hydration), Astro (Islands Architecture) и RSC](./03-react-ecosystem/nextjs-ssr-architecture.md)

### 4. Vue, Angular, Mobile и Верстка

* [Vue 3 (Reactivity Proxy, Composition API, Pinia) и Angular (Signals, DI, RxJS, Zoneless)](./04-frameworks-mobile/vue-angular-comparison.md)
* [Мобильная разработка: Expo (React Native JSI/Fabric), Capacitor (WebView) и PWA](./04-frameworks-mobile/mobile-expo-capacitor.md)
* [HTML, CSS/SCSS (Grid, Container Queries, `:has`) и эволюция Bootstrap, jQuery, Slick Carousel](./04-frameworks-mobile/html-css-modern-legacy.md)


### 5. Node.js Backend и Сборщики

* [Node.js (`libuv`, Streams/Backpressure, Worker Threads, Type Stripping) и паттерн BFF](./05-nodejs-tooling/nodejs-streams-architecture.md)
* [Сборщики и транспиляция: Vite 6/7 (Rolldown/Oxc) vs Webpack (Module Federation), Babel и Tree Shaking](./05-nodejs-tooling/bundlers-vite-webpack-babel.md)

### 6. Архитектура, Производительность и Практика интервью

* [Архитектура (FSD), Storybook, Core Web Vitals (LCP, INP, CLS), Service Workers и IndexedDB](./06-architecture-practice/frontend-arch-webvitals.md)
* [Безопасность (XSS/CSP, `HttpOnly` Cookies), валидация Zod и Тестирование (Vitest, RTL, MSW, Playwright)](./06-architecture-practice/security-testing-ts.md)
* [Задачи «Что выведет консоль?» (Event Loop, `this`, замыкания, TS) и Блиц-шпаргалка](./06-architecture-practice/interview-puzzles-cheatsheet.md)
