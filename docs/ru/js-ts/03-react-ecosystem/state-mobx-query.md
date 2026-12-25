---
title: "Управление состоянием: MobX, Zustand и TanStack Query"
description: "На собеседованиях уровня Senior Frontend / FullStack ключевым показателем зрелости является умение разделять состояние приложения на Client State (состояние инт"
tags: ["js", "ts", "react-ecosystem"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Управление состоянием: MobX, Zustand и TanStack Query

На собеседованиях уровня Senior Frontend / FullStack ключевым показателем зрелости является умение **разделять состояние приложения на Client State (состояние интерфейса) и Server State (кэш данных с бэкенда)** и подбирать под каждую задачу правильный инструмент.

---

## Разделение ответственности: Client State vs Server State

| Критерий | Client State (UI-состояние) | Server State (Асинхронные данные API) |
| :--- | :--- | :--- |
| **Где живёт источник истины** | Локально в браузере (открыта ли модалка, тема, шаги визарда, черновик формы, корзина до авторизации). | На удалённом сервере / в БД (список товаров, профиль пользователя, заказы). |
| **Ключевые проблемы** | Предсказуемость обновлений, отсутствие лишних ререндеров соседних компонентов. | Кэширование, инвалидация, дедупликация запросов, пагинация, Optimistic UI, ретраи при обрыве сети. |
| **Инструменты** | **MobX**, **Zustand**, Redux Toolkit, Context API. | **TanStack Query (React Query)**, SWR, RTK Query. |

---

## Архитектура MobX: Прозрачная реактивность (Transparent Reactive Programming)

В отличие от Redux (иммутабельный единый стор, редьюсеры, экшены), **MobX** построен на **мутабельном объектно-ориентированном состоянии** и графе зависимостей на базе ES6 **`Proxy`**:

### Четыре базовых понятия MobX

1. **`observable` (`makeAutoObservable`):** Делает поля класса отслеживаемыми. MobX автоматически фиксирует, какие именно свойства прочитал компонент во время рендера.
2. **`computed` (Геттеры `get total()`):** Производные значения, которые **лениво кэшируются** и пересчитываются **только** при изменении зависимых `observable`-полей.
3. **`action` (`runInAction`):** Методы, изменяющие состояние. MobX батчит (группирует) все мутации внутри одного `action`, вызывая перерисовку подписанных компонентов только один раз в конце транзакции (при асинхронных вызовах после `await` обновление полей оборачивают в `runInAction(() => { ... })`).
4. **`observer` (`mobx-react-lite`):** HOC-обёртка над функциональным React-компонентом, которая подписывает компонент **точечно** только на те поля стора, к которым он обратился во время рендера.

```tsx
import { makeAutoObservable, runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';

class CartStore {
  items: Array<{ id: string; price: number; qty: number }> = [];
  isLoading = false;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
  }

  // Computed: кэшируется, пока не изменится массив items
  get totalAmount(): number {
    return this.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  }

  addItem(product: { id: string; price: number }) {
    const existing = this.items.find((i) => i.id === product.id);
    if (existing) {
      existing.qty += 1;
    } else {
      this.items.push({ ...product, qty: 1 });
    }
  }

  async syncWithServer(api: CartApi) {
    this.isLoading = true;
    try {
      const serverItems = await api.fetchCart();
      // После await мутации выполняем внутри runInAction (strict-mode требование MobX)
      runInAction(() => {
        this.items = serverItems;
      });
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }
}

// Компонент перерисуется ТОЛЬКО при изменении cartStore.totalAmount
export const CartBadge = observer(({ store }: { store: CartStore }) => {
  return <span>Итого: {store.totalAmount} BYN</span>;
});
```

* **Типичная ошибка в MobX:** Деструктуризация `observable`-полей до передачи в `observer`-компонент (`const { totalAmount } = store; return <Badge total={totalAmount} />`) — чтение произойдёт в родительском компоненте, и перерисовываться будет родитель вместо дочернего `Badge`. Всегда передавайте сам объект стора.

---

## Сравнение MobX vs Zustand vs TanStack Query

* **Когда выбирать MobX:** Сложная доменная модель на фронтенде (графические редакторы, сложные конфигураторы, CRM с десятками взаимосвязанных вычисляемых полей), команды с ООП-бэкграундом (PHP/C#/Java).
* **Когда выбирать Zustand:** Лёгкий минималистичный стор без бойлерплейта на основе иммутабельных обновлений и хуков с селекторами (`useStore((s) => s.theme)`), не требующий обёртки `observer()`.
* **Когда выбирать TanStack Query:** Для **любых** данных, приходящих с REST/GraphQL API — автоматически решает дедупликацию одинаковых запросов с разных компонентов, фоновое обновление (`staleTime` vs `gcTime`), кэширование по ключам (`queryKey: ['orders', { status }]`), бесконечный скролл (`useInfiniteQuery`) и Optimistic UI (`onMutate` -> откат в `onError`).

---

## E-Commerce паттерны стейта: Нормализация, Optimistic UI и URL State

1. **Нормализация данных в клиентском сторе (`entities` + `ids`):**
   * Хранение корзины или каталога в виде массива объектов приводит к обновлению за \(O(N)\) и лишним ререндерам всего списка при изменении одного товара.
   * **Решение:** Храните данные в виде словаря `entities: Record<number, CartItem>` и массива идентификаторов `ids: number[]`. Тогда каждый компонент `CartItem` подписывается точечно только на свой `id` (через селектор или MobX `observable.map`), обновляясь за \(O(1)\).
2. **Мемоизированные селекторы (`createSelector`):**
   * В Redux Toolkit селекторы, возвращающие отфильтрованные массивы (`state.products.filter(...)`), при каждом изменении стора создают новую ссылку и провоцируют ререндер. Используйте `createSelector` (Reselect) для кэширования производных выборок.
3. **Optimistic UI (Оптимистичное обновление) с откатом в TanStack Query:**
   * При изменении количества товара в корзине UI обновляется мгновенно в `onMutate` (без ожидания ответа от сервера 200–500 мс), предварительно сохраняя снимок `previousCart = queryClient.getQueryData(['cart'])`.
   * Если сервер вернул ошибку (например, товар закончился), в `onError` состояние откатывается к `previousCart`, а в `onSettled` вызывается `queryClient.invalidateQueries({ queryKey: ['cart'] })`.
4. **Хранение фильтров каталога и пагинации в URL (`useSearchParams`):**
   * Состояние фильтров, сортировки и страницы пагинации в e-commerce всегда хранят в query-параметрах URL, а не в локальном `useState`: это сохраняет фильтры при `F5`, поддерживает кнопки браузера «Назад / Вперёд» и позволяет делиться ссылкой на выборку.
