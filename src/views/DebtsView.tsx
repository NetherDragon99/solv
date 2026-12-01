import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  HandCoins,
  TrendingDown,
  TrendingUp,
  Search,
  X,
  Plus,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildDebtItemViews, summarizeDebts, OpenDebtEntryView } from '../utils/debts';
import { formatCurrency } from '../utils/dateCycle';

type DebtFilter = 'all' | 'lent' | 'borrowed' | 'settled';

export const DebtsView: React.FC = () => {
  const {
    transactions,
    settings,
    setIsDebtsViewOpen,
    openAddTxModalWithDebt,
    openTxDetailsModal,
    t,
  } = useApp();

  const isArabic = settings.language === 'ar';
  const currencySymbol = settings.currencySymbol || '£';

  const [filter, setFilter] = useState<DebtFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const summary = useMemo(() => summarizeDebts(transactions), [transactions]);
  const allItems = useMemo(() => buildDebtItemViews(transactions), [transactions]);

  const filteredItems = useMemo(() => {
    let items: OpenDebtEntryView[] = allItems;

    if (filter === 'lent') items = items.filter((i) => i.direction === 'lent');
    else if (filter === 'borrowed') items = items.filter((i) => i.direction === 'borrowed');
    else if (filter === 'settled') items = items.filter((i) => i.remainingAmount <= 0.009);
    else items = items.filter((i) => i.remainingAmount > 0.009); // 'all' = open only

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      items = items.filter(
        (i) =>
          i.displayLabel.toLowerCase().includes(q) ||
          (i.description || '').toLowerCase().includes(q) ||
          (i.categoryName || '').toLowerCase().includes(q)
      );
    }
    return items;
  }, [allItems, filter, searchQuery]);

  const fmt = (n: number) => formatCurrency(n, currencySymbol, settings.language);

  const FilterPill: React.FC<{ label: string; value: DebtFilter; count?: number }> = ({
    label,
    value,
    count,
  }) => (
    <button
      type="button"
      onClick={() => setFilter(value)}
      className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 transition cursor-pointer ${
        filter === value
          ? 'bg-[var(--accent-primary)] text-white shadow-md'
          : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
      }`}
    >
      {label}
      {count != null && count > 0 && (
        <span
          className={`ms-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
            filter === value ? 'bg-white/20 text-white' : 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div
      className="w-full h-full flex flex-col bg-[var(--bg-primary)]"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-4 pt-4 pb-3 border-b border-[var(--border-subtle)] shrink-0 bg-[var(--bg-secondary)]">
        <button
          type="button"
          onClick={() => setIsDebtsViewOpen(false)}
          className="w-9 h-9 rounded-xl bg-[var(--bg-tertiary)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer active:scale-95"
          aria-label={isArabic ? 'رجوع' : 'Back'}
        >
          <ArrowLeft className={`w-4 h-4 ${isArabic ? 'rotate-180' : ''}`} />
        </button>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-black text-[var(--text-primary)] leading-tight">
            {isArabic ? 'الديون والقروض' : 'Debts & Credits'}
          </h2>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {isArabic ? 'تتبع ما أُعطي وما أُخذ' : 'Track what you lent & owe'}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            openAddTxModalWithDebt?.({
              enabled: true,
              direction: 'lent',
            })
          }
          className="w-9 h-9 rounded-xl bg-[var(--accent-primary)] flex items-center justify-center text-white hover:bg-[var(--accent-hover)] transition cursor-pointer active:scale-95 shadow-lg shadow-[var(--accent-primary)]/30"
          aria-label={isArabic ? 'إضافة دين' : 'Add debt'}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Summary Cards */}
      <div className="px-4 pt-4 pb-3 shrink-0">
        <div className="grid grid-cols-3 gap-2.5">
          {/* Owed To Me */}
          <div className="p-3 rounded-2xl bg-emerald-500/8 border border-emerald-500/20 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
              <TrendingUp className="w-3 h-3" />
              <span>{isArabic ? 'ليا' : 'Owed to me'}</span>
            </div>
            <div className="text-base font-black font-mono text-emerald-400 leading-tight tabular-nums">
              {fmt(summary.owedToMe)}
            </div>
            <div className="text-[10px] text-emerald-500/80">
              {summary.openToMeCount} {isArabic ? 'دين مفتوح' : 'open'}
            </div>
          </div>

          {/* Owed By Me */}
          <div className="p-3 rounded-2xl bg-red-500/8 border border-red-500/20 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-red-400 uppercase tracking-wider">
              <TrendingDown className="w-3 h-3" />
              <span>{isArabic ? 'علي' : 'I owe'}</span>
            </div>
            <div className="text-base font-black font-mono text-red-400 leading-tight tabular-nums">
              {fmt(summary.owedByMe)}
            </div>
            <div className="text-[10px] text-red-500/80">
              {summary.openByMeCount} {isArabic ? 'دين مفتوح' : 'open'}
            </div>
          </div>

          {/* Net */}
          <div
            className={`p-3 rounded-2xl border space-y-1 ${
              summary.netBalance >= 0
                ? 'bg-blue-500/8 border-blue-500/20'
                : 'bg-amber-500/8 border-amber-500/20'
            }`}
          >
            <div
              className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider ${
                summary.netBalance >= 0 ? 'text-blue-400' : 'text-amber-400'
              }`}
            >
              <HandCoins className="w-3 h-3" />
              <span>{isArabic ? 'الصافي' : 'Net'}</span>
            </div>
            <div
              className={`text-base font-black font-mono leading-tight tabular-nums ${
                summary.netBalance >= 0 ? 'text-blue-400' : 'text-amber-400'
              }`}
            >
              {summary.netBalance >= 0 ? '+' : ''}{fmt(summary.netBalance)}
            </div>
            <div className={`text-[10px] ${summary.netBalance >= 0 ? 'text-blue-500/80' : 'text-amber-500/80'}`}>
              {summary.netBalance >= 0
                ? (isArabic ? 'الميزان لصالحك' : 'In your favor')
                : (isArabic ? 'مديون بالفرق' : 'You owe more')}
            </div>
          </div>
        </div>
      </div>

      {/* Search + Filter Row */}
      <div className="px-4 pb-3 shrink-0 space-y-2.5">
        {/* Search */}
        <div className="relative">
          <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)] pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isArabic ? 'بحث باسم الشخص أو الوصف...' : 'Search by person or description...'}
            className="w-full min-h-[40px] ps-9 pe-9 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)] transition"
            style={{ fontSize: 'max(16px, 0.875rem)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute end-3 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-tertiary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <FilterPill
            label={isArabic ? 'الكل' : 'Open'}
            value="all"
            count={summary.openToMeCount + summary.openByMeCount}
          />
          <FilterPill
            label={isArabic ? 'ليا' : 'Lent'}
            value="lent"
            count={summary.openToMeCount}
          />
          <FilterPill
            label={isArabic ? 'علي' : 'Borrowed'}
            value="borrowed"
            count={summary.openByMeCount}
          />
          <FilterPill label={isArabic ? 'مسددة' : 'Settled'} value="settled" />
        </div>
      </div>

      {/* Debt Items List */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
            <div className="text-5xl">💸</div>
            <p className="text-sm font-bold text-[var(--text-secondary)]">
              {searchQuery
                ? (isArabic ? 'لا توجد نتائج مطابقة' : 'No matching results')
                : filter === 'settled'
                ? (isArabic ? 'لا توجد ديون مسددة بعد' : 'No settled debts yet')
                : (isArabic ? 'لا توجد ديون مفتوحة' : 'No open debts')}
            </p>
            {filter === 'all' && !searchQuery && (
              <button
                type="button"
                onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'lent' })}
                className="mt-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer active:scale-95 transition"
              >
                {isArabic ? '+ سجّل دين جديد' : '+ Record a debt'}
              </button>
            )}
          </div>
        ) : (
          filteredItems.map((item) => {
            const isSettled = item.remainingAmount <= 0.009;
            const isLent = item.direction === 'lent';
            const progressPct =
              item.originalAmount > 0
                ? Math.min(100, ((item.settledAmount / item.originalAmount) * 100))
                : 0;

            return (
              <div
                key={item.key}
                role="button"
                tabIndex={0}
                onClick={() => {
                  const tx = transactions.find((t) => t.id === item.debtTxId);
                  if (tx) openTxDetailsModal?.(tx);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    const tx = transactions.find((t) => t.id === item.debtTxId);
                    if (tx) openTxDetailsModal?.(tx);
                  }
                }}
                className={`w-full text-start p-4 rounded-2xl border transition cursor-pointer active:scale-[0.98] ${
                  isSettled
                    ? 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] opacity-60'
                    : isLent
                    ? 'bg-emerald-500/5 border-emerald-500/20 hover:border-emerald-500/40'
                    : 'bg-red-500/5 border-red-500/20 hover:border-red-500/40'
                }`}
                style={{ contain: 'layout style' }}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: Icon + Info */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isSettled
                          ? 'bg-zinc-700/30 text-zinc-500'
                          : isLent
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-red-500/15 text-red-400'
                      }`}
                    >
                      {isSettled ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : isLent ? (
                        <TrendingUp className="w-5 h-5" />
                      ) : (
                        <TrendingDown className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p
                        dir="auto"
                        className="text-sm font-bold text-[var(--text-primary)] truncate leading-tight"
                      >
                        {item.displayLabel}
                      </p>
                      <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5 font-medium">
                        {isLent
                          ? (isArabic ? 'ليا' : 'Owed to me')
                          : (isArabic ? 'علي' : 'I owe')}
                        {' · '}{item.date}
                      </p>
                      {item.description && (
                        <p
                          dir="auto"
                          className="text-[10px] text-[var(--text-tertiary)] mt-0.5 truncate"
                        >
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Amounts & 1-Tap Settle */}
                  <div className="text-end shrink-0 flex flex-col items-end gap-1.5">
                    {isSettled ? (
                      <div className="flex items-center gap-1 text-[11px] font-bold text-zinc-500">
                        <Clock className="w-3 h-3" />
                        <span>{isArabic ? 'مسدد' : 'Settled'}</span>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p
                            className={`text-sm font-black font-mono tabular-nums ${
                              isLent ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {fmt(item.remainingAmount)}
                          </p>
                          {item.settledAmount > 0 && (
                            <p className="text-[10px] text-[var(--text-tertiary)] font-mono tabular-nums mt-0.5">
                              {isArabic ? 'من' : 'of'} {fmt(item.originalAmount)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAddTxModalWithDebt?.({
                              enabled: true,
                              direction: item.direction,
                              isSettlement: true,
                              suggestedAmount: item.remainingAmount,
                              preselectedDebts: [
                                { debtTxId: item.debtTxId, debtEntryId: item.debtEntryId },
                              ],
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[10px] font-bold cursor-pointer active:scale-95 transition"
                        >
                          {t('debtModeSettle')}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Progress Bar (only if partially settled) */}
                {!isSettled && item.settledAmount > 0 && progressPct > 0 && (
                  <div className="mt-3">
                    <div className="w-full h-1.5 rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isLent
                            ? 'bg-gradient-to-r from-emerald-600 to-emerald-400'
                            : 'bg-gradient-to-r from-red-600 to-red-400'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-[var(--text-tertiary)] mt-1 text-end font-mono tabular-nums">
                      {Math.round(progressPct)}% {isArabic ? 'مسدد' : 'settled'}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom CTA Bar */}
      <div
        className="shrink-0 px-4 pt-3 pb-4 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] grid grid-cols-2 gap-2.5"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'lent' })}
          className="py-3 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
        >
          <TrendingUp className="w-4 h-4" />
          <span>{isArabic ? 'سلّفت' : 'I Lent'}</span>
        </button>
        <button
          type="button"
          onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'borrowed' })}
          className="py-3 rounded-2xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
        >
          <TrendingDown className="w-4 h-4" />
          <span>{isArabic ? 'اقترضت' : 'I Borrowed'}</span>
        </button>
      </div>
    </div>
  );
};
