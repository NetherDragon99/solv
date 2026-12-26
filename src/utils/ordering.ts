import { Account, Category } from '../types';

/**
 * Sorts accounts consistently according to `settings.accountOrder` first,
 * falling back to each account's `orderIndex` (for cloud v4 object maps),
 * and preserving relative order for any unmentioned items.
 */
export function sortAccountsByOrder(accounts: Account[], accountOrder?: string[]): Account[] {
  if (!Array.isArray(accounts) || accounts.length === 0) return [];
  const orderMap = new Map<string, number>();
  if (Array.isArray(accountOrder)) {
    accountOrder.forEach((id, idx) => {
      if (id && !orderMap.has(id)) orderMap.set(id, idx);
    });
  }

  return accounts
    .map((acc, originalIdx) => ({ acc, originalIdx }))
    .sort((a, b) => {
      const rankA = orderMap.has(a.acc.id)
        ? (orderMap.get(a.acc.id) as number)
        : typeof a.acc.orderIndex === 'number'
        ? 10000 + a.acc.orderIndex
        : 20000 + a.originalIdx;
      const rankB = orderMap.has(b.acc.id)
        ? (orderMap.get(b.acc.id) as number)
        : typeof b.acc.orderIndex === 'number'
        ? 10000 + b.acc.orderIndex
        : 20000 + b.originalIdx;
      if (rankA !== rankB) return rankA - rankB;
      return a.originalIdx - b.originalIdx;
    })
    .map(({ acc }) => acc);
}

/**
 * Sorts categories consistently according to `settings.categoryOrder` first,
 * falling back to each category's `orderIndex`, and preserving relative order.
 */
export function sortCategoriesByOrder(categories: Category[], categoryOrder?: string[]): Category[] {
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const orderMap = new Map<string, number>();
  if (Array.isArray(categoryOrder)) {
    categoryOrder.forEach((id, idx) => {
      if (id && !orderMap.has(id)) orderMap.set(id, idx);
    });
  }

  return categories
    .map((cat, originalIdx) => ({ cat, originalIdx }))
    .sort((a, b) => {
      const rankA = orderMap.has(a.cat.id)
        ? (orderMap.get(a.cat.id) as number)
        : typeof a.cat.orderIndex === 'number'
        ? 10000 + a.cat.orderIndex
        : 20000 + a.originalIdx;
      const rankB = orderMap.has(b.cat.id)
        ? (orderMap.get(b.cat.id) as number)
        : typeof b.cat.orderIndex === 'number'
        ? 10000 + b.cat.orderIndex
        : 20000 + b.originalIdx;
      if (rankA !== rankB) return rankA - rankB;
      return a.originalIdx - b.originalIdx;
    })
    .map(({ cat }) => cat);
}

/**
 * Normalizes orderIndex on all items in an ordered array and returns both
 * updated items and the canonical ID array for `settings.accountOrder` / `settings.categoryOrder`.
 */
export function stampOrderIndices<T extends { id: string; orderIndex?: number }>(
  orderedItems: T[]
): { items: T[]; orderIds: string[] } {
  const seen = new Set<string>();
  const items: T[] = [];
  const orderIds: string[] = [];
  orderedItems.forEach((item) => {
    if (!item || !item.id || seen.has(item.id)) return;
    seen.add(item.id);
    const idx = items.length;
    items.push({ ...item, orderIndex: idx });
    orderIds.push(item.id);
  });
  return { items, orderIds };
}
