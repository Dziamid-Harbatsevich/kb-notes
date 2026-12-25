---
title: "Задачи «Что выведет консоль?» и Блиц-шпаргалка по JS/TS"
description: "На собеседованиях по JavaScript и TypeScript кандидатам регулярно дают короткие фрагменты кода на понимание Event Loop, контекста this, замыканий, прототипов и "
tags: ["js", "ts", "architecture-practice"]
tracked_components: ["nodejs", "typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Задачи «Что выведет консоль?» и Блиц-шпаргалка по JS/TS

На собеседованиях по JavaScript и TypeScript кандидатам регулярно дают короткие фрагменты кода на понимание **Event Loop**, контекста **`this`**, замыканий, прототипов и системы типов TS. Ниже собраны 8 классических головоломок с разбором и 15-минутный дайджест перед интервью.

---

## Задачи «Что выведет консоль?» (Ловушки JS и TS)

### 1. Классический Event Loop (Браузер: Sync vs Microtasks vs Macrotasks)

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
* **Что выведет:** `1` -> `6` -> `3` -> `4` -> `5` -> `2`.
* **Почему:** Сначала синхронный стек (`1`, `6`). Затем опустошается очередь микрозадач: первый `.then` выводит `3`, планирует `4` в микрозадачи и завершается (планируя `5` следом). После всех микрозадач берётся макрозадача `setTimeout` (`2`).


### 2. Конструктор `new Promise` и `async/await`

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
* **Что выведет:** `start` -> `A` -> `B` -> `D` -> `end` -> `C`.
* **Почему:** Тело функции `new Promise((resolve) => { ... })` выполняется **синхронно**, а вызов `resolve('C')` не прерывает функцию (код доходит до `D`). Всё, что идёт *после* `await`, попадает в очередь микрозадач и выполняется после `end`.


### 3. Потеря `this` и стрелочная функция внутри объекта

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
fn();              // TypeError (в strict mode this === undefined)
user.sayHiArrow(); // undefined (стрелка взяла this из глобальной области, а не user!)

```

### 4. Двойной `.bind()`

```js
function show() {
  console.log(this.role);
}

const boundOnce = show.bind({ role: 'admin' });
const boundTwice = boundOnce.bind({ role: 'guest' });

boundTwice();

```
* **Что выведет:** `'admin'`. Функция в JS может быть привязана через `.bind()` только один раз — повторный вызов `.bind()` возвращает новую обёртку, но `this` остаётся зафиксированным за первым объектом.

### 5. Замыкание и `var` vs `let` в цикле

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log('var:', i), 10);
}
for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log('let:', j), 10);
}
```
* **Что выведет:** `var: 3` (трижды), затем `let: 0`, `let: 1`, `let: 2`.

### 6. Event Loop в Node.js (`process.nextTick` vs `Promise` vs `setImmediate`)

```js
setImmediate(() => console.log('immediate'));
setTimeout(() => console.log('timeout'), 0);
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
```
* **Что выведет:** Сначала `nextTick`, затем `promise`. Порядок между `timeout` и `immediate` в глобальном коде недетерминирован (но внутри `fs.readFile` всегда первым будет `immediate`).

### 7. Мутация прототипа и `hasOwnProperty` / `Object.hasOwn`

```js
const proto = { role: 'user' };
const obj = Object.create(proto);

obj.name = 'Ivan';

console.log('role' in obj);             // true (ищет по всей цепочке прототипов)
console.log(Object.hasOwn(obj, 'role')); // false (проверяет только собственные свойства)
```

### 8. Ловушка TypeScript: Structural Typing и `Object.keys`

```ts
interface User {
  id: number;
  name: string;
}

function printKeys(user: User) {
  // Почему Object.keys(user) возвращает string[], а не (keyof User)[]?
  const keys = Object.keys(user);
}
```
* **Разбор:** В TypeScript типизация **структурная** (открытая): в функцию `printKeys` можно передать объект, у которого помимо `id` и `name` есть дополнительные свойства (например, `age: 25`), поэтому в рантайме `Object.keys` вернёт лишние ключи, и тип `(keyof User)[]` был бы небезопасным.

---

## Блиц-шпаргалка по JS/TS, Node.js и Frontend перед интервью (15 минут)

* **Ядро JS и V8:** 7 примитивов + `object`; `typeof null === 'object'`. `this` определяется местом вызова (стрелка берёт лексически). V8 использует интерпретатор **Ignition** и оптимизирующий JIT **TurboFan**; для сохранения **Hidden Classes** и **Inline Caches** инициализируйте свойства объектов в одном порядке и не используйте `delete`. Сборщик мусора **Orinoco** (New Space Scavenger + Old Space Mark-Sweep-Compact); утечки ищем через Chrome DevTools (**Heap Snapshot -> Comparison -> Retainers**).
* **Event Loop:** В браузере: 1 макрозадача -> **ВСЕ** микрозадачи (`Promise`, `queueMicrotask`) -> рендер (`rAF`, Style, Layout, Paint, Composite). В Node.js (`libuv`): 6 фаз; `process.nextTick` выполняется раньше `Promise.then`.
* **TypeScript:** Structural Typing; для внешних данных используем `unknown` + Type Guards (`x is T`), а не `any`. `never` — для `Exhaustiveness Checking` в `switch`. `satisfies` проверяет тип без потери точных литералов.
* **React и Next.js:** **Fiber** делает рендеринг прерываемым (Render Phase vs Commit Phase). Хуки хранятся в связном списке по порядку вызова. В React 19: `useTransition` / `useDeferredValue`, `useActionState`, `useOptimistic`, React Compiler. **Client State** (MobX `makeAutoObservable` + `observer` или Zustand) отделяем от **Server State** (**TanStack Query**). В Next.js App Router: **RSC** работают на сервере с 0 КБ в бандле клиента; для статики с «островами» JS — **Astro**.
* **Vue, Angular и Mobile:** Vue 3 — реактивность на `Proxy` (`ref`/`reactive`), `<script setup>`, **Pinia**. Angular 17–19+ — **Signals**, иерархический DI, RxJS (`switchMap`), переход на **Zoneless**. Mobile: **Expo** (React Native New Architecture: **JSI** без JSON Bridge, Fabric, OTA) vs **Capacitor** (обёртка WebView с нативными плагинами).
* **Node.js, Сборщики и Web Vitals:** В Node.js для больших потоков используем `stream/promises` (`pipeline` с **Backpressure**), для CPU-задач — `worker_threads`; свежий Node запускает `.ts` нативно (**Type Stripping**). **Vite** мгновенно стартует на нативных ESM + esbuild (против монолитного бандла Webpack). Метрики **Core Web Vitals**: **LCP** (< 2.5с), **INP** (< 200мс — отзывчивость, заменила FID), **CLS** (< 0.1). Анимации делаем через `transform`/`opacity` (этап Composite на GPU). Безопасность: токены в **`HttpOnly` `SameSite` Cookies** (не `localStorage`), валидация контрактов API через **Zod / Valibot**.
