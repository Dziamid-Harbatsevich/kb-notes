---
title: "Advanced TypeScript: Conditional & Mapped Types, infer, Template Literal Types, and satisfies"
description: "Senior TypeScript interviews evaluate type-level programming: conditional types, mapped types with key remapping, infer extraction, template literal types, satisfies, and tsgo."
tags: ["js", "ts", "typescript"]
tracked_components: ["typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Advanced TypeScript: Conditional & Mapped Types, `infer`, Template Literal Types, and `satisfies`

Senior TypeScript interviews test your ability to construct type-level abstractions: conditional types, mapped types, type extraction via `infer`, and string manipulation with Template Literal Types.

---

## Standard Library Utility Types

Built-in utility types every Senior TS engineer should know cold:

| Utility Type | What It Does | Example |
| :--- | :--- | :--- |
| **`Partial<T>` / `Required<T>`** | Marks all properties optional / required. | Patch functions `updateUser(id, data: Partial<User>)`. |
| **`Readonly<T>`** | Marks all properties `readonly` (compile-time check only!). | Immutable DTOs. |
| **`Pick<T, K>` / `Omit<T, K>`** | Keeps / removes specified keys from `T`. | `Omit<User, 'passwordHash'>` for public API payloads. |
| **`Record<K, V>`** | Dictionary mapping keys `K` to values `V`. | `Record<string, number>`. |
| **`ReturnType<F>` / `Parameters<F>` / `Awaited<P>`** | Extracts function return type / parameter tuple / resolved Promise type. | Deriving types from a single source of truth. |
| **`NonNullable<T>`** | Strips `null` and `undefined` from a union. | Narrowing after validation checks. |
| **`Exclude<T, U>` / `Extract<T, U>`** | Removes / keeps union members assignable to `U`. | Filtering union variants. |

> **Important:** `readonly` in TypeScript is strictly a compile-time constraint. It does not freeze data at runtime (unlike `Object.freeze`), and `readonly T[]` arrays cannot be assigned to mutable `T[]` parameters.

---

## Mapped Types

A mapped type iterates over keys of another type and transforms each property. Syntax: `{ [K in keyof T]: ... }` with optional `+?` / `-?` and `+readonly` / `-readonly` modifiers:

```ts
type Nullable<T> = { [K in keyof T]: T[K] | null };

// Modifiers can be stripped using `-` (this is how Partial and Required work under the hood):
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

// Keys can also be remapped using `as` (Key Remapping, TS 4.1+):
type Getters<T> = {
  [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};

interface User { name: string; age: number }
// type UserGetters = { getName: () => string; getAge: () => number }
```

---

## Conditional Types and `infer`

A conditional type acts as a ternary operator at the type level: `T extends U ? X : Y`. It evaluates **lazily** and distributes automatically across naked union types (Distributive Conditional Types):

```ts
// Classic distributive conditional type (distributes over each union member)
type ToArray<T> = T extends any ? T[] : never;
type Res = ToArray<string | number>; // string[] | number[]

// infer — captures a subtype within an `extends` clause (similar to regex capture groups):
type ElementType<T> = T extends Array<infer E> ? E : never;
type UnwrapPromise<T> = T extends Promise<infer V> ? V : T;

// Recursive conditional types (tail-recursion optimized, TS 4.1+):
type DeepReadonly<T> = T extends (infer R)[]
  ? ReadonlyArray<DeepReadonly<R>>
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

// never filtering (exact implementation of built-in Exclude):
type Without<T, U> = T extends U ? never : T;
```

* **`infer` in Parameter & String Positions:** Captures both nested types (`Promise<infer V>`) and template literal segments (`infer Head, infer Rest`).
* **Recursion Depth Limit:** Deep recursion caps at ~50 levels (compiler infinite-loop guard), though TypeScript optimizes tail-recursive conditional types.

---

## Template Literal Types (TS 4.1+)

Construct string literal types from unions (`string | number | Uppercase<S>`, etc.) and parse string formats at the type level alongside `infer`:

```ts
type HttpRoute = `/${string}`;
type EventName = `on${Capitalize<'click' | 'focus'>}`; // 'onClick' | 'onFocus'

// String parsing via infer:
type ExtractId<T extends string> = T extends `${string}/users/${infer ID}` ? ID : never;
type A = ExtractId<'/api/users/42'>; // '42'
```

Built-in intrinsic string manipulation helpers: `Uppercase<S>`, `Lowercase<S>`, `Capitalize<S>`, and `Uncapitalize<S>`.

---

## `satisfies` (TS 4.4+): Type Checking Without Widening

Before `satisfies`, developers had to choose between a type annotation (which widened literal types) and `as` (which bypassed completeness checks). The **`satisfies` operator validates type compatibility while preserving the inferred narrowed type**:

```ts
type Routes = Record<string, { path: string; method: 'GET' | 'POST' }>;

const routes = {
  users: { path: '/users', method: 'GET' },   // method stays literal 'GET'!
  orders: { path: '/orders', method: 'POST' },
} satisfies Routes;

// ✅ routes.users.method is narrowed to 'GET' (not 'GET' | 'POST'), so literal checks work:
if (routes.users.method === 'GET') { /* No TS error */ }

// ❌ With `const routes: Routes = {...}`, method widens to 'GET' | 'POST' —
// making specific literal comparisons fail or lose precision.
```

---

## Exhaustiveness Checking (`never`) & Production `tsconfig` Flags

* **Exhaustiveness Checking:** Placing `const _check: never = value;` inside a `default` branch forces compile-time errors whenever a new union variant is added without handling it (detailed in [ts-types-generics.md](./ts-types-generics.md)).
* **Discriminated Unions:** Unions sharing a literal discriminant field (`{ kind: 'circle', r: number } | { kind: 'rect', w: number, h: number }`) are the primary pattern for type-safe state machines.
* **`const` Type Parameters (TS 5.0+):** `function f<const T>(x: T)` instructs the compiler to infer the narrowest possible literal/readonly type for passed arrays or objects.
* **`NoInfer<T>` (TS 5.4+):** Blocks type inference from a specific parameter position so generic inference relies strictly on other arguments.

> **Idiomatic TS Rule:** Do not over-engineer higher-order types. Types should be only as complex as needed to prevent real bugs—readability and compile speed (`tsc --extendedDiagnostics`) matter far more than type-level gymnastics.

* **Disabling Distributivity (`[T] extends [U]`):** Wrap both sides in single-element tuples to prevent union distribution: `type IsNever<T> = [T] extends [never] ? true : false;` (without brackets, `IsNever<never>` evaluates to `never` instead of `true`).
* **`ThisType<T>`:** Marker utility type specifying contextual `this` inside object literal methods (when `noImplicitThis` is enabled).
* **Critical Production `tsconfig.json` Flags:**
  * `noUncheckedIndexedAccess: true` — appends `| undefined` to array and index-signature lookups (`arr[0]`), forcing explicit bounds/presence checks.
  * `exactOptionalPropertyTypes: true` — forbids explicitly passing `{ prop: undefined }` to an optional property `{ prop?: string }` unless `undefined` is explicitly included in the property union.
* **Native Go TypeScript Compiler (`tsgo` / TypeScript 6–7) & `isolatedDeclarations`:**
  * Porting the TypeScript compiler to Go delivers **up to 10x faster** type checking (`tsc`) and IDE language server responsiveness in large monorepos via native goroutine concurrency and zero V8 GC pauses.
  * **`isolatedDeclarations: true`** (TS 5.5+) requires explicit return types on exported functions, enabling `.d.ts` declaration files to be generated **in parallel per package** without running full cross-package type inference.
