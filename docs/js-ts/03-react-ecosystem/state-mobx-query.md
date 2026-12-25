---
title: "State Management: MobX, Zustand, and TanStack Query"
description: "Separating Client State (UI state via MobX/Zustand) from Server State (async API cache via TanStack Query), alongside normalization, Optimistic UI, and URL state patterns."
tags: ["js", "ts", "react-ecosystem"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# State Management: MobX, Zustand, and TanStack Query

In Senior Frontend / FullStack interviews, a key sign of architectural maturity is **separating application state into Client State (UI state) and Server State (cached backend data)** and picking the right tool for each domain.

---

## Separation of Concerns: Client State vs Server State

| Dimension | Client State (UI State) | Server State (Async API Data) |
| :--- | :--- | :--- |
| **Source of Truth** | Local in the browser (modal open state, theme, wizard steps, form drafts, pre-auth cart). | Remote server / database (product catalog, user profile, order history). |
| **Core Challenges** | Predictable updates, preventing unnecessary sibling component re-renders. | Caching, invalidation, request deduplication, pagination, Optimistic UI, network retries. |
| **Tools** | **MobX**, **Zustand**, Redux Toolkit, Context API. | **TanStack Query (React Query)**, SWR, RTK Query. |

---

## MobX Architecture: Transparent Reactive Programming

Unlike Redux (single immutable store, reducers, actions), **MobX** is built on **mutable object-oriented state** and an ES6 **`Proxy`** dependency graph:

### Four Core MobX Concepts

1. **`observable` (`makeAutoObservable`):** Makes class fields trackable. MobX automatically records which exact properties a component reads during render.
2. **`computed` (`get total()` getters):** Derived values that are **lazily cached** and recompute **only** when their underlying `observable` dependencies change.
3. **`action` (`runInAction`):** Methods that mutate state. MobX batches all mutations inside an `action`, triggering subscribed component re-renders once at transaction completion (for async methods, wrap post-`await` mutations inside `runInAction(() => { ... })`).
4. **`observer` (`mobx-react-lite`):** HOC wrapper for functional React components that subscribes each component **granularly** to only the store properties it accessed during render.

```tsx
import { makeAutoObservable, runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';

class CartStore {
  items: Array<{ id: string; price: number; qty: number }> = [];
  isLoading = false;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
  }

  // Computed: cached until the items array changes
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
      // Wrap post-await mutations inside runInAction (MobX strict-mode requirement)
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

// Re-renders ONLY when cartStore.totalAmount changes
export const CartBadge = observer(({ store }: { store: CartStore }) => {
  return <span>Total: {store.totalAmount} BYN</span>;
});
```

* **Common MobX Pitfall:** Destructuring `observable` fields before passing them into an `observer` child (`const { totalAmount } = store; return <Badge total={totalAmount} />`)—the property read happens inside the parent component, causing the parent to re-render instead of `Badge`. Always pass the store object itself.

---

## Comparing MobX vs Zustand vs TanStack Query

* **When to Choose MobX:** Complex client-side domain models (canvas editors, multi-step configurators, CRMs with dozens of interdependent computed fields) and teams with OOP backgrounds (PHP/C#/Java).
* **When to Choose Zustand:** Lightweight, zero-boilerplate store built on immutable updates and selector hooks (`useStore((s) => s.theme)`) without requiring `observer()` wrappers.
* **When to Choose TanStack Query:** For **all** data fetched from REST/GraphQL APIs—automatically handles cross-component request deduplication, background refetching (`staleTime` vs `gcTime`), key-based caching (`queryKey: ['orders', { status }]`), infinite scroll (`useInfiniteQuery`), and Optimistic UI (`onMutate` -> rollback in `onError`).

---

## E-Commerce State Patterns: Normalization, Optimistic UI, and URL State

1. **Client Store Normalization (`entities` + `ids`):**
   * Storing a cart or catalog as a flat array of objects leads to $O(N)$ updates and full-list re-renders when a single item changes.
   * **Fix:** Store records as a lookup map `entities: Record<number, CartItem>` alongside an ordered `ids: number[]` array. Each `CartItem` component subscribes solely to its own `id` (via selector or MobX `observable.map`), updating in $O(1)$.
2. **Memoized Selectors (`createSelector`):**
   * In Redux Toolkit, selectors returning newly filtered arrays (`state.products.filter(...)`) allocate a fresh reference on every store update and force re-renders. Use `createSelector` (Reselect) to memoize derived slices.
3. **Optimistic UI with Rollback in TanStack Query:**
   * When incrementing cart item quantity, update the UI immediately inside `onMutate` (without waiting 200–500 ms for network round-trip), snapshotting `previousCart = queryClient.getQueryData(['cart'])`.
   * If the server rejects the mutation (e.g., out of stock), roll back to `previousCart` in `onError` and invalidate `['cart']` in `onSettled`.
4. **Persisting Catalog Filters & Pagination in the URL (`useSearchParams`):**
   * In e-commerce storefronts, keep active filters, sort order, and pagination page inside URL query parameters rather than local `useState`: filters survive `F5` reloads, support browser Back/Forward navigation, and make filtered views shareable via URL.
