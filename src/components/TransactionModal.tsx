import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import { X, ArrowDown, ArrowUp, ArrowLeftRight, Calendar, Camera, Clock, Plus, ChevronDown, ChevronUp, LayoutGrid, RefreshCw, Trash2, CheckCircle2, AlertTriangle, AlertCircle, Check, PiggyBank, ShieldAlert, Wallet, Zap, Coins, TrendingUp, Sparkles, ReceiptText, HandCoins, ArrowUpDown, UserPlus } from 'lucide-react';
import { TransactionType, RecurringFrequency, RecurringTransaction, AdvancedScheduleConfig, Transaction, SavingsWithdrawalChoice, TaxFeeMode, TransferFeeMode, ManualFeeInputType, ExpenseBudgetPool, DebtDirection, DebtPersonEntry, DebtSettlementAllocation, PendingTxPrefillDraft } from '../types';
import { formatDateToYYYYMMDD, formatTimeToHHMM, formatCurrency, formatDisplayNumber } from '../utils/dateCycle';
import { buildOccurrenceKey, calculateNextDueDate, getScheduleSummaryText, migrateRecurringRule, normalizeHHMM, normalizeTimesList, getNextNOccurrences, OccurrencePreviewItem } from '../utils/recurring';
import { evaluateSmartBudget, SmartBudgetEvaluation, parseLocalDate, normalizeExpenseBudgetPool, canSendSmartBudgetNotificationToday, markSmartBudgetNotificationSentToday } from '../utils/smartBudgetEngine';
import { analyzeTransactionImpact, type TransactionImpactReport } from '../utils/budgetImpactAnalyzer';
import { resolveMessageLanguage } from '../utils/constants';
import { computeTransferFee, computeTaxFee, resolveTransferFeeSettings } from '../utils/transferFee';
import { AdvancedTaxFeeInput } from './AdvancedTaxFeeInput';
import { Numpad } from './Numpad';
import { MiniDateTimePicker } from './MiniDateTimePicker';
import { CategoryDirectoryModal } from './CategoryDirectoryModal';
import { CameraTransactionScannerModal } from './CameraTransactionScannerModal';
import { getLocalizedCurrencySymbol } from '../utils/currencies';
import { ShareFolder } from '../utils/shareFolders';
import { lookupLiveRetailPriceForKnownItem, persistCatalogProductDecision } from '../utils/cameraCatalog';
import { markSmsMessageAccepted } from '../utils/smsInboxStore';
import { createBillFromTransaction, getBillSessionById, saveBillSession } from '../utils/billSplitStore';
import { getRealCurrentUser } from '../utils/firebase';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';
import {
  allocateSettlementByPriority,
  buildDebtItemViews,
  collectKnownDebtPersonNames,
  getTransactionDebtEntries,
  makeDebtEntryKey,
  OpenDebtEntryView,
} from '../utils/debts';

const TYPES: TransactionType[] = ['income', 'expense', 'transfer'];

type TransferBudgetChoice = 'normal' | 'savings' | 'fixed' | 'oneoff' | 'outings';

function resolveTransferBudgetChoice(
  source: { budgetPool?: ExpenseBudgetPool | string; isSavingsAllocation?: boolean } | null | undefined,
  destIsSavingsOrInv: boolean
): TransferBudgetChoice {
  const raw = source?.budgetPool as string | undefined;
  if (raw === 'fixed') return 'fixed';
  if (raw === 'outings') return 'outings';
  if (raw === 'oneoff' || raw === 'emergency') return 'oneoff';
  if (raw === 'savings' || source?.isSavingsAllocation === true) return 'savings';
  if (source?.isSavingsAllocation === false) return 'normal';
  return destIsSavingsOrInv ? 'savings' : 'normal';
}

function notifyBudgetAlertIfNeeded(
  evaluation: SmartBudgetEvaluation,
  showToast: (
    message: string,
    type?: 'success' | 'error' | 'info',
    action?: { label: string; onClick: () => void },
    duration?: number
  ) => void,
  openSmartBudget: () => void,
  isMsgArabic: boolean
) {
  if (evaluation.isPaused) return;
  try {
    const todayStr = evaluation.dailyStatus.asOfDate;
    const cycleKey = evaluation.cycle.startDate.slice(0, 7);

    // 1. True Deficit: Daily pool depleted (max 1 notification per type per day)
    if (evaluation.dailyStatus.allowanceState === 'true_deficit' && evaluation.pools.daily.remaining <= 0) {
      const dedupKey = `mm_alert_dedup_${cycleKey}_${todayStr}_daily_depleted`;
      if (!localStorage.getItem(dedupKey) && canSendSmartBudgetNotificationToday('daily_depleted')) {
        localStorage.setItem(dedupKey, Date.now().toString());
        markSmartBudgetNotificationSentToday('daily_depleted');
        showToast(
          isMsgArabic
            ? 'استنى يا صاحبي! فلوس المصروف اليومي للشهر خلصت — افتح نرتّبها سوا.'
            : 'Heads-up: Your monthly Daily Spending pool ran dry. Tap to rebalance.',
          'error',
          {
            label: isMsgArabic ? 'نرتّب الميزانية' : 'Rebalance',
            onClick: openSmartBudget,
          },
          8000
        );
        return;
      }
    }

    // 2. Outings pool depleted (max 1 notification per type per day)
    if (evaluation.pools.outings.allocated > 0 && evaluation.pools.outings.remaining <= 0) {
      const dedupKey = `mm_alert_dedup_${cycleKey}_${todayStr}_outings_depleted`;
      if (!localStorage.getItem(dedupKey) && canSendSmartBudgetNotificationToday('outings_depleted')) {
        localStorage.setItem(dedupKey, Date.now().toString());
        markSmartBudgetNotificationSentToday('outings_depleted');
        showToast(
          isMsgArabic
            ? 'كله تمام! بند الخروجات اتقفل وأي مصروف زيادة هيتشال بهدوء من اليومي.'
            : 'Heads-up: Outings pool is full; any extra settles calmly into Daily Spending.',
          'info',
          {
            label: isMsgArabic ? 'مراجعة' : 'Review',
            onClick: openSmartBudget,
          },
          7000
        );
        return;
      }
    }

    // 3. Anomalies (max 1 notification per type per day)
    if (evaluation.anomalies.length > 0) {
      const topAnomaly = evaluation.anomalies[0];
      const notifType = `anomaly_${topAnomaly.type}`;
      const dedupKey = `mm_alert_dedup_${cycleKey}_${todayStr}_${notifType}`;
      if (!localStorage.getItem(dedupKey) && canSendSmartBudgetNotificationToday(notifType)) {
        localStorage.setItem(dedupKey, Date.now().toString());
        markSmartBudgetNotificationSentToday(notifType);
        const msg = isMsgArabic ? topAnomaly.message.ar : topAnomaly.message.en;
        showToast(
          `${isMsgArabic ? 'تلميحة ميزانية: ' : 'Budget Heads-up: '}${msg}`,
          'info',
          {
            label: isMsgArabic ? 'مراجعة' : 'Review',
            onClick: openSmartBudget,
          },
          7000
        );
      }
    }
  } catch (err) {
    console.error('Failed to notify budget alert:', err);
  }
}

function promptSalaryReviewIfNeeded(
  dateStr: string,
  showConfirm: (options: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDanger?: boolean;
  }) => Promise<boolean>,
  openSmartBudget: () => void,
  isArabic: boolean
) {
  try {
    const cycleKey = dateStr.slice(0, 7);
    const dedupKey = `mm_salary_prompted_${cycleKey}`;
    if (localStorage.getItem(dedupKey) || sessionStorage.getItem(dedupKey)) {
      return;
    }
    localStorage.setItem(dedupKey, Date.now().toString());
    sessionStorage.setItem(dedupKey, 'true');

    showConfirm({
      title: isArabic ? 'تم استلام الراتب' : 'Salary Received',
      message: isArabic
        ? 'تم رصد استلام راتب! هل ترغب في مراجعة وتطبيق توزيع الميزانية الذكية (4 أحواض) للدورة الجديدة الآن؟'
        : 'Salary received: Would you like to review or apply the Smart Budget 4-pool allocation for this cycle?',
      confirmText: isArabic ? 'مراجعة الميزانية' : 'Review Budget',
      cancelText: isArabic ? 'لاحقاً' : 'Later',
    }).then((confirmed) => {
      if (confirmed) {
        openSmartBudget();
      }
    });
  } catch (err) {
    console.error('Failed to prompt salary review:', err);
  }
}

export interface TransactionModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  sharedSpace?: ShareFolder | null;
  editingTransaction?: Transaction | null;
  onSaveSharedTransaction?: (tx: Transaction, isEdit: boolean) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen: propIsOpen,
  onClose: propOnClose,
  sharedSpace = null,
  editingTransaction = null,
  onSaveSharedTransaction,
}) => {
  const {
    isAddTxModalOpen,
    editingTx,
    closeAddTxModal,
    accounts: appAccounts,
    categories: appCategories,
    addTransaction,
    updateTransaction,
    addRecurringTransaction,
    deleteRecurringTransaction,
    recurringTransactions,
    openAddAccountModal,
    t,
    settings,
    defaultTxAccountId,
    defaultTxAmount,
    defaultTxIsRecurring,
    pendingTxDraft,
    selectedAccountId,
    editingRecurring,
    applyRecurringRuleEdit,
    transactions,
    setIsSmartBudgetModalOpen,
    openBillSplit,
    showToast,
    showConfirm,
  } = useApp();

  const isSharedMode = Boolean(sharedSpace);
  const effectiveIsOpen = propIsOpen !== undefined ? propIsOpen : isAddTxModalOpen;
  const activeEditingTx = isSharedMode ? editingTransaction : editingTx;

  const accounts = useMemo(() => {
    return isSharedMode && sharedSpace?.payload?.accounts && sharedSpace.payload.accounts.length > 0
      ? sharedSpace.payload.accounts
      : appAccounts;
  }, [isSharedMode, sharedSpace, appAccounts]);

  const categories = useMemo(() => {
    return isSharedMode && sharedSpace?.payload?.categories && sharedSpace.payload.categories.length > 0
      ? sharedSpace.payload.categories
      : appCategories;
  }, [isSharedMode, sharedSpace, appCategories]);

  const isArabic = settings.language === 'ar';

  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState<string>('0');
  const [date, setDate] = useState<string>(formatDateToYYYYMMDD(new Date()));
  const [hasTime, setHasTime] = useState<boolean>(true);
  const [time, setTime] = useState<string>(formatTimeToHHMM(new Date()));
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [taxAmountStr, setTaxAmountStr] = useState<string>('');
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [budgetPool, setBudgetPool] = useState<ExpenseBudgetPool>('daily');
  const userManuallyPickedPoolRef = useRef<boolean>(false);
  const [isSalary, setIsSalary] = useState<boolean>(false);
  const [transferBudgetChoice, setTransferBudgetChoice] = useState<TransferBudgetChoice>('normal');
  const userManuallyPickedTransferChoiceRef = useRef<boolean>(false);
  const isSavingsAllocation = transferBudgetChoice === 'savings';
  const [savingsWithdrawalChoice, setSavingsWithdrawalChoice] = useState<SavingsWithdrawalChoice | undefined>(undefined);
  const [showWithdrawalPrompt, setShowWithdrawalPrompt] = useState<boolean>(false);
  const [transferFeeMode, setTransferFeeMode] = useState<TransferFeeMode>('none');
  const [manualFeeInputType, setManualFeeInputType] = useState<ManualFeeInputType>('amount');
  const [manualFeeStr, setManualFeeStr] = useState<string>('0');
  const [transferFeeBudgetPool, setTransferFeeBudgetPool] = useState<ExpenseBudgetPool>('daily');
  const [activeKeypadTarget, setActiveKeypadTarget] = useState<'amount' | 'fee'>('amount');
  const [isInlineCameraOpen, setIsInlineCameraOpen] = useState<boolean>(false);
  const [inlineScanDraft, setInlineScanDraft] = useState<PendingTxPrefillDraft | null>(null);
  const [pendingInModalScanConflict, setPendingInModalScanConflict] = useState<PendingTxPrefillDraft | null>(null);
  const [isRefreshingScanPrice, setIsRefreshingScanPrice] = useState<boolean>(false);
  const [convertToBillEnabled, setConvertToBillEnabled] = useState<boolean>(false);

  const effectiveProductDraft = !isSharedMode ? (inlineScanDraft ?? pendingTxDraft) : null;

  useBackInterceptor(
    'tx_inline_camera',
    effectiveIsOpen && isInlineCameraOpen,
    () => setIsInlineCameraOpen(false)
  );
  useBackInterceptor(
    'tx_cam_conflict',
    effectiveIsOpen && Boolean(pendingInModalScanConflict),
    () => setPendingInModalScanConflict(null)
  );

  useEffect(() => {
    if (!effectiveIsOpen) {
      setIsInlineCameraOpen(false);
      setInlineScanDraft(null);
      setPendingInModalScanConflict(null);
    }
  }, [effectiveIsOpen]);

  const applyInlineCameraDraft = useCallback(
    (draft: PendingTxPrefillDraft, mode: 'replace' | 'amount_only') => {
      if (mode === 'amount_only') {
        if (draft.amount && draft.amount > 0) {
          setAmountStr(draft.amount.toString());
        } else {
          showToast(
            isArabic
              ? 'لم يتم العثور على سعر تلقائي — تم ربط بيانات المنتج فقط'
              : 'No price detected — linked product details only',
            'info'
          );
        }
        setInlineScanDraft(draft);
        return;
      }

      const nextType: TransactionType =
        !editingRecurring && (draft.type === 'income' || draft.type === 'expense')
          ? draft.type
          : type;
      if (!editingRecurring && (draft.type === 'income' || draft.type === 'expense') && draft.type !== type) {
        setType(draft.type);
      }

      if (draft.amount && draft.amount > 0) {
        setAmountStr(draft.amount.toString());
      }
      if (draft.description && draft.description.trim()) {
        setDescription(draft.description.trim());
      }

      const targetCats = categories.filter((c) => c.type === (nextType === 'income' ? 'income' : 'expense'));
      let matchedCat = draft.categoryId ? targetCats.find((c) => c.id === draft.categoryId) : undefined;
      if (!matchedCat && draft.categoryHint) {
        const hint = draft.categoryHint.toLowerCase();
        matchedCat = targetCats.find(
          (c) =>
            c.name.toLowerCase().includes(hint) ||
            hint.includes(c.name.toLowerCase()) ||
            (hint.includes('food') && (c.name.includes('طعام') || c.name.includes('أكل') || c.name.toLowerCase().includes('food'))) ||
            (hint.includes('transport') && (c.name.includes('مواصلات') || c.name.toLowerCase().includes('transport'))) ||
            (hint.includes('shop') && (c.name.includes('تسوق') || c.name.toLowerCase().includes('shop'))) ||
            (hint.includes('bill') && (c.name.includes('فواتير') || c.name.toLowerCase().includes('bill')))
        );
      }
      if (matchedCat) {
        setCategoryId(matchedCat.id);
        if (
          nextType === 'expense' &&
          !userManuallyPickedPoolRef.current &&
          matchedCat.smartBudgetLinked &&
          matchedCat.smartBudgetPool
        ) {
          setBudgetPool(normalizeExpenseBudgetPool(matchedCat.smartBudgetPool, true));
        }
      }
      setInlineScanDraft(draft);
    },
    [categories, editingRecurring, isArabic, showToast, type]
  );

  const handleInlineCameraScanResult = useCallback(
    (draft: PendingTxPrefillDraft) => {
      setIsInlineCameraOpen(false);
      const currAmount = parseFloat(amountStr) || 0;
      const hasPreExistingData = Boolean(
        activeEditingTx ||
        editingRecurring ||
        currAmount > 0 ||
        description.trim().length > 0 ||
        inlineScanDraft ||
        (!isSharedMode && pendingTxDraft)
      );
      if (!hasPreExistingData) {
        applyInlineCameraDraft(draft, 'replace');
        return;
      }
      setPendingInModalScanConflict(draft);
    },
    [
      activeEditingTx,
      amountStr,
      applyInlineCameraDraft,
      description,
      editingRecurring,
      inlineScanDraft,
      isSharedMode,
      pendingTxDraft,
    ]
  );
  const [isFreshKeypadValue, setIsFreshKeypadValue] = useState<boolean>(true);
  const [isKeypadCollapsedOnScroll, setIsKeypadCollapsedOnScroll] = useState<boolean>(false);
  const keypadCollapsedRef = useRef<boolean>(false);
  const keypadLockUntilRef = useRef<number>(0);
  const wheelAccRef = useRef<number>(0);
  const scrollTouchGestureRef = useRef<{ startX: number; anchorY: number } | null>(null);
  const [priceUpdateMode, setPriceUpdateMode] = useState<'update' | 'special'>('update');

  // Optional Debt / Loan / Settlement state
  const [debtEnabled, setDebtEnabled] = useState<boolean>(false);
  const [debtMode, setDebtMode] = useState<'lent' | 'borrowed' | 'settlement'>('lent');
  const [debtSectionExpanded, setDebtSectionExpanded] = useState<boolean>(false);
  const [debtEntriesDraft, setDebtEntriesDraft] = useState<
    Array<{ id: string; personName: string; amountStr: string }>
  >([{ id: 'de_0', personName: '', amountStr: '' }]);
  const [selectedSettlementKeys, setSelectedSettlementKeys] = useState<string[]>([]);
  const [transferSettleDirection, setTransferSettleDirection] = useState<'all' | 'borrowed' | 'lent'>('all');
  const [activePersonSuggestIdx, setActivePersonSuggestIdx] = useState<number | null>(null);

  const setKeypadCollapsedSafe = useCallback((next: boolean, immediate = false) => {
    if (!immediate) {
      if (next === keypadCollapsedRef.current) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now < keypadLockUntilRef.current) return;
      keypadLockUntilRef.current = now + 320;
    } else {
      keypadLockUntilRef.current = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 200;
    }
    keypadCollapsedRef.current = next;
    setIsKeypadCollapsedOnScroll(next);
  }, []);

  useEffect(() => {
    if (activeKeypadTarget === 'fee') {
      setKeypadCollapsedSafe(false, true);
    }
  }, [activeKeypadTarget, setKeypadCollapsedSafe]);
  const [showDateTimePicker, setShowDateTimePicker] = useState<boolean>(false);
  const [pickerTab, setPickerTab] = useState<'date' | 'time'>('date');
  const [accountDropdownOpen, setAccountDropdownOpen] = useState<'single' | 'from' | 'to' | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const [showCategoryDirectory, setShowCategoryDirectory] = useState<boolean>(false);
  const [isClosing, setIsClosing] = useState<boolean>(false);
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('monthly');
  const [savedSimpleFrequency, setSavedSimpleFrequency] = useState<RecurringFrequency>('monthly');
  const [pendingRecurringEdit, setPendingRecurringEdit] = useState<RecurringTransaction | null>(null);
  const [pendingTxRecurringScope, setPendingTxRecurringScope] = useState<{
    txPayload: Transaction;
    updatedRule: RecurringTransaction;
    action: 'update_rule' | 'disable_rule';
  } | null>(null);

  const linkedRecurringRule = useMemo(() => {
    if (isSharedMode || !activeEditingTx?.recurringRuleId) return undefined;
    return recurringTransactions.find((r) => r.id === activeEditingTx.recurringRuleId);
  }, [isSharedMode, activeEditingTx?.recurringRuleId, recurringTransactions]);

  useBackInterceptor(
    'tx_category_directory',
    effectiveIsOpen && showCategoryDirectory,
    () => setShowCategoryDirectory(false)
  );
  useBackInterceptor(
    'tx_datetime_picker',
    effectiveIsOpen && showDateTimePicker,
    () => setShowDateTimePicker(false)
  );
  useBackInterceptor(
    'tx_withdrawal_prompt',
    effectiveIsOpen && showWithdrawalPrompt,
    () => setShowWithdrawalPrompt(false)
  );
  useBackInterceptor(
    'tx_recurring_scope',
    effectiveIsOpen && Boolean(pendingRecurringEdit),
    () => setPendingRecurringEdit(null)
  );
  useBackInterceptor(
    'tx_edit_recurring_scope',
    effectiveIsOpen && Boolean(pendingTxRecurringScope),
    () => setPendingTxRecurringScope(null)
  );

  // Advanced Recurring Schedule State
  const [isAdvancedSchedule, setIsAdvancedSchedule] = useState<boolean>(false);
  const [advancedTab, setAdvancedTab] = useState<'weekdays' | 'month_days' | 'times_daily'>('weekdays');
  const [useWeekdayFilter, setUseWeekdayFilter] = useState<boolean>(false);
  const [selectedDaysOfWeek, setSelectedDaysOfWeek] = useState<number[]>([1]); // default Mon
  const [intervalWeeks, setIntervalWeeks] = useState<number>(1); // range 1-12, anchored to rule's start week
  const [useMonthDayFilter, setUseMonthDayFilter] = useState<boolean>(false);
  const [selectedDaysOfMonth, setSelectedDaysOfMonth] = useState<number[]>([1]);
  const [timesOfDay, setTimesOfDay] = useState<string[]>(['09:00']);
  const [hasCustomTimes, setHasCustomTimes] = useState<boolean>(false);
  const [weekdayTimes, setWeekdayTimes] = useState<Record<number, string[]>>({});
  const [monthDayTimes, setMonthDayTimes] = useState<Record<number, string[]>>({});
  const [selectedDayOverrideToAdd, setSelectedDayOverrideToAdd] = useState<string>('');

  const weekDaysMap = [
    { day: 0, labelEn: 'Sun', labelAr: 'أحد' },
    { day: 1, labelEn: 'Mon', labelAr: 'إثنين' },
    { day: 2, labelEn: 'Tue', labelAr: 'ثلاثاء' },
    { day: 3, labelEn: 'Wed', labelAr: 'أربعاء' },
    { day: 4, labelEn: 'Thu', labelAr: 'خميس' },
    { day: 5, labelEn: 'Fri', labelAr: 'جمعة' },
    { day: 6, labelEn: 'Sat', labelAr: 'سبت' },
  ];

  const toggleDayOfWeek = (d: number) => {
    setSelectedDaysOfWeek((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)
    );
  };

  const selectAllDaysOfWeek = () => {
    setSelectedDaysOfWeek([0, 1, 2, 3, 4, 5, 6]);
  };

  const clearDaysOfWeek = () => {
    setSelectedDaysOfWeek([]);
  };

  const toggleDayOfMonth = (d: number) => {
    setSelectedDaysOfMonth((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)
    );
  };

  const selectAllDaysOfMonth = () => {
    setSelectedDaysOfMonth(Array.from({ length: 31 }, (_, i) => i + 1));
  };

  const clearDaysOfMonth = () => {
    setSelectedDaysOfMonth([]);
  };

  const addTimeSlot = () => {
    if (timesOfDay.length < 6) {
      setTimesOfDay((prev) => [...prev, '12:00']);
    }
  };

  const removeTimeSlot = (idx: number) => {
    if (timesOfDay.length > 1) {
      setTimesOfDay((prev) => prev.filter((_, i) => i !== idx));
    }
  };

  const updateTimeSlot = (idx: number, val: string) => {
    setTimesOfDay((prev) => {
      const copy = [...prev];
      copy[idx] = val;
      return copy;
    });
  };

  const addDayOverride = (overrideType: 'weekday' | 'month_day', dayNum: number) => {
    if (overrideType === 'weekday') {
      setWeekdayTimes((prev) => ({
        ...prev,
        [dayNum]: ['09:00'],
      }));
    } else {
      setMonthDayTimes((prev) => ({
        ...prev,
        [dayNum]: ['09:00'],
      }));
    }
  };

  const removeDayOverride = (overrideType: 'weekday' | 'month_day', dayNum: number) => {
    if (overrideType === 'weekday') {
      setWeekdayTimes((prev) => {
        const copy = { ...prev };
        delete copy[dayNum];
        return copy;
      });
    } else {
      setMonthDayTimes((prev) => {
        const copy = { ...prev };
        delete copy[dayNum];
        return copy;
      });
    }
  };

  const addTimeSlotToDay = (overrideType: 'weekday' | 'month_day', dayNum: number) => {
    if (overrideType === 'weekday') {
      setWeekdayTimes((prev) => {
        const list = prev[dayNum] || ['09:00'];
        if (list.length >= 5) return prev;
        return { ...prev, [dayNum]: [...list, '12:00'] };
      });
    } else {
      setMonthDayTimes((prev) => {
        const list = prev[dayNum] || ['09:00'];
        if (list.length >= 5) return prev;
        return { ...prev, [dayNum]: [...list, '12:00'] };
      });
    }
  };

  const removeTimeSlotFromDay = (overrideType: 'weekday' | 'month_day', dayNum: number, timeIdx: number) => {
    if (overrideType === 'weekday') {
      setWeekdayTimes((prev) => {
        const list = prev[dayNum];
        if (!list || list.length <= 1) {
          // Deleting last time slot removes the day override entirely
          const copy = { ...prev };
          delete copy[dayNum];
          return copy;
        }
        return { ...prev, [dayNum]: list.filter((_, i) => i !== timeIdx) };
      });
    } else {
      setMonthDayTimes((prev) => {
        const list = prev[dayNum];
        if (!list || list.length <= 1) {
          // Deleting last time slot removes the day override entirely
          const copy = { ...prev };
          delete copy[dayNum];
          return copy;
        }
        return { ...prev, [dayNum]: list.filter((_, i) => i !== timeIdx) };
      });
    }
  };

  const updateTimeSlotInDay = (overrideType: 'weekday' | 'month_day', dayNum: number, timeIdx: number, val: string) => {
    if (overrideType === 'weekday') {
      setWeekdayTimes((prev) => {
        const list = [...(prev[dayNum] || ['09:00'])];
        list[timeIdx] = val;
        return { ...prev, [dayNum]: list };
      });
    } else {
      setMonthDayTimes((prev) => {
        const list = [...(prev[dayNum] || ['09:00'])];
        list[timeIdx] = val;
        return { ...prev, [dayNum]: list };
      });
    }
  };

  const availableWeekdayOverrides = useMemo(() => {
    const baseDays = useWeekdayFilter && selectedDaysOfWeek.length > 0
      ? selectedDaysOfWeek
      : [0, 1, 2, 3, 4, 5, 6];
    return baseDays.filter((d) => !(d in weekdayTimes));
  }, [useWeekdayFilter, selectedDaysOfWeek, weekdayTimes]);

  const availableMonthDayOverrides = useMemo(() => {
    const baseDays = useMonthDayFilter && selectedDaysOfMonth.length > 0
      ? selectedDaysOfMonth
      : Array.from({ length: 31 }, (_, i) => i + 1);
    return baseDays.filter((d) => !(d in monthDayTimes));
  }, [useMonthDayFilter, selectedDaysOfMonth, monthDayTimes]);

  const [isImpactExpanded, setIsImpactExpanded] = useState(false);
  const [showExpertImpactMetrics, setShowExpertImpactMetrics] = useState(false);
  const impactCardRef = useRef<HTMLDivElement | null>(null);

  // Check prefers-reduced-motion
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const handleAnimatedClose = () => {
    setIsClosing(true);
    setAccountDropdownOpen(null);
    setTimeout(() => {
      setIsClosing(false);
      if (propOnClose) {
        propOnClose();
      } else {
        closeAddTxModal();
      }
    }, 180);
  };

  useEffect(() => {
    if (!accountDropdownOpen) return;
    const handleOutside = (e: MouseEvent | PointerEvent) => {
      if (dropdownRef.current && dropdownRef.current.contains(e.target as Node)) {
        return;
      }
      setAccountDropdownOpen(null);
    };

    const timer = setTimeout(() => {
      document.addEventListener('pointerdown', handleOutside);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', handleOutside);
    };
  }, [accountDropdownOpen]);

  // Clean Reset Rule & Initialize on Open / Edit
  const prevIsOpenRef = useRef(false);
  const prevEditingTxIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!effectiveIsOpen) {
      prevIsOpenRef.current = false;
      prevEditingTxIdRef.current = null;
      setAccountDropdownOpen(null);
      setShowDateTimePicker(false);
      setPendingRecurringEdit(null);
      setPendingTxRecurringScope(null);
      setShowWithdrawalPrompt(false);
      setConvertToBillEnabled(false);
      setActiveKeypadTarget('amount');
      return;
    }

    const isNewlyOpened = !prevIsOpenRef.current;
    const currentTxId = activeEditingTx ? activeEditingTx.id : (!isSharedMode && editingRecurring) ? 'rec:' + editingRecurring.id : null;
    const isDifferentTx = currentTxId !== prevEditingTxIdRef.current;

    if (!isNewlyOpened && !isDifferentTx) {
      return;
    }

    prevIsOpenRef.current = true;
    prevEditingTxIdRef.current = currentTxId;
    setShowWithdrawalPrompt(false);
    setActiveKeypadTarget('amount');
    setIsFreshKeypadValue(true);
    keypadCollapsedRef.current = false;
    keypadLockUntilRef.current = 0;
    wheelAccRef.current = 0;
    scrollTouchGestureRef.current = null;
    setIsKeypadCollapsedOnScroll(false);
    setPriceUpdateMode('update');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const feeCfg = resolveTransferFeeSettings(settings.transferFeeSettings);
    const defaultRuleActive = Boolean(feeCfg.defaultRule.enabled && feeCfg.defaultRule.ruleType !== 'none');

    if (activeEditingTx) {
      setType(activeEditingTx.type);
      setAmountStr(activeEditingTx.amount.toString());
      setDate(activeEditingTx.date);
      setHasTime(Boolean(activeEditingTx.time));
      setTime(activeEditingTx.time || formatTimeToHHMM(new Date()));
      setAccountId(activeEditingTx.accountId);
      setToAccountId(activeEditingTx.toAccountId || '');
      setCategoryId(activeEditingTx.categoryId || '');
      setDescription(activeEditingTx.description || '');
      userManuallyPickedPoolRef.current = Boolean(activeEditingTx.budgetPool);
      setBudgetPool(
        normalizeExpenseBudgetPool(
          activeEditingTx.budgetPool,
          Boolean(activeEditingTx.isFromRecurring || activeEditingTx.recurringRuleId)
        )
      );
      setIsSalary(Boolean(activeEditingTx.isSalary));
      setConvertToBillEnabled(Boolean(!isSharedMode && activeEditingTx.billSplit?.id));
      const destAcc = accounts.find((a) => a.id === activeEditingTx.toAccountId);
      const destIsSavingsOrInv = destAcc?.accountRole === 'savings' || destAcc?.accountRole === 'investment';
      userManuallyPickedTransferChoiceRef.current =
        activeEditingTx.type === 'transfer' &&
        (activeEditingTx.isSavingsAllocation !== undefined || Boolean(activeEditingTx.budgetPool));
      setTransferBudgetChoice(resolveTransferBudgetChoice(activeEditingTx, destIsSavingsOrInv));
      setSavingsWithdrawalChoice(
        activeEditingTx.savingsWithdrawalChoice || activeEditingTx.budgetAdjustment?.choice
      );
      const hasTax = Boolean(activeEditingTx.taxAmount && activeEditingTx.taxAmount > 0);
      const isTxTransfer = activeEditingTx.type === 'transfer';
      const initMode: TaxFeeMode = isTxTransfer
        ? (activeEditingTx.transferFeeMode || (activeEditingTx.transferFee && activeEditingTx.transferFee > 0 ? 'manual' : 'none'))
        : (activeEditingTx.taxMode || (hasTax ? 'manual' : 'none'));
      setTransferFeeMode(initMode);
      setManualFeeInputType(
        isTxTransfer
          ? (activeEditingTx.transferFeeInputType || 'amount')
          : (activeEditingTx.taxInputType || 'amount')
      );
      setManualFeeStr(
        isTxTransfer
          ? (activeEditingTx.transferFeeRawValue !== undefined
              ? activeEditingTx.transferFeeRawValue.toString()
              : activeEditingTx.transferFee && activeEditingTx.transferFee > 0
              ? activeEditingTx.transferFee.toString()
              : '0')
          : (activeEditingTx.taxRawValue !== undefined
              ? activeEditingTx.taxRawValue.toString()
              : hasTax
              ? activeEditingTx.taxAmount!.toString()
              : '0')
      );
      setTaxAmountStr(hasTax ? activeEditingTx.taxAmount!.toString() : '');
      setTransferFeeBudgetPool(normalizeExpenseBudgetPool(activeEditingTx.transferFeeBudgetPool, false));
      const matchedLinkedRule =
        !isSharedMode && activeEditingTx.recurringRuleId
          ? recurringTransactions.find((r) => r.id === activeEditingTx.recurringRuleId)
          : undefined;
      if (matchedLinkedRule) {
        const mr = migrateRecurringRule(matchedLinkedRule);
        setIsRecurring(true);
        setRecurringFrequency(mr.frequency);
        setSavedSimpleFrequency(mr.frequency || 'monthly');
        const adv = mr.advancedSchedule;
        if (adv && adv.isAdvanced) {
          setIsAdvancedSchedule(true);
          setUseWeekdayFilter(Boolean(adv.useWeekdayFilter ?? mr.useWeekdayFilter));
          setSelectedDaysOfWeek(adv.daysOfWeek && adv.daysOfWeek.length > 0 ? adv.daysOfWeek : [1]);
          setIntervalWeeks(adv.intervalWeeks && adv.intervalWeeks >= 1 && adv.intervalWeeks <= 12 ? adv.intervalWeeks : 1);
          setUseMonthDayFilter(Boolean(adv.useMonthDayFilter ?? mr.useMonthDayFilter));
          setSelectedDaysOfMonth(adv.daysOfMonth && adv.daysOfMonth.length > 0 ? adv.daysOfMonth : [1]);
          const times = adv.timesOfDay && adv.timesOfDay.length > 0
            ? adv.timesOfDay
            : [adv.unifiedTime || adv.timeOfMonth || mr.startTime || '09:00'];
          setTimesOfDay(times);
          setHasCustomTimes(Boolean(adv.hasCustomTimes));
          setWeekdayTimes(adv.weekdayTimes || {});
          setMonthDayTimes(adv.monthDayTimes || {});
          setSelectedDayOverrideToAdd('');
          setAdvancedTab(
            adv.useWeekdayFilter ? 'weekdays' : adv.useMonthDayFilter ? 'month_days' : 'times_daily'
          );
        } else {
          setIsAdvancedSchedule(false);
          setUseWeekdayFilter(false);
          setSelectedDaysOfWeek([1]);
          setIntervalWeeks(1);
          setUseMonthDayFilter(false);
          setSelectedDaysOfMonth([1]);
          setTimesOfDay([mr.startTime || activeEditingTx.time || '09:00']);
          setHasCustomTimes(false);
          setWeekdayTimes({});
          setMonthDayTimes({});
          setSelectedDayOverrideToAdd('');
          setAdvancedTab('weekdays');
        }
      } else {
        setIsRecurring(false);
        setRecurringFrequency('monthly');
        setSavedSimpleFrequency('monthly');
        setIsAdvancedSchedule(false);
        setUseWeekdayFilter(false);
        setSelectedDaysOfWeek([1]);
        setIntervalWeeks(1);
        setUseMonthDayFilter(false);
        setSelectedDaysOfMonth([1]);
        setTimesOfDay([activeEditingTx.time || '09:00']);
        setHasCustomTimes(false);
        setWeekdayTimes({});
        setMonthDayTimes({});
        setSelectedDayOverrideToAdd('');
      }
      // Hydrate Debt / Loan / Settlement fields from activeEditingTx
      if (!isSharedMode && activeEditingTx.isDebtSettlement) {
        setDebtEnabled(true);
        setDebtMode('settlement');
        setDebtSectionExpanded(true);
        const sortedAllocs = [...(activeEditingTx.settlementAllocations || [])].sort(
          (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
        );
        setSelectedSettlementKeys(
          sortedAllocs.map((a) => makeDebtEntryKey(a.debtTxId, a.debtEntryId))
        );
        setDebtEntriesDraft([{ id: 'de_0', personName: '', amountStr: '' }]);
      } else if (!isSharedMode && activeEditingTx.debtDirection) {
        setDebtEnabled(true);
        setDebtMode(activeEditingTx.debtDirection);
        setDebtSectionExpanded(true);
        const normEntries = getTransactionDebtEntries(activeEditingTx);
        setDebtEntriesDraft(
          normEntries.length > 0
            ? normEntries.map((e, idx) => ({
                id: e.id || `de_${idx}`,
                personName: e.personName === '—' ? '' : e.personName,
                amountStr: e.amount > 0 ? String(e.amount) : '',
              }))
            : [{ id: `${activeEditingTx.id}_de_0`, personName: '', amountStr: '' }]
        );
        setSelectedSettlementKeys([]);
      } else {
        setDebtEnabled(false);
        setDebtMode(activeEditingTx.type === 'income' ? 'borrowed' : 'lent');
        setDebtSectionExpanded(false);
        setDebtEntriesDraft([{ id: 'de_0', personName: '', amountStr: '' }]);
        setSelectedSettlementKeys([]);
      }
      setActivePersonSuggestIdx(null);
    } else if (!isSharedMode && editingRecurring) {
      const r = migrateRecurringRule(editingRecurring);
      setType(r.type);
      setAmountStr(r.amount.toString());
      setDate(r.startDate);
      setHasTime(true);
      setTime(r.startTime || '09:00');
      setAccountId(r.accountId);
      const fallbackTo = accounts.find((a) => a.id !== r.accountId);
      setToAccountId(r.toAccountId || (fallbackTo ? fallbackTo.id : ''));
      setCategoryId(r.categoryId || '');
      setDescription(r.description || '');
      userManuallyPickedPoolRef.current = Boolean(r.budgetPool);
      setBudgetPool(normalizeExpenseBudgetPool(r.budgetPool, true));
      const recDestAcc = accounts.find((a) => a.id === (r.toAccountId || fallbackTo?.id));
      const recDestIsSavings = recDestAcc?.accountRole === 'savings' || recDestAcc?.accountRole === 'investment';
      userManuallyPickedTransferChoiceRef.current =
        r.type === 'transfer' && (r.isSavingsAllocation !== undefined || Boolean(r.budgetPool));
      setTransferBudgetChoice(resolveTransferBudgetChoice(r, recDestIsSavings));
      setSavingsWithdrawalChoice(r.savingsWithdrawalChoice);
      const hasTax = Boolean(r.taxAmount && r.taxAmount > 0);
      const isRecTransfer = r.type === 'transfer';
      const recFeeMode: TaxFeeMode = isRecTransfer
        ? (r.transferFeeMode || (r.transferFee && r.transferFee > 0 ? 'manual' : 'none'))
        : (r.taxMode || (hasTax ? 'manual' : 'none'));
      setTransferFeeMode(recFeeMode);
      setManualFeeInputType(
        isRecTransfer
          ? (r.transferFeeInputType || 'amount')
          : (r.taxInputType || 'amount')
      );
      setManualFeeStr(
        isRecTransfer
          ? (r.transferFeeRawValue !== undefined
              ? r.transferFeeRawValue.toString()
              : r.transferFee && r.transferFee > 0
              ? r.transferFee.toString()
              : '0')
          : (r.taxRawValue !== undefined
              ? r.taxRawValue.toString()
              : hasTax
              ? r.taxAmount!.toString()
              : '0')
      );
      setTaxAmountStr(hasTax ? r.taxAmount!.toString() : '');
      setTransferFeeBudgetPool(normalizeExpenseBudgetPool(r.transferFeeBudgetPool, false));
      setIsRecurring(true);
      setRecurringFrequency(r.frequency);
      setSavedSimpleFrequency(r.frequency || 'monthly');
      const adv = r.advancedSchedule;
      if (adv && adv.isAdvanced) {
        setIsAdvancedSchedule(true);
        setUseWeekdayFilter(Boolean(adv.useWeekdayFilter ?? r.useWeekdayFilter));
        setSelectedDaysOfWeek(adv.daysOfWeek && adv.daysOfWeek.length > 0 ? adv.daysOfWeek : [1]);
        setIntervalWeeks(adv.intervalWeeks && adv.intervalWeeks >= 1 && adv.intervalWeeks <= 12 ? adv.intervalWeeks : 1);
        setUseMonthDayFilter(Boolean(adv.useMonthDayFilter ?? r.useMonthDayFilter));
        setSelectedDaysOfMonth(adv.daysOfMonth && adv.daysOfMonth.length > 0 ? adv.daysOfMonth : [1]);
        const times = adv.timesOfDay && adv.timesOfDay.length > 0
          ? adv.timesOfDay
          : [adv.unifiedTime || adv.timeOfMonth || r.startTime || '09:00'];
        setTimesOfDay(times);
        setHasCustomTimes(Boolean(adv.hasCustomTimes));
        setWeekdayTimes(adv.weekdayTimes || {});
        setMonthDayTimes(adv.monthDayTimes || {});
        setSelectedDayOverrideToAdd('');
        if (adv.useWeekdayFilter) {
          setAdvancedTab('weekdays');
        } else if (adv.useMonthDayFilter) {
          setAdvancedTab('month_days');
        } else {
          setAdvancedTab('times_daily');
        }
      } else {
        setIsAdvancedSchedule(false);
        setUseWeekdayFilter(false);
        setSelectedDaysOfWeek([1]);
        setIntervalWeeks(1);
        setUseMonthDayFilter(false);
        setSelectedDaysOfMonth([1]);
        setTimesOfDay([r.startTime || '09:00']);
        setHasCustomTimes(false);
        setWeekdayTimes({});
        setMonthDayTimes({});
        setSelectedDayOverrideToAdd('');
        setAdvancedTab('weekdays');
      }
      setDebtEnabled(false);
      setDebtMode(r.type === 'income' ? 'borrowed' : 'lent');
      setDebtSectionExpanded(false);
      setDebtEntriesDraft([{ id: 'de_0', personName: '', amountStr: '' }]);
      setSelectedSettlementKeys([]);
      setActivePersonSuggestIdx(null);
      setConvertToBillEnabled(false);
    } else {
      const draft = !isSharedMode ? pendingTxDraft : null;
      const initType: TransactionType = draft?.type || 'expense';
      setType(initType);
      const initAmt =
        draft?.amount && draft.amount > 0
          ? draft.amount.toString()
          : defaultTxAmount && defaultTxAmount > 0 && !isSharedMode
          ? defaultTxAmount.toString()
          : '0';
      setAmountStr(initAmt);
      const now = new Date();
      setDate(draft?.date || formatDateToYYYYMMDD(now));
      setHasTime(true);
      const nowTime = formatTimeToHHMM(now);
      setTime(draft?.time || nowTime);
      setDescription(draft?.description || '');
      userManuallyPickedPoolRef.current = false;
      setBudgetPool(!isSharedMode && defaultTxIsRecurring ? 'fixed' : 'daily');
      setIsSalary(false);
      const defaultAcc =
        draft?.accountId ||
        (!isSharedMode && (defaultTxAccountId || selectedAccountId)) ||
        (accounts[0] ? accounts[0].id : '');
      setAccountId(defaultAcc);
      const otherAcc = accounts.find((a) => a.id === draft?.toAccountId) || accounts.find((a) => a.id !== defaultAcc);
      setToAccountId(otherAcc ? otherAcc.id : '');
      userManuallyPickedTransferChoiceRef.current = false;
      setTransferBudgetChoice(
        otherAcc?.accountRole === 'savings' || otherAcc?.accountRole === 'investment' ? 'savings' : 'normal'
      );
      setSavingsWithdrawalChoice(undefined);
      if (draft?.taxOrFeeAmount && draft.taxOrFeeAmount > 0) {
        setTransferFeeMode('manual');
        setManualFeeInputType('amount');
        setManualFeeStr(draft.taxOrFeeAmount.toString());
        setTaxAmountStr(draft.taxOrFeeAmount.toString());
      } else {
        // Every NEW transaction (Income, Expense, Transfer) MUST strictly default to "No Tax / Fee" (0.00)
        setTransferFeeMode('none');
        setManualFeeInputType('amount');
        setManualFeeStr('0');
        setTaxAmountStr('');
      }
      setTransferFeeBudgetPool('daily');
      const targetCats = categories.filter((c) => c.type === (initType === 'income' ? 'income' : 'expense'));
      let defaultCat = targetCats[0];
      if (settings.categoryOrder && settings.categoryOrder.length > 0) {
        const orderMap = new Map(settings.categoryOrder.map((id, index) => [id, index]));
        const sorted = [...targetCats].sort((a, b) => {
          const orderA = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : 9999;
          const orderB = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : 9999;
          return orderA - orderB;
        });
        if (sorted[0]) defaultCat = sorted[0];
      }
      if (draft?.categoryId && targetCats.some((c) => c.id === draft.categoryId)) {
        defaultCat = targetCats.find((c) => c.id === draft.categoryId)!;
      } else if (draft?.categoryHint) {
        const hint = draft.categoryHint.toLowerCase();
        const matched = targetCats.find(
          (c) =>
            c.name.toLowerCase().includes(hint) ||
            hint.includes(c.name.toLowerCase()) ||
            (hint.includes('food') && (c.name.includes('طعام') || c.name.includes('أكل') || c.name.toLowerCase().includes('food'))) ||
            (hint.includes('transport') && (c.name.includes('مواصلات') || c.name.toLowerCase().includes('transport'))) ||
            (hint.includes('shop') && (c.name.includes('تسوق') || c.name.toLowerCase().includes('shop'))) ||
            (hint.includes('bill') && (c.name.includes('فواتير') || c.name.toLowerCase().includes('bill')))
        );
        if (matched) defaultCat = matched;
      }
      setCategoryId(defaultCat ? defaultCat.id : '');
      if (
        initType === 'expense' &&
        !defaultTxIsRecurring &&
        defaultCat?.smartBudgetLinked &&
        defaultCat?.smartBudgetPool
      ) {
        setBudgetPool(normalizeExpenseBudgetPool(defaultCat.smartBudgetPool, true));
      }
      if (draft?.debtPreset?.enabled) {
        setDebtEnabled(true);
        setDebtSectionExpanded(true);
        if (draft.debtPreset.isSettlement) {
          setDebtMode('settlement');
          setSelectedSettlementKeys(
            (draft.debtPreset.preselectedDebts || []).map((d) =>
              makeDebtEntryKey(d.debtTxId, d.debtEntryId)
            )
          );
          setDebtEntriesDraft([{ id: 'de_0', personName: '', amountStr: '' }]);
        } else {
          setDebtMode(draft.debtPreset.direction || (initType === 'income' ? 'borrowed' : 'lent'));
          setDebtEntriesDraft([
            {
              id: 'de_0',
              personName: draft.debtPreset.personName || '',
              amountStr: initAmt !== '0' ? initAmt : '',
            },
          ]);
          setSelectedSettlementKeys([]);
        }
      } else {
        setDebtEnabled(false);
        setDebtMode(initType === 'income' ? 'borrowed' : 'lent');
        setDebtSectionExpanded(false);
        setDebtEntriesDraft([{ id: 'de_0', personName: '', amountStr: '' }]);
        setSelectedSettlementKeys([]);
      }
      setActivePersonSuggestIdx(null);
      setConvertToBillEnabled(false);
      setIsRecurring(Boolean(!isSharedMode && defaultTxIsRecurring));
      setRecurringFrequency('monthly');
      setSavedSimpleFrequency('monthly');
      setIsAdvancedSchedule(false);
      setUseWeekdayFilter(false);
      setSelectedDaysOfWeek([1]);
      setIntervalWeeks(1);
      setUseMonthDayFilter(false);
      setSelectedDaysOfMonth([1]);
      setTimesOfDay([nowTime || '09:00']);
      setHasCustomTimes(false);
      setWeekdayTimes({});
      setMonthDayTimes({});
      setSelectedDayOverrideToAdd('');
      setAdvancedTab('weekdays');
    }
  }, [effectiveIsOpen, activeEditingTx?.id, editingRecurring?.id, defaultTxIsRecurring, pendingTxDraft, settings.categoryOrder, isSharedMode, accounts, categories]);

  // Dynamic auto-expanding height for note textarea (up to ~6 lines / 144px)
  useEffect(() => {
    if (noteTextareaRef.current) {
      noteTextareaRef.current.style.height = 'auto';
      noteTextareaRef.current.style.height = `${Math.min(noteTextareaRef.current.scrollHeight, 144)}px`;
    }
  }, [description, effectiveIsOpen]);

  // When type changes, ensure valid category selection & Transfer destination
  const prevTypeRef = useRef(type);
  useEffect(() => {
    if (prevTypeRef.current === type) return;
    prevTypeRef.current = type;

    if (type === 'transfer') {
      if (!toAccountId || toAccountId === accountId) {
        const destination = accounts.find((a) => a.id !== accountId);
        if (destination) {
          setToAccountId(destination.id);
        }
      }
    } else {
      const matchCats = categories.filter((c) => c.type === type);
      let matchCat = matchCats[0];
      if (settings.categoryOrder && settings.categoryOrder.length > 0) {
        const orderMap = new Map(settings.categoryOrder.map((id, index) => [id, index]));
        const sorted = [...matchCats].sort((a, b) => {
          const orderA = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : 9999;
          const orderB = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : 9999;
          return orderA - orderB;
        });
        if (sorted[0]) matchCat = sorted[0];
      }
      if (matchCat && (!categoryId || !categories.find((c) => c.id === categoryId && c.type === type))) {
        setCategoryId(matchCat.id);
        if (
          type === 'expense' &&
          !userManuallyPickedPoolRef.current &&
          matchCat.smartBudgetLinked &&
          matchCat.smartBudgetPool
        ) {
          setBudgetPool(normalizeExpenseBudgetPool(matchCat.smartBudgetPool, true));
        }
      }
      if (type === 'income' && debtMode === 'lent') {
        setDebtMode('borrowed');
      } else if (type === 'expense' && debtMode === 'borrowed') {
        setDebtMode('lent');
      }
    }
  }, [type, settings.categoryOrder]);

  const getFrequencyLabel = (freq: RecurringFrequency) => {
    switch (freq) {
      case 'daily':
        return t('repeatDaily');
      case 'weekly':
        return t('repeatWeekly');
      case 'biweekly':
        return t('repeatBiweekly');
      case 'monthly':
        return t('repeatMonthly');
      case 'yearly':
        return t('repeatYearly');
      default:
        return freq;
    }
  };

  const availableCategories = useMemo(() => {
    const list = categories.filter((c) => c.type === type);
    if (settings.categoryOrder && settings.categoryOrder.length > 0) {
      const orderMap = new Map(settings.categoryOrder.map((id, index) => [id, index]));
      return [...list].sort((a, b) => {
        const orderA = orderMap.has(a.id) ? (orderMap.get(a.id) as number) : 9999;
        const orderB = orderMap.has(b.id) ? (orderMap.get(b.id) as number) : 9999;
        if (orderA !== orderB) return orderA - orderB;
        return a.name.localeCompare(b.name);
      });
    }
    return list;
  }, [categories, type, settings.categoryOrder]);

  const selectedCategory = useMemo(() => {
    if (type === 'transfer') return null;
    return categories.find((c) => c.id === categoryId) || availableCategories[0] || null;
  }, [categories, categoryId, availableCategories, type]);

  const selectedAccount = useMemo(() => {
    return accounts.find((a) => a.id === accountId) || accounts[0];
  }, [accounts, accountId]);

  const selectedToAccount = useMemo(() => {
    return accounts.find((a) => a.id === toAccountId) || accounts.find((a) => a.id !== accountId);
  }, [accounts, toAccountId, accountId]);

  const isSavingsWithdrawal = useMemo(() => {
    if (isSharedMode || type !== 'transfer' || !selectedAccount || !selectedToAccount) return false;
    if (selectedAccount.id === selectedToAccount.id) return false;
    const fromRole = selectedAccount.accountRole || 'spending';
    const toRole = selectedToAccount.accountRole || 'spending';
    return (fromRole === 'savings' || fromRole === 'investment') && toRole === 'spending';
  }, [isSharedMode, type, selectedAccount, selectedToAccount]);

  // Automatically toggle "Savings / Investment Allocation" ON when destination account has 'savings' or 'investment' role
  const prevDestIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!effectiveIsOpen) {
      prevDestIdRef.current = undefined;
      return;
    }
    const currentDestId = selectedToAccount?.id;
    if (prevDestIdRef.current === currentDestId) return;
    prevDestIdRef.current = currentDestId;

    // If user already picked a transfer purpose manually, respect their choice
    if (userManuallyPickedTransferChoiceRef.current) return;

    // If editing an existing transfer, preserve and reflect its saved purpose accurately
    if (activeEditingTx && activeEditingTx.type === 'transfer') {
      const destRole = selectedToAccount?.accountRole || 'spending';
      setTransferBudgetChoice(
        resolveTransferBudgetChoice(activeEditingTx, destRole === 'savings' || destRole === 'investment')
      );
      return;
    }

    const destRole = selectedToAccount?.accountRole || 'spending';
    setTransferBudgetChoice(destRole === 'savings' || destRole === 'investment' ? 'savings' : 'normal');
  }, [effectiveIsOpen, selectedToAccount?.id, selectedToAccount?.accountRole, activeEditingTx]);

  const handleTypeSelect = useCallback((newType: TransactionType) => {
    if (newType === type) return;
    setType(newType);

    // Reset or restore tax/fee state when switching transaction types
    if (activeEditingTx) {
      if (newType === activeEditingTx.type) {
        // Restore stored edit values
        const hasTax = Boolean(activeEditingTx.taxAmount && activeEditingTx.taxAmount > 0);
        const isTxTransfer = activeEditingTx.type === 'transfer';
        const initMode: TaxFeeMode = isTxTransfer
          ? (activeEditingTx.transferFeeMode || (activeEditingTx.transferFee && activeEditingTx.transferFee > 0 ? 'manual' : 'none'))
          : (activeEditingTx.taxMode || (hasTax ? 'manual' : 'none'));
        setTransferFeeMode(initMode);
        setManualFeeInputType(
          isTxTransfer
            ? (activeEditingTx.transferFeeInputType || 'amount')
            : (activeEditingTx.taxInputType || 'amount')
        );
        setManualFeeStr(
          isTxTransfer
            ? (activeEditingTx.transferFeeRawValue !== undefined
                ? activeEditingTx.transferFeeRawValue.toString()
                : activeEditingTx.transferFee && activeEditingTx.transferFee > 0
                ? activeEditingTx.transferFee.toString()
                : '0')
            : (activeEditingTx.taxRawValue !== undefined
                ? activeEditingTx.taxRawValue.toString()
                : hasTax
                ? activeEditingTx.taxAmount!.toString()
                : '0')
        );
        setTaxAmountStr(hasTax ? activeEditingTx.taxAmount!.toString() : '');
      } else {
        // Switched away from original type -> reset tax to 0
        setTransferFeeMode('none');
        setManualFeeInputType('amount');
        setManualFeeStr('0');
        setTaxAmountStr('');
      }
    } else if (editingRecurring) {
      if (newType === editingRecurring.type) {
        // Restore stored recurring edit values
        const r = migrateRecurringRule(editingRecurring);
        const hasTax = Boolean(r.taxAmount && r.taxAmount > 0);
        const isRecTransfer = r.type === 'transfer';
        const recFeeMode: TaxFeeMode = isRecTransfer
          ? (r.transferFeeMode || (r.transferFee && r.transferFee > 0 ? 'manual' : 'none'))
          : (r.taxMode || (hasTax ? 'manual' : 'none'));
        setTransferFeeMode(recFeeMode);
        setManualFeeInputType(
          isRecTransfer
            ? (r.transferFeeInputType || 'amount')
            : (r.taxInputType || 'amount')
        );
        setManualFeeStr(
          isRecTransfer
            ? (r.transferFeeRawValue !== undefined
                ? r.transferFeeRawValue.toString()
                : r.transferFee && r.transferFee > 0
                ? r.transferFee.toString()
                : '0')
            : (r.taxRawValue !== undefined
                ? r.taxRawValue.toString()
                : hasTax
                ? r.taxAmount!.toString()
                : '0')
        );
        setTaxAmountStr(hasTax ? r.taxAmount!.toString() : '');
      } else {
        // Switched away from original recurring type -> reset tax to 0
        setTransferFeeMode('none');
        setManualFeeInputType('amount');
        setManualFeeStr('0');
        setTaxAmountStr('');
      }
    } else {
      // New transaction: switching tabs MUST strictly reset tax/fee state to 0.00
      setTransferFeeMode('none');
      setManualFeeInputType('amount');
      setManualFeeStr('0');
      setTaxAmountStr('');
    }

    setActiveKeypadTarget('amount');

    if (newType === 'transfer') {
      const destination = accounts.find((a) => a.id !== accountId);
      if (destination) {
        setToAccountId(destination.id);
        const destRole = destination.accountRole || 'spending';
        const destIsSav = destRole === 'savings' || destRole === 'investment';
        if (activeEditingTx && activeEditingTx.type === 'transfer') {
          setTransferBudgetChoice(resolveTransferBudgetChoice(activeEditingTx, destIsSav));
        } else if (!userManuallyPickedTransferChoiceRef.current) {
          setTransferBudgetChoice(destIsSav ? 'savings' : 'normal');
        }
      }
    }
  }, [type, activeEditingTx, editingRecurring, accounts, accountId]);

  // Swipe & Drag Gesture State
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const [dragDeltaX, setDragDeltaX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    active: boolean;
    cancelled: boolean;
  }>({
    startX: 0,
    startY: 0,
    startTime: 0,
    active: false,
    cancelled: false,
  });

  const currentTypeIndex = useMemo(() => TYPES.indexOf(type), [type]);

  const handleSwipePointerDown = (e: React.PointerEvent) => {
    // 1. Ignore 28px screen edge zone (Sidebar swipe & browser edge navigation safety)
    if (e.clientX < 28 || e.clientX > window.innerWidth - 28) return;

    // 2. Ignore interactive elements: category scroll row, keypad, inputs, dropdowns
    const target = e.target as HTMLElement;
    if (
      target.closest('[data-category-scroll="true"]') ||
      target.closest('[data-keypad="true"]') ||
      target.closest('[data-dropdown="true"]') ||
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable
    ) {
      return;
    }

    gestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      active: true,
      cancelled: false,
    };
    setIsDragging(false);
    setDragDeltaX(0);
  };

  const handleSwipePointerMove = (e: React.PointerEvent) => {
    if (!gestureRef.current.active || gestureRef.current.cancelled) return;

    const deltaX = e.clientX - gestureRef.current.startX;
    const deltaY = e.clientY - gestureRef.current.startY;

    if (!isDragging) {
      // If user moved vertically more than horizontally, cancel swipe tracking to allow normal scroll
      if (Math.abs(deltaY) > Math.abs(deltaX) || Math.abs(deltaY) > 12) {
        gestureRef.current.cancelled = true;
        return;
      }
      // If horizontal movement exceeds 8px, lock horizontal drag mode
      if (Math.abs(deltaX) > 8) {
        setIsDragging(true);
      }
    }

    if (isDragging) {
      setDragDeltaX(deltaX);
    }
  };

  const handleSwipePointerUp = () => {
    if (!gestureRef.current.active) return;
    gestureRef.current.active = false;

    if (isDragging) {
      const deltaX = dragDeltaX;
      // Reversing drag direction in RTL:
      // In LTR: drag left (deltaX < 0) advances to next tab; drag right (deltaX > 0) goes to prev tab
      // In RTL: drag right (deltaX > 0) advances to next tab; drag left (deltaX < 0) goes to prev tab
      const normDelta = isArabic ? -deltaX : deltaX;
      const threshold = 40;

      let nextIndex = currentTypeIndex;
      if (normDelta < -threshold && currentTypeIndex < TYPES.length - 1) {
        nextIndex = currentTypeIndex + 1;
      } else if (normDelta > threshold && currentTypeIndex > 0) {
        nextIndex = currentTypeIndex - 1;
      }

      if (nextIndex !== currentTypeIndex) {
        handleTypeSelect(TYPES[nextIndex]);
      }

      setIsDragging(false);
      setDragDeltaX(0);
    }
  };

  // Live Tracking Active Tab Indicator Calculation
  const indicatorOffsetPercent = useMemo(() => {
    const basePercent = currentTypeIndex * 33.3333;
    if (!isDragging || !modalContainerRef.current) {
      return basePercent;
    }
    const modalWidth = modalContainerRef.current.offsetWidth || 360;
    // Normalized drag ratio (drag left -> moves indicator right in LTR)
    const dragRatio = (isArabic ? dragDeltaX : -dragDeltaX) / modalWidth;
    const dragOffset = dragRatio * 33.3333;
    return Math.max(0, Math.min(66.6666, basePercent + dragOffset));
  }, [currentTypeIndex, isDragging, dragDeltaX, isArabic]);

  const buildAdvConfig = (): AdvancedScheduleConfig | undefined => {
    if (!isAdvancedSchedule) return undefined;
    const cleanDefaultTimes = normalizeTimesList(timesOfDay);
    const safeDefaultTimes = cleanDefaultTimes.length > 0 ? cleanDefaultTimes : [hasTime ? time : '09:00'];

    const cleanWeekdayTimes: Record<number, string[]> = {};
    if (hasCustomTimes) {
      for (const [k, v] of Object.entries(weekdayTimes)) {
        const d = Number(k);
        const list = normalizeTimesList(v);
        if (!isNaN(d) && list.length > 0) cleanWeekdayTimes[d] = list;
      }
    }

    const cleanMonthDayTimes: Record<number, string[]> = {};
    if (hasCustomTimes) {
      for (const [k, v] of Object.entries(monthDayTimes)) {
        const d = Number(k);
        const list = normalizeTimesList(v);
        if (!isNaN(d) && list.length > 0) cleanMonthDayTimes[d] = list;
      }
    }

    const hasActiveOverrides = hasCustomTimes && (Object.keys(cleanWeekdayTimes).length > 0 || Object.keys(cleanMonthDayTimes).length > 0);

    return {
      isAdvanced: true,
      scheduleType: 'advanced',
      useWeekdayFilter,
      daysOfWeek: useWeekdayFilter ? selectedDaysOfWeek : undefined,
      intervalWeeks: Math.max(1, Math.min(12, intervalWeeks || 1)),
      useMonthDayFilter,
      daysOfMonth: useMonthDayFilter ? selectedDaysOfMonth : undefined,
      timesOfDay: safeDefaultTimes,
      defaultTimes: safeDefaultTimes,
      unifiedTime: safeDefaultTimes[0] || '09:00',
      hasCustomTimes: hasActiveOverrides,
      weekdayTimes: hasActiveOverrides && Object.keys(cleanWeekdayTimes).length > 0 ? cleanWeekdayTimes : undefined,
      monthDayTimes: hasActiveOverrides && Object.keys(cleanMonthDayTimes).length > 0 ? cleanMonthDayTimes : undefined,
    };
  };

  const scheduleSummaryText = useMemo(() => {
    return getScheduleSummaryText(
      {
        frequency: recurringFrequency,
        startDate: date,
        isAdvanced: isAdvancedSchedule,
        useWeekdayFilter,
        daysOfWeek: selectedDaysOfWeek,
        intervalWeeks: isAdvancedSchedule ? intervalWeeks : 1,
        useMonthDayFilter,
        daysOfMonth: selectedDaysOfMonth,
        timesOfDay: timesOfDay.length > 0 ? timesOfDay : [hasTime && time ? time : '09:00'],
        startTime: hasTime && time ? time : '09:00',
        hasCustomTimes,
        weekdayTimes,
        monthDayTimes,
      },
      isArabic ? 'ar' : 'en'
    );
  }, [
    recurringFrequency,
    date,
    isAdvancedSchedule,
    useWeekdayFilter,
    selectedDaysOfWeek,
    intervalWeeks,
    useMonthDayFilter,
    selectedDaysOfMonth,
    timesOfDay,
    hasCustomTimes,
    weekdayTimes,
    monthDayTimes,
    hasTime,
    time,
    isArabic,
  ]);

  const isFilterEmpty = useMemo(() => {
    if (!isRecurring || !isAdvancedSchedule) return false;
    if (useWeekdayFilter && selectedDaysOfWeek.length === 0) return true;
    if (useMonthDayFilter && selectedDaysOfMonth.length === 0) return true;
    if (timesOfDay.length === 0) return true;
    return false;
  }, [isRecurring, isAdvancedSchedule, useWeekdayFilter, selectedDaysOfWeek, useMonthDayFilter, selectedDaysOfMonth, timesOfDay]);

  const filterEmptyHint = useMemo(() => {
    if (!isRecurring || !isAdvancedSchedule) return '';
    if (useWeekdayFilter && selectedDaysOfWeek.length === 0) {
      return isArabic
        ? 'يرجى تحديد يوم واحد على الأقل من أيام الأسبوع'
        : 'Please select at least one weekday';
    }
    if (useMonthDayFilter && selectedDaysOfMonth.length === 0) {
      return isArabic
        ? 'يرجى تحديد يوم واحد على الأقل من أيام الشهر'
        : 'Please select at least one day of the month';
    }
    if (timesOfDay.length === 0) {
      return isArabic
        ? 'يرجى تحديد وقت واحد على الأقل للتنفيذ'
        : 'Please specify at least one execution time';
    }
    return '';
  }, [isRecurring, isAdvancedSchedule, useWeekdayFilter, selectedDaysOfWeek, useMonthDayFilter, selectedDaysOfMonth, timesOfDay, isArabic]);

  const draftRecurringRule = useMemo<RecurringTransaction | null>(() => {
    if (!isRecurring) return null;
    const advConfig = buildAdvConfig();
    const cleanAmount = parseFloat(String(amountStr).replace(/,/g, '')) || 0;
    return {
      id: editingRecurring?.id || 'draft',
      type,
      amount: cleanAmount,
      description: description.trim(),
      accountId: accountId,
      toAccountId: toAccountId,
      categoryId: categoryId,
      frequency: recurringFrequency,
      startDate: date,
      startTime: hasTime ? time : '09:00',
      nextDueDate: date,
      autoProcess: true,
      createdAt: Date.now(),
      effectiveFrom: editingRecurring?.effectiveFrom,
      advancedSchedule: advConfig,
      useWeekdayFilter: advConfig?.useWeekdayFilter,
      useMonthDayFilter: advConfig?.useMonthDayFilter,
    };
  }, [
    isRecurring,
    editingRecurring,
    type,
    amountStr,
    description,
    accountId,
    toAccountId,
    categoryId,
    recurringFrequency,
    date,
    hasTime,
    time,
    isAdvancedSchedule,
    useWeekdayFilter,
    selectedDaysOfWeek,
    intervalWeeks,
    useMonthDayFilter,
    selectedDaysOfMonth,
    timesOfDay,
    hasCustomTimes,
    weekdayTimes,
    monthDayTimes,
  ]);

  const next5Occurrences = useMemo<OccurrencePreviewItem[]>(() => {
    if (!draftRecurringRule) return [];
    return getNextNOccurrences(draftRecurringRule, 5, Date.now(), isArabic ? 'ar' : 'en');
  }, [draftRecurringRule, isArabic]);

  const numericAmount = parseFloat(String(amountStr).replace(/,/g, '')) || 0;
  const currencySymbol = getLocalizedCurrencySymbol(settings.currencySymbol, settings.language);
  const sourceCurrencySymbol = getLocalizedCurrencySymbol(
    selectedAccount?.currency || settings.currencySymbol,
    settings.language
  );

  const handleRefreshInlineProductPrice = useCallback(async () => {
    const product = effectiveProductDraft?.productItem;
    if (!product || isRefreshingScanPrice) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast(t('camSubtitleOffline'), 'info');
      return;
    }
    setIsRefreshingScanPrice(true);
    try {
      const hit = await lookupLiveRetailPriceForKnownItem({
        name: product.name,
        brand: product.brand,
        barcode: product.isTemporaryCode ? undefined : product.code,
        sizeLabel: product.sizeLabel,
        packagingType: product.packagingType || 'unit',
        packCount: product.packCount,
        categoryHint: product.categoryHint,
        forceRefresh: true,
        language: settings.language,
        currencySymbol,
      });
      if (hit && hit.price > 0) {
        const updatedProduct = {
          ...product,
          liveMarketPrice: hit.price,
          priceSource: hit.priceSource,
          priceSourceLabel: hit.priceSourceLabel,
          priceRangeMin: hit.priceRangeMin,
          priceRangeMax: hit.priceRangeMax,
          priceSourceCount: hit.priceSourceCount,
        };
        setInlineScanDraft((prev) => ({
          ...(prev ?? effectiveProductDraft!),
          amount: hit.price,
          productItem: updatedProduct,
        }));
        setAmountStr(String(hit.price));
        setIsFreshKeypadValue(true);
        setPriceUpdateMode('update');
        await persistCatalogProductDecision({
          code: product.code,
          isTemporaryCode: product.isTemporaryCode,
          name: product.name,
          brand: product.brand,
          price: hit.price,
          sizeLabel: product.sizeLabel,
          packagingType: product.packagingType || 'unit',
          categoryHint: product.categoryHint,
          updateSavedPrice: !product.savedPrice,
          userConfirmed: false,
          priceSource: 'live_search',
          priceSourceLabel: hit.priceSourceLabel,
          priceRangeMin: hit.priceRangeMin,
          priceRangeMax: hit.priceRangeMax,
          priceSourceCount: hit.priceSourceCount,
          liveReferencePrice: hit.price,
        }).catch(() => {});
        showToast(
          t('camPriceRefreshedToast').replace(
            '{price}',
            formatCurrency(hit.price, currencySymbol, settings.language)
          ),
          'success'
        );
      } else {
        showToast(t('camPriceRefreshNoResultToast'), 'info');
      }
    } catch {
      showToast(t('camPriceRefreshNoResultToast'), 'info');
    } finally {
      setIsRefreshingScanPrice(false);
    }
  }, [
    currencySymbol,
    effectiveProductDraft,
    isRefreshingScanPrice,
    settings.language,
    showToast,
    t,
  ]);

  const feeConfig = useMemo(
    () => resolveTransferFeeSettings(settings.transferFeeSettings),
    [settings.transferFeeSettings]
  );

  const manualFeeRawNumeric = useMemo(
    () => parseFloat(String(manualFeeStr).replace(/,/g, '')) || 0,
    [manualFeeStr]
  );

  const calculatedTaxFee = useMemo(() => {
    if (isSharedMode) return 0;
    return computeTaxFee({
      txType: type,
      baseAmount: numericAmount,
      mode: transferFeeMode,
      manualInputType: manualFeeInputType,
      manualRawValue: manualFeeRawNumeric,
      feeSettings: feeConfig,
    });
  }, [isSharedMode, type, numericAmount, transferFeeMode, manualFeeInputType, manualFeeRawNumeric, feeConfig]);

  const calculatedTransferFee = type === 'transfer' ? calculatedTaxFee : 0;
  const numericTaxAmount = (type === 'expense' || type === 'income') ? calculatedTaxFee : 0;
  const effectiveExpenseAmount = numericAmount + numericTaxAmount;

  const knownDebtPeople = useMemo(
    () => (isSharedMode ? [] : collectKnownDebtPersonNames(transactions)),
    [isSharedMode, transactions]
  );

  // Eligible debts for settlement:
  // - Income transaction = receiving money back -> settles 'lent' debts
  // - Expense transaction = paying money back -> settles 'borrowed' debts
  // - Transfer transaction = can settle either 'borrowed' or 'lent' (or show both)
  const openEligibleDebtsForSettlement = useMemo<OpenDebtEntryView[]>(() => {
    if (isSharedMode) return [];
    const targetDirection: DebtDirection | null =
      type === 'income'
        ? 'lent'
        : type === 'expense'
        ? 'borrowed'
        : transferSettleDirection === 'all'
        ? null
        : transferSettleDirection;
    const editingAllocMap = new Map<string, number>();
    if (activeEditingTx?.isDebtSettlement && Array.isArray(activeEditingTx.settlementAllocations)) {
      activeEditingTx.settlementAllocations.forEach((a) => {
        const k = makeDebtEntryKey(a.debtTxId, a.debtEntryId);
        editingAllocMap.set(k, (editingAllocMap.get(k) || 0) + (a.appliedAmount || 0));
      });
    }
    const items = buildDebtItemViews(transactions)
      .filter(
        (item) =>
          (targetDirection === null || item.direction === targetDirection) &&
          item.debtTxId !== activeEditingTx?.id
      )
      .map((item) => {
        // Add back any portion previously applied by this same transaction being edited
        const restored = editingAllocMap.get(item.key) || 0;
        const effectiveRemaining = Math.round((item.remainingAmount + restored) * 100) / 100;
        return {
          ...item,
          remainingAmount: effectiveRemaining,
        };
      })
      .filter(
        (item) => item.remainingAmount > 0.009 || selectedSettlementKeys.includes(item.key)
      );
    return items;
  }, [isSharedMode, type, transferSettleDirection, transactions, activeEditingTx, selectedSettlementKeys]);

  const settlementAllocPreview = useMemo(() => {
    if (!debtEnabled || debtMode !== 'settlement') {
      return { allocations: [], totalApplied: 0, unappliedSurplus: 0 };
    }
    const mapByKey = new Map(openEligibleDebtsForSettlement.map((item) => [item.key, item]));
    const orderedTargets = selectedSettlementKeys
      .map((k) => mapByKey.get(k))
      .filter((item): item is OpenDebtEntryView => Boolean(item))
      .map((item) => ({
        debtTxId: item.debtTxId,
        debtEntryId: item.debtEntryId,
        remainingAmount: item.remainingAmount,
      }));
    return allocateSettlementByPriority(orderedTargets, numericAmount);
  }, [debtEnabled, debtMode, openEligibleDebtsForSettlement, selectedSettlementKeys, numericAmount]);

  const availableSourceBalance = useMemo(() => {
    if (!selectedAccount) return 0;
    let base = selectedAccount.balance;
    if (activeEditingTx && activeEditingTx.type === 'transfer' && activeEditingTx.accountId === selectedAccount.id) {
      base += activeEditingTx.amount + (activeEditingTx.transferFee || 0);
    }
    return base;
  }, [selectedAccount, activeEditingTx]);

  const exceedsAvailableWithFee = useMemo(() => {
    if (isSharedMode || type !== 'transfer' || !selectedAccount || numericAmount <= 0) return false;
    return numericAmount + calculatedTransferFee > availableSourceBalance + 0.0001;
  }, [isSharedMode, type, selectedAccount, numericAmount, calculatedTransferFee, availableSourceBalance]);

  // Smart Update Rule: In Edit mode, keep Update button disabled until at least one field is modified
  const isModified = useMemo(() => {
    if (editingRecurring) {
      const r = migrateRecurringRule(editingRecurring);
      const amt = parseFloat(String(amountStr).replace(/,/g, '')) || 0;
      const curTax = (type === 'expense' || type === 'income') ? calculatedTaxFee : 0;
      const origAdv = r.advancedSchedule && r.advancedSchedule.isAdvanced ? r.advancedSchedule : null;
      const curAdv = buildAdvConfig() || null;
      const curSig = JSON.stringify([
        type, amt, curTax, date, hasTime ? time : '09:00', accountId,
        type === 'transfer' ? toAccountId : '',
        type === 'transfer' ? '' : categoryId,
        description.trim(), recurringFrequency, curAdv,
        type === 'transfer' ? transferBudgetChoice : 'normal',
        type === 'transfer' ? (savingsWithdrawalChoice || '') : '',
        transferFeeMode || 'none',
        manualFeeInputType,
        manualFeeStr,
        type === 'transfer' ? (calculatedTransferFee || 0) : 0,
        type === 'transfer' ? (transferFeeBudgetPool || 'daily') : 'daily',
        type === 'expense' ? (budgetPool || 'fixed') : '',
      ]);
      const recDestAccForSig = accounts.find((a) => a.id === r.toAccountId);
      const recDestSavForSig =
        recDestAccForSig?.accountRole === 'savings' || recDestAccForSig?.accountRole === 'investment';
      const origSig = JSON.stringify([
        r.type, r.amount, r.taxAmount || 0, r.startDate, r.startTime || '09:00', r.accountId,
        r.toAccountId || '', r.categoryId || '', r.description || '', r.frequency, origAdv,
        r.type === 'transfer' ? resolveTransferBudgetChoice(r, recDestSavForSig) : 'normal',
        r.type === 'transfer' ? (r.savingsWithdrawalChoice || '') : '',
        r.type === 'transfer'
          ? (r.transferFeeMode || (r.transferFee && r.transferFee > 0 ? 'manual' : 'none'))
          : (r.taxMode || (r.taxAmount && r.taxAmount > 0 ? 'manual' : 'none')),
        r.type === 'transfer' ? (r.transferFeeInputType || 'amount') : (r.taxInputType || 'amount'),
        r.type === 'transfer'
          ? (r.transferFeeRawValue !== undefined ? r.transferFeeRawValue.toString() : (r.transferFee || 0).toString())
          : (r.taxRawValue !== undefined ? r.taxRawValue.toString() : (r.taxAmount || 0).toString()),
        r.type === 'transfer' ? (r.transferFee || 0) : 0,
        r.type === 'transfer' ? normalizeExpenseBudgetPool(r.transferFeeBudgetPool, false) : 'daily',
        r.type === 'expense' ? normalizeExpenseBudgetPool(r.budgetPool, true) : '',
      ]);
      return curSig !== origSig;
    }
    if (!activeEditingTx) return true;
    const numAmt = parseFloat(String(amountStr).replace(/,/g, '')) || 0;
    const curTax = (type === 'expense' || type === 'income') ? calculatedTaxFee : 0;
    const origTax = activeEditingTx.taxAmount || 0;
    if (Math.abs(origTax - curTax) > 0.0001) return true;
    if (activeEditingTx.type !== type) return true;
    if (Math.abs(activeEditingTx.amount - numAmt) > 0.0001) return true;
    if (activeEditingTx.date !== date) return true;
    if ((activeEditingTx.time || '') !== (hasTime ? time : '')) return true;
    if (activeEditingTx.accountId !== accountId) return true;
    if ((activeEditingTx.toAccountId || '') !== (type === 'transfer' ? toAccountId : '')) return true;
    if ((activeEditingTx.categoryId || '') !== (type === 'transfer' ? '' : categoryId)) return true;
    if ((activeEditingTx.description || '') !== description.trim()) return true;
    if (type === 'expense' && (activeEditingTx.budgetPool || 'daily') !== budgetPool) return true;
    if (type === 'income' && Boolean(activeEditingTx.isSalary) !== isSalary) return true;
    if (type === 'expense' || type === 'income') {
      const origTaxMode = activeEditingTx.taxMode || (origTax > 0 ? 'manual' : 'none');
      if (origTaxMode !== transferFeeMode) return true;
      if (transferFeeMode === 'manual') {
        const origTaxInputType = activeEditingTx.taxInputType || 'amount';
        if (origTaxInputType !== manualFeeInputType) return true;
        const origTaxRaw = activeEditingTx.taxRawValue !== undefined ? activeEditingTx.taxRawValue : origTax;
        if (Math.abs(origTaxRaw - manualFeeRawNumeric) > 0.0001) return true;
      }
    }
    if (type === 'transfer') {
      const origDestAcc = accounts.find((a) => a.id === activeEditingTx.toAccountId);
      const origDestSav = origDestAcc?.accountRole === 'savings' || origDestAcc?.accountRole === 'investment';
      if (resolveTransferBudgetChoice(activeEditingTx, origDestSav) !== transferBudgetChoice) return true;
      const origChoice = activeEditingTx.savingsWithdrawalChoice || activeEditingTx.budgetAdjustment?.choice;
      if ((origChoice || undefined) !== savingsWithdrawalChoice) return true;
      const origFee = activeEditingTx.transferFee || 0;
      if (Math.abs(origFee - calculatedTransferFee) > 0.0001) return true;
      const origFeeMode = activeEditingTx.transferFeeMode || (origFee > 0 ? 'manual' : 'none');
      if (origFeeMode !== transferFeeMode) return true;
      if (calculatedTransferFee > 0 && (activeEditingTx.transferFeeBudgetPool || 'daily') !== transferFeeBudgetPool) return true;
    }
    if (!isSharedMode) {
      if (Boolean(linkedRecurringRule) !== isRecurring) return true;
      if (isRecurring && linkedRecurringRule) {
        const mr = migrateRecurringRule(linkedRecurringRule);
        if (mr.frequency !== recurringFrequency) return true;
        if (Boolean(mr.advancedSchedule?.isAdvanced) !== isAdvancedSchedule) return true;
        if (isAdvancedSchedule) {
          const origUseW = Boolean(mr.advancedSchedule?.useWeekdayFilter ?? mr.useWeekdayFilter);
          const origW = mr.advancedSchedule?.daysOfWeek || [1];
          const origIntW = mr.advancedSchedule?.intervalWeeks || 1;
          const origUseM = Boolean(mr.advancedSchedule?.useMonthDayFilter ?? mr.useMonthDayFilter);
          const origM = mr.advancedSchedule?.daysOfMonth || [1];
          const origT = mr.advancedSchedule?.timesOfDay || [mr.startTime || '09:00'];
          const origHT = Boolean(mr.advancedSchedule?.hasCustomTimes);
          if (origUseW !== useWeekdayFilter) return true;
          if (JSON.stringify(origW) !== JSON.stringify(selectedDaysOfWeek)) return true;
          if (origIntW !== intervalWeeks) return true;
          if (origUseM !== useMonthDayFilter) return true;
          if (JSON.stringify(origM) !== JSON.stringify(selectedDaysOfMonth)) return true;
          if (JSON.stringify(origT) !== JSON.stringify(timesOfDay)) return true;
          if (origHT !== hasCustomTimes) return true;
          if (JSON.stringify(mr.advancedSchedule?.weekdayTimes || {}) !== JSON.stringify(weekdayTimes)) return true;
          if (JSON.stringify(mr.advancedSchedule?.monthDayTimes || {}) !== JSON.stringify(monthDayTimes)) return true;
        }
      }
      // Check Debt / Loan / Settlement changes
      const origDebtEnabled = Boolean(activeEditingTx.debtDirection || activeEditingTx.isDebtSettlement);
      if (origDebtEnabled !== debtEnabled) return true;
      if (debtEnabled) {
        const origMode = activeEditingTx.isDebtSettlement
          ? 'settlement'
          : (activeEditingTx.debtDirection || 'lent');
        if (origMode !== debtMode) return true;
        if (debtMode === 'settlement') {
          const origKeys = [...(activeEditingTx.settlementAllocations || [])]
            .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
            .map((a) => makeDebtEntryKey(a.debtTxId, a.debtEntryId));
          if (JSON.stringify(origKeys) !== JSON.stringify(selectedSettlementKeys)) return true;
        } else {
          const origEntries = getTransactionDebtEntries(activeEditingTx).map((e) => [
            e.personName === '—' ? '' : e.personName,
            e.amount,
          ]);
          const curEntries = debtEntriesDraft.map((e) => [
            e.personName.trim(),
            debtEntriesDraft.length === 1 && !e.amountStr.trim()
              ? numAmt
              : parseFloat(e.amountStr) || 0,
          ]);
          if (JSON.stringify(origEntries) !== JSON.stringify(curEntries)) return true;
        }
      }
    }
    return false;
  }, [
    activeEditingTx, editingRecurring, linkedRecurringRule, isSharedMode, isRecurring, type, amountStr, calculatedTaxFee, date, hasTime, time, accountId, toAccountId, categoryId, description,
    recurringFrequency, isAdvancedSchedule, useWeekdayFilter, selectedDaysOfWeek, intervalWeeks, useMonthDayFilter,
    selectedDaysOfMonth, timesOfDay, hasCustomTimes, weekdayTimes, monthDayTimes, budgetPool, isSalary,
    transferBudgetChoice, isSavingsAllocation, savingsWithdrawalChoice, transferFeeMode, calculatedTransferFee, transferFeeBudgetPool, manualFeeInputType, manualFeeRawNumeric, manualFeeStr,
    debtEnabled, debtMode, debtEntriesDraft, selectedSettlementKeys,
  ]);

  const smartBudgetConfigObj = useMemo(
    () => ({
      ...settings.smartBudget?.baseline,
      startDay: settings.defaultMonthStartDay || 1,
      overrides: settings.smartBudget?.overrides,
      adjustments: settings.smartBudget?.adjustments,
      baseCurrency: currencySymbol,
    }),
    [
      settings.smartBudget?.baseline,
      settings.smartBudget?.overrides,
      settings.smartBudget?.adjustments,
      settings.defaultMonthStartDay,
      currencySymbol,
    ]
  );

  const resolvedMsgLang = resolveMessageLanguage(settings);
  const isMsgArabic = resolvedMsgLang === 'ar_eg';

  const impactReport: TransactionImpactReport | null = useMemo(() => {
    if (isSharedMode || numericAmount <= 0 || !accountId) {
      return null;
    }
    return analyzeTransactionImpact(
      {
        id: activeEditingTx?.id,
        type,
        amount: numericAmount,
        taxAmount: type === 'expense' || type === 'income' ? numericTaxAmount : 0,
        transferFee: type === 'transfer' ? calculatedTransferFee : 0,
        date,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : undefined,
        budgetPool:
          type === 'expense'
            ? budgetPool
            : type === 'transfer' && transferBudgetChoice !== 'normal'
            ? transferBudgetChoice
            : undefined,
        isSalary: type === 'income' ? isSalary : undefined,
        isSavingsAllocation: type === 'transfer' ? transferBudgetChoice === 'savings' : undefined,
        savingsWithdrawalChoice:
          type === 'transfer' && isSavingsWithdrawal && transferBudgetChoice === 'normal'
            ? savingsWithdrawalChoice || 'just_moving'
            : undefined,
        isRecurring,
      },
      activeEditingTx || null,
      transactions,
      accounts,
      smartBudgetConfigObj,
      resolvedMsgLang,
      new Date()
    );
  }, [
    isSharedMode,
    numericAmount,
    accountId,
    activeEditingTx,
    type,
    numericTaxAmount,
    calculatedTransferFee,
    date,
    toAccountId,
    budgetPool,
    transferBudgetChoice,
    isSavingsAllocation,
    isSalary,
    isSavingsWithdrawal,
    savingsWithdrawalChoice,
    isRecurring,
    transactions,
    accounts,
    smartBudgetConfigObj,
    resolvedMsgLang,
  ]);

  const isTransferSameAccount = type === 'transfer' && accountId === toAccountId;
  const canSave = numericAmount > 0 && !isTransferSameAccount && isModified && !isFilterEmpty;

  // Desktop physical keyboard support for in-app numeric keypad target ('amount' or 'fee')
  // Only active when no real text input / textarea / select is focused.
  useEffect(() => {
    if (!effectiveIsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }

      const isEditingFee = activeKeypadTarget === 'fee' && transferFeeMode === 'manual';
      const currentVal = isEditingFee ? manualFeeStr : amountStr;
      const setVal = isEditingFee ? setManualFeeStr : setAmountStr;

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (currentVal === '0' || currentVal === '') {
          setVal(e.key);
          return;
        }
        if (currentVal.includes('.')) {
          const parts = currentVal.split('.');
          if (parts[1] && parts[1].length >= 2) return;
        }
        if (currentVal.length >= 10) return;
        setVal(currentVal + e.key);
      } else if (e.key === '.' || e.key === 'Decimal') {
        e.preventDefault();
        if (!currentVal.includes('.')) {
          setVal(currentVal === '' || currentVal === '0' ? '0.' : currentVal + '.');
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        if (currentVal.length <= 1 || currentVal === '0') {
          setVal('0');
        } else {
          const next = currentVal.slice(0, -1);
          setVal(next === '' ? '0' : next);
        }
      } else if (e.key === 'Delete') {
        e.preventDefault();
        setVal('0');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [effectiveIsOpen, type, transferFeeMode, activeKeypadTarget, amountStr, manualFeeStr]);

  if (!effectiveIsOpen) return null;

  const executeSave = (chosenWithdrawalChoice?: SavingsWithdrawalChoice, options?: { openAsBill?: boolean }) => {
    const allowBillConvertSave = Boolean(
      options?.openAsBill && type === 'expense' && !isSharedMode && !editingRecurring && numericAmount > 0
    );
    if (!canSave && !allowBillConvertSave) return;

    const finalAccountId = accountId || selectedAccount?.id || '';
    const finalToAccountId = type === 'transfer' ? (toAccountId || selectedToAccount?.id || '') : undefined;

    if (isSharedMode && onSaveSharedTransaction && sharedSpace) {
      const finalTx: Transaction = {
        id: activeEditingTx ? activeEditingTx.id : `tx_shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type,
        amount: numericAmount,
        taxAmount: (type === 'expense' || type === 'income') && numericTaxAmount > 0 ? numericTaxAmount : undefined,
        taxMode: (type === 'expense' || type === 'income') && transferFeeMode !== 'none' ? transferFeeMode : undefined,
        taxInputType:
          (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeInputType : undefined,
        taxRawValue:
          (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeRawNumeric : undefined,
        date,
        time: hasTime ? time : '',
        accountId: finalAccountId,
        toAccountId: finalToAccountId,
        fromAccountName: selectedAccount?.name,
        fromAccountIcon: selectedAccount?.icon,
        toAccountName: selectedToAccount?.name,
        toAccountIcon: selectedToAccount?.icon,
        categoryId: type === 'transfer' ? undefined : selectedCategory?.id,
        categoryName: type === 'transfer' ? undefined : selectedCategory?.name,
        categoryIcon: type === 'transfer' ? undefined : selectedCategory?.icon,
        description: description.trim(),
        createdAt: activeEditingTx?.createdAt || Date.now(),
        updatedAt: Date.now(),
        shareId: sharedSpace.id,
        sender16Id: activeEditingTx?.sender16Id,
      };
      onSaveSharedTransaction(finalTx, Boolean(activeEditingTx));
      handleAnimatedClose();
      return;
    }

    const effectiveWithdrawalChoice =
      type === 'transfer' && isSavingsWithdrawal && transferBudgetChoice === 'normal'
        ? (chosenWithdrawalChoice || savingsWithdrawalChoice || 'just_moving')
        : undefined;

    const builtDebtFields: Partial<Transaction> = (() => {
      if (!debtEnabled) {
        return {
          debtDirection: undefined,
          debtEntries: undefined,
          isDebtSettlement: undefined,
          settlementAllocations: undefined,
        };
      }
      if (debtMode === 'settlement') {
        return {
          debtDirection: undefined,
          debtEntries: undefined,
          isDebtSettlement: true,
          settlementAllocations: settlementAllocPreview.allocations,
        };
      }
      const fallbackName = description.trim() || selectedCategory?.name || '—';
      const cleanedEntries: DebtPersonEntry[] = (
        debtEntriesDraft.length > 0
          ? debtEntriesDraft
          : [{ id: 'de_0', personName: '', amountStr: '' }]
      ).map((e, idx) => {
        const entryAmt =
          debtEntriesDraft.length <= 1 && !e.amountStr.trim()
            ? numericAmount
            : Math.round(Math.max(0, parseFloat(e.amountStr) || 0) * 100) / 100;
        const resolvedAmt = entryAmt > 0 ? entryAmt : idx === 0 && debtEntriesDraft.length <= 1 ? numericAmount : 0;
        return {
          id: e.id || `de_${idx}`,
          personName: e.personName.trim() || fallbackName,
          amount: resolvedAmt,
          remainingAmount: resolvedAmt,
        };
      }).filter((e, idx) => e.amount > 0 || idx === 0);

      return {
        debtDirection: debtMode,
        debtEntries: cleanedEntries,
        isDebtSettlement: undefined,
        settlementAllocations: undefined,
      };
    })();

    const payload = {
      type,
      amount: numericAmount,
      taxAmount: (type === 'expense' || type === 'income') && numericTaxAmount > 0 ? numericTaxAmount : undefined,
      taxMode: (type === 'expense' || type === 'income') && transferFeeMode !== 'none' ? transferFeeMode : undefined,
      taxInputType:
        (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeInputType : undefined,
      taxRawValue:
        (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeRawNumeric : undefined,
      date,
      time: hasTime ? time : '',
      accountId: finalAccountId,
      toAccountId: finalToAccountId,
      categoryId: type === 'transfer' ? undefined : selectedCategory?.id,
      categoryName: type === 'transfer' ? undefined : selectedCategory?.name,
      categoryIcon: type === 'transfer' ? undefined : selectedCategory?.icon,
      description: description.trim(),
      budgetPool:
        type === 'expense'
          ? budgetPool
          : type === 'transfer' && transferBudgetChoice !== 'normal'
          ? transferBudgetChoice
          : undefined,
      isSalary: type === 'income' ? isSalary : undefined,
      isSavingsAllocation: type === 'transfer' ? transferBudgetChoice === 'savings' : undefined,
      savingsWithdrawalChoice: effectiveWithdrawalChoice,
      transferFee: type === 'transfer' && calculatedTransferFee > 0 ? calculatedTransferFee : undefined,
      transferFeeMode: type === 'transfer' ? transferFeeMode : undefined,
      transferFeeInputType:
        type === 'transfer' && transferFeeMode === 'manual' ? manualFeeInputType : undefined,
      transferFeeRawValue:
        type === 'transfer' && transferFeeMode === 'manual' ? manualFeeRawNumeric : undefined,
      transferFeeBudgetPool:
        type === 'transfer' && calculatedTransferFee > 0 ? transferFeeBudgetPool : undefined,
      scannedProductCode:
        effectiveProductDraft?.productItem?.code ||
        effectiveProductDraft?.productItems?.[0]?.code ||
        editingTx?.scannedProductCode,
      sourceSmsId: pendingTxDraft?.smsMessageId || editingTx?.sourceSmsId,
      ...builtDebtFields,
    };

    const buildRecurringFieldsPayload = () => {
      const advConfig = buildAdvConfig();
      return {
        type,
        amount: numericAmount,
        taxAmount: (type === 'expense' || type === 'income') && numericTaxAmount > 0 ? numericTaxAmount : undefined,
        taxMode: (type === 'expense' || type === 'income') && transferFeeMode !== 'none' ? transferFeeMode : undefined,
        taxInputType:
          (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeInputType : undefined,
        taxRawValue:
          (type === 'expense' || type === 'income') && transferFeeMode === 'manual' ? manualFeeRawNumeric : undefined,
        description: description.trim(),
        accountId: finalAccountId,
        toAccountId: finalToAccountId,
        categoryId: type === 'transfer' ? undefined : selectedCategory?.id,
        categoryName: type === 'transfer' ? undefined : selectedCategory?.name,
        categoryIcon: type === 'transfer' ? undefined : selectedCategory?.icon,
        frequency: recurringFrequency,
        startDate: date,
        startTime: hasTime ? time : '09:00',
        advancedSchedule: advConfig,
        useWeekdayFilter: advConfig?.useWeekdayFilter,
        useMonthDayFilter: advConfig?.useMonthDayFilter,
        budgetPool:
          type === 'expense'
            ? budgetPool
            : type === 'transfer' && transferBudgetChoice !== 'normal'
            ? transferBudgetChoice
            : undefined,
        isSavingsAllocation: type === 'transfer' ? transferBudgetChoice === 'savings' : undefined,
        savingsWithdrawalChoice: effectiveWithdrawalChoice,
        transferFee: type === 'transfer' && calculatedTransferFee > 0 ? calculatedTransferFee : undefined,
        transferFeeMode: type === 'transfer' ? transferFeeMode : undefined,
        transferFeeInputType:
          type === 'transfer' && transferFeeMode === 'manual' ? manualFeeInputType : undefined,
        transferFeeRawValue:
          type === 'transfer' && transferFeeMode === 'manual' ? manualFeeRawNumeric : undefined,
        transferFeeBudgetPool:
          type === 'transfer' && calculatedTransferFee > 0 ? transferFeeBudgetPool : undefined,
      };
    };

    if (editingRecurring) {
      // Ask whether the edit applies to future occurrences only or to past & future ones
      setPendingRecurringEdit({
        ...editingRecurring,
        ...buildRecurringFieldsPayload(),
      });
      return;
    }

    const persistDraftProducts = (sourceDraft: PendingTxPrefillDraft | null | undefined) => {
      const itemsToSave =
        !isSharedMode && sourceDraft?.productItems && sourceDraft.productItems.length > 0
          ? sourceDraft.productItems
          : !isSharedMode && sourceDraft?.productItem
          ? [sourceDraft.productItem]
          : [];
      for (const pItem of itemsToSave) {
        const itemPrice =
          pItem.unitPrice !== undefined && pItem.unitPrice > 0 ? pItem.unitPrice : numericAmount;
        if (itemPrice <= 0 && !pItem.isNewItem) continue;
        persistCatalogProductDecision({
          code: pItem.code,
          isTemporaryCode: pItem.isTemporaryCode,
          name:
            itemsToSave.length === 1
              ? description.trim() || pItem.name || pItem.code
              : pItem.name || pItem.code,
          sizeLabel: pItem.sizeLabel,
          price: itemPrice,
          categoryId: selectedCategory?.id,
          categoryHint: pItem.categoryHint || sourceDraft?.categoryHint || selectedCategory?.name,
          visualHash: pItem.visualHash,
          thumbnailDataUrl: pItem.thumbnailDataUrl,
          updateSavedPrice:
            itemsToSave.length > 1 ||
            pItem.isNewItem ||
            !pItem.savedPrice ||
            priceUpdateMode === 'update',
          userConfirmed:
            priceUpdateMode === 'update' ||
            itemsToSave.length > 1 ||
            pItem.isNewItem ||
            !pItem.savedPrice,
          aiVerifiedPrintedPrice: pItem.aiVerifiedPrintedPrice,
          priceSource:
            pItem.aiVerifiedPrintedPrice &&
            pItem.aiSuggestedPrice &&
            Math.abs(itemPrice - pItem.aiSuggestedPrice) < 0.01
              ? 'printed_label'
              : 'user_confirmed',
          priceSourceLabel: pItem.priceSourceLabel,
          priceRangeMin: pItem.priceRangeMin,
          priceRangeMax: pItem.priceRangeMax,
          priceSourceCount: pItem.priceSourceCount,
          liveReferencePrice:
            pItem.liveMarketPrice ??
            (pItem.priceSource === 'live_search' ? pItem.aiSuggestedPrice : undefined),
        }).catch(() => {});
      }
    };

    let billToOpenId: string | null = null;
    const prepareConvertedBill = () => {
      const existingBill = editingTx?.billSplit?.id ? getBillSessionById(editingTx.billSplit.id) : null;
      if (existingBill) {
        return { targetBillId: existingBill.id, newBill: null, billRef: editingTx!.billSplit };
      }
      const billTitle = description.trim() || selectedCategory?.name || (isArabic ? 'فاتورة' : 'Bill');
      const realFb = getRealCurrentUser();
      const newBill = createBillFromTransaction({
        txId: editingTx ? editingTx.id : '',
        title: billTitle,
        amount: numericAmount,
        currency: currencySymbol,
        ownerName: settings.userProfile?.name || (isArabic ? 'أنا' : 'Me'),
        ownerAvatar: settings.userProfile?.avatarEmoji || '👤',
        ownerPhotoURL: settings.userProfile?.customAvatarUrl || realFb?.photoURL || undefined,
        ownerUid: realFb?.uid || settings.userProfile?.uid,
        ownerNumericId: settings.userProfile?.numericId,
        icon: selectedCategory?.icon || '🧾',
      });
      const billRef = {
        id: newBill.id,
        title: newBill.title,
        myShareMinor: Math.round(numericAmount * 100),
        paidTotalMinor: Math.round(numericAmount * 100),
      };
      return { targetBillId: newBill.id, newBill, billRef };
    };

    if (editingTx) {
      const baseUpdatedTxObj: Transaction = {
        ...editingTx,
        ...payload,
      };

      // Editing a transaction linked to an existing recurring rule
      if (!isSharedMode && linkedRecurringRule && (!allowBillConvertSave || isModified)) {
        if (!isRecurring) {
          setPendingTxRecurringScope({
            txPayload: baseUpdatedTxObj,
            updatedRule: {
              ...linkedRecurringRule,
              ...buildRecurringFieldsPayload(),
            },
            action: 'disable_rule',
          });
          return;
        }
        setPendingTxRecurringScope({
          txPayload: baseUpdatedTxObj,
          updatedRule: {
            ...linkedRecurringRule,
            ...buildRecurringFieldsPayload(),
          },
          action: 'update_rule',
        });
        return;
      }

      const billPrep = allowBillConvertSave ? prepareConvertedBill() : null;
      if (billPrep) {
        billToOpenId = billPrep.targetBillId;
      }
      const updatedTxObj: Transaction = billPrep?.billRef
        ? { ...baseUpdatedTxObj, billSplit: billPrep.billRef }
        : baseUpdatedTxObj;

      // Editing an ordinary transaction
      if (!isSharedMode && isRecurring) {
        const [sy, sm, sd] = date.split('-').map(Number);
        const [sh, smin] = (hasTime ? time : '09:00').split(':').map(Number);
        const anchorMs = new Date(sy, sm - 1, sd, sh || 0, smin || 0, 0, 0).getTime();
        const ruleFields = buildRecurringFieldsPayload();
        const newRuleId = addRecurringTransaction({
          ...ruleFields,
          nextDueDate: calculateNextDueDate(date, recurringFrequency),
          autoProcess: true,
          effectiveFrom: Math.max(Date.now(), anchorMs + 60_000),
          lastRun: anchorMs,
          lastProcessed: anchorMs,
        });
        updateTransaction({
          ...updatedTxObj,
          recurringRuleId: newRuleId,
        });
      } else {
        updateTransaction(updatedTxObj);
      }
      if (billPrep?.newBill) {
        saveBillSession(
          { ...billPrep.newBill, linkedTransactionId: editingTx.id },
          { asActiveDraft: true, immediate: true }
        );
      }
      if (inlineScanDraft) {
        persistDraftProducts(inlineScanDraft);
      }
    } else {
      const billPrep = allowBillConvertSave ? prepareConvertedBill() : null;
      if (billPrep) {
        billToOpenId = billPrep.targetBillId;
      }
      let createdRuleId: string | undefined;
      let createdOccKey: string | undefined;
      if (isRecurring) {
        const [sy, sm, sd] = date.split('-').map(Number);
        const effTime = hasTime && time ? time : '09:00';
        const [sh, smin] = effTime.split(':').map(Number);
        const anchorMs = new Date(sy, sm - 1, sd, sh || 0, smin || 0, 0, 0).getTime();
        createdRuleId = addRecurringTransaction({
          ...buildRecurringFieldsPayload(),
          nextDueDate: calculateNextDueDate(date, recurringFrequency),
          autoProcess: true,
          effectiveFrom: Math.max(Date.now(), anchorMs + 60_000),
          lastRun: anchorMs,
          lastProcessed: anchorMs,
        });
        createdOccKey = buildOccurrenceKey(createdRuleId, date, effTime);
      }
      const createdTxId = addTransaction({
        ...(billPrep?.billRef ? { ...payload, billSplit: billPrep.billRef } : payload),
        ...(createdRuleId
          ? {
              recurringRuleId: createdRuleId,
              isFromRecurring: true,
              occurrenceKey: createdOccKey,
            }
          : {}),
      });
      if (billPrep?.newBill) {
        saveBillSession(
          { ...billPrep.newBill, linkedTransactionId: createdTxId },
          { asActiveDraft: true, immediate: true }
        );
      }
      persistDraftProducts(effectiveProductDraft);
      if (!isSharedMode && pendingTxDraft?.smsMessageId) {
        markSmsMessageAccepted(pendingTxDraft.smsMessageId, createdTxId);
      }
    }

    // 1. Post-transaction deduplicated deficit/pool-drain/anomaly alert
    if (type === 'expense') {
      const updatedTxs = editingTx
        ? transactions.map((tx) => (tx.id === editingTx.id ? { ...tx, ...payload } : tx))
        : [...transactions, { ...payload, id: 'temp_eval', createdAt: Date.now() }];

      const postEval = evaluateSmartBudget(
        updatedTxs,
        accounts,
        {
          ...settings.smartBudget?.baseline,
          startDay: settings.defaultMonthStartDay || 1,
          overrides: settings.smartBudget?.overrides,
          adjustments: settings.smartBudget?.adjustments,
          baseCurrency: currencySymbol,
        },
        new Date()
      );

      notifyBudgetAlertIfNeeded(
        postEval,
        showToast,
        () => setIsSmartBudgetModalOpen(true),
        isMsgArabic
      );
    }

    // 2. Post-transaction deduplicated salary received confirmation prompt
    if (
      type === 'income' &&
      (isSalary ||
        payload.categoryName?.toLowerCase().includes('salary') ||
        payload.categoryName?.includes('راتب') ||
        payload.categoryName?.includes('مرتب') ||
        payload.description?.toLowerCase().includes('salary') ||
        payload.description?.includes('راتب') ||
        payload.description?.includes('مرتب'))
    ) {
      promptSalaryReviewIfNeeded(
        date,
        showConfirm,
        () => setIsSmartBudgetModalOpen(true),
        isArabic
      );
    }

    setShowWithdrawalPrompt(false);
    closeAddTxModal();
    if (billToOpenId) {
      const targetId = billToOpenId;
      window.setTimeout(() => openBillSplit(targetId), 190);
    }
  };

  const handleOpenOrConvertToBill = () => {
    if (type !== 'expense' || isSharedMode || editingRecurring) return;
    if (numericAmount <= 0) {
      showToast(t('txConvertToBillAmountReq'), 'error');
      return;
    }
    const linkedBillId = editingTx?.billSplit?.id;
    if (linkedBillId && getBillSessionById(linkedBillId) && !canSave) {
      handleAnimatedClose();
      window.setTimeout(() => openBillSplit(linkedBillId), 190);
      return;
    }
    executeSave(savingsWithdrawalChoice, { openAsBill: true });
  };

  const handleSave = () => {
    if (!canSave) return;
    if (!isSharedMode && !editingRecurring && type === 'transfer' && isSavingsWithdrawal && transferBudgetChoice === 'normal' && !savingsWithdrawalChoice) {
      setShowWithdrawalPrompt(true);
      return;
    }
    executeSave(savingsWithdrawalChoice);
  };

  const confirmRecurringEdit = (scope: 'future' | 'all') => {
    if (!pendingRecurringEdit) return;
    applyRecurringRuleEdit(pendingRecurringEdit, scope);
    setPendingRecurringEdit(null);
    closeAddTxModal();
  };

  const confirmTxRecurringScope = (choice: 'this_only' | 'future' | 'all' | 'disable') => {
    if (!pendingTxRecurringScope) return;
    const { txPayload, updatedRule } = pendingTxRecurringScope;
    if (choice === 'this_only') {
      updateTransaction({
        ...txPayload,
        isIndividuallyEdited: true,
      });
    } else if (choice === 'disable') {
      updateTransaction({
        ...txPayload,
        isFromRecurring: false,
        recurringRuleId: undefined,
      });
      deleteRecurringTransaction(updatedRule.id);
    } else {
      updateTransaction({
        ...txPayload,
        isIndividuallyEdited: false,
      });
      applyRecurringRuleEdit(updatedRule, choice);
    }
    setPendingTxRecurringScope(null);
    setShowWithdrawalPrompt(false);
    closeAddTxModal();
  };

  const linkedPastCount = pendingRecurringEdit
    ? transactions.filter((tx) => tx.recurringRuleId === pendingRecurringEdit.id).length
    : pendingTxRecurringScope
    ? transactions.filter((tx) => tx.recurringRuleId === pendingTxRecurringScope.updatedRule.id).length
    : 0;

  return (
    <>
    <div
      onClick={handleAnimatedClose}
      onTouchMove={(e) => e.stopPropagation()}
      className={`modal-safe-overlay fixed inset-0 z-[80] flex items-end sm:items-center landscape:items-center justify-center bg-black/75 p-0 sm:p-4 landscape:p-2 overflow-y-auto overscroll-contain transition-opacity duration-200 ${
        isClosing ? 'modal-backdrop-closing' : 'modal-backdrop-anim'
      }`}
    >
      <div
        ref={modalContainerRef}
        onClick={(e) => {
          e.stopPropagation();
          setAccountDropdownOpen(null);
        }}
        onPointerDown={handleSwipePointerDown}
        onPointerMove={handleSwipePointerMove}
        onPointerUp={handleSwipePointerUp}
        onPointerCancel={handleSwipePointerUp}
        className={`w-full max-w-lg my-auto max-h-[94svh] flex flex-col rounded-t-3xl sm:rounded-3xl landscape:rounded-3xl bg-zinc-950 border border-zinc-800/80 shadow-2xl overflow-hidden text-white transition-all duration-200 touch-pan-y select-none ${
          isClosing ? 'modal-container-closing' : 'modal-container-anim'
        }`}
      >
        {/* Top Bar: Close X & Interactive 3-Way Type Pill Toggle */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800/80 shrink-0">
          <button
            type="button"
            onClick={handleAnimatedClose}
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* 3-Way Type Pill Toggle with Live 1:1 Tracking Indicator */}
          <div className="relative flex items-center p-1 rounded-full bg-zinc-900 border border-zinc-800 w-64 sm:w-72 select-none overflow-hidden">
            {/* Live-Tracking Sliding Background Pill */}
            <div
              className={`absolute top-1 bottom-1 rounded-full shadow-md ${
                isDragging || prefersReducedMotion ? 'transition-none' : 'transition-all duration-200 ease-out'
              } ${
                type === 'income'
                  ? 'bg-emerald-600'
                  : type === 'expense'
                  ? 'bg-red-600'
                  : 'bg-teal-600'
              }`}
              style={{
                width: 'calc((100% - 8px) / 3)',
                [isArabic ? 'right' : 'left']: `calc(4px + ${indicatorOffsetPercent}%)`,
              }}
            />

            {/* Income Button */}
            <button
              type="button"
              onClick={() => handleTypeSelect('income')}
              className={`relative z-10 flex-1 flex items-center justify-center gap-1 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                type === 'income' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowDown className="w-3.5 h-3.5 text-emerald-300" />
              <span>{t('income')}</span>
            </button>

            {/* Expense Button */}
            <button
              type="button"
              onClick={() => handleTypeSelect('expense')}
              className={`relative z-10 flex-1 flex items-center justify-center gap-1 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                type === 'expense' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5 text-red-300" />
              <span>{t('expense')}</span>
            </button>

            {/* Transfer Button */}
            <button
              type="button"
              onClick={() => handleTypeSelect('transfer')}
              className={`relative z-10 flex-1 flex items-center justify-center gap-1 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                type === 'transfer' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-teal-200" />
              <span>{t('transfer')}</span>
            </button>
          </div>

          {!isSharedMode ? (
            <button
              type="button"
              onClick={() => setIsInlineCameraOpen(true)}
              title={t('txOpenCameraBtn')}
              aria-label={t('txOpenCameraBtn')}
              className="min-w-[44px] min-h-[44px] -my-1.5 flex items-center justify-center rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800/80 transition cursor-pointer active:scale-95"
            >
              <Camera className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9" />
          )}
        </div>

        {/* Scrollable Upper Section — Gesture-driven Keypad Collapse Across All 3 Tabs (Income, Expense & Transfer) */}
        <div
          onWheel={(e) => {
            if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
            if (wheelAccRef.current * e.deltaY < 0) {
              wheelAccRef.current = 0;
            }
            wheelAccRef.current += e.deltaY;
            if (wheelAccRef.current >= 40) {
              wheelAccRef.current = 0;
              setKeypadCollapsedSafe(true);
            } else if (wheelAccRef.current <= -40) {
              wheelAccRef.current = 0;
              setKeypadCollapsedSafe(false);
            }
          }}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            scrollTouchGestureRef.current = {
              startX: e.touches[0].clientX,
              anchorY: e.touches[0].clientY,
            };
          }}
          onTouchMove={(e) => {
            const g = scrollTouchGestureRef.current;
            if (!g || e.touches.length !== 1) return;
            const curX = e.touches[0].clientX;
            const curY = e.touches[0].clientY;
            const dx = curX - g.startX;
            const dy = g.anchorY - curY; // dy > 0 = finger moving UP (scrolling down)
            if (Math.abs(dx) > Math.abs(dy) * 1.1) return;
            if (dy >= 34) {
              g.anchorY = curY;
              setKeypadCollapsedSafe(true);
            } else if (dy <= -34) {
              g.anchorY = curY;
              setKeypadCollapsedSafe(false);
            }
          }}
          onTouchEnd={() => {
            scrollTouchGestureRef.current = null;
          }}
          onTouchCancel={() => {
            scrollTouchGestureRef.current = null;
          }}
          style={{
            transform: isDragging && !prefersReducedMotion ? `translateX(${dragDeltaX * 0.15}px)` : 'none',
            transition: isDragging || prefersReducedMotion ? 'none' : 'transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)',
            paddingBottom: isKeypadCollapsedOnScroll
              ? 'calc(1.25rem + var(--kb-inset, 0px))'
              : 'calc(1rem + var(--kb-inset, 0px))',
          }}
          className="flex-1 overflow-y-auto overscroll-contain touch-pan-y px-5 py-3 space-y-3.5 kb-scroll-pad"
        >
          {editingRecurring && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-[11px] font-semibold text-emerald-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>{isArabic ? 'تعديل قاعدة المعاملة الدورية' : 'Editing recurring rule'}</span>
            </div>
          )}

          {editingTx?.billSplit?.id && !isSharedMode && (
            <button
              type="button"
              onClick={() => {
                const billId = editingTx.billSplit!.id;
                handleAnimatedClose();
                setTimeout(() => {
                  openBillSplit(billId);
                }, 190);
              }}
              className="w-full rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-3.5 py-2.5 min-h-[44px] text-xs font-bold text-emerald-300 flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <ReceiptText className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">{t('billOpenFromTransaction')}</span>
              </span>
              <span dir="auto" className="text-[11px] text-zinc-300 truncate max-w-[120px]">
                {editingTx.billSplit.title}
              </span>
            </button>
          )}

          {/* Amount Display & Read-Only Context in Edit Mode */}
          <div className="text-center py-1">
            {editingTx && selectedAccount && (
              <div className="text-xs text-zinc-400 mb-2 font-mono">
                {t('previousAmount')}: {formatCurrency(editingTx.amount, currencySymbol)} | {t('currentAccountBalance')}: {formatCurrency(selectedAccount.balance, currencySymbol)}
              </div>
            )}
            {/* Inline Tightly Coupled Amount & Currency Wrapper */}
            <div className="flex flex-col items-center justify-center py-1">
              <button
                type="button"
                role="status"
                aria-live="polite"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (document.activeElement instanceof HTMLElement) {
                    document.activeElement.blur();
                  }
                }}
                onClick={() => {
                  if (activeKeypadTarget !== 'amount') {
                    setIsFreshKeypadValue(true);
                  }
                  setActiveKeypadTarget('amount');
                  setKeypadCollapsedSafe(false, true);
                }}
                className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-2xl bg-zinc-900/60 border shadow-inner select-none transition cursor-pointer ${
                  activeKeypadTarget === 'amount'
                    ? 'border-emerald-500/60 ring-2 ring-emerald-500/20'
                    : 'border-zinc-800 opacity-75 hover:opacity-100'
                }`}
              >
                <span className={`text-3xl sm:text-4xl font-black ${
                  type === 'income' ? 'text-emerald-400' : type === 'expense' ? 'text-red-400' : 'text-teal-400'
                }`}>
                  {currencySymbol}
                </span>
                <span
                  className={`text-4xl sm:text-5xl font-mono font-black tracking-tight ${
                    !amountStr || amountStr === '0' ? 'text-zinc-500' : 'text-white'
                  }`}
                >
                  {formatDisplayNumber(amountStr)}
                </span>
              </button>
              {type === 'transfer' && activeKeypadTarget === 'fee' && (
                <span className="mt-1 text-[10px] font-semibold text-amber-400 animate-pulse">
                  {t('editingFeeKeypadHint')}
                </span>
              )}

              {/* Scanned Product Code(s) Badge + Inline Price-Difference Prompt Directly Below Price */}
              {!isSharedMode && effectiveProductDraft?.productItems && effectiveProductDraft.productItems.length > 1 ? (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-primary)]/40 text-[11px] font-bold text-[var(--accent-primary)]">
                    <span>
                      {t('txScannedItemsBadge').replace(
                        '{count}',
                        String(effectiveProductDraft.productItems.length)
                      )}
                    </span>
                  </div>
                  {effectiveProductDraft.productItems.some((p) => p.packagingType === 'pack') && (
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[10px] font-bold text-amber-300">
                      <span>📦</span>
                      <span>
                        {t('camPackBadge').replace(
                          '{count}',
                          String(
                            effectiveProductDraft.productItems.find((p) => p.packagingType === 'pack')
                              ?.packCount || 1
                          )
                        )}
                      </span>
                    </div>
                  )}
                </div>
              ) : !isSharedMode && !effectiveProductDraft?.productItem && editingTx?.scannedProductCode ? (
                <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
                  <span>{t('txScannedCodeBadge')}</span>
                  <span dir="ltr" className="font-bold text-[var(--accent-primary)]">
                    {editingTx.scannedProductCode}
                  </span>
                </div>
              ) : !isSharedMode && effectiveProductDraft?.productItem && (
                <div className="mt-2 w-full max-w-md mx-auto space-y-2">
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
                      <span>{t('txScannedCodeBadge')}</span>
                      <span dir="ltr" className="font-bold text-[var(--accent-primary)]">
                        {effectiveProductDraft.productItem.code}
                      </span>
                    </div>
                    {effectiveProductDraft.productItem.sizeLabel && (
                      <div dir="ltr" className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-secondary)]">
                        {effectiveProductDraft.productItem.sizeLabel}
                      </div>
                    )}
                    {effectiveProductDraft.productItem.priceSource === 'live_search' ? (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-bold text-emerald-300">
                        <span>🟢</span>
                        <span>{effectiveProductDraft.productItem.priceSourceLabel || t('camSourceLive')}</span>
                      </div>
                    ) : effectiveProductDraft.productItem.priceSource === 'printed_label' ? (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/35 text-[11px] font-bold text-sky-300">
                        <span>🏷️</span>
                        <span>{t('camSourcePrinted')}</span>
                      </div>
                    ) : effectiveProductDraft.productItem.priceSource === 'user_confirmed' ? (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-500/15 border border-blue-500/35 text-[11px] font-bold text-blue-300">
                        <span>🔵</span>
                        <span>{t('camSourceSaved')}</span>
                      </div>
                    ) : effectiveProductDraft.productItem.priceSource === 'server_verified' ? (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-500/15 border border-teal-500/35 text-[11px] font-bold text-teal-300">
                        <span>✓</span>
                        <span>{effectiveProductDraft.productItem.priceSourceLabel || t('camSourceServer')}</span>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold text-amber-300">
                        <span>🟡</span>
                        <span>{t('camSourceEstimate')}</span>
                      </div>
                    )}
                    {effectiveProductDraft.productItem.priceSourceCount &&
                      effectiveProductDraft.productItem.priceSourceCount > 0 &&
                      effectiveProductDraft.productItem.priceRangeMin &&
                      effectiveProductDraft.productItem.priceRangeMax && (
                        <div
                          dir="auto"
                          className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-secondary)] tabular-nums"
                        >
                          {effectiveProductDraft.productItem.priceSourceCount > 1
                            ? t('camConsensusBadge')
                                .replace('{count}', String(effectiveProductDraft.productItem.priceSourceCount))
                                .replace('{min}', String(effectiveProductDraft.productItem.priceRangeMin))
                                .replace('{max}', String(effectiveProductDraft.productItem.priceRangeMax))
                            : t('camConsensusSingleSource').replace(
                                '{min}',
                                String(effectiveProductDraft.productItem.priceRangeMin)
                              )}
                        </div>
                      )}
                    {effectiveProductDraft.productItem.liveMarketPrice &&
                      effectiveProductDraft.productItem.liveMarketPrice > 0 &&
                      Math.abs(effectiveProductDraft.productItem.liveMarketPrice - numericAmount) >= 0.5 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAmountStr(String(effectiveProductDraft.productItem!.liveMarketPrice));
                            setIsFreshKeypadValue(true);
                            setPriceUpdateMode('update');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-[11px] font-extrabold text-emerald-200 cursor-pointer active:scale-[0.97]"
                        >
                          <span>
                            {t('camUseLivePriceBtn').replace(
                              '{price}',
                              formatCurrency(
                                effectiveProductDraft.productItem.liveMarketPrice,
                                currencySymbol,
                                settings.language
                              )
                            )}
                          </span>
                        </button>
                      )}
                    {effectiveProductDraft.productItem.packagingType === 'pack' && (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold text-amber-300">
                        <span>📦</span>
                        <span>
                          {t('camPackBadge').replace(
                            '{count}',
                            String(effectiveProductDraft.productItem.packCount || 1)
                          )}
                        </span>
                      </div>
                    )}
                    {effectiveProductDraft.productItem.packagingType === 'offer' && (
                      <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-pink-500/15 border border-pink-500/35 text-[11px] font-bold text-pink-300">
                        <span>{isArabic ? '🎁 عرض خاص' : '🎁 Promo Offer'}</span>
                      </div>
                    )}
                    {effectiveProductDraft.productItem.authenticityNote && (
                      <div
                        dir="auto"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300"
                      >
                        <span>✨</span>
                        <span>{effectiveProductDraft.productItem.authenticityNote}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isRefreshingScanPrice}
                      onClick={handleRefreshInlineProductPrice}
                      title={t('camRefreshPriceBtn')}
                      aria-label={t('camRefreshPriceBtn')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-tertiary)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--accent-primary)] cursor-pointer active:scale-[0.97] disabled:opacity-45"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRefreshingScanPrice ? 'animate-spin' : ''}`} />
                      <span>{t('camRefreshPriceBtn')}</span>
                    </button>
                  </div>

                  {effectiveProductDraft.productItem.savedPrice !== undefined &&
                    effectiveProductDraft.productItem.savedPrice > 0 &&
                    numericAmount > 0 &&
                    Math.abs(numericAmount - effectiveProductDraft.productItem.savedPrice) >= 0.01 && (
                      <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--status-warning)] text-start space-y-2 shadow-lg">
                        <div className="text-xs font-bold text-[var(--status-warning)]">
                          {t('txPriceDiffPromptTitle').replace(
                            '{oldPrice}',
                            formatCurrency(
                              effectiveProductDraft.productItem.savedPrice,
                              currencySymbol,
                              settings.language
                            )
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPriceUpdateMode('update')}
                            className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-extrabold cursor-pointer active:scale-[0.97] transition ${
                              priceUpdateMode === 'update'
                                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--text-on-accent)]'
                                : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {t('txPriceDiffUpdateBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPriceUpdateMode('special')}
                            className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-extrabold cursor-pointer active:scale-[0.97] transition ${
                              priceUpdateMode === 'special'
                                ? 'bg-[var(--status-warning)] border-[var(--status-warning)] text-black'
                                : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {t('txPriceDiffSpecialBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>

            {/* Rich 3-Layer Friendly Future-Impact Analyzer Card (Expense, Income & Transfer) */}
            {impactReport && (
              <div
                ref={impactCardRef}
                dir={isMsgArabic ? 'rtl' : 'ltr'}
                className={`mt-2.5 mx-auto max-w-md rounded-2xl border text-start transition-colors overflow-hidden ${
                  impactReport.severity === 'positive'
                    ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                    : impactReport.severity === 'safe'
                    ? 'bg-teal-950/30 border-teal-500/35 text-teal-200'
                    : impactReport.severity === 'caution'
                    ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                    : impactReport.severity === 'warning'
                    ? 'bg-orange-950/35 border-orange-500/45 text-orange-200'
                    : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                }`}
              >
                {/* Layer 1: Unclipped Header & Daily Before -> After Pill */}
                <button
                  type="button"
                  onClick={() => {
                    setIsImpactExpanded((prev) => {
                      const next = !prev;
                      if (next) {
                        requestAnimationFrame(() => {
                          impactCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        });
                      } else {
                        setShowExpertImpactMetrics(false);
                      }
                      return next;
                    });
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs cursor-pointer"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {impactReport.severity === 'positive' ? (
                      <TrendingUp className="w-4 h-4 mt-0.5 text-emerald-400 shrink-0" />
                    ) : impactReport.severity === 'safe' ? (
                      <CheckCircle2 className="w-4 h-4 mt-0.5 text-teal-400 shrink-0" />
                    ) : impactReport.severity === 'caution' || impactReport.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 mt-0.5 text-rose-400 shrink-0 animate-pulse" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className={`font-bold leading-snug whitespace-normal break-words ${
                          isImpactExpanded ? '' : 'line-clamp-2'
                        }`}
                      >
                        {impactReport.headline}
                      </div>
                      <div className="text-[11px] opacity-90 font-mono tabular-nums mt-1 flex items-center gap-1.5 flex-wrap">
                        <span>{isMsgArabic ? 'يومية الأيام الجاية:' : 'Upcoming daily:'}</span>
                        <span dir="ltr" className="inline-flex items-center gap-1 font-semibold">
                          <span>{formatCurrency(impactReport.metrics.dailyBefore, currencySymbol)}</span>
                          <span className="opacity-60">→</span>
                          <span>{formatCurrency(impactReport.metrics.dailyAfter, currencySymbol)}</span>
                        </span>
                        {impactReport.metrics.dailyDelta !== 0 &&
                          (impactReport.metrics.dailyDelta > 0 || impactReport.severity !== 'safe') && (
                            <span
                              dir="ltr"
                              className={`px-1.5 py-0.5 rounded-md font-bold tabular-nums ${
                                impactReport.metrics.dailyDelta > 0
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-black/30 text-current'
                              }`}
                            >
                              {impactReport.metrics.dailyDelta > 0 ? '+' : '-'}
                              {formatCurrency(Math.abs(impactReport.metrics.dailyDelta), currencySymbol)}
                            </span>
                          )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-[11px] font-bold opacity-85 pt-0.5">
                    <span>
                      {isImpactExpanded
                        ? isMsgArabic
                          ? 'إخفاء'
                          : 'Less'
                        : isMsgArabic
                        ? 'التفاصيل'
                        : 'Details'}
                    </span>
                    {isImpactExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </div>
                </button>

                {isImpactExpanded && (
                  <div className="px-3.5 pb-3.5 pt-2.5 border-t border-white/10 space-y-3 text-xs">
                    {/* Layer 2: 4 Simple Everyday Cards */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2.5 rounded-xl bg-black/25 border border-white/10 min-w-0">
                        <div className="text-[11px] opacity-75">
                          {isMsgArabic ? 'متاح النهارده بعد العملية' : 'Left Today After'}
                        </div>
                        <div dir="ltr" className="font-mono font-bold tabular-nums text-white mt-0.5 break-words text-start rtl:text-end">
                          {formatCurrency(Math.max(0, impactReport.metrics.todayRemainingAfter), currencySymbol)}
                        </div>
                        {impactReport.metrics.todayRemainingAfter < 0 && (
                          <div className="text-[10px] text-amber-300 font-semibold mt-0.5 whitespace-normal">
                            {isMsgArabic
                              ? `تجاوزت مسموح اليوم بـ ${formatCurrency(Math.abs(impactReport.metrics.todayRemainingAfter), currencySymbol)}`
                              : `Over today by ${formatCurrency(Math.abs(impactReport.metrics.todayRemainingAfter), currencySymbol)}`}
                          </div>
                        )}
                      </div>

                      <div className="p-2.5 rounded-xl bg-black/25 border border-white/10 min-w-0">
                        <div className="text-[11px] opacity-75">
                          {isMsgArabic ? 'يوميتك للأيام الجاية' : 'Daily Limit Ahead'}
                        </div>
                        <div dir="ltr" className="font-mono font-bold tabular-nums text-white mt-0.5 break-words text-start rtl:text-end">
                          {formatCurrency(impactReport.metrics.dailyAfter, currencySymbol)}
                        </div>
                        <div className="text-[10px] opacity-70 font-mono tabular-nums mt-0.5">
                          {isMsgArabic ? 'كان' : 'was'}{' '}
                          <span dir="ltr">{formatCurrency(impactReport.metrics.dailyBefore, currencySymbol)}</span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-black/25 border border-white/10 min-w-0">
                        <div className="text-[11px] opacity-75 truncate">{impactReport.metrics.poolLabel}</div>
                        <div dir="ltr" className="font-mono font-bold tabular-nums text-white mt-0.5 break-words text-start rtl:text-end">
                          {formatCurrency(impactReport.metrics.poolAfter, currencySymbol)}
                        </div>
                        <div className="text-[10px] opacity-70 font-mono tabular-nums mt-0.5">
                          {isMsgArabic ? 'كان' : 'was'}{' '}
                          <span dir="ltr">{formatCurrency(impactReport.metrics.poolBefore, currencySymbol)}</span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-black/25 border border-white/10 min-w-0">
                        <div className="text-[11px] opacity-75">
                          {isMsgArabic ? 'حالة الشهر' : 'Month Status'}
                        </div>
                        <div className="font-bold text-white mt-0.5 leading-snug whitespace-normal break-words">
                          {impactReport.metrics.simpleOutlookLabel}
                        </div>
                      </div>
                    </div>

                    {impactReport.metrics.exceedsAvgAlert && (
                      <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 font-semibold flex items-start gap-2 leading-relaxed">
                        <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span className="whitespace-normal break-words">
                          {isMsgArabic
                            ? `الصرفة دي أعلى بـ ${impactReport.metrics.exceedsAvgRatio}× من متوسّط صرفك اليومي المعتاد.`
                            : `This spend is ${impactReport.metrics.exceedsAvgRatio}× higher than your usual daily spend.`}
                        </span>
                      </div>
                    )}

                    {/* Conversational Human Insights */}
                    <ul className="space-y-1.5 text-xs leading-relaxed opacity-95">
                      {impactReport.detailedMessages.map((msg, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-current shrink-0 opacity-75" />
                          <span className="whitespace-normal break-words">{msg}</span>
                        </li>
                      ))}
                    </ul>

                    {/* Clear Next-Step Action Tip */}
                    <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-white/10 font-semibold leading-relaxed whitespace-normal break-words">
                      {impactReport.recommendation}
                    </div>

                    {/* Layer 3: Collapsible Detailed Expert Numbers */}
                    <div className="pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setShowExpertImpactMetrics((prev) => !prev)}
                        className="w-full min-h-[38px] flex items-center justify-between px-2 py-1 rounded-lg text-[11px] font-semibold opacity-80 hover:opacity-100 hover:bg-white/5 transition cursor-pointer"
                      >
                        <span>
                          {showExpertImpactMetrics
                            ? isMsgArabic
                              ? 'إخفاء الأرقام التفصيلية للخبراء'
                              : 'Hide Detailed Expert Metrics'
                            : isMsgArabic
                            ? 'عرض الأرقام التفصيلية للخبراء'
                            : 'Show Detailed Expert Metrics'}
                        </span>
                        {showExpertImpactMetrics ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>

                      {showExpertImpactMetrics && (
                        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                          <div className="p-2 rounded-xl bg-black/30 border border-white/5">
                            <div className="text-[10px] opacity-70">
                              {isMsgArabic ? 'تقدير الأيام بوتيرتك' : 'Days at Recent Pace'}
                            </div>
                            <div className="font-mono font-bold tabular-nums text-white mt-0.5">
                              {impactReport.metrics.paceForecastDays} {isMsgArabic ? 'يوم' : 'days'}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-black/30 border border-white/5">
                            <div className="text-[10px] opacity-70">
                              {isMsgArabic ? 'يعادل كام يوم صرف' : 'Daily Equivalent'}
                            </div>
                            <div className="font-mono font-bold tabular-nums text-white mt-0.5">
                              {impactReport.metrics.equivalentDailyDays}× {isMsgArabic ? 'يوم' : 'days'}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-black/30 border border-white/5">
                            <div className="text-[10px] opacity-70">
                              {isMsgArabic ? 'متوسّط آخر 7 أيام (يومي)' : 'Last 7d Daily Avg'}
                            </div>
                            <div dir="ltr" className="font-mono font-bold tabular-nums text-white mt-0.5 text-start rtl:text-end">
                              {formatCurrency(impactReport.metrics.recentDailySpendAverage, currencySymbol)}
                            </div>
                          </div>
                          <div className="p-2 rounded-xl bg-black/30 border border-white/5">
                            <div className="text-[10px] opacity-70">
                              {impactReport.metrics.dailyRecoveryNeeded > 0
                                ? isMsgArabic
                                  ? 'للتعافي يومياً'
                                  : 'Daily Recovery'
                                : isMsgArabic
                                ? 'الرصيد المتوقع بنهاية الدورة'
                                : 'Cycle-End Forecast'}
                            </div>
                            <div dir="ltr" className="font-mono font-bold tabular-nums text-white mt-0.5 text-start rtl:text-end">
                              {impactReport.metrics.dailyRecoveryNeeded > 0
                                ? `${formatCurrency(impactReport.metrics.dailyRecoveryNeeded, currencySymbol)}/${isMsgArabic ? 'يوم' : 'd'}`
                                : formatCurrency(impactReport.metrics.projectedCycleEndBalance, currencySymbol)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Date & Time Separate Pill Buttons for Instant Access */}
            <div className="flex items-center justify-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setPickerTab('date');
                  setShowDateTimePicker(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:border-zinc-700 transition cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-blue-400" />
                <span>{date}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPickerTab('time');
                  setShowDateTimePicker(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:border-zinc-700 transition cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                <span>{hasTime ? time : (settings.language === 'ar' ? 'بدون وقت' : 'No time')}</span>
              </button>
            </div>

            {/* Interactive Visual Full-Screen Floating Calendar & Analogue Clock Picker */}
            {showDateTimePicker && (
              <MiniDateTimePicker
                isOpen={showDateTimePicker}
                onClose={() => setShowDateTimePicker(false)}
                date={date}
                time={time}
                hasTime={hasTime}
                onDateChange={setDate}
                onTimeChange={setTime}
                onToggleHasTime={setHasTime}
                initialTab={pickerTab}
                lang={settings.language}
              />
            )}
          </div>

          {/* Account Selection */}
          {type !== 'transfer' ? (
            /* Single Account Selector */
            <div className="relative">
              <label className="block text-xs font-semibold text-zinc-400 mb-1">
                {t('account')}
              </label>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setAccountDropdownOpen(accountDropdownOpen === 'single' ? null : 'single');
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl">{selectedAccount?.icon || '💵'}</span>
                  <div className="text-left rtl:text-right">
                    <div className="text-sm font-semibold text-white">{selectedAccount?.name}</div>
                    <div className="text-xs text-zinc-400">
                      Balance: {selectedAccount ? formatCurrency(selectedAccount.balance, currencySymbol) : ''}
                    </div>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-zinc-400" />
              </button>

              {accountDropdownOpen === 'single' && (
                <div
                  ref={dropdownRef}
                  data-dropdown="true"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-30 left-0 right-0 mt-1 rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl p-1.5 max-h-52 overflow-y-auto"
                >
                  {accounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setAccountId(acc.id);
                        setAccountDropdownOpen(null);
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left rtl:text-right transition cursor-pointer ${
                        acc.id === accountId ? 'bg-blue-600/20 text-white' : 'text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{acc.icon}</span>
                        <span className="text-xs font-semibold">{acc.name}</span>
                      </div>
                      <span className="text-xs text-zinc-400">
                        {formatCurrency(acc.balance, currencySymbol)}
                      </span>
                    </button>
                  ))}
                  {!isSharedMode && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setAccountDropdownOpen(null);
                        openAddAccountModal();
                      }}
                      className="w-full flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold text-blue-400 hover:bg-blue-500/10 border-t border-zinc-800 mt-1 transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t('addNewAccount')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Transfer: Two Dropdowns Side-by-Side with Full-Width Spacious Account Menus */
            <div className="relative">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                {/* From Account */}
                <div className="relative min-w-0">
                  <span className="block text-[11px] text-zinc-400 mb-1 text-start">{t('fromAccount')}</span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAccountDropdownOpen(accountDropdownOpen === 'from' ? null : 'from');
                    }}
                    className={`w-full min-h-[54px] flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-zinc-900 border transition text-start cursor-pointer active:scale-[0.98] ${
                      accountDropdownOpen === 'from' ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/20' : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xl shrink-0">{selectedAccount?.icon}</span>
                        <span className="text-xs font-semibold truncate">{selectedAccount?.name}</span>
                      </div>
                      <span dir="ltr" className="block text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 truncate">
                        {selectedAccount ? formatCurrency(selectedAccount.balance, currencySymbol) : ''}
                      </span>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${accountDropdownOpen === 'from' ? 'rotate-180' : ''}`} />
                  </button>
                </div>

                {/* Swap button */}
                <button
                  type="button"
                  onClick={() => {
                    const temp = accountId;
                    setAccountId(toAccountId);
                    setToAccountId(temp);
                  }}
                  aria-label={isArabic ? 'تبديل الحسابين' : 'Swap accounts'}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-blue-400 mt-4 active:scale-90 transition cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>

                {/* To Account */}
                <div className="relative min-w-0">
                  <span className="block text-[11px] text-zinc-400 mb-1 text-start">{t('toAccount')}</span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAccountDropdownOpen(accountDropdownOpen === 'to' ? null : 'to');
                    }}
                    className={`w-full min-h-[54px] flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-zinc-900 border transition text-start cursor-pointer active:scale-[0.98] ${
                      accountDropdownOpen === 'to' ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/20' : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xl shrink-0">{selectedToAccount?.icon || '🏦'}</span>
                        <span className="text-xs font-semibold truncate">{selectedToAccount?.name || t('selectAccountPlaceholder')}</span>
                      </div>
                      <span dir="ltr" className="block text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 truncate">
                        {selectedToAccount ? formatCurrency(selectedToAccount.balance, currencySymbol) : ''}
                      </span>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${accountDropdownOpen === 'to' ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Unified Full-Width Dropdown Popover for From / To Account Selection */}
              {(accountDropdownOpen === 'from' || accountDropdownOpen === 'to') && (
                <div
                  ref={dropdownRef}
                  data-dropdown="true"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-[200] inset-x-0 mt-1.5 rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl p-2 max-h-60 overflow-y-auto overscroll-contain space-y-1 animate-in fade-in zoom-in-95 duration-150"
                >
                  <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                    <span>{accountDropdownOpen === 'from' ? t('fromAccount') : t('toAccount')}</span>
                    <span>{accounts.length}</span>
                  </div>
                  {accounts.map((acc) => {
                    const isFromMode = accountDropdownOpen === 'from';
                    const isSelected = isFromMode ? acc.id === accountId : acc.id === toAccountId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (isFromMode) {
                            if (acc.id === toAccountId) {
                              setToAccountId(accountId);
                            }
                            setAccountId(acc.id);
                          } else {
                            if (acc.id === accountId) {
                              setAccountId(toAccountId);
                            }
                            setToAccountId(acc.id);
                          }
                          setAccountDropdownOpen(null);
                        }}
                        className={`w-full min-h-[48px] flex items-center justify-between gap-3 p-2.5 rounded-xl text-start transition cursor-pointer active:scale-[0.98] ${
                          isSelected
                            ? 'bg-blue-600/20 border border-blue-500/40 text-white'
                            : 'text-zinc-200 border border-transparent hover:bg-zinc-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-2xl shrink-0">{acc.icon}</span>
                          <div className="min-w-0">
                            <span className="block text-sm font-bold truncate">{acc.name}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span dir="ltr" className="text-xs font-mono font-bold tabular-nums text-zinc-300">
                            {formatCurrency(acc.balance, currencySymbol)}
                          </span>
                          {isSelected && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                  {!isSharedMode && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setAccountDropdownOpen(null);
                        openAddAccountModal();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold text-blue-400 hover:bg-blue-500/10 border-t border-zinc-800 mt-1 transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t('addNewAccount')}</span>
                    </button>
                  )}
                </div>
              )}

              {isTransferSameAccount && (
                <div className="mt-2 text-xs text-red-400 text-center font-medium">
                  {t('sameAccountError')}
                </div>
              )}

              {/* Transfer Purpose / Smart Budget Pool 5-Choice Selector & Withdrawal Prompt */}
              {!isSharedMode && !isTransferSameAccount && (
                <div className="mt-3 space-y-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-xs font-semibold text-zinc-400">
                        {t('transferPurposeLabel')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            id: 'normal' as TransferBudgetChoice,
                            icon: '🔄',
                            label: t('transferChoiceNormal'),
                            activeCls: 'bg-blue-500/20 border-blue-500/50 text-blue-200 shadow-sm',
                          },
                          {
                            id: 'savings' as TransferBudgetChoice,
                            icon: '💰',
                            label: t('transferChoiceSavings'),
                            activeCls: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200 shadow-sm',
                          },
                          {
                            id: 'fixed' as TransferBudgetChoice,
                            icon: '🧾',
                            label: t('transferChoiceFixed'),
                            activeCls: 'bg-purple-500/20 border-purple-500/50 text-purple-200 shadow-sm',
                          },
                          {
                            id: 'oneoff' as TransferBudgetChoice,
                            icon: '✨',
                            label: t('transferChoiceOneOff'),
                            activeCls: 'bg-sky-500/20 border-sky-500/50 text-sky-200 shadow-sm',
                          },
                          {
                            id: 'outings' as TransferBudgetChoice,
                            icon: '☕',
                            label: t('transferChoiceOutings'),
                            activeCls: 'bg-amber-500/20 border-amber-500/50 text-amber-200 shadow-sm',
                          },
                        ] as const
                      ).map((opt) => {
                        const isSelected = transferBudgetChoice === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              userManuallyPickedTransferChoiceRef.current = true;
                              setTransferBudgetChoice(opt.id);
                            }}
                            className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer min-w-0 ${
                              isSelected
                                ? opt.activeCls
                                : 'bg-zinc-900/90 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="shrink-0">{opt.icon}</span>
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-[11px] text-zinc-400 px-1 pt-0.5 leading-snug">
                      {transferBudgetChoice === 'savings'
                        ? t('transferChoiceSavingsHint')
                        : transferBudgetChoice === 'fixed'
                        ? t('transferChoiceFixedHint')
                        : transferBudgetChoice === 'oneoff'
                        ? t('transferChoiceOneOffHint')
                        : transferBudgetChoice === 'outings'
                        ? t('transferChoiceOutingsHint')
                        : t('transferChoiceNormalHint')}
                    </div>
                  </div>

                  {/* Inline 3-Choice Withdrawal Selector when transferring OUT of 'savings'/'investment' to 'spending' as a normal transfer */}
                  {isSavingsWithdrawal && transferBudgetChoice === 'normal' && (
                    <div className="p-3 rounded-2xl bg-amber-950/20 border border-amber-500/30 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                        <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
                        <span>{t('savingsWithdrawalPromptTitle')}</span>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {t('savingsWithdrawalPromptDesc')}
                      </p>
                      <div className="grid grid-cols-1 gap-1.5 pt-1">
                        {(
                          [
                            {
                              id: 'emergency_expense' as SavingsWithdrawalChoice,
                              title: t('withdrawalChoiceEmergency'),
                              desc: t('withdrawalChoiceEmergencyDesc'),
                              activeCls: 'bg-red-500/20 border-red-500/50 text-red-200',
                            },
                            {
                              id: 'add_to_spending' as SavingsWithdrawalChoice,
                              title: t('withdrawalChoiceSpending'),
                              desc: t('withdrawalChoiceSpendingDesc'),
                              activeCls: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200',
                            },
                            {
                              id: 'just_moving' as SavingsWithdrawalChoice,
                              title: t('withdrawalChoiceMoving'),
                              desc: t('withdrawalChoiceMovingDesc'),
                              activeCls: 'bg-blue-500/20 border-blue-500/50 text-blue-200',
                            },
                          ]
                        ).map((opt) => {
                          const isChosen = savingsWithdrawalChoice === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSavingsWithdrawalChoice(opt.id)}
                              className={`w-full text-left rtl:text-right px-3 py-2 rounded-xl border transition cursor-pointer ${
                                isChosen
                                  ? opt.activeCls
                                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold">{opt.title}</span>
                                {isChosen && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </div>
                              <div className="text-[10px] text-zinc-400 mt-0.5">{opt.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Transfer Fee / Tax Section (Req 7) */}
                  <AdvancedTaxFeeInput
                    type="transfer"
                    mode={transferFeeMode}
                    onModeChange={setTransferFeeMode}
                    inputType={manualFeeInputType}
                    onInputTypeChange={setManualFeeInputType}
                    inputValue={manualFeeStr}
                    calculatedAmount={calculatedTransferFee}
                    baseAmount={numericAmount}
                    currencySymbol={sourceCurrencySymbol}
                    isKeypadActive={activeKeypadTarget === 'fee'}
                    onFocusKeypad={() => {
                      if (activeKeypadTarget !== 'fee') {
                        setIsFreshKeypadValue(true);
                      }
                      setActiveKeypadTarget('fee');
                    }}
                    onBlurKeypad={() => {
                      if (activeKeypadTarget !== 'amount') {
                        setIsFreshKeypadValue(true);
                      }
                      setActiveKeypadTarget('amount');
                    }}
                    feeConfig={feeConfig}
                    availableBalance={availableSourceBalance}
                    exceedsAvailable={exceedsAvailableWithFee}
                    budgetPoolSlot={
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-zinc-400">{t('feeBudgetPoolLabel')}:</span>
                        <div className="inline-flex flex-wrap gap-1 p-0.5 rounded-xl bg-zinc-950 border border-zinc-800">
                          {(
                            [
                              { id: 'daily' as const, label: t('poolDaily') },
                              { id: 'fixed' as const, label: t('poolFixed') },
                              { id: 'outings' as const, label: t('poolOutings') },
                              { id: 'oneoff' as const, label: t('poolOneOff') },
                            ]
                          ).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setTransferFeeBudgetPool(p.id)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                                transferFeeBudgetPool === p.id
                                  ? 'bg-blue-600 text-white'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    }
                    isArabic={isArabic}
                    t={t}
                    formatCurrency={formatCurrency}
                    formatDisplayNumber={formatDisplayNumber}
                  />
                </div>
              )}
            </div>
          )}

          {(type === 'expense' || type === 'income') && (
            <AdvancedTaxFeeInput
              type={type}
              mode={transferFeeMode}
              onModeChange={setTransferFeeMode}
              inputType={manualFeeInputType}
              onInputTypeChange={setManualFeeInputType}
              inputValue={manualFeeStr}
              calculatedAmount={numericTaxAmount}
              baseAmount={numericAmount}
              currencySymbol={currencySymbol}
              isKeypadActive={activeKeypadTarget === 'fee'}
              onFocusKeypad={() => setActiveKeypadTarget('fee')}
              onBlurKeypad={() => setActiveKeypadTarget('amount')}
              feeConfig={feeConfig}
              isArabic={isArabic}
              t={t}
              formatCurrency={formatCurrency}
              formatDisplayNumber={formatDisplayNumber}
            />
          )}

          {/* Modern Responsive Recurring Transaction Toggle (Always Available on Both Create & Edit) */}
          {!isSharedMode && (
            <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-2.5 transition-all shadow-sm">
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!editingRecurring) {
                    const nextRec = !isRecurring;
                    setIsRecurring(nextRec);
                    if (!userManuallyPickedPoolRef.current) {
                      setBudgetPool(nextRec ? 'fixed' : 'daily');
                    }
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!editingRecurring) {
                      const nextRec = !isRecurring;
                      setIsRecurring(nextRec);
                      if (!userManuallyPickedPoolRef.current) {
                        setBudgetPool(nextRec ? 'fixed' : 'daily');
                      }
                    }
                  }
                }}
                className={`flex items-center justify-between w-full px-3 py-2 rounded-xl transition cursor-pointer select-none ${
                  isRecurring
                    ? 'bg-blue-600/15 border border-blue-500/40 text-blue-300'
                    : 'bg-zinc-950/60 hover:bg-zinc-900 border border-zinc-800/60 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition ${
                      isRecurring
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-zinc-800/80 text-zinc-400'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 transition-transform duration-300 ${isRecurring ? 'rotate-180' : ''}`} />
                  </div>
                  <div className="text-left rtl:text-right truncate">
                    <span className="text-xs font-bold block truncate">
                      {settings.language === 'ar' ? 'معاملة دورية متكررة' : 'Recurring Transaction'}
                    </span>
                    <span className="text-[10px] text-zinc-500 block truncate">
                      {isRecurring
                        ? (settings.language === 'ar' ? `تتكرر: ${getFrequencyLabel(recurringFrequency)}` : `Repeats: ${getFrequencyLabel(recurringFrequency)}`)
                        : (settings.language === 'ar' ? 'تلقائي وفق جدول زمني' : 'Auto-repeats on schedule')}
                    </span>
                  </div>
                </div>

                {/* Modern Switch Toggle Track */}
                <div
                  className={`w-10 h-5.5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    isRecurring ? 'bg-blue-600 justify-end' : 'bg-zinc-800 justify-start'
                  }`}
                >
                  <div className="w-4.5 h-4.5 rounded-full bg-white shadow-md transform transition" />
                </div>
              </div>

              {/* Accordion smooth expansion */}
              <div className={`accordion-wrapper ${isRecurring ? 'open' : 'closed'}`}>
                <div className="accordion-inner pt-2.5 mt-2 border-t border-zinc-800/60">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5 px-1">
                    {settings.language === 'ar' ? 'دورة التكرار' : 'Repeat Frequency'}
                  </span>
                  <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                    {(['daily', 'weekly', 'biweekly', 'monthly', 'yearly'] as RecurringFrequency[]).map((freq) => (
                      <button
                        key={freq}
                        type="button"
                        disabled={isAdvancedSchedule}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isAdvancedSchedule) return;
                          setRecurringFrequency(freq);
                        }}
                        className={`py-1.5 px-1 text-[10px] font-bold rounded-lg capitalize transition text-center truncate ${
                          isAdvancedSchedule
                            ? 'opacity-40 cursor-not-allowed bg-zinc-950 text-zinc-500 border border-zinc-850'
                            : recurringFrequency === freq
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-900/30 ring-1 ring-blue-400/50 cursor-pointer'
                            : 'bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800/80 hover:bg-zinc-900 cursor-pointer'
                        }`}
                      >
                        {getFrequencyLabel(freq)}
                      </button>
                    ))}
                  </div>
                  {isAdvancedSchedule && (
                    <div className="mt-1 flex items-center justify-center gap-1 text-[10px] text-zinc-500 font-medium">
                      <span>🔒</span>
                      <span>{isArabic ? 'مقفلة: الجدول المتقدم هو المصدر المعتمد للتكرار' : 'Locked: Advanced schedule controls the repeat pattern'}</span>
                    </div>
                  )}

                  {/* Live Human-Readable Summary Banner */}
                  <div className="mt-2.5 p-2.5 rounded-xl bg-blue-950/40 border border-blue-500/30 flex items-start gap-2 text-blue-200">
                    <Calendar className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-blue-400/80 mb-0.5">
                        {isArabic ? 'ملخص جدول التكرار' : 'Schedule Summary'}
                      </div>
                      <div className="text-xs font-semibold leading-relaxed text-blue-100">
                        {scheduleSummaryText}
                      </div>
                    </div>
                  </div>

                  {/* Next 5 Occurrences Preview Banner */}
                  <div className="mt-2 p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800/80 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-blue-400" />
                        <span>{isArabic ? 'الـ5 مرات القادمة للتنفيذ' : 'Next 5 Occurrences'}</span>
                      </div>
                      {next5Occurrences.length > 0 && (
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {next5Occurrences.length} / 5
                        </span>
                      )}
                    </div>

                    {isFilterEmpty ? (
                      <div className="py-1 px-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10.5px] text-amber-400 font-medium text-center">
                        {filterEmptyHint}
                      </div>
                    ) : next5Occurrences.length === 0 ? (
                      <div className="py-2 text-center text-[11px] text-zinc-500 italic">
                        {isArabic ? 'لا توجد معاملات مجدولة قادمة ضمن الإعدادات الحالية' : 'No upcoming occurrences scheduled with current settings'}
                      </div>
                    ) : (
                      <div className="space-y-1 pt-0.5">
                        {next5Occurrences.map((occ, idx) => (
                          <div
                            key={`${occ.date}_${occ.time}_${idx}`}
                            className="flex items-center justify-between px-2 py-1 rounded-lg bg-zinc-950/70 border border-zinc-800/60 text-xs font-mono"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-4 h-4 rounded-full bg-blue-500/20 text-blue-400 text-[9px] font-bold flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-zinc-200 truncate">
                                {occ.dayName}
                              </span>
                              <span className="text-zinc-500 text-[11px]">
                                {occ.formattedDate}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700/80 text-[10.5px] font-bold text-blue-300">
                                {occ.formattedTime}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Advanced custom schedule */}
                  <div className="mt-2.5 pt-2.5 border-t border-zinc-800/60">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextVal = !isAdvancedSchedule;
                        if (nextVal) {
                          setSavedSimpleFrequency(recurringFrequency);
                        } else {
                          setRecurringFrequency(savedSimpleFrequency);
                        }
                        setIsAdvancedSchedule(nextVal);
                      }}
                      className={'w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11px] font-bold transition cursor-pointer border ' + (isAdvancedSchedule ? 'bg-blue-600/15 border-blue-500/40 text-blue-300' : 'bg-zinc-950 border-zinc-800/80 text-zinc-400 hover:text-white')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>{isArabic ? 'جدول زمني متقدم' : 'Advanced schedule'}</span>
                        <span className="text-[10px] font-normal text-zinc-500">
                          {isArabic ? '(تصفية الأيام والأوقات)' : '(Day filters & daily times)'}
                        </span>
                      </div>
                      <span className={'px-2 py-0.5 rounded-full text-[10px] ' + (isAdvancedSchedule ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400')}>
                        {isAdvancedSchedule ? (isArabic ? 'مفعّل' : 'ON') : (isArabic ? 'متوقف' : 'OFF')}
                      </span>
                    </button>

                    {isAdvancedSchedule && (
                      <div className="mt-2.5 space-y-2.5" onClick={(e) => e.stopPropagation()}>
                        {/* 3 Advanced Schedule Tabs */}
                        <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-950 rounded-xl border border-zinc-800/80">
                          <button
                            type="button"
                            onClick={() => setAdvancedTab('weekdays')}
                            className={`py-1.5 px-1 text-[11px] font-bold rounded-lg transition cursor-pointer flex items-center justify-center gap-1 truncate ${
                              advancedTab === 'weekdays'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <span>{isArabic ? 'أيام الأسبوع' : 'Weekdays'}</span>
                            {useWeekdayFilter && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setAdvancedTab('month_days')}
                            className={`py-1.5 px-1 text-[11px] font-bold rounded-lg transition cursor-pointer flex items-center justify-center gap-1 truncate ${
                              advancedTab === 'month_days'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <span>{isArabic ? 'أيام الشهر' : 'Month days'}</span>
                            {useMonthDayFilter && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setAdvancedTab('times_daily')}
                            className={`py-1.5 px-1 text-[11px] font-bold rounded-lg transition cursor-pointer flex items-center justify-center gap-1 truncate ${
                              advancedTab === 'times_daily'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <span>{isArabic ? 'أوقات اليوم' : 'Times daily'}</span>
                            <span className="text-[10px] opacity-75 font-mono">({timesOfDay.length})</span>
                            {hasCustomTimes && (Object.keys(weekdayTimes).length > 0 || Object.keys(monthDayTimes).length > 0) && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            )}
                          </button>
                        </div>

                        {/* Tab 1: Weekdays */}
                        {advancedTab === 'weekdays' && (
                          <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 space-y-2.5">
                            {/* Toggle: Filter by specific weekdays */}
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-zinc-300">
                                {isArabic ? 'تحديد أيام معينة من الأسبوع' : 'Filter by specific weekdays'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = !useWeekdayFilter;
                                  setUseWeekdayFilter(next);
                                  if (next && selectedDaysOfWeek.length === 0) {
                                    setSelectedDaysOfWeek([1]);
                                  }
                                }}
                                className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                                  useWeekdayFilter ? 'bg-blue-600 justify-end' : 'bg-zinc-800 justify-start'
                                }`}
                              >
                                <div className="w-4 h-4 rounded-full bg-white shadow-sm" />
                              </button>
                            </div>

                            {useWeekdayFilter ? (
                              <div className="space-y-2 pt-1 border-t border-zinc-800/60">
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="text-zinc-400">
                                    {isArabic
                                      ? `تم اختيار ${selectedDaysOfWeek.length} من 7 أيام`
                                      : `${selectedDaysOfWeek.length} of 7 days selected`}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={selectAllDaysOfWeek}
                                      className="text-blue-400 hover:text-blue-300 font-semibold cursor-pointer"
                                    >
                                      {isArabic ? 'تحديد الكل' : 'Select All'}
                                    </button>
                                    <span className="text-zinc-600">•</span>
                                    <button
                                      type="button"
                                      onClick={clearDaysOfWeek}
                                      className="text-zinc-400 hover:text-zinc-200 font-semibold cursor-pointer"
                                    >
                                      {isArabic ? 'مسح' : 'Clear'}
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-7 gap-1">
                                  {weekDaysMap.map((w) => {
                                    const isSel = selectedDaysOfWeek.includes(w.day);
                                    return (
                                      <button
                                        key={w.day}
                                        type="button"
                                        onClick={() => toggleDayOfWeek(w.day)}
                                        className={`py-2 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                                          isSel
                                            ? 'bg-blue-600 text-white shadow-sm ring-1 ring-blue-400/40'
                                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                                        }`}
                                      >
                                        {isArabic ? w.labelAr : w.labelEn}
                                      </button>
                                    );
                                  })}
                                </div>

                                {selectedDaysOfWeek.length === 0 && (
                                  <div className="text-[11px] text-amber-400/90 font-medium text-center py-1">
                                    {isArabic
                                      ? '⚠️ يرجى اختيار يوم واحد على الأقل من أيام الأسبوع'
                                      : '⚠️ Please select at least one weekday'}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-zinc-500 py-1">
                                {isArabic
                                  ? 'جميع أيام الأسبوع الـ 7 مشمولة دون استثناء.'
                                  : 'All 7 weekdays are included (no weekday restriction).'}
                              </div>
                            )}

                            {/* Stepper: Every N weeks (default 1, range 1-12, anchored to the rule's start week) */}
                            <div className="pt-2.5 border-t border-zinc-800/60 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-zinc-200">
                                  {isArabic ? 'تكرار كل (بالأسابيع)' : 'Repeat Every (Weeks)'}
                                </div>
                                <div className="text-[10px] text-zinc-500">
                                  {isArabic
                                    ? `مرتبط ببداية الأسبوع المحدد (${date})`
                                    : `Anchored to start week (${date})`}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-xl p-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={intervalWeeks <= 1}
                                  onClick={() => setIntervalWeeks((prev) => Math.max(1, prev - 1))}
                                  className="w-7 h-7 rounded-lg bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center font-bold text-sm transition cursor-pointer"
                                  title={isArabic ? 'تقليل الأسابيع' : 'Decrease weeks'}
                                >
                                  -
                                </button>
                                <span className="font-mono text-xs font-bold text-blue-400 min-w-[55px] text-center">
                                  {intervalWeeks} {isArabic ? (intervalWeeks === 1 ? 'أسبوع' : intervalWeeks === 2 ? 'أسبوعين' : 'أسابيع') : (intervalWeeks === 1 ? 'week' : 'weeks')}
                                </span>
                                <button
                                  type="button"
                                  disabled={intervalWeeks >= 12}
                                  onClick={() => setIntervalWeeks((prev) => Math.min(12, prev + 1))}
                                  className="w-7 h-7 rounded-lg bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center font-bold text-sm transition cursor-pointer"
                                  title={isArabic ? 'زيادة الأسابيع' : 'Increase weeks'}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Tab 2: Month days */}
                        {advancedTab === 'month_days' && (
                          <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 space-y-2.5">
                            {/* Toggle: Filter by specific month days (OFF by default) */}
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-zinc-300">
                                {isArabic ? 'تحديد أيام معينة من الشهر' : 'Filter by specific month days'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = !useMonthDayFilter;
                                  setUseMonthDayFilter(next);
                                  if (next && selectedDaysOfMonth.length === 0) {
                                    setSelectedDaysOfMonth([1]);
                                  }
                                }}
                                className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                                  useMonthDayFilter ? 'bg-blue-600 justify-end' : 'bg-zinc-800 justify-start'
                                }`}
                              >
                                <div className="w-4 h-4 rounded-full bg-white shadow-sm" />
                              </button>
                            </div>

                            {useMonthDayFilter ? (
                              <div className="space-y-2 pt-1 border-t border-zinc-800/60">
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="text-zinc-400">
                                    {isArabic
                                      ? `تم اختيار ${selectedDaysOfMonth.length} من 31 يوماً`
                                      : `${selectedDaysOfMonth.length} of 31 days selected`}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={selectAllDaysOfMonth}
                                      className="text-blue-400 hover:text-blue-300 font-semibold cursor-pointer"
                                    >
                                      {isArabic ? 'تحديد الكل (1–31)' : 'Select All (1–31)'}
                                    </button>
                                    <span className="text-zinc-600">•</span>
                                    <button
                                      type="button"
                                      onClick={clearDaysOfMonth}
                                      className="text-zinc-400 hover:text-zinc-200 font-semibold cursor-pointer"
                                    >
                                      {isArabic ? 'مسح' : 'Clear'}
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-7 gap-1">
                                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                                    const isSel = selectedDaysOfMonth.includes(d);
                                    return (
                                      <button
                                        key={d}
                                        type="button"
                                        onClick={() => toggleDayOfMonth(d)}
                                        className={`py-1.5 text-[11px] font-mono font-bold rounded-lg transition cursor-pointer ${
                                          isSel
                                            ? 'bg-blue-600 text-white shadow-sm ring-1 ring-blue-400/40'
                                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                                        }`}
                                      >
                                        {d}
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className="text-[10px] text-zinc-500 leading-tight pt-1">
                                  {isArabic
                                    ? '* في الأشهر الأقصر، تُنفّذ أيام 29 و30 و31 تلقائياً في آخر يوم من ذلك الشهر.'
                                    : '* In shorter months, days 29, 30, and 31 automatically execute on the last day of the month.'}
                                </div>

                                {selectedDaysOfMonth.length === 0 && (
                                  <div className="text-[11px] text-amber-400/90 font-medium text-center py-1">
                                    {isArabic
                                      ? '⚠️ يرجى اختيار يوم واحد على الأقل من أيام الشهر'
                                      : '⚠️ Please select at least one day of the month'}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-zinc-500 py-1">
                                {isArabic
                                  ? 'جميع أيام الشهر مفعلة (لن يتم حظر أي يوم من الشهر).'
                                  : 'All month days are allowed (no month-day restriction).'}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Tab 3: Times daily */}
                        {advancedTab === 'times_daily' && (
                          <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 space-y-3">
                            {/* Section 1: Default Time(s) */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <div>
                                  <span className="text-xs font-semibold text-zinc-200 block">
                                    {isArabic ? 'التوقيت الافتراضي' : 'Default Time(s)'}
                                  </span>
                                  <span className="text-[10px] text-zinc-500 block">
                                    {isArabic
                                      ? 'يُطبّق على جميع الأيام المجدولة التي ليس لها توقيت مخصص'
                                      : 'Applies to all active days without a custom override'}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                                  {timesOfDay.length} {isArabic ? 'أوقات' : 'slot(s)'}
                                </span>
                              </div>

                              <div className="space-y-1.5">
                                {timesOfDay.map((tm, idx) => (
                                  <div key={idx} className="flex items-center gap-2">
                                    <div className="w-6 text-[11px] font-mono text-zinc-500 text-center">
                                      #{idx + 1}
                                    </div>
                                    <input
                                      type="time"
                                      value={tm}
                                      onChange={(e) => updateTimeSlot(idx, e.target.value)}
                                      className="flex-1 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-xs font-mono focus:outline-none focus:border-blue-500"
                                    />
                                    {timesOfDay.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => removeTimeSlot(idx)}
                                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition cursor-pointer"
                                        title={isArabic ? 'حذف هذا الوقت' : 'Remove time'}
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                ))}

                                {timesOfDay.length < 5 && (
                                  <button
                                    type="button"
                                    onClick={addTimeSlot}
                                    className="w-full py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-blue-500/50 text-xs font-semibold text-blue-400 hover:text-blue-300 cursor-pointer flex items-center justify-center gap-1.5 transition"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>{isArabic ? 'إضافة وقت افتراضي إضافي' : 'Add default time'}</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Section 2: Custom Times for Specific Days */}
                            <div className="pt-2.5 border-t border-zinc-800/70 space-y-2.5">
                              <div className="flex items-center justify-between">
                                <div>
                                  <span className="text-xs font-semibold text-zinc-200 block">
                                    {isArabic ? 'تخصيص توقيت لأيام محددة' : 'Custom Times for Specific Days'}
                                  </span>
                                  <span className="text-[10px] text-zinc-500 block">
                                    {isArabic
                                      ? 'تحديد أوقات مخصصة لأيام معينة من الأسبوع أو الشهر'
                                      : 'Set custom execution times for specific weekdays or month days'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setHasCustomTimes(!hasCustomTimes)}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer flex items-center shrink-0 ${
                                    hasCustomTimes ? 'bg-blue-600 justify-end' : 'bg-zinc-800 justify-start'
                                  }`}
                                >
                                  <div className="w-4 h-4 rounded-full bg-white shadow-sm" />
                                </button>
                              </div>

                              {hasCustomTimes ? (
                                <div className="space-y-2.5 pt-1">
                                  {/* Day Override Selector Dropdown */}
                                  {(availableWeekdayOverrides.length > 0 || availableMonthDayOverrides.length > 0) && (
                                    <div className="flex items-center gap-2">
                                      <select
                                        value={selectedDayOverrideToAdd}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (!val) return;
                                          if (val.startsWith('w:')) {
                                            addDayOverride('weekday', Number(val.slice(2)));
                                          } else if (val.startsWith('m:')) {
                                            addDayOverride('month_day', Number(val.slice(2)));
                                          }
                                          setSelectedDayOverrideToAdd('');
                                        }}
                                        className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer"
                                      >
                                        <option value="">
                                          {isArabic ? '+ اختر يوماً لتخصيص توقيت له...' : '+ Add custom time for a specific day...'}
                                        </option>
                                        {availableWeekdayOverrides.length > 0 && (
                                          <optgroup label={isArabic ? 'أيام الأسبوع' : 'Weekdays'}>
                                            {availableWeekdayOverrides.map((d) => (
                                              <option key={`w:${d}`} value={`w:${d}`}>
                                                {isArabic ? weekDaysMap[d].labelAr : weekDaysMap[d].labelEn}
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                        {availableMonthDayOverrides.length > 0 && (
                                          <optgroup label={isArabic ? 'أيام الشهر' : 'Month days'}>
                                            {availableMonthDayOverrides.map((d) => (
                                              <option key={`m:${d}`} value={`m:${d}`}>
                                                {isArabic ? `يوم ${d}` : `Day ${d}`}
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                      </select>
                                    </div>
                                  )}

                                  {/* List of active day overrides */}
                                  {Object.keys(weekdayTimes).length === 0 && Object.keys(monthDayTimes).length === 0 ? (
                                    <div className="p-3 rounded-xl bg-zinc-900/40 border border-zinc-800/60 text-center text-[11px] text-zinc-500">
                                      {isArabic
                                        ? 'لم تتم إضافة أي أيام مخصصة بعد. اختر يوماً من القائمة أعلاه لتعيين توقيت مخصص له.'
                                        : 'No custom day overrides added yet. Select a day from the dropdown above to customize its times.'}
                                    </div>
                                  ) : (
                                    <div className="space-y-2">
                                      {/* Weekday overrides */}
                                      {Object.entries(weekdayTimes).map(([dStr, timesList]) => {
                                        const dNum = Number(dStr);
                                        const dayInfo = weekDaysMap[dNum] || { labelEn: `Day ${dNum}`, labelAr: `يوم ${dNum}` };
                                        return (
                                          <div
                                            key={`weekday-${dNum}`}
                                            className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2"
                                          >
                                            <div className="flex items-center justify-between">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-bold text-blue-300">
                                                  📅 {isArabic ? dayInfo.labelAr : dayInfo.labelEn}
                                                </span>
                                                <span className="text-[10px] text-zinc-500">
                                                  ({isArabic ? 'يوم من الأسبوع' : 'Weekday'})
                                                </span>
                                              </div>
                                              <button
                                                type="button"
                                                onClick={() => removeDayOverride('weekday', dNum)}
                                                className="text-[11px] text-red-400 hover:text-red-300 flex items-center gap-1 cursor-pointer transition"
                                                title={isArabic ? 'حذف هذا التخصيص' : 'Delete override'}
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                                <span>{isArabic ? 'إلغاء التخصيص' : 'Remove'}</span>
                                              </button>
                                            </div>

                                            <div className="space-y-1.5">
                                              {timesList.map((tm, tIdx) => (
                                                <div key={tIdx} className="flex items-center gap-2">
                                                  <input
                                                    type="time"
                                                    value={tm}
                                                    onChange={(e) => updateTimeSlotInDay('weekday', dNum, tIdx, e.target.value)}
                                                    className="flex-1 px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs font-mono focus:outline-none focus:border-blue-500"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => removeTimeSlotFromDay('weekday', dNum, tIdx)}
                                                    className="p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition cursor-pointer"
                                                    title={isArabic ? 'حذف هذا الوقت' : 'Remove time'}
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              ))}

                                              {timesList.length < 5 && (
                                                <button
                                                  type="button"
                                                  onClick={() => addTimeSlotToDay('weekday', dNum)}
                                                  className="w-full py-1 rounded-lg bg-zinc-950 border border-zinc-800/80 hover:border-blue-500/40 text-[11px] font-semibold text-blue-400 hover:text-blue-300 cursor-pointer flex items-center justify-center gap-1 transition"
                                                >
                                                  <Plus className="w-3 h-3" />
                                                  <span>{isArabic ? 'إضافة وقت لهذا اليوم' : 'Add time for this day'}</span>
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}

                                      {/* Month day overrides */}
                                      {Object.entries(monthDayTimes).map(([dStr, timesList]) => {
                                        const dNum = Number(dStr);
                                        return (
                                          <div
                                            key={`monthday-${dNum}`}
                                            className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2"
                                          >
                                            <div className="flex items-center justify-between">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-bold text-emerald-300">
                                                  🗓️ {isArabic ? `يوم ${dNum}` : `Day ${dNum}`}
                                                </span>
                                                <span className="text-[10px] text-zinc-500">
                                                  ({isArabic ? 'يوم من الشهر' : 'Month day'})
                                                </span>
                                              </div>
                                              <button
                                                type="button"
                                                onClick={() => removeDayOverride('month_day', dNum)}
                                                className="text-[11px] text-red-400 hover:text-red-300 flex items-center gap-1 cursor-pointer transition"
                                                title={isArabic ? 'حذف هذا التخصيص' : 'Delete override'}
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                                <span>{isArabic ? 'إلغاء التخصيص' : 'Remove'}</span>
                                              </button>
                                            </div>

                                            <div className="space-y-1.5">
                                              {timesList.map((tm, tIdx) => (
                                                <div key={tIdx} className="flex items-center gap-2">
                                                  <input
                                                    type="time"
                                                    value={tm}
                                                    onChange={(e) => updateTimeSlotInDay('month_day', dNum, tIdx, e.target.value)}
                                                    className="flex-1 px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs font-mono focus:outline-none focus:border-blue-500"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => removeTimeSlotFromDay('month_day', dNum, tIdx)}
                                                    className="p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition cursor-pointer"
                                                    title={isArabic ? 'حذف هذا الوقت' : 'Remove time'}
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              ))}

                                              {timesList.length < 5 && (
                                                <button
                                                  type="button"
                                                  onClick={() => addTimeSlotToDay('month_day', dNum)}
                                                  className="w-full py-1 rounded-lg bg-zinc-950 border border-zinc-800/80 hover:border-emerald-500/40 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer flex items-center justify-center gap-1 transition"
                                                >
                                                  <Plus className="w-3 h-3" />
                                                  <span>{isArabic ? 'إضافة وقت لهذا اليوم' : 'Add time for this day'}</span>
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  <div className="text-[10px] text-zinc-500 leading-tight pt-1">
                                    {isArabic
                                      ? '* الأولوية: تخصيص يوم الشهر > تخصيص يوم الأسبوع > التوقيت الافتراضي. في الأيام المخصصة، تُنفذ المعاملة في أوقات التخصيص فقط.'
                                      : '* Precedence: Month-day override > Weekday override > Default Time(s). Overridden days run ONLY at their custom times.'}
                                  </div>
                                </div>
                              ) : (
                                <div className="text-[11px] text-zinc-500 py-0.5">
                                  {isArabic
                                    ? 'جميع الأيام النشطة تستخدم التوقيت الافتراضي أعلاه.'
                                    : 'All active scheduled days use the default execution time(s) above.'}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Notes / Description Input (Directly BELOW Recurring Toggle) */}
          <div className="relative">
            <textarea
              ref={noteTextareaRef}
              rows={1}
              dir="auto"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                const el = e.target;
                el.style.height = 'auto';
                el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
              }}
              placeholder={t('addNotes')}
              className="w-full px-4 py-2.5 rounded-2xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500 transition resize-none overflow-y-auto leading-relaxed"
              style={{ maxHeight: '144px' }}
            />
          </div>

          {/* Budget Pool Selector for Expense Transactions (4 Standardized Pools) */}
          {type === 'expense' && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-semibold text-zinc-400">
                  {t('budgetPoolLabel')}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    userManuallyPickedPoolRef.current = true;
                    setBudgetPool('daily');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer min-w-0 ${
                    budgetPool === 'daily'
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="shrink-0">🛒</span>
                  <span className="truncate">{t('poolDaily')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    userManuallyPickedPoolRef.current = true;
                    setBudgetPool('fixed');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer min-w-0 ${
                    budgetPool === 'fixed'
                      ? 'bg-purple-500/20 border-purple-500/50 text-purple-300 shadow'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="shrink-0">🧾</span>
                  <span className="truncate">{t('poolFixed')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    userManuallyPickedPoolRef.current = true;
                    setBudgetPool('outings');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer min-w-0 ${
                    budgetPool === 'outings'
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 shadow'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="shrink-0">☕</span>
                  <span className="truncate">{t('poolOutings')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    userManuallyPickedPoolRef.current = true;
                    setBudgetPool('oneoff');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer min-w-0 ${
                    budgetPool === 'oneoff'
                      ? 'bg-sky-500/20 border-sky-500/50 text-sky-300 shadow'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="shrink-0">✨</span>
                  <span className="truncate">{t('poolOneOff')}</span>
                </button>
              </div>
              {budgetPool === 'oneoff' && (
                <div className="text-[11px] text-sky-300/90 px-1 pt-0.5">
                  {t('poolOneOffHint')}
                </div>
              )}
            </div>
          )}

          {/* Salary Confirmation Toggle for Income Transactions */}
          {type === 'income' && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setIsSalary(!isSalary)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium transition cursor-pointer ${
                  isSalary
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-base">💼</span>
                  <div className="text-left rtl:text-right">
                    <div className="font-semibold text-white">
                      {isArabic ? 'هل هذا راتبك الشهري؟' : 'Is this your regular salary?'}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {isArabic
                        ? 'يساعد في ضبط بداية دورة الميزانية الذكية وتوزيع الأحواض'
                        : 'Helps auto-align the Smart Budget cycle & 4-pool allocation'}
                    </div>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center border transition ${
                    isSalary
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'border-zinc-700 bg-zinc-800 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </div>
              </button>
            </div>
          )}

          {/* Optional Debt / Loan / Settlement Section (Expense, Income & Transfer, Non-Shared) */}
          {!isSharedMode && (
            <div className="pt-1">
              <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/60 overflow-hidden">
                {/* Accordion Header with Quick Switch */}
                <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                  <button
                    type="button"
                    onClick={() => setDebtSectionExpanded((prev) => !prev)}
                    className="flex-1 flex items-center gap-2 text-start cursor-pointer min-w-0"
                  >
                    <HandCoins
                      className={`w-4 h-4 shrink-0 ${
                        debtEnabled ? 'text-amber-400' : 'text-zinc-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">
                          {t('debtToggleTitle')}
                        </span>
                        {debtEnabled && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              debtMode === 'settlement'
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                                : debtMode === 'lent'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                            }`}
                          >
                            {debtMode === 'settlement'
                              ? t('debtModeSettle')
                              : debtMode === 'lent'
                              ? t('debtModeLent')
                              : t('debtModeBorrowed')}
                          </span>
                        )}
                      </div>
                    </div>
                    {debtSectionExpanded ? (
                      <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </button>

                  {/* Enable / Disable Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={debtEnabled}
                    onClick={() => {
                      const next = !debtEnabled;
                      setDebtEnabled(next);
                      if (next) {
                        setDebtSectionExpanded(true);
                        if (type === 'transfer' && !activeEditingTx && openEligibleDebtsForSettlement.length > 0) {
                          setDebtMode('settlement');
                        } else if (debtMode !== 'settlement') {
                          setDebtMode(type === 'income' ? 'borrowed' : 'lent');
                        }
                      }
                    }}
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                      debtEnabled ? 'bg-amber-500' : 'bg-zinc-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        debtEnabled
                          ? isArabic
                            ? '-translate-x-4'
                            : 'translate-x-4'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Expanded Body */}
                {debtSectionExpanded && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-zinc-800/80 space-y-2.5">
                    {/* Mode Pills */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDebtEnabled(true);
                          setDebtMode('lent');
                          if (type === 'income') handleTypeSelect('expense');
                        }}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-bold text-center transition cursor-pointer ${
                          debtEnabled && debtMode === 'lent'
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {t('debtModeLent')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDebtEnabled(true);
                          setDebtMode('borrowed');
                          if (type === 'expense') handleTypeSelect('income');
                        }}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-bold text-center transition cursor-pointer ${
                          debtEnabled && debtMode === 'borrowed'
                            ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                            : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {t('debtModeBorrowed')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDebtEnabled(true);
                          setDebtMode('settlement');
                        }}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-bold text-center transition cursor-pointer ${
                          debtEnabled && debtMode === 'settlement'
                            ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                            : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {t('debtModeSettle')}
                      </button>
                    </div>

                    {/* New Debt Entries UI (Lent / Borrowed) */}
                    {debtEnabled && debtMode !== 'settlement' && (
                      <div className="space-y-2">
                        {debtEntriesDraft.map((entry, idx) => {
                          const q = entry.personName.trim().toLowerCase();
                          const suggestions =
                            activePersonSuggestIdx === idx
                              ? knownDebtPeople
                                  .filter((name) => !q || name.toLowerCase().includes(q))
                                  .slice(0, 6)
                              : [];
                          return (
                            <div key={entry.id} className="relative space-y-1">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  dir="auto"
                                  value={entry.personName}
                                  onFocus={() => setActivePersonSuggestIdx(idx)}
                                  onBlur={() =>
                                    setTimeout(() => setActivePersonSuggestIdx((cur) => (cur === idx ? null : cur)), 160)
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDebtEntriesDraft((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, personName: val } : item
                                      )
                                    );
                                  }}
                                  placeholder={t('debtPersonNamePlaceholder')}
                                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500/70"
                                />
                                {debtEntriesDraft.length > 1 && (
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    min="0"
                                    value={entry.amountStr}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDebtEntriesDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, amountStr: val } : item
                                        )
                                      );
                                    }}
                                    placeholder={isArabic ? 'المبلغ' : 'Amount'}
                                    className="w-24 px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500/70 tabular-nums"
                                  />
                                )}
                                {debtEntriesDraft.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDebtEntriesDraft((prev) =>
                                        prev.filter((_, i) => i !== idx)
                                      )
                                    }
                                    className="p-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-rose-400 transition cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {/* Known Person Autocomplete Dropdown */}
                              {suggestions.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {suggestions.map((name) => (
                                    <button
                                      key={name}
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setDebtEntriesDraft((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, personName: name } : item
                                          )
                                        );
                                        setActivePersonSuggestIdx(null);
                                      }}
                                      className="px-2.5 py-1 rounded-full bg-zinc-800 hover:bg-amber-500/20 border border-zinc-700 hover:border-amber-500/40 text-[11px] font-semibold text-zinc-200 cursor-pointer transition"
                                    >
                                      {name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => {
                            setDebtEntriesDraft((prev) => {
                              const next = [...prev];
                              if (next.length === 1 && !next[0].amountStr.trim() && numericAmount > 0) {
                                next[0] = { ...next[0], amountStr: String(numericAmount) };
                              }
                              next.push({
                                id: `de_${Date.now()}_${next.length}`,
                                personName: '',
                                amountStr: '',
                              });
                              return next;
                            });
                          }}
                          className="w-full py-1.5 rounded-xl bg-zinc-950/70 hover:bg-zinc-950 border border-dashed border-zinc-700 text-[11px] font-bold text-amber-300 flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{t('debtAddAnotherPersonBtn')}</span>
                        </button>
                      </div>
                    )}

                    {/* Settlement Selector & Ordered Priority Allocation */}
                    {debtEnabled && debtMode === 'settlement' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="text-[11px] text-zinc-400 font-medium">
                            {t('debtSelectDebtsToSettle')}
                          </div>
                          {type === 'transfer' && (
                            <div className="inline-flex items-center p-0.5 rounded-xl bg-zinc-950 border border-zinc-800 gap-0.5">
                              {(['all', 'borrowed', 'lent'] as const).map((dir) => (
                                <button
                                  key={dir}
                                  type="button"
                                  onClick={() => setTransferSettleDirection(dir)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                                    transferSettleDirection === dir
                                      ? 'bg-sky-500/25 text-sky-300'
                                      : 'text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {dir === 'all'
                                    ? isArabic
                                      ? 'الكل'
                                      : 'All'
                                    : dir === 'borrowed'
                                    ? isArabic
                                      ? 'عليّ'
                                      : 'I owe'
                                    : isArabic
                                    ? 'ليا'
                                    : 'Owed to me'}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {openEligibleDebtsForSettlement.length === 0 ? (
                          <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-500 text-center">
                            {t('debtNoOpenDebtsMatch')}
                          </div>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto overscroll-contain pe-0.5">
                            {openEligibleDebtsForSettlement.map((item) => {
                              const priorityIdx = selectedSettlementKeys.indexOf(item.key);
                              const isSelected = priorityIdx >= 0;
                              const isBudgetExhaustedForMore =
                                !isSelected &&
                                (numericAmount <= 0 || settlementAllocPreview.unappliedSurplus <= 0.009);
                              const alloc = settlementAllocPreview.allocations.find(
                                (a) => makeDebtEntryKey(a.debtTxId, a.debtEntryId) === item.key
                              );
                              return (
                                <div
                                  key={item.key}
                                  className={`p-2 rounded-xl border transition flex items-center justify-between gap-2 ${
                                    isSelected
                                      ? 'bg-sky-500/15 border-sky-500/45'
                                      : isBudgetExhaustedForMore
                                      ? 'bg-zinc-950/40 border-zinc-800/60 opacity-55'
                                      : 'bg-zinc-950/70 border-zinc-800 hover:border-zinc-700'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isSelected) {
                                        setSelectedSettlementKeys((prev) =>
                                          prev.filter((k) => k !== item.key)
                                        );
                                        return;
                                      }
                                      if (numericAmount <= 0) {
                                        showToast(t('debtEnterAmountFirstToast'), 'info', undefined, 3200);
                                        return;
                                      }
                                      if (settlementAllocPreview.unappliedSurplus <= 0.009) {
                                        showToast(t('debtBudgetExhaustedToast'), 'info', undefined, 3500);
                                        return;
                                      }
                                      setSelectedSettlementKeys((prev) => [...prev, item.key]);
                                    }}
                                    className="flex-1 flex items-center gap-2 min-w-0 text-start cursor-pointer"
                                  >
                                    <div
                                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                                        isSelected
                                          ? 'bg-sky-500 border-sky-400 text-white'
                                          : 'border-zinc-600 bg-zinc-900'
                                      }`}
                                    >
                                      {isSelected && <Check className="w-3 h-3" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span dir="auto" className="text-xs font-bold text-white truncate">
                                          {item.displayLabel}
                                        </span>
                                        {type === 'transfer' && (
                                          <span
                                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                              item.direction === 'lent'
                                                ? 'bg-emerald-500/20 text-emerald-300'
                                                : 'bg-rose-500/20 text-rose-300'
                                            }`}
                                          >
                                            {item.direction === 'lent'
                                              ? isArabic
                                                ? 'ليا'
                                                : 'Owed to me'
                                              : isArabic
                                              ? 'عليّ'
                                              : 'I owe'}
                                          </span>
                                        )}
                                        {isSelected && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-sky-500/25 text-sky-300 text-[9px] font-extrabold">
                                            {t('debtPriorityBadge').replace(
                                              '{num}',
                                              String(priorityIdx + 1)
                                            )}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-zinc-400 font-mono tabular-nums">
                                        {t('debtRemainingShort').replace(
                                          '{amount}',
                                          formatCurrency(item.remainingAmount, currencySymbol, settings.language)
                                        )}
                                        {' · '}
                                        {item.date}
                                        {alloc && alloc.appliedAmount > 0 && (
                                          <span className="ms-1.5 text-emerald-400 font-bold">
                                            (-{formatCurrency(alloc.appliedAmount, currencySymbol, settings.language)})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </button>

                                  {isSelected && selectedSettlementKeys.length > 1 && (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={priorityIdx === 0}
                                        onClick={() =>
                                          setSelectedSettlementKeys((prev) => {
                                            if (priorityIdx <= 0) return prev;
                                            const copy = [...prev];
                                            [copy[priorityIdx - 1], copy[priorityIdx]] = [
                                              copy[priorityIdx],
                                              copy[priorityIdx - 1],
                                            ];
                                            return copy;
                                          })
                                        }
                                        className="p-1 rounded-lg bg-zinc-900 text-zinc-300 disabled:opacity-30 cursor-pointer"
                                        title={isArabic ? 'أولوية أعلى' : 'Move up'}
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={priorityIdx === selectedSettlementKeys.length - 1}
                                        onClick={() =>
                                          setSelectedSettlementKeys((prev) => {
                                            if (priorityIdx < 0 || priorityIdx >= prev.length - 1) return prev;
                                            const copy = [...prev];
                                            [copy[priorityIdx], copy[priorityIdx + 1]] = [
                                              copy[priorityIdx + 1],
                                              copy[priorityIdx],
                                            ];
                                            return copy;
                                          })
                                        }
                                        className="p-1 rounded-lg bg-zinc-900 text-zinc-300 disabled:opacity-30 cursor-pointer"
                                        title={isArabic ? 'أولوية أقل' : 'Move down'}
                                      >
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {selectedSettlementKeys.length > 0 && numericAmount > 0 && (
                          <div className="p-2.5 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-1 text-[11px]">
                            <div className="font-bold text-sky-300 flex items-center gap-1">
                              <ArrowUpDown className="w-3 h-3" />
                              <span>{t('debtDistributionPreview')}</span>
                            </div>
                            <div className="text-zinc-300 font-mono tabular-nums">
                              {formatCurrency(settlementAllocPreview.totalApplied, currencySymbol, settings.language)}
                            </div>
                            {settlementAllocPreview.unappliedSurplus > 0.009 && (
                              <div className="text-amber-400 text-[10px]">
                                {t('debtUnappliedSurplusNote').replace(
                                  '{amount}',
                                  formatCurrency(
                                    settlementAllocPreview.unappliedSurplus,
                                    currencySymbol,
                                    settings.language
                                  )
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Optional Convert Expense Transaction to Bill Split Section */}
          {type === 'expense' && !isSharedMode && !editingRecurring && (
            <div className="pt-1">
              <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/60 overflow-hidden">
                <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 text-left rtl:text-right">
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                        convertToBillEnabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      <ReceiptText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {t('txConvertToBillTitle')}
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {t('txConvertToBillDesc')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={convertToBillEnabled}
                    onClick={() => setConvertToBillEnabled((prev) => !prev)}
                    className={`w-10 h-6 rounded-full p-0.5 transition cursor-pointer shrink-0 flex items-center ${
                      convertToBillEnabled ? 'bg-emerald-500 justify-end' : 'bg-zinc-700 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow transition-transform" />
                  </button>
                </div>

                {convertToBillEnabled && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-zinc-800/80">
                    <button
                      type="button"
                      onClick={handleOpenOrConvertToBill}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                    >
                      <ReceiptText className="w-4 h-4 shrink-0" />
                      <span>
                        {editingTx?.billSplit?.id && getBillSessionById(editingTx.billSplit.id)
                          ? t('billOpenFromTransaction')
                          : t('txOpenConvertedBillBtn')}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Fixed Bottom Dock Container (Category Bar Pinned Above Keypad, with Quick Toggle Handle) */}
        <div
          data-keypad="true"
          className="border-t border-zinc-800/80 bg-zinc-950 px-5 pt-1.5 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 z-10 shadow-[0_-8px_20px_rgba(0,0,0,0.5)]"
        >
          {/* Quick 1-Tap Keypad Collapse / Expand Pill Handle */}
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => setKeypadCollapsedSafe(!isKeypadCollapsedOnScroll, true)}
              aria-label={isKeypadCollapsedOnScroll ? t('txShowKeypadBtn') : t('txHideKeypadBtn')}
              className="min-h-[28px] px-3 py-0.5 rounded-full bg-[var(--bg-tertiary)]/70 hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition cursor-pointer active:scale-[0.97]"
            >
              {isKeypadCollapsedOnScroll ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>{t('txShowKeypadBtn')}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>{t('txHideKeypadBtn')}</span>
                </>
              )}
            </button>
          </div>
          {/* Sticky Category Selector Row (Pinned Directly Above Keypad, Hidden for Transfer) */}
          {type !== 'transfer' && (
            <div className="pb-2">
              <div className="flex items-center justify-between mb-1 px-0.5">
                <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                  {settings.language === 'ar' ? 'التصنيف' : 'Category'}
                </span>
                {!isSharedMode && (
                  <button
                    type="button"
                    onClick={() => setShowCategoryDirectory(true)}
                    className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-blue-600/20 border border-blue-500/40 text-[11px] font-bold text-blue-400 hover:text-blue-300 hover:bg-blue-600/30 transition shrink-0 active:scale-95 cursor-pointer"
                  >
                    <LayoutGrid className="w-3 h-3" />
                    <span>{settings.language === 'ar' ? 'عرض الكل' : 'Show All'}</span>
                  </button>
                )}
              </div>

              {/* Horizontally scrollable row of Category pills */}
              <HorizontalScrollStrip
                data-category-scroll="true"
                className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none overscroll-contain touch-pan-x"
              >
                {availableCategories.map((cat) => {
                  const isSelected = cat.id === selectedCategory?.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCategoryId(cat.id);
                        if (type === 'income' && (cat.name.toLowerCase().includes('salary') || cat.name.includes('راتب') || cat.name.includes('مرتب'))) {
                          setIsSalary(true);
                        }
                        // Auto-select budgetPool from smart-budget-linked category (only when user hasn't manually overridden)
                        if (type === 'expense' && !userManuallyPickedPoolRef.current && cat.smartBudgetLinked && cat.smartBudgetPool) {
                          setBudgetPool(normalizeExpenseBudgetPool(cat.smartBudgetPool, true));
                        }
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950/50 ring-1 ring-emerald-400/40'
                          : 'bg-zinc-900 border border-zinc-800/90 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      <span className="text-base">{cat.icon}</span>
                      <span className="whitespace-nowrap">{cat.name}</span>
                    </button>
                  );
                })}
              </HorizontalScrollStrip>
            </div>
          )}

          {/* Fee / Tax Keypad Active Banner / Hint */}
          {activeKeypadTarget === 'fee' && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-medium animate-fadeIn">
              <span className="truncate">
                {type === 'transfer' ? t('editingFeeKeypadHint') : (t('editingTaxKeypadHint') || t('editingFeeKeypadHint'))}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsFreshKeypadValue(true);
                  setActiveKeypadTarget('amount');
                }}
                className="ml-2 rtl:ml-0 rtl:mr-2 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-[10px] font-bold text-amber-200 transition cursor-pointer"
              >
                {t('transactionAmount') || (isArabic ? 'المبلغ الرئيسي' : 'Main Amount')}
              </button>
            </div>
          )}

          {/* Smooth Animated Keypad Dock (Works across Expense, Income & Transfer with zero scroll bounce) */}
          <div
            aria-hidden={isKeypadCollapsedOnScroll}
            style={{
              gridTemplateRows: isKeypadCollapsedOnScroll ? '0fr' : '1fr',
              opacity: isKeypadCollapsedOnScroll ? 0 : 1,
              transform: isKeypadCollapsedOnScroll
                ? 'translate3d(0, 22px, 0)'
                : 'translate3d(0, 0, 0)',
              transition: prefersReducedMotion
                ? 'none'
                : 'grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className={`grid ${isKeypadCollapsedOnScroll ? 'pointer-events-none' : ''}`}
          >
            <div className="overflow-hidden min-h-0">
              <Numpad
                value={activeKeypadTarget === 'fee' ? manualFeeStr : amountStr}
                onChange={activeKeypadTarget === 'fee' ? setManualFeeStr : setAmountStr}
                lang={settings.language}
                replaceOnFirstInput={isFreshKeypadValue}
                onFirstInputConsumed={() => setIsFreshKeypadValue(false)}
              />
            </div>
          </div>

          {/* Validation warning hint when active recurring filter has 0 days/times selected */}
          {isRecurring && isAdvancedSchedule && isFilterEmpty && (
            <div className="pt-2 text-center">
              <span className="text-[11px] text-amber-400 font-semibold px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 inline-block">
                {filterEmptyHint}
              </span>
            </div>
          )}

          {/* Full-width Emerald Save / Update Transaction Button */}
          <div className="pt-2">
            <button
              type="button"
              disabled={!canSave}
              onClick={handleSave}
              className={`w-full py-3.5 rounded-full font-bold text-sm transition shadow-lg ${
                canSave
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 active:scale-98 text-black shadow-emerald-950/50 cursor-pointer'
                  : 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-60'
              }`}
            >
              {editingTx || editingRecurring ? t('updateTransaction') : t('saveTransaction')}
            </button>
          </div>
        </div>
      </div>

      {/* Savings / Investment Withdrawal 3-Choice Prompt Modal */}
      {showWithdrawalPrompt && (
        <div
          role="dialog"
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            setShowWithdrawalPrompt(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            dir={isArabic ? 'rtl' : 'ltr'}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 shadow-2xl p-5 space-y-4 text-white"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-amber-400">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold text-white">
                  {t('savingsWithdrawalPromptTitle')}
                </h3>
              </div>
              <p className="text-xs text-zinc-400">
                {t('savingsWithdrawalPromptDesc')}
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSavingsWithdrawalChoice('emergency_expense');
                  executeSave('emergency_expense');
                }}
                className="w-full text-left rtl:text-right p-3 rounded-2xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 transition cursor-pointer"
              >
                <div className="text-sm font-bold text-red-200">
                  {t('withdrawalChoiceEmergency')}
                </div>
                <div className="text-[11px] text-zinc-300 mt-0.5">
                  {t('withdrawalChoiceEmergencyDesc')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSavingsWithdrawalChoice('add_to_spending');
                  executeSave('add_to_spending');
                }}
                className="w-full text-left rtl:text-right p-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 transition cursor-pointer"
              >
                <div className="text-sm font-bold text-emerald-200">
                  {t('withdrawalChoiceSpending')}
                </div>
                <div className="text-[11px] text-zinc-300 mt-0.5">
                  {t('withdrawalChoiceSpendingDesc')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSavingsWithdrawalChoice('just_moving');
                  executeSave('just_moving');
                }}
                className="w-full text-left rtl:text-right p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-blue-500/50 transition cursor-pointer"
              >
                <div className="text-sm font-bold text-white">
                  {t('withdrawalChoiceMoving')}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  {t('withdrawalChoiceMovingDesc')}
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowWithdrawalPrompt(false)}
              className="w-full py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer"
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Recurring edit scope confirmation */}
      {pendingRecurringEdit && (
        <div
          role="dialog"
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            setPendingRecurringEdit(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            dir={isArabic ? 'rtl' : 'ltr'}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 shadow-2xl p-5 space-y-4 text-white"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold">
                {isArabic ? 'تطبيق التعديلات على:' : 'Apply your changes to:'}
              </h3>
              <p className="text-xs text-zinc-400">
                {isArabic
                  ? 'اختر نطاق تطبيق التعديلات على هذه المعاملة المتكررة.'
                  : 'Choose how far these edits should reach for this recurring rule.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => confirmRecurringEdit('future')}
              className="w-full text-left rtl:text-right p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-blue-500/50 transition cursor-pointer"
            >
              <div className="text-sm font-bold text-white">
                {isArabic ? 'المعاملات القادمة فقط' : 'Future occurrences only'}
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                {isArabic
                  ? 'تحديث قالب القاعدة فقط، دون المساس بالمعاملات المسجلة سابقاً.'
                  : 'Updates the rule template only; past transactions stay untouched.'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => confirmRecurringEdit('all')}
              className="w-full text-left rtl:text-right p-3 rounded-2xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/40 transition cursor-pointer"
            >
              <div className="text-sm font-bold text-blue-200">
                {isArabic ? 'المعاملات السابقة والقادمة' : 'Past & future occurrences'}
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                {isArabic
                  ? 'تحديث القاعدة وجميع المعاملات المولّدة منها (' + linkedPastCount + ') مع إعادة حساب الأرصدة والمزامنة مع السحابة والمساحات المشتركة.'
                  : 'Updates the rule and all ' + linkedPastCount + ' transaction(s) generated from it, recalculates balances and syncs to the cloud backup and shared spaces.'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPendingRecurringEdit(null)}
              className="w-full py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer"
            >
              {isArabic ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Transaction Edit + Linked Recurring Rule Scope Confirmation */}
      {pendingTxRecurringScope && (
        <div
          role="dialog"
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            setPendingTxRecurringScope(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            dir={isArabic ? 'rtl' : 'ltr'}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 shadow-2xl p-5 space-y-3 text-white"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold">
                {isArabic ? 'تطبيق التعديلات على:' : 'Apply your changes to:'}
              </h3>
              <p className="text-xs text-zinc-400">
                {isArabic
                  ? 'هذه المعاملة مرتبطة بقاعدة تكرار تلقائية. اختر نطاق التعديل:'
                  : 'This transaction belongs to a recurring rule. Choose how far to apply your changes:'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => confirmTxRecurringScope('this_only')}
              className="w-full text-left rtl:text-right p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-emerald-500/50 transition cursor-pointer"
            >
              <div className="text-sm font-bold text-white">
                {t('txEditScopeThisOnlyTitle')}
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                {t('txEditScopeThisOnlyDesc')}
              </div>
            </button>

            {pendingTxRecurringScope.action === 'disable_rule' ? (
              <button
                type="button"
                onClick={() => confirmTxRecurringScope('disable')}
                className="w-full text-left rtl:text-right p-3 rounded-2xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 transition cursor-pointer"
              >
                <div className="text-sm font-bold text-red-200">
                  {t('txEditDisableRecurringTitle')}
                </div>
                <div className="text-[11px] text-zinc-300 mt-0.5">
                  {t('txEditDisableRecurringDesc')}
                </div>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => confirmTxRecurringScope('future')}
                  className="w-full text-left rtl:text-right p-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-blue-500/50 transition cursor-pointer"
                >
                  <div className="text-sm font-bold text-white">
                    {isArabic ? 'القاعدة للمعاملات القادمة فقط' : 'Rule template (future only)'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {isArabic
                      ? 'تحديث هذه المعاملة وقالب القاعدة للقادم دون لمس المعاملات المسجلة سابقاً.'
                      : 'Updates this transaction and the rule template; other past transactions stay untouched.'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => confirmTxRecurringScope('all')}
                  className="w-full text-left rtl:text-right p-3 rounded-2xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/40 transition cursor-pointer"
                >
                  <div className="text-sm font-bold text-blue-200">
                    {isArabic ? 'القاعدة وجميع المعاملات السابقة والقادمة' : 'Rule + past & future occurrences'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {isArabic
                      ? `تحديث القاعدة وجميع المعاملات المولّدة منها (${linkedPastCount}) مع إعادة حساب الأرصدة.`
                      : `Updates the rule and all ${linkedPastCount} generated transaction(s) with recalculated balances.`}
                  </div>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setPendingTxRecurringScope(null)}
              className="w-full py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer"
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
    </div>

      {/* Full-Screen Category Directory Modal with Search & Create (rendered outside backdrop to prevent event bubbling) */}
      <CategoryDirectoryModal
        isOpen={showCategoryDirectory}
        onClose={() => setShowCategoryDirectory(false)}
        selectedCategoryId={categoryId}
        initialType={type === 'income' ? 'income' : 'expense'}
        onSelectCategory={(cat) => {
          setCategoryId(cat.id);
          if (type === 'income' && (cat.name.toLowerCase().includes('salary') || cat.name.includes('راتب') || cat.name.includes('مرتب'))) {
            setIsSalary(true);
          }
          if (type === 'expense' && !userManuallyPickedPoolRef.current && cat.smartBudgetLinked && cat.smartBudgetPool) {
            setBudgetPool(normalizeExpenseBudgetPool(cat.smartBudgetPool, true));
          }
          setShowCategoryDirectory(false);
        }}
      />

      {/* In-Modal Camera Scanner Overlay */}
      {!isSharedMode && (
        <CameraTransactionScannerModal
          isOpen={isInlineCameraOpen}
          onClose={() => setIsInlineCameraOpen(false)}
          onOpenPrefilledTransaction={() => {}}
          onReturnScanResult={handleInlineCameraScanResult}
        />
      )}

      {/* Existing Transaction Data Conflict Prompt after In-Modal Scan */}
      {pendingInModalScanConflict && (
        <div
          className="fixed inset-0 z-[320] flex items-end sm:items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-2xl p-4 space-y-3 text-[var(--text-primary)]">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-extrabold">
                  {t('txCamConflictTitle')}
                </h4>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {isArabic
                    ? `تم التعرف على: "${pendingInModalScanConflict.description || (pendingInModalScanConflict.productItem?.name || '')}"${pendingInModalScanConflict.amount && pendingInModalScanConflict.amount > 0 ? ` — ${formatCurrency(pendingInModalScanConflict.amount, currencySymbol, settings.language)}` : ''}.`
                    : `Scanned: "${pendingInModalScanConflict.description || (pendingInModalScanConflict.productItem?.name || '')}"${pendingInModalScanConflict.amount && pendingInModalScanConflict.amount > 0 ? ` — ${formatCurrency(pendingInModalScanConflict.amount, currencySymbol, settings.language)}` : ''}.`}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  applyInlineCameraDraft(pendingInModalScanConflict, 'replace');
                  setPendingInModalScanConflict(null);
                }}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold text-start cursor-pointer active:scale-[0.98]"
              >
                <div>{t('txCamReplaceAllBtn')}</div>
                <div className="text-[10px] font-medium opacity-85 mt-0.5">
                  {isArabic
                    ? 'تحديث السعر واسم المنتج والفئة بالبيانات الجديدة'
                    : 'Replace amount, product name, and matched category'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  applyInlineCameraDraft(pendingInModalScanConflict, 'amount_only');
                  setPendingInModalScanConflict(null);
                }}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-extrabold text-start cursor-pointer active:scale-[0.98]"
              >
                <div>{t('txCamAmountOnlyBtn')}</div>
                <div className="text-[10px] text-[var(--text-secondary)] font-medium mt-0.5">
                  {isArabic
                    ? 'تحديث المبلغ فقط مع الإبقاء على الوصف والفئة والحساب الحالي'
                    : 'Update amount only while keeping current description, category, and accounts'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPendingInModalScanConflict(null)}
                className="w-full min-h-[44px] rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
              >
                {t('cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
