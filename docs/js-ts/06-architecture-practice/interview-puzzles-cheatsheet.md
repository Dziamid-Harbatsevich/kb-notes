---
title: "'What Will the Console Output?' Puzzles and JS/TS Blitz Cheatsheet"
description: "Classic JavaScript and TypeScript code puzzles testing Event Loop ordering, this binding, closures, prototypes, structural typing, and a 15-minute pre-interview blitz."
tags: ["js", "ts", "architecture-practice"]
tracked_components: ["nodejs", "typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# "What Will the Console Output?" Puzzles and JS/TS Blitz Cheatsheet

In JavaScript and TypeScript interviews, candidates regularly solve short code puzzles testing **Event Loop** ordering, **`this`** binding, closures, prototypes, and TypeScript's type system. Below are 8 classic puzzles with explanations followed by a 15-minute pre-interview digest.

---

## "What Will the Console Output?" Puzzles (JS & TS Traps)

### 1. Classic Event Loop (Browser: Sync vs Microtasks vs Macrotasks)

```js
console.log('1');

setTimeout(() => console.log('2'), 0);

Promise.resolve()
  .then(() => {
    console.log('3');
    Promise.resolve().then(() => console.log('4'));
  })
  .then(() => console.log('5'));

console.log('6');
```
* **Output:** `1` -> `6` -> `3` -> `4` -> `5` -> `2`.
* **Why:** Synchronous call stack runs first (`1`, `6`). Next, the microtask queue drains completely: the first `.then` logs `3`, queues `4` into microtasks, and resolves (queuing `5` right after `4`). Once all microtasks finish, the macrotask `setTimeout` (`2`) executes.

### 2. `new Promise` Executor & `async/await`

```js
async function test() {
  console.log('A');
  const res = await new Promise((resolve) => {
    console.log('B');
    resolve('C');
    console.log('D');
  });
  console.log(res);
}

console.log('start');
test();
console.log('end');
```
* **Output:** `start` -> `A` -> `B` -> `D` -> `end` -> `C`.
* **Why:** The executor function passed to `new Promise((resolve) => { ... })` runs **synchronously**, and calling `resolve('C')` does not return early from the function (so `D` logs immediately). Everything *after* `await` is scheduled as a microtask and runs after `end`.

### 3. Lost `this` & Arrow Function Method on an Object

```js
const user = {
  name: 'Alex',
  sayHi() {
    console.log(this.name);
  },
  sayHiArrow: () => {
    console.log(this?.name);
  },
};

const fn = user.sayHi;
user.sayHi();      // 'Alex'
fn();              // TypeError (in strict mode, this === undefined)
user.sayHiArrow(); // undefined (arrow function captured lexical this from outer scope, not user!)
```

### 4. Double `.bind()`

```js
function show() {
  console.log(this.role);
}

const boundOnce = show.bind({ role: 'admin' });
const boundTwice = boundOnce.bind({ role: 'guest' });

boundTwice();
```
* **Output:** `'admin'`. A JS function's `this` can only be bound once via `.bind()`—calling `.bind()` a second time returns a wrapper whose `this` remains permanently locked to the first bound object.

### 5. Closures & `var` vs `let` in Loops

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log('var:', i), 10);
}
for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log('let:', j), 10);
}
```
* **Output:** `var: 3` (three times), followed by `let: 0`, `let: 1`, `let: 2`.

### 6. Node.js Event Loop (`process.nextTick` vs `Promise` vs `setImmediate`)

```js
setImmediate(() => console.log('immediate'));
setTimeout(() => console.log('timeout'), 0);
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
```
* **Output:** `nextTick` first, then `promise`. At top-level module scope, ordering between `timeout` and `immediate` is non-deterministic (though inside an I/O callback like `fs.readFile`, `immediate` always runs first).

### 7. Prototype Delegation & `Object.hasOwn`

```js
const proto = { role: 'user' };
const obj = Object.create(proto);

obj.name = 'Ivan';

console.log('role' in obj);              // true (walks the entire prototype chain)
console.log(Object.hasOwn(obj, 'role')); // false (checks own enumerable/non-enumerable properties only)
```

### 8. TypeScript Trap: Structural Typing & `Object.keys`

```ts
interface User {
  id: number;
  name: string;
}

function printKeys(user: User) {
  // Why does Object.keys(user) return string[] instead of (keyof User)[]?
  const keys = Object.keys(user);
}
```
* **Explanation:** TypeScript uses **structural (open) typing**: callers can pass an object satisfying `User` that also carries extra properties at runtime (e.g., `age: 25`), so `Object.keys` returns extra keys at runtime—making `(keyof User)[]` unsound.

---

## JS/TS, Node.js, and Frontend Pre-Interview Blitz (15 Minutes)

* **JS Core & V8:** 7 primitives + `object`; `typeof null === 'object'`. `this` is determined at the call-site (arrow functions inherit `this` lexically). V8 pairs the **Ignition** bytecode interpreter with the **TurboFan** optimizing JIT; preserve **Hidden Classes** and **Inline Caches** by initializing object properties in a consistent order and avoiding `delete`. **Orinoco GC** combines New Space Scavenger + Old Space Mark-Sweep-Compact; hunt leaks in Chrome DevTools (**Heap Snapshot -> Comparison -> Retainers**).
* **Event Loop:** Browser: 1 macrotask -> **ALL** microtasks (`Promise`, `queueMicrotask`) -> render (`rAF`, Style, Layout, Paint, Composite). Node.js (`libuv`): 6 phases; `process.nextTick` runs ahead of `Promise.then`.
* **TypeScript:** Structural typing; use `unknown` + Type Guards (`x is T`) for external data instead of `any`. Use `never` for `Exhaustiveness Checking` in `switch` statements. `satisfies` validates type compatibility without widening literal types.
* **React & Next.js:** **Fiber** makes rendering interruptible (Render Phase vs Commit Phase). Hooks live in a singly linked list keyed by call order. React 19 highlights: `useTransition` / `useDeferredValue`, `useActionState`, `useOptimistic`, and React Compiler. Separate **Client State** (MobX `makeAutoObservable` + `observer`, or Zustand) from **Server State** (**TanStack Query**). In Next.js App Router, **RSCs** run on the server with 0 KB client bundle cost; use **Astro** for static-first sites with JS islands.
* **Vue, Angular & Mobile:** Vue 3 uses `Proxy`-based reactivity (`ref`/`reactive`), `<script setup>`, and **Pinia**. Angular 17–19+ uses **Signals**, hierarchical DI, RxJS (`switchMap`), and **Zoneless** change detection. Mobile: **Expo** (React Native New Architecture: **JSI** without JSON Bridge, Fabric, OTA updates) vs **Capacitor** (WebView wrapper with native plugins).
* **Node.js, Bundlers & Web Vitals:** Use `stream/promises` (`pipeline` with **Backpressure**) for large streams and `worker_threads` for CPU-bound work; modern Node runs `.ts` natively (**Type Stripping**). **Vite** boots instantaneously via native ESM + esbuild (vs Webpack's full upfront bundle). **Core Web Vitals**: **LCP** (< 2.5s), **INP** (< 200ms, replaced FID), **CLS** (< 0.1). Animate `transform`/`opacity` on the GPU Composite stage. Store auth tokens in **`HttpOnly` `SameSite` Cookies** (never `localStorage`) and validate API payloads with **Zod / Valibot**.

