import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  HandCoins,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAppData, useAppActions } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import {
  buildDebtItemViews,
  isTrivialDebtRemainder,
  OpenDebtEntryView,
  summarizeDebtItems,
} from '../utils/debts';
import { formatCurrency } from '../utils/dateCycle';

type DebtFilter = 'all' | 'lent' | 'borrowed' | 'settled';

const UNDO_DURATION_MS = 5000;
const LONG_PRESS_MS = 450;
const SWIPE_THRESHOLD_RATIO = 0.2;

interface SwipeableDebtCardProps {
  item: OpenDebtEntryView;
  currencySymbol: string;
  language: 'ar' | 'en';
  isSelectionMode: boolean;
  isSelected: boolean;
  isTrivial: boolean;
  onTap: (item: OpenDebtEntryView, shiftKey: boolean) => void;
  onLongPress: (item: OpenDebtEntryView) => void;
  onSwipeCancel: (item: OpenDebtEntryView) => void;
  onQuickSettle: (item: OpenDebtEntryView) => void;
  onQuickWaive: (item: OpenDebtEntryView) => void;
  t: (key: any) => string;
}

const SwipeableDebtCard: React.FC<SwipeableDebtCardProps> = ({
  item,
  currencySymbol,
  language,
  isSelectionMode,
  isSelected,
  isTrivial,
  onTap,
  onLongPress,
  onSwipeCancel,
  onQuickSettle,
  onQuickWaive,
  t,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    cardWidth: number;
    longPressTimer: number | null;
    longPressFired: boolean;
    swipeStarted: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lockedAxis: 'none',
    cardWidth: 320,
    longPressTimer: null,
    longPressFired: false,
    swipeStarted: false,
  });

  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDraggingHorizontal, setIsDraggingHorizontal] = useState(false);

  const clearLongPressTimer = () => {
    if (pointerStateRef.current.longPressTimer !== null) {
      window.clearTimeout(pointerStateRef.current.longPressTimer);
      pointerStateRef.current.longPressTimer = null;
    }
  };

  useEffect(() => clearLongPressTimer, []);

  const isSettled = item.remainingAmount <= 0.009;
  const isLent = item.direction === 'lent';
  const progressPct =
    item.originalAmount > 0
      ? Math.min(100, (item.settledAmount / item.originalAmount) * 100)
      : 0;
  const fmt = (n: number) => formatCurrency(n, currencySymbol, language);
  const armedForCancel =
    Math.abs(dragOffsetX) >= (pointerStateRef.current.cardWidth || 320) * SWIPE_THRESHOLD_RATIO;

  return (
    <div className="relative overflow-hidden rounded-2xl select-none" style={{ contain: 'layout style' }}>
      {/* Contextual 20% Edge Swipe Reveal Tray */}
      {!isSelectionMode && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 rounded-2xl flex items-center justify-between px-5 transition-opacity duration-150 ${
            Math.abs(dragOffsetX) > 6 ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          style={{
            backgroundColor: armedForCancel
              ? 'var(--status-danger)'
              : 'rgba(255, 59, 48, 0.22)',
          }}
        >
          <div className="flex items-center gap-2 text-white font-extrabold text-xs">
            <Trash2
              className={`w-4 h-4 transition-transform duration-150 ${
                armedForCancel ? 'scale-125' : 'scale-100'
              }`}
            />
            <span>{t('debtCancelTrackingBtn')}</span>
          </div>
          <div className="flex items-center gap-2 text-white font-extrabold text-xs">
            <span>{t('debtCancelTrackingBtn')}</span>
            <Trash2
              className={`w-4 h-4 transition-transform duration-150 ${
                armedForCancel ? 'scale-125' : 'scale-100'
              }`}
            />
          </div>
        </div>
      )}

      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          clearLongPressTimer();
          const rect = cardRef.current?.getBoundingClientRect();
          pointerStateRef.current = {
            active: true,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            lockedAxis: 'none',
            cardWidth: rect?.width || 320,
            longPressFired: false,
            swipeStarted: false,
            longPressTimer: window.setTimeout(() => {
              pointerStateRef.current.longPressFired = true;
              onLongPress(item);
            }, LONG_PRESS_MS),
          };
        }}
        onPointerMove={(e) => {
          const st = pointerStateRef.current;
          if (!st.active || st.pointerId !== e.pointerId) return;
          const dx = e.clientX - st.startX;
          const dy = e.clientY - st.startY;
          if (Math.hypot(dx, dy) > 8) {
            clearLongPressTimer();
          }
          if (isSelectionMode || e.pointerType === 'mouse') return;

          if (st.lockedAxis === 'none' && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            st.lockedAxis = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
            if (st.lockedAxis === 'horizontal') {
              st.swipeStarted = true;
              setIsDraggingHorizontal(true);
              try {
                cardRef.current?.setPointerCapture(e.pointerId);
              } catch {}
            }
          }

          if (st.lockedAxis === 'horizontal') {
            const clamped = Math.max(-st.cardWidth * 0.48, Math.min(st.cardWidth * 0.48, dx));
            setDragOffsetX(clamped);
          }
        }}
        onPointerUp={(e) => {
          const st = pointerStateRef.current;
          clearLongPressTimer();
          if (!st.active) return;
          st.active = false;
          setIsDraggingHorizontal(false);

          const dx = e.clientX - st.startX;
          const wasHorizontal = st.lockedAxis === 'horizontal';
          const threshold = (st.cardWidth || 320) * SWIPE_THRESHOLD_RATIO;
          setDragOffsetX(0);

          if (wasHorizontal && Math.abs(dx) >= threshold && !isSelectionMode) {
            onSwipeCancel(item);
            return;
          }
          if (st.longPressFired || wasHorizontal) return;
        }}
        onPointerCancel={() => {
          clearLongPressTimer();
          pointerStateRef.current.active = false;
          setIsDraggingHorizontal(false);
          setDragOffsetX(0);
        }}
        onClick={(e) => {
          const st = pointerStateRef.current;
          if (st.longPressFired || st.swipeStarted) {
            st.longPressFired = false;
            st.swipeStarted = false;
            return;
          }
          onTap(item, e.shiftKey);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTap(item, e.shiftKey);
          }
        }}
        className={`group relative w-full text-start p-4 rounded-2xl border cursor-pointer active:scale-[0.985] ${
          isDraggingHorizontal ? '' : 'transition-transform duration-200'
        } ${
          isSelected
            ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
            : isSettled
            ? 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] opacity-65'
            : isLent
            ? 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-emerald-500/45'
            : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-red-500/45'
        }`}
        style={{
          transform: `translate3d(${dragOffsetX}px, 0, 0)`,
          touchAction: 'pan-y manipulation',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          {/* Leading: Checkbox (in Selection Mode) + Direction Icon + Info */}
          <div className="flex items-center gap-3 min-w-0">
            {isSelectionMode && (
              <div
                className={`w-5 h-5 rounded-[6px] border-2 flex items-center justify-center shrink-0 transition-transform duration-150 ${
                  isSelected
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white scale-105'
                    : 'border-[var(--border-strong)] bg-[var(--bg-tertiary)]'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
              </div>
            )}
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isSettled
                  ? 'bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]'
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
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 font-medium">
                {isLent ? t('debtOwedToMeTag') : t('debtIOweTag')}
                {' · '}
                {item.date}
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

          {/* Trailing: Amounts & Quick Actions */}
          <div className="text-end shrink-0 flex flex-col items-end gap-1.5">
            {isSettled ? (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-1 text-[11px] font-bold text-[var(--text-tertiary)]">
                  <Clock className="w-3 h-3" />
                  <span>{t('debtSettledBadge')}</span>
                </div>
                {!isSelectionMode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSwipeCancel(item);
                    }}
                    title={t('debtCancelTrackingBtn')}
                    aria-label={t('debtCancelTrackingBtn')}
                    className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <div>
                    <p
                      dir="ltr"
                      className={`text-sm font-black font-mono tabular-nums ${
                        isLent ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {fmt(item.remainingAmount)}
                    </p>
                    {item.settledAmount > 0 && (
                      <p dir="ltr" className="text-[10px] text-[var(--text-tertiary)] font-mono tabular-nums mt-0.5">
                        {t('debtOfOriginalLabel').replace('{amount}', fmt(item.originalAmount))}
                      </p>
                    )}
                  </div>
                  {!isSelectionMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSwipeCancel(item);
                      }}
                      title={t('debtCancelTrackingBtn')}
                      aria-label={t('debtCancelTrackingBtn')}
                      className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {!isSelectionMode && (
                  <div className="flex items-center gap-1.5">
                    {isTrivial && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickWaive(item);
                        }}
                        className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[10px] font-bold cursor-pointer active:scale-95 transition"
                      >
                        {t('debtWaiveShortBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickSettle(item);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[10px] font-bold cursor-pointer active:scale-95 transition"
                    >
                      {t('debtModeSettle')}
                    </button>
                  </div>
                )}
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
              {Math.round(progressPct)}% {t('debtSettledBadge')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export const DebtsView: React.FC = () => {
  const { transactions, settings, t } = useAppData();
  const {
    setIsDebtsViewOpen,
    openAddTxModalWithDebt,
    openTxDetailsModal,
    cancelDebtTracking,
    waiveDebtRemainders,
    showToast,
  } = useAppActions();

  const isArabic = settings.language === 'ar';
  const currencySymbol = settings.currencySymbol || '£';

  const [filter, setFilter] = useState<DebtFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [lastAnchorKey, setLastAnchorKey] = useState<string | null>(null);
  const [dismissedTrivialKeys, setDismissedTrivialKeys] = useState<Set<string>>(() => new Set());

  // 5-second live Undo queue (optimistic UI removal before committing to AppContext + RTDB)
  const [pendingUndoBatch, setPendingUndoBatch] = useState<{
    items: OpenDebtEntryView[];
    startedAt: number;
    expiresAt: number;
  } | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState<number>(5);
  const [undoProgress, setUndoProgress] = useState<number>(1);
  const undoTimerRef = useRef<number | null>(null);
  const undoIntervalRef = useRef<number | null>(null);
  const pendingUndoBatchRef = useRef(pendingUndoBatch);
  pendingUndoBatchRef.current = pendingUndoBatch;
  const cancelDebtTrackingRef = useRef(cancelDebtTracking);
  cancelDebtTrackingRef.current = cancelDebtTracking;

  const commitBatchNow = useCallback(
    (batch: { items: OpenDebtEntryView[] } | null) => {
      if (!batch || batch.items.length === 0) return;
      cancelDebtTrackingRef.current(
        batch.items.map((it) => ({ debtTxId: it.debtTxId, debtEntryId: it.debtEntryId }))
      );
    },
    []
  );

  const clearUndoTimers = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (undoIntervalRef.current !== null) {
      window.clearInterval(undoIntervalRef.current);
      undoIntervalRef.current = null;
    }
  }, []);

  // Commit any pending deletion cleanly on unmount
  useEffect(() => {
    return () => {
      clearUndoTimers();
      if (pendingUndoBatchRef.current) {
        commitBatchNow(pendingUndoBatchRef.current);
      }
    };
  }, [clearUndoTimers, commitBatchNow]);

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedKeys([]);
    setLastAnchorKey(null);
  }, []);

  useBackInterceptor('debts_multi_select', isSelectionMode, exitSelectionMode);

  useEffect(() => {
    if (!isSelectionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        exitSelectionMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSelectionMode, exitSelectionMode]);

  const rawItems = useMemo(() => buildDebtItemViews(transactions), [transactions]);

  const pendingUndoKeySet = useMemo(
    () => new Set((pendingUndoBatch?.items || []).map((i) => i.key)),
    [pendingUndoBatch]
  );

  const visibleItems = useMemo(
    () => rawItems.filter((item) => !pendingUndoKeySet.has(item.key)),
    [rawItems, pendingUndoKeySet]
  );

  const summary = useMemo(() => summarizeDebtItems(visibleItems), [visibleItems]);

  const trivialOpenDebts = useMemo(
    () =>
      visibleItems.filter(
        (item) =>
          !dismissedTrivialKeys.has(item.key) &&
          isTrivialDebtRemainder(item.originalAmount, item.remainingAmount)
      ),
    [visibleItems, dismissedTrivialKeys]
  );

  const filteredItems = useMemo(() => {
    let items: OpenDebtEntryView[] = visibleItems;

    if (filter === 'lent') items = items.filter((i) => i.direction === 'lent');
    else if (filter === 'borrowed') items = items.filter((i) => i.direction === 'borrowed');
    else if (filter === 'settled') items = items.filter((i) => i.remainingAmount <= 0.009);
    else items = items.filter((i) => i.remainingAmount > 0.009);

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
  }, [visibleItems, filter, searchQuery]);

  const triggerOptimisticCancel = useCallback(
    (itemsToCancel: OpenDebtEntryView[]) => {
      if (!itemsToCancel || itemsToCancel.length === 0) return;

      // Flush any previous un-committed undo batch first
      clearUndoTimers();
      if (pendingUndoBatchRef.current) {
        commitBatchNow(pendingUndoBatchRef.current);
      }

      const now = Date.now();
      const nextBatch = {
        items: itemsToCancel,
        startedAt: now,
        expiresAt: now + UNDO_DURATION_MS,
      };
      setPendingUndoBatch(nextBatch);
      setUndoSecondsLeft(5);
      setUndoProgress(1);
      exitSelectionMode();

      undoIntervalRef.current = window.setInterval(() => {
        const remainingMs = Math.max(0, nextBatch.expiresAt - Date.now());
        setUndoSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
        setUndoProgress(Math.max(0, Math.min(1, remainingMs / UNDO_DURATION_MS)));
      }, 60);

      undoTimerRef.current = window.setTimeout(() => {
        clearUndoTimers();
        commitBatchNow(nextBatch);
        setPendingUndoBatch(null);
      }, UNDO_DURATION_MS);
    },
    [clearUndoTimers, commitBatchNow, exitSelectionMode]
  );

  const handleUndoCancel = useCallback(() => {
    clearUndoTimers();
    setPendingUndoBatch(null);
  }, [clearUndoTimers]);

  const handleCardTap = useCallback(
    (item: OpenDebtEntryView, shiftKey: boolean) => {
      if (!isSelectionMode) {
        const tx = transactions.find((tItem) => tItem.id === item.debtTxId);
        if (tx) openTxDetailsModal?.(tx);
        return;
      }
      if (shiftKey && lastAnchorKey) {
        const aIdx = filteredItems.findIndex((i) => i.key === lastAnchorKey);
        const bIdx = filteredItems.findIndex((i) => i.key === item.key);
        if (aIdx >= 0 && bIdx >= 0) {
          const [start, end] = aIdx <= bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          const rangeKeys = filteredItems.slice(start, end + 1).map((i) => i.key);
          setSelectedKeys((prev) => Array.from(new Set([...prev, ...rangeKeys])));
          setLastAnchorKey(item.key);
          return;
        }
      }
      setSelectedKeys((prev) =>
        prev.includes(item.key) ? prev.filter((k) => k !== item.key) : [...prev, item.key]
      );
      setLastAnchorKey(item.key);
    },
    [filteredItems, isSelectionMode, lastAnchorKey, openTxDetailsModal, transactions]
  );

  const handleLongPress = useCallback((item: OpenDebtEntryView) => {
    setIsSelectionMode(true);
    setSelectedKeys((prev) => (prev.includes(item.key) ? prev : [...prev, item.key]));
    setLastAnchorKey(item.key);
  }, []);

  const fmt = (n: number) => formatCurrency(n, currencySymbol, settings.language);

  const FilterPill: React.FC<{ label: string; value: DebtFilter; count?: number }> = ({
    label,
    value,
    count,
  }) => (
    <button
      type="button"
      onClick={() => setFilter(value)}
      className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-bold shrink-0 transition cursor-pointer active:scale-95 ${
        filter === value
          ? 'bg-[var(--accent-primary)] text-white shadow-md'
          : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
      }`}
    >
      {label}
      {count != null && count > 0 && (
        <span
          className={`ms-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold tabular-nums ${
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
      className="w-full h-[100dvh] flex flex-col bg-[var(--bg-primary)] select-none"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Sticky Header */}
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-[var(--border-subtle)] shrink-0 bg-[var(--bg-secondary)] z-[100]">
        <button
          type="button"
          onClick={() => {
            if (isSelectionMode) {
              exitSelectionMode();
              return;
            }
            if (pendingUndoBatchRef.current) {
              clearUndoTimers();
              commitBatchNow(pendingUndoBatchRef.current);
              setPendingUndoBatch(null);
            }
            setIsDebtsViewOpen(false);
          }}
          className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer active:scale-95"
          aria-label={t('back')}
        >
          <ArrowLeft className="w-4 h-4 rtl:scale-x-[-1]" />
        </button>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-black text-[var(--text-primary)] leading-tight">
            {t('debtsPageTitle')}
          </h2>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {t('debtsPageSubtitle')}
          </p>
        </div>

        {/* Multi-Select Mode Toggle */}
        {visibleItems.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (isSelectionMode) {
                exitSelectionMode();
              } else {
                setIsSelectionMode(true);
              }
            }}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition cursor-pointer active:scale-95 border ${
              isSelectionMode
                ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'bg-[var(--bg-tertiary)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title={t('debtMultiSelectBtn')}
            aria-label={t('debtMultiSelectBtn')}
          >
            <CheckSquare className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            openAddTxModalWithDebt?.({
              enabled: true,
              direction: 'lent',
            })
          }
          className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--accent-primary)] flex items-center justify-center text-white hover:bg-[var(--accent-hover)] transition cursor-pointer active:scale-95 shadow-lg shadow-[var(--accent-primary)]/30"
          aria-label={t('debtAddNewBtn')}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Summary Cards */}
      <div className="px-4 pt-4 pb-3 shrink-0">
        <div className="grid grid-cols-3 gap-2.5">
          {/* Owed To Me */}
          <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-emerald-500/25 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
              <TrendingUp className="w-3 h-3" />
              <span>{t('debtOwedToMeTag')}</span>
            </div>
            <div dir="ltr" className="text-base font-black font-mono text-emerald-400 leading-tight tabular-nums">
              {fmt(summary.owedToMe)}
            </div>
            <div className="text-[10px] text-emerald-500/80 tabular-nums">
              {summary.openToMeCount} {t('debtOpenCountLabel')}
            </div>
          </div>

          {/* Owed By Me */}
          <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-red-500/25 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-red-400 uppercase tracking-wider">
              <TrendingDown className="w-3 h-3" />
              <span>{t('debtIOweTag')}</span>
            </div>
            <div dir="ltr" className="text-base font-black font-mono text-red-400 leading-tight tabular-nums">
              {fmt(summary.owedByMe)}
            </div>
            <div className="text-[10px] text-red-500/80 tabular-nums">
              {summary.openByMeCount} {t('debtOpenCountLabel')}
            </div>
          </div>

          {/* Net */}
          <div
            className={`p-3 rounded-2xl bg-[var(--bg-secondary)] border space-y-1 ${
              summary.netBalance >= 0 ? 'border-blue-500/25' : 'border-amber-500/25'
            }`}
          >
            <div
              className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider ${
                summary.netBalance >= 0 ? 'text-blue-400' : 'text-amber-400'
              }`}
            >
              <HandCoins className="w-3 h-3" />
              <span>{t('debtNetLabel')}</span>
            </div>
            <div
              dir="ltr"
              className={`text-base font-black font-mono leading-tight tabular-nums ${
                summary.netBalance >= 0 ? 'text-blue-400' : 'text-amber-400'
              }`}
            >
              {summary.netBalance >= 0 ? '+' : ''}
              {fmt(summary.netBalance)}
            </div>
            <div className={`text-[10px] ${summary.netBalance >= 0 ? 'text-blue-500/80' : 'text-amber-500/80'}`}>
              {summary.netBalance >= 0 ? t('debtNetFavor') : t('debtNetOwe')}
            </div>
          </div>
        </div>
      </div>

      {/* Trivial Remaining Debt Cleanup Banner ("مبلغ عبيط") */}
      {trivialOpenDebts.length > 0 && !isSelectionMode && (
        <div className="px-4 pb-3 shrink-0">
          <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--status-warning)]/40 space-y-2">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-[var(--status-warning)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-[var(--text-primary)]">
                  {t('debtTrivialPromptTitle')}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {trivialOpenDebts
                    .slice(0, 3)
                    .map((d) => `${d.displayLabel} (${fmt(d.remainingAmount)})`)
                    .join(' · ')}
                  {trivialOpenDebts.length > 3 ? ` +${trivialOpenDebts.length - 3}` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setDismissedTrivialKeys((prev) => {
                    const next = new Set(prev);
                    trivialOpenDebts.forEach((d) => next.add(d.key));
                    return next;
                  })
                }
                className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] text-xs font-bold cursor-pointer active:scale-95"
              >
                {t('debtTrivialKeepBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  waiveDebtRemainders(
                    trivialOpenDebts.map((d) => ({
                      debtTxId: d.debtTxId,
                      debtEntryId: d.debtEntryId,
                    }))
                  );
                  showToast(t('debtTrivialWaivedToast'), 'success');
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold cursor-pointer active:scale-95"
              >
                {t('debtTrivialWaiveAllBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search + Filter Row */}
      <div className="px-4 pb-3 shrink-0 space-y-2.5">
        <div className="relative">
          <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)] pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('debtSearchPlaceholder')}
            className="w-full min-h-[42px] ps-9 pe-9 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)] transition"
            style={{ fontSize: 'max(16px, 0.875rem)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('cancel')}
              className="absolute end-3 top-1/2 -translate-y-1/2 p-1 text-[var(--text-tertiary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <FilterPill
            label={t('debtFilterOpen')}
            value="all"
            count={summary.openToMeCount + summary.openByMeCount}
          />
          <FilterPill label={t('debtOwedToMeTag')} value="lent" count={summary.openToMeCount} />
          <FilterPill label={t('debtIOweTag')} value="borrowed" count={summary.openByMeCount} />
          <FilterPill label={t('debtSettledBadge')} value="settled" />
        </div>
      </div>

      {/* Debt Items List */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-24 space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
            <div className="text-5xl">💸</div>
            <p className="text-sm font-bold text-[var(--text-secondary)]">
              {searchQuery
                ? t('debtEmptySearch')
                : filter === 'settled'
                ? t('debtEmptySettled')
                : t('debtEmptyOpen')}
            </p>
            {filter === 'all' && !searchQuery && (
              <button
                type="button"
                onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'lent' })}
                className="mt-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer active:scale-95 transition"
              >
                {t('debtRecordNewCta')}
              </button>
            )}
          </div>
        ) : (
          filteredItems.map((item) => (
            <SwipeableDebtCard
              key={item.key}
              item={item}
              currencySymbol={currencySymbol}
              language={settings.language}
              isSelectionMode={isSelectionMode}
              isSelected={selectedKeys.includes(item.key)}
              isTrivial={isTrivialDebtRemainder(item.originalAmount, item.remainingAmount)}
              onTap={handleCardTap}
              onLongPress={handleLongPress}
              onSwipeCancel={(target) => triggerOptimisticCancel([target])}
              onQuickSettle={(target) =>
                openAddTxModalWithDebt?.({
                  enabled: true,
                  direction: target.direction,
                  isSettlement: true,
                  suggestedAmount: target.remainingAmount,
                  preselectedDebts: [{ debtTxId: target.debtTxId, debtEntryId: target.debtEntryId }],
                })
              }
              onQuickWaive={(target) => {
                waiveDebtRemainders([{ debtTxId: target.debtTxId, debtEntryId: target.debtEntryId }]);
                showToast(t('debtTrivialWaivedToast'), 'success');
              }}
              t={t}
            />
          ))
        )}
      </div>

      {/* Floating 5-Second Live Countdown Undo Bar (z-index: 400) */}
      {pendingUndoBatch && (
        <div
          className="fixed inset-x-4 bottom-20 z-[400] max-w-md mx-auto rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
          role="status"
          aria-live="polite"
        >
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                {t('debtCancelledCountToast').replace('{count}', String(pendingUndoBatch.items.length))}
              </p>
              <p dir="ltr" className="text-[10px] font-mono tabular-nums text-[var(--text-secondary)] mt-0.5">
                {t('debtUndoCountdownLabel').replace('{seconds}', String(undoSecondsLeft))}
              </p>
            </div>
            <button
              type="button"
              onClick={handleUndoCancel}
              className="min-h-[38px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('undoBtn')}</span>
            </button>
          </div>
          <div className="w-full h-1 bg-[var(--bg-tertiary)]">
            <div
              className="h-full bg-[var(--accent-primary)]"
              style={{
                transformOrigin: isArabic ? 'right' : 'left',
                transform: `scaleX(${undoProgress})`,
              }}
            />
          </div>
        </div>
      )}

      {/* Multi-Select Bottom Action Bar (z-index: 300) OR Default Bottom CTA Bar */}
      {isSelectionMode ? (
        <div
          className="fixed inset-x-0 bottom-0 z-[300] px-4 pt-3 pb-4 border-t border-[var(--border-strong)] bg-[var(--bg-secondary)] shadow-2xl flex items-center justify-between gap-2"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] text-xs font-black tabular-nums">
              {selectedKeys.length}
            </span>
            <button
              type="button"
              onClick={() => {
                const allFiltered = filteredItems.map((i) => i.key);
                const allSelected =
                  allFiltered.length > 0 && allFiltered.every((k) => selectedKeys.includes(k));
                setSelectedKeys(allSelected ? [] : allFiltered);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-primary)] text-xs font-bold cursor-pointer active:scale-95"
            >
              {filteredItems.length > 0 && filteredItems.every((k) => selectedKeys.includes(k.key))
                ? t('deselectAll')
                : t('selectAll')}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedKeys.length === 0}
              onClick={() => {
                const selectedSet = new Set(selectedKeys);
                const toCancel = visibleItems.filter((item) => selectedSet.has(item.key));
                triggerOptimisticCancel(toCancel);
              }}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--status-danger)] disabled:opacity-45 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t('debtCancelSelectedBtn')}</span>
            </button>
            <button
              type="button"
              onClick={exitSelectionMode}
              aria-label={t('cancel')}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer active:scale-95"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div
          className="shrink-0 px-4 pt-3 pb-4 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] grid grid-cols-2 gap-2.5"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'lent' })}
            className="min-h-[46px] py-3 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
          >
            <TrendingUp className="w-4 h-4" />
            <span>{t('debtILentBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => openAddTxModalWithDebt?.({ enabled: true, direction: 'borrowed' })}
            className="min-h-[46px] py-3 rounded-2xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
          >
            <TrendingDown className="w-4 h-4" />
            <span>{t('debtIBorrowedBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
