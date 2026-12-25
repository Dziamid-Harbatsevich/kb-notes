---
title: "JavaScript, TypeScript, Node.js, and Frontend Architecture: Preparation Roadmap"
description: "Knowledge base for Senior FullStack / Frontend Engineer technical interviews: from V8 internals, Event Loop, and TypeScript (tsgo) to React 19, Next.js 15/16, Vite, and Core Web Vitals."
tags: ["js", "ts"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# JavaScript, TypeScript, Node.js, and Frontend Architecture: Preparation Roadmap

Knowledge base for **Senior FullStack / Frontend Engineer** technical interviews: covering V8 engine internals, Event Loop, advanced TypeScript (`tsgo`), React 19 (Hooks, MobX), Next.js 15/16 / Astro, Vue/Angular, mobile runtimes (Expo/Capacitor/PWA), bundlers (Vite/Rolldown/Webpack), and Core Web Vitals optimization.

---

## Study Tracks by Goal

| Study Scenario | Where to Start | Estimated Time |
| :--- | :--- | :--- |
| **Rapid Pre-Interview Review** | ["What Will the Console Output?" Puzzles & Blitz](./06-architecture-practice/interview-puzzles-cheatsheet.md) -> [Event Loop & Promises](./01-js-v8-runtime/event-loop-promises.md) -> [TypeScript Utility & Mapped Types](./02-typescript/ts-advanced-patterns.md) | 45–60 min |
| **Focus on React, MobX & Next.js / SSR** | [React Fiber, Hooks & React 19](./03-react-ecosystem/react-internals-hooks.md) -> [MobX vs TanStack Query](./03-react-ecosystem/state-mobx-query.md) -> [Next.js 15/16 (`'use cache'`), Astro & SSR](./03-react-ecosystem/nextjs-ssr-architecture.md) -> [FSD, Storybook & Web Vitals](./06-architecture-practice/frontend-arch-webvitals.md) | 2–3 hours |
| **FullStack / Node.js & Tooling** | [V8 Engine & Memory Leaks](./01-js-v8-runtime/v8-memory-performance.md) -> [Node.js Streams, Workers & BFF](./05-nodejs-tooling/nodejs-streams-architecture.md) -> [Vite (Rolldown), Webpack & Babel](./05-nodejs-tooling/bundlers-vite-webpack-babel.md) -> [Security & Testing](./06-architecture-practice/security-testing-ts.md) | 2–3 hours |

---

## Complete JS / TS Stack Section Map

### 1. JavaScript Core, V8 & Event Loop
* [Data Types, Hoisting/TDZ, Closures, `this`, Prototypes, `structuredClone`, and `using`](./01-js-v8-runtime/types-closures-prototypes.md)
* [Event Loop (Browser vs Node.js `libuv`), Microtasks/Macrotasks, and Promise API](./01-js-v8-runtime/event-loop-promises.md)
* [V8 Engine (Ignition, TurboFan, Hidden Classes), GC, and Memory Leak Hunting (Heap Snapshots)](./01-js-v8-runtime/v8-memory-performance.md)

### 2. Advanced TypeScript
* [Type System (Structural Typing, `unknown`/`never`), Type Guards, Generics, and Variance](./02-typescript/ts-types-generics.md)
* [Conditional & Mapped Types, `infer`, `satisfies`, `tsconfig`, and the `tsgo` Compiler](./02-typescript/ts-advanced-patterns.md)

### 3. React, State Management & SSR / SSG
* [React Under the Hood: Fiber, Hooks (`useTransition`), React 19, `AbortController`, and Error Boundaries](./03-react-ecosystem/react-internals-hooks.md)
* [State Management: MobX, Zustand, TanStack Query, Normalization, and URL State](./03-react-ecosystem/state-mobx-query.md)
* [Next.js 15/16 (`'use cache'`, Turbopack, Hydration), Astro (Islands Architecture), and RSC](./03-react-ecosystem/nextjs-ssr-architecture.md)

### 4. Vue, Angular, Mobile & Styling
* [Vue 3 (Reactivity Proxy, Composition API, Pinia) and Angular (Signals, DI, RxJS, Zoneless)](./04-frameworks-mobile/vue-angular-comparison.md)
* [Mobile Development: Expo (React Native JSI/Fabric), Capacitor (WebView), and PWA](./04-frameworks-mobile/mobile-expo-capacitor.md)
* [HTML, CSS/SCSS (Grid, Container Queries, `:has`), and Evolution of Bootstrap, jQuery, Slick Carousel](./04-frameworks-mobile/html-css-modern-legacy.md)

### 5. Node.js Backend & Bundlers
* [Node.js (`libuv`, Streams/Backpressure, Worker Threads, Type Stripping) and the BFF Pattern](./05-nodejs-tooling/nodejs-streams-architecture.md)
* [Bundlers & Transpilation: Vite 6/7 (Rolldown/Oxc) vs Webpack (Module Federation), Babel, and Tree Shaking](./05-nodejs-tooling/bundlers-vite-webpack-babel.md)

### 6. Architecture, Performance & Interview Practice
* [Architecture (FSD), Storybook, Core Web Vitals (LCP, INP, CLS), Service Workers, and IndexedDB](./06-architecture-practice/frontend-arch-webvitals.md)
* [Security (XSS/CSP, `HttpOnly` Cookies), Zod Validation, and Testing (Vitest, RTL, MSW, Playwright)](./06-architecture-practice/security-testing-ts.md)
* ["What Will the Console Output?" Puzzles (Event Loop, `this`, Closures, TS) and Blitz Cheatsheet](./06-architecture-practice/interview-puzzles-cheatsheet.md)
