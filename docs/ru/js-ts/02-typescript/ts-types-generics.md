---
title: "Система типов TypeScript, Type Guards, Generics и Variance"
description: "TypeScript обеспечивает статическую проверку типов на этапе компиляции (полностью стирается при сборке в JS). На собеседованиях Senior-уровня проверяют понимани"
tags: ["js", "ts", "typescript"]
tracked_components: ["typescript"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Система типов TypeScript, Type Guards, Generics и Variance

TypeScript обеспечивает статическую проверку типов на этапе компиляции (полностью стирается при сборке в JS). На собеседованиях Senior-уровня проверяют понимание структурной типизации, безопасного сужения типов и работы с обобщениями (Generics).

---

## Structural Typing (Структурная типизация) и Специальные типы

В отличие от номинативной типизации (в Java/PHP, где совместимость определяется именем класса и `implements`), в TypeScript используется **структурная типизация (Duck Typing)**: два типа совместимы, если их структура совпадает.

* **Избыточные свойства (Excess Property Checks):** При передаче свежего литерала объекта напрямую в функцию (`createUser({ name: 'Alex', extra: 1 })`) TS выдаст ошибку лишнего поля, но если предварительно присвоить объект переменной `const data = { name: 'Alex', extra: 1 }; createUser(data);`, проверка пройдёт успешно.
* **Брендированные типы (Branded / Nominal Types):** Чтобы случайно не перепутать `UserId` и `OrderId` (оба `string`), в TS используют пересечение с уникальным символом или фантомным полем:
  ```ts
  type Brand<T, B extends string> = T & { readonly __brand: B };
  type UserId = Brand<string, 'UserId'>;
  type OrderId = Brand<string, 'OrderId'>;

  const userId = 'u_123' as UserId;
  // const orderId: OrderId = userId; // Ошибка компиляции!
  ```

### Сравнение `any`, `unknown`, `never` и `void`

| Тип | Что означает в теории множеств | Правила использования |
| :--- | :--- | :--- |
| **`unknown`** | **Top Type** (универсальное надмножество всех типов). | **Безопасная замена `any`** для внешних данных (ответы API, `JSON.parse`). Нельзя вызывать методы или читать поля без предварительного сужения типа (Type Narrowing). |
| **`any`** | Отключение системы типов (одновременно и надмножество, и подмножество). | Запрещён в строгом коде (`@typescript-eslint/no-explicit-any`), так как «заражает» соседние выражения. |
| **`never`** | **Bottom Type** (пустое множество — значений не существует). | Функции, которые всегда бросают ошибку или уходят в бесконечный цикл; фильтрация веток в Conditional Types и проверка исчерпываемости (`Exhaustiveness Checking`). |
| **`void`** | Функция не возвращает полезного результата. | Колбэк с типом `() => void` допускает передачу функции, возвращающей значение (например, `arr.forEach((x) => set.add(x))`). |

---

## Сужение типов (Type Narrowing), Type Guards и Exhaustiveness Check

1. **Пользовательские предикаты типов (`Type Predicates — arg is Type`):**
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
2. **Assertion Functions (`asserts condition`):** Выбрасывают исключение при нарушении условия, сужая тип для всего последующего кода в функции.
3. **Проверка исчерпываемости через `never` (Discriminated Unions):**
   ```ts
   type PaymentStatus =
     | { status: 'pending' }
     | { status: 'paid'; txId: string }
     | { status: 'failed'; reason: string };

   function handlePayment(state: PaymentStatus): string {

     switch (state.status) {
       case 'pending':
         return 'Ожидание оплаты';
       case 'paid':
         return `Оплачено: ${state.txId}`;
       case 'failed':
         return `Ошибка: ${state.reason}`;
       default: {
         // Если добавить новый статус в PaymentStatus и забыть обработать его здесь,
         // TypeScript выдаст ошибку компиляции на этой строке!
         const _exhaustiveCheck: never = state;
         return _exhaustiveCheck;
       }
     }
   }
   ```

---

## Generics (Обобщения) и Вариантность (`in` / `out`)

* **Ограничения (`extends`) и вывод типов ключей (`keyof`):**
  ```ts
  function pickProperty<T extends object, K extends keyof T>(obj: T, key: K): T[K] {
    return obj[key];
  }
  ```
* **Ковариантность и Контравариантность (Variance):**
  * **Ковариантность (`out T`):** Возвращаемые значения и поля только для чтения (`Promise<Dog>` присваивается в `Promise<Animal>`).
  * **Контравариантность (`in T`):** Параметры функций при включённом `strictFunctionTypes` (`(animal: Animal) => void` присваивается в `(dog: Dog) => void`, но не наоборот!).
  * В сложных дженерик-типах явные аннотации вариантности (`interface Producer<out T>`, `interface Consumer<in T>`) ускоряют работу компилятора TS и страхуют от случайного нарушения направления типов.
