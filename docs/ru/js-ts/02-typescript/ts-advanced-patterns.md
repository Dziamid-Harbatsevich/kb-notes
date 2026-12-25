---
title: "Продвинутый TypeScript: Conditional & Mapped Types, infer, Template Literal Types и satisfies"
description: "На собеседованиях Senior-уровня по TypeScript проверяют умение строить типы уровня системы типов: условные (Conditional Types), маппированные (Mapped Types), из"
tags: ["js", "ts", "typescript"]
tracked_components: ["typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Продвинутый TypeScript: Conditional & Mapped Types, `infer`, Template Literal Types и `satisfies`

На собеседованиях Senior-уровня по TypeScript проверяют умение строить типы уровня системы типов: условные (Conditional Types), маппированные (Mapped Types), извлечение типов через `infer` и манипуляции строками через Template Literal Types.

---

## Утилитарные типы стандартной библиотеки (Utility Types)

Базовые встроенные типы, которые нужно знать наизусть:

| Тип | Что делает | Пример |
| :--- | :--- | :--- |
| **`Partial<T>` / `Required<T>`** | Делает все поля опциональными / обязательными. | Функции патчей `updateUser(id, data: Partial<User>)`. |
| **`Readonly<T>`** | Делает все поля `readonly` (проверяется только на этапе компиляции!). | Иммутабельные DTO. |
| **`Pick<T, K>` / `Omit<T, K>`** | Оставляет / удаляет указанные ключи. | `Omit<User, 'passwordHash'>` для публичного API. |
| **`Record<K, V>`** | Словарь с ключами `K` и значениями `V`. | `Record<string, number>`. |
| **`ReturnType<F>` / `Parameters<F>` / `Awaited<P>`** | Извлекают тип возврата / параметров функции / промиса. | Типизация результатов через один источник правды. |
| **`NonNullable<T>`** | Убирает из объединения `null` и `undefined`. | После валидации данных. |
| **`Exclude<T, U>` / `Extract<T, U>`** | Убирает / оставляет члены объединения, присваиваемые `U`. | Фильтрация вариантов union-типа. |

> **Важно:** `readonly` в TS — это только статическая пометка. Она не защищает данные в рантайме (в отличие от `Object.freeze`), а массивы `readonly T[]` не присваиваются в мутируемый `T[]`.

---

## Mapped Types (Маппированные типы)

Тип, который «перебирает» ключи другого типа и трансформирует их. Синтаксис: `{ [K in keyof T]: ... }` с модификаторами `+?` / `-?` и `+readonly` / `-readonly`:

```ts
type Nullable<T> = { [K in keyof T]: T[K] | null };

// Модификаторы можно снимать через минус (так работают Partial и Required под капотом):
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

// Ключи тоже можно трансформировать через `as` (Key Remapping, TS 4.1+):
type Getters<T> = {
  [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};

interface User { name: string; age: number }
// type UserGetters = { getName: () => string; getAge: () => number }
```

---

## Conditional Types (Условные типы) и `infer`

Условный тип — «тернарный оператор» в системе типов: `T extends U ? X : Y`. Он вычисляется **лениво**, а при работе с union-типами распределяется по каждому члену (Distributive Conditional Types):

```ts
// Классика: распределяющий условный тип (раскрытие union)
type ToArray<T> = T extends any ? T[] : never;
type Res = ToArray<string | number>; // string[] | number[]

// infer — «захват» части типа внутри extends (аналог регэксп-групп):
type ElementType<T> = T extends Array<infer E> ? E : never;
type UnwrapPromise<T> = T extends Promise<infer V> ? V : T;

// Рекурсивные условные типы (хвостовая рекурсия, TS 4.1+):
type DeepReadonly<T> = T extends (infer R)[]
  ? ReadonlyArray<DeepReadonly<R>>
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

// never-фильтрация (именно так работает Exclude):
type Without<T, U> = T extends U ? never : T;
```

* **`infer` в позициях параметров:** можно захватывать как типы (`Promise<infer V>`), так и шаблонные строки (`infer Head, infer Rest`).
* **Ограничение рекурсии:** глубокая рекурсия ограничена ~50 уровнями (защита компилятора от бесконечного цикла) — хвостовую рекурсию по последнему аргументу TS оптимизирует.

---

## Template Literal Types (Шаблонные строковые типы, TS 4.1+)

Позволяют строить типы строк из частей (`string | number | Uppercase<S>` и т.д.) и в связке с `infer` парсить строки на уровне типов:

```ts
type HttpRoute = `/${string}`;
type EventName = `on${Capitalize<'click' | 'focus'>}`; // 'onClick' | 'onFocus'

// Парсинг строки через infer:
type ExtractId<T extends string> = T extends `${string}/users/${infer ID}` ? ID : never;
type A = ExtractId<'/api/users/42'>; // '42'
```

Встроенные строковые утилиты: `Uppercase<S>`, `Lowercase<S>`, `Capitalize<S>`, `Uncapitalize<S>`.

---

## `satisfies` (TS 4.4+): проверка без потери точности

До `satisfies` приходилось выбирать между аннотацией (теряется точность литеральных типов) и `as` (нет проверки полноты). Оператор **`satisfies` проверяет совместимость, но сохраняет выведенный (суженный) тип**:

```ts
type Routes = Record<string, { path: string; method: 'GET' | 'POST' }>;

const routes = {
  users: { path: '/users', method: 'GET' },   // method остаётся литеральным 'GET'!
  orders: { path: '/orders', method: 'POST' },
} satisfies Routes;

// ✅ routes.users.method имеет тип 'GET' (а не 'GET' | 'POST'), поэтому сравнение безопасно:
if (routes.users.method === 'GET') { /* TS не ругается */ }

// ❌ С аннотацией const routes: Routes = {...} тип method был бы 'GET' | 'POST' —
// и сравнение с конкретным литералом стало бы ошибкой 'сравнение всегда false'.
```

---

## Проверка исчерпываемости (`never`) и смежные приёмы

* **Exhaustiveness Checking:** `default`-ветка со `const _check: never = value;` заставляет компилятор ругаться при добавлении нового варианта union без обработки (разобрано в [ts-types-generics.md](./ts-types-generics.md)).
* **Discriminated Unions:** объединения с общим литеральным полем-дискриминантом (`{ kind: 'circle', r: number } | { kind: 'rect', w: number, h: number }`) — главный инструмент типобезопасной обработки состояний.
* **`const` type parameters (TS 5.0+):** `function f<const T>(x: T)` заставляет компилятор выводить максимально узкий литеральный тип для переданного массива/объекта.
* **`NoInfer<T>` (TS 5.4+):** блокирует вывод типа из конкретной позиции параметра, чтобы тип выводился только из других аргументов.

> **Правило идиоматичного TS:** не «заигрывайтесь» с типами высшего порядка. Тип должен быть настолько сложным, насколько это необходимо для исключения реальных ошибок: читаемость и скорость компиляции (`tsc --extendedDiagnostics`) важнее красивой типовой гимнастики.

* **Отключение дистрибутивности (`[T] extends [U]`):** чтобы условный тип не распадался на ветки для каждого члена union, оберните оба параметра в кортежи: `type IsNever<T> = [T] extends [never] ? true : false;` (без скобок `IsNever<never>` вернёт `never`, а не `true`!).
* **`ThisType<T>`:** маркерный утилитарный тип, задающий контекст `this` внутри методов объектного литерала (при включённом `noImplicitThis`).
* **Критичные флаги `tsconfig.json` на продакшене:**
  * `noUncheckedIndexedAccess: true` — добавляет `| undefined` при обращении по индексу массива или словаря (`arr[0]`), заставляя явно проверять наличие элемента.
  * `exactOptionalPropertyTypes: true` — запрещает явно передавать `{ prop: undefined }` в необязательное свойство `{ prop?: string }`, если `undefined` не указан в типе.
* **Нативный компилятор TypeScript на Go (`tsgo` / TypeScript 6–7) и `isolatedDeclarations`:**
  * Портирование компилятора TS на язык Go даёт **до 10x ускорения** проверки типов (`tsc`) и отклика IDE (LSP) в крупных монорепозиториях за счёт нативной многопоточности (горутин) и отсутствия пауз V8 GC.
  * Флаг **`isolatedDeclarations: true`** (TS 5.5+) требует явного указания типов возврата у экспортируемых функций, позволяя генерировать `.d.ts` файлы **параллельно и независимо для каждого пакета** без запуска полного анализатора типов.
