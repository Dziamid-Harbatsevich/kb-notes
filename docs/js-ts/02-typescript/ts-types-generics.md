---
title: "TypeScript Type System, Type Guards, Generics, and Variance"
description: "TypeScript enforces compile-time static type checking (completely erased in emitted JS). Senior interviews test structural typing, type narrowing, generics, and variance."
tags: ["js", "ts", "typescript"]
tracked_components: ["typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# TypeScript Type System, Type Guards, Generics, and Variance

TypeScript provides static type checking at compile time (completely erased when emitting JavaScript). Senior-level interviews test structural typing rules, safe type narrowing, generics, and type variance.

---

## Structural Typing & Special Types

Unlike nominal type systems (Java/PHP, where compatibility depends on explicit class names and `implements`), TypeScript uses **structural typing (Duck Typing)**: two types are compatible if their shapes match.

* **Excess Property Checks:** Passing a fresh object literal directly to a function (`createUser({ name: 'Alex', extra: 1 })`) triggers an excess property error, whereas assigning it to an intermediate variable first (`const data = { name: 'Alex', extra: 1 }; createUser(data);`) passes structural compatibility checks.
* **Branded / Nominal Types:** To prevent accidentally mixing up `UserId` and `OrderId` (both `string` at runtime), intersect with a unique phantom brand property:
  ```ts
  type Brand<T, B extends string> = T & { readonly __brand: B };
  type UserId = Brand<string, 'UserId'>;
  type OrderId = Brand<string, 'OrderId'>;

  const userId = 'u_123' as UserId;
  // const orderId: OrderId = userId; // Compile-time error!
  ```

### Comparing `any`, `unknown`, `never`, and `void`

| Type | Set-Theoretic Meaning | Usage Rules |
| :--- | :--- | :--- |
| **`unknown`** | **Top Type** (universal supertype of all types). | **Type-safe replacement for `any`** on untrusted external inputs (API responses, `JSON.parse`). Cannot access properties or call methods without prior Type Narrowing. |
| **`any`** | Disables type checking (simultaneously supertype and subtype of everything). | Forbidden in strict codebases (`@typescript-eslint/no-explicit-any`) because it silently infects downstream expressions. |
| **`never`** | **Bottom Type** (empty set—no runtime values exist). | Functions that always throw or loop forever; pruning union branches in Conditional Types and enforcing `Exhaustiveness Checking`. |
| **`void`** | Function returns no meaningful value. | Callbacks typed as `() => void` accept functions returning a value (e.g., `arr.forEach((x) => set.add(x))`). |

---

## Type Narrowing, Type Guards, and Exhaustiveness Checking

1. **Custom Type Predicates (`arg is Type`):**
   ```ts
   interface ApiError {
     code: number;
     message: string;
   }

   function isApiError(err: unknown): err is ApiError {
     return (
       typeof err === 'object' &&
       err !== null &&
       'code' in err &&
       typeof (err as ApiError).code === 'number'
     );
   }
   ```
2. **Assertion Functions (`asserts condition`):** Throw an exception when an invariant fails, narrowing the variable type for all subsequent statements in the scope.
3. **Exhaustiveness Checking with `never` (Discriminated Unions):**
   ```ts
   type PaymentStatus =
     | { status: 'pending' }
     | { status: 'paid'; txId: string }
     | { status: 'failed'; reason: string };

   function handlePayment(state: PaymentStatus): string {
     switch (state.status) {
       case 'pending':
         return 'Awaiting payment';
       case 'paid':
         return `Paid: ${state.txId}`;
       case 'failed':
         return `Failed: ${state.reason}`;
       default: {
         // Adding a new status to PaymentStatus without handling it here
         // triggers a compile-time error on this line!
         const _exhaustiveCheck: never = state;
         return _exhaustiveCheck;
       }
     }
   }
   ```

---

## Generics & Variance (`in` / `out`)

* **Constraints (`extends`) and Indexed Access (`keyof`):**
  ```ts
  function pickProperty<T extends object, K extends keyof T>(obj: T, key: K): T[K] {
    return obj[key];
  }
  ```
* **Covariance and Contravariance (Variance):**
  * **Covariance (`out T`):** Return types and read-only properties (`Promise<Dog>` is assignable to `Promise<Animal>`).
  * **Contravariance (`in T`):** Function parameter positions under `strictFunctionTypes` (`(animal: Animal) => void` is assignable to `(dog: Dog) => void`, not vice versa).
  * On complex generic interfaces, explicit variance annotations (`interface Producer<out T>`, `interface Consumer<in T>`) speed up type-checking and catch accidental variance violations immediately.
