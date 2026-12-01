import {
  DebtDirection,
  DebtPersonEntry,
  DebtSettlementAllocation,
  Transaction,
} from '../types';

export interface OpenDebtEntryView {
  key: string; // `${debtTxId}::${debtEntryId}`
  debtTxId: string;
  debtEntryId: string;
  personName: string;
  displayLabel: string;
  direction: DebtDirection; // 'lent' = owed to me, 'borrowed' = owed by me
  originalAmount: number;
  remainingAmount: number;
  settledAmount: number;
  date: string;
  time?: string;
  accountId: string;
  description?: string;
  categoryName?: string;
  settledAt?: number;
  createdAt: number;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export function makeDebtEntryKey(debtTxId: string, debtEntryId?: string): string {
  return `${debtTxId}::${debtEntryId || 'default'}`;
}

/**
 * Resolves normalized debt entries for a debt-tagged transaction.
 * If no explicit person name was entered, gracefully falls back to tx.description or categoryName.
 */
export function getTransactionDebtEntries(tx: Transaction): DebtPersonEntry[] {
  if (!tx.debtDirection) return [];
  if (Array.isArray(tx.debtEntries) && tx.debtEntries.length > 0) {
    return tx.debtEntries.map((entry, idx) => ({
      id: entry.id || `${tx.id}_de_${idx}`,
      personName:
        (entry.personName || '').trim() ||
        (tx.description || '').trim() ||
        (tx.categoryName || '').trim() ||
        '—',
      amount: round2(Math.max(0, entry.amount)),
      remainingAmount: round2(Math.max(0, Math.min(entry.amount, entry.remainingAmount))),
      settledAt: entry.settledAt,
    }));
  }

  return [
    {
      id: `${tx.id}_de_0`,
      personName:
        (tx.description || '').trim() ||
        (tx.categoryName || '').trim() ||
        '—',
      amount: round2(Math.max(0, tx.amount)),
      remainingAmount: round2(Math.max(0, tx.amount)),
    },
  ];
}

/**
 * Collects unique known person names from all past debts for instant autocomplete suggestions.
 */
export function collectKnownDebtPersonNames(
  transactions: Transaction[],
  extraNames: string[] = []
): string[] {
  const set = new Set<string>();
  extraNames.forEach((n) => {
    const clean = (n || '').trim();
    if (clean && clean !== '—') set.add(clean);
  });
  for (const tx of transactions) {
    if (!tx.debtEntries || tx.debtEntries.length === 0) continue;
    for (const entry of tx.debtEntries) {
      const clean = (entry.personName || '').trim();
      if (clean && clean !== '—') set.add(clean);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Given a list of all transactions, recomputes every debt entry's `remainingAmount`
 * from original amounts minus all valid `isDebtSettlement` allocations referencing them.
 * Guarantees 100% ledger consistency across create/edit/delete/repair without drift.
 */
export function recalculateAllDebtBalances(transactions: Transaction[]): {
  transactions: Transaction[];
  fixedCount: number;
} {
  // 1. Sum all recorded settlement allocations per (debtTxId, debtEntryId)
  const settledMap = new Map<string, number>();
  const latestSettledAtMap = new Map<string, number>();

  for (const tx of transactions) {
    if (!tx?.isDebtSettlement || !Array.isArray(tx.settlementAllocations)) continue;
    for (const alloc of tx.settlementAllocations) {
      if (!alloc || !alloc.debtTxId || !(alloc.appliedAmount > 0)) continue;
      const key = makeDebtEntryKey(alloc.debtTxId, alloc.debtEntryId);
      settledMap.set(key, round2((settledMap.get(key) || 0) + alloc.appliedAmount));
      const ts = tx.updatedAt || tx.createdAt || Date.now();
      latestSettledAtMap.set(key, Math.max(latestSettledAtMap.get(key) || 0, ts));
    }
  }

  let fixedCount = 0;
  const updated = transactions.map((tx) => {
    if (!tx.debtDirection) {
      return tx;
    }
    const baseEntries =
      Array.isArray(tx.debtEntries) && tx.debtEntries.length > 0
        ? tx.debtEntries
        : getTransactionDebtEntries(tx);
    let txDirty = !Array.isArray(tx.debtEntries) || tx.debtEntries.length === 0;
    const nextEntries: DebtPersonEntry[] = baseEntries.map((entry) => {
      const exactKey = makeDebtEntryKey(tx.id, entry.id);
      const defaultKey = makeDebtEntryKey(tx.id, 'default');
      const altSingleKey = makeDebtEntryKey(tx.id, `${tx.id}_de_0`);
      const totalSettled =
        settledMap.get(exactKey) ??
        (baseEntries.length === 1
          ? settledMap.get(defaultKey) ?? settledMap.get(altSingleKey)
          : 0) ??
        0;
      const resolvedLatestTs =
        latestSettledAtMap.get(exactKey) ??
        (baseEntries.length === 1
          ? latestSettledAtMap.get(defaultKey) ?? latestSettledAtMap.get(altSingleKey)
          : undefined);
      const nextRemaining = round2(Math.max(0, entry.amount - totalSettled));
      const nextSettledAt =
        nextRemaining <= 0.009
          ? entry.settledAt || resolvedLatestTs || Date.now()
          : undefined;
      if (
        Math.abs(nextRemaining - Number(entry.remainingAmount ?? entry.amount)) > 0.009 ||
        Boolean(nextSettledAt) !== Boolean(entry.settledAt)
      ) {
        txDirty = true;
      }
      const { settledAt: _prevSettledAt, ...restEntry } = entry;
      return {
        ...restEntry,
        remainingAmount: nextRemaining <= 0.009 ? 0 : nextRemaining,
        ...(nextSettledAt ? { settledAt: nextSettledAt } : {}),
      };
    });

    if (txDirty) {
      fixedCount++;
      return { ...tx, debtEntries: nextEntries, updatedAt: Date.now() };
    }
    return tx;
  });

  return { transactions: updated, fixedCount };
}

/**
 * Extracts flattened debt items from transactions for DebtsView / Sidebar / Settlement picker.
 */
export function buildDebtItemViews(transactions: Transaction[]): OpenDebtEntryView[] {
  const list: OpenDebtEntryView[] = [];
  for (const tx of transactions) {
    if (!tx.debtDirection) continue;
    const entries = getTransactionDebtEntries(tx);
    entries.forEach((entry) => {
      const rem = round2(Math.max(0, entry.remainingAmount));
      const orig = round2(Math.max(0, entry.amount));
      const displayLabel =
        entry.personName && entry.personName !== '—'
          ? entry.personName
          : (tx.description || '').trim() || (tx.categoryName || '').trim() || '—';
      list.push({
        key: makeDebtEntryKey(tx.id, entry.id),
        debtTxId: tx.id,
        debtEntryId: entry.id,
        personName: entry.personName,
        displayLabel,
        direction: tx.debtDirection!,
        originalAmount: orig,
        remainingAmount: rem,
        settledAmount: round2(Math.max(0, orig - rem)),
        date: tx.date,
        time: tx.time,
        accountId: tx.accountId,
        description: tx.description,
        categoryName: tx.categoryName,
        settledAt: entry.settledAt,
        createdAt: tx.createdAt || 0,
      });
    });
  }
  return list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
}

/**
 * Allocates a settlement payment amount sequentially across selected debts
 * strictly in the user's chosen priority order.
 * Any surplus remaining after all selected debts reach 0 is NOT applied anywhere else.
 */
export function allocateSettlementByPriority(
  orderedTargets: Array<{ debtTxId: string; debtEntryId: string; remainingAmount: number }>,
  paymentAmount: number
): {
  allocations: DebtSettlementAllocation[];
  totalApplied: number;
  unappliedSurplus: number;
} {
  let pool = round2(Math.max(0, paymentAmount));
  const allocations: DebtSettlementAllocation[] = [];
  let totalApplied = 0;

  orderedTargets.forEach((target, idx) => {
    const rem = round2(Math.max(0, target.remainingAmount));
    if (pool <= 0 || rem <= 0) return;
    const applied = round2(Math.min(pool, rem));
    if (applied > 0) {
      allocations.push({
        debtTxId: target.debtTxId,
        debtEntryId: target.debtEntryId,
        appliedAmount: applied,
        orderIndex: idx,
      });
      pool = round2(pool - applied);
      totalApplied = round2(totalApplied + applied);
    }
  });

  return {
    allocations,
    totalApplied,
    unappliedSurplus: Math.max(0, pool),
  };
}

/**
 * Summarizes total remaining owed to me ('lent') and owed by me ('borrowed').
 */
export function summarizeDebts(transactions: Transaction[]): {
  owedToMe: number;
  owedByMe: number;
  openToMeCount: number;
  openByMeCount: number;
  netBalance: number;
} {
  const items = buildDebtItemViews(transactions);
  let owedToMe = 0;
  let owedByMe = 0;
  let openToMeCount = 0;
  let openByMeCount = 0;

  for (const item of items) {
    if (item.remainingAmount <= 0.009) continue;
    if (item.direction === 'lent') {
      owedToMe = round2(owedToMe + item.remainingAmount);
      openToMeCount++;
    } else {
      owedByMe = round2(owedByMe + item.remainingAmount);
      openByMeCount++;
    }
  }

  return {
    owedToMe,
    owedByMe,
    openToMeCount,
    openByMeCount,
    netBalance: round2(owedToMe - owedByMe),
  };
}
