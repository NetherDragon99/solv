import { TransferBadge } from './TransferBadge';
import React, { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { navigateBack } from '../context/NavigationContext';
import { X, Trash2, Edit3, ArrowRight, Share2, RefreshCw, ReceiptText, HandCoins } from 'lucide-react';
import { getHistoricalBalance, getTransferHistoricalBalances } from '../utils/balanceEngine';
import { formatCurrency, formatFullDateTime, isManualAdjustment } from '../utils/dateCycle';
import { getTransactionDebtEntries } from '../utils/debts';

export const TransactionDetailsModal: React.FC = () => {
  const {
    viewingTx,
    closeTxDetailsModal,
    openEditTxModal,
    deleteTransaction,
    accounts,
    transactions,
    recurringTransactions,
    openEditRecurringModal,
    setIsRecurringModalOpen,
    settings,
    showConfirm,
    openShareModal,
    openBillSplit,
    openAddTxModalWithDebt,
    t,
  } = useApp();

  const [isClosing, setIsClosing] = React.useState(false);

  const handleAnimatedClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      closeTxDetailsModal();
    }, 180);
  };

  const account = useMemo(() => {
    if (!viewingTx) return undefined;
    return accounts.find((a) => a.id === viewingTx.accountId);
  }, [viewingTx, accounts]);

  const toAccount = useMemo(() => {
    if (!viewingTx || !viewingTx.toAccountId) return undefined;
    return accounts.find((a) => a.id === viewingTx.toAccountId);
  }, [viewingTx, accounts]);

  const historicalBalances = useMemo(() => {
    if (!viewingTx || !account) return null;
    return getHistoricalBalance(viewingTx.id, account, transactions);
  }, [viewingTx, account, transactions]);

  const transferBalances = useMemo(() => {
    if (!viewingTx || viewingTx.type !== 'transfer' || !account || !toAccount) return null;
    return getTransferHistoricalBalances(viewingTx, accounts, transactions);
  }, [viewingTx, account, toAccount, accounts, transactions]);

  if (!viewingTx) return null;

  const handleDelete = async () => {
    const confirmed = await showConfirm({
      title: settings.language === 'ar' ? 'حذف المعاملة' : 'Delete Transaction',
      message: t('confirmDeleteTransaction'),
      confirmText: settings.language === 'ar' ? 'حذف' : 'Delete',
      isDanger: true,
    });
    if (confirmed) {
      deleteTransaction(viewingTx.id);
      handleAnimatedClose();
    }
  };

  const handleEdit = () => {
    const txToEdit = viewingTx;
    handleAnimatedClose();
    setTimeout(() => {
      openEditTxModal(txToEdit);
    }, 190);
  };

  const currencySymbol = settings.currencySymbol || '£';
  const isTransfer = viewingTx.type === 'transfer';
  const isAdjustment = Boolean(viewingTx.isAdjustment || isManualAdjustment(viewingTx));

  const prevBalance =
    viewingTx.balanceBefore !== undefined
      ? viewingTx.balanceBefore
      : historicalBalances?.balanceBefore ?? 0;

  const newBalance =
    viewingTx.balanceAfter !== undefined
      ? viewingTx.balanceAfter
      : historicalBalances?.balanceAfter ?? (account?.balance ?? 0);

  const delta =
    viewingTx.delta !== undefined
      ? viewingTx.delta
      : viewingTx.type === 'income'
      ? viewingTx.amount
      : -viewingTx.amount;

  const isDeltaPositive = delta > 0;
  const isDeltaZero = Math.abs(delta) < 0.001;

  return (
    <div
      onClick={handleAnimatedClose}
      onTouchMove={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[80] flex items-end sm:items-center landscape:items-center justify-center bg-black/60 backdrop-blur-md p-0 sm:p-4 landscape:p-2 overflow-y-auto overscroll-contain transition-all duration-200 ${
        isClosing ? 'modal-backdrop-closing' : 'modal-backdrop-anim'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md max-h-[92dvh] my-auto flex flex-col rounded-t-3xl sm:rounded-3xl landscape:rounded-3xl bg-zinc-950/95 backdrop-blur-2xl border border-zinc-800/80 shadow-2xl p-6 landscape:p-4 text-white space-y-6 landscape:space-y-4 overflow-y-auto transition-all duration-200 ${
          isClosing ? 'modal-container-closing' : 'modal-container-anim'
        }`}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
          <h3 className="text-base font-bold text-zinc-300">{t('transactionDetails')}</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const tx = viewingTx;
                handleAnimatedClose();
                setTimeout(() => {
                  openShareModal({ transactions: [tx] });
                }, 190);
              }}
              className="p-1.5 rounded-xl hover:bg-zinc-800 text-purple-400 hover:text-purple-300 transition cursor-pointer"
              title="Share Transaction"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleAnimatedClose}
              className="p-1 rounded-full text-zinc-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Big Icon & Main Info */}
        <div className="flex flex-col items-center text-center space-y-2">
          {isTransfer ? (
            <div className="p-1.5 rounded-2xl bg-zinc-900/90 border border-zinc-800 shadow-lg">
              <TransferBadge
                fromIcon={viewingTx.fromAccountIcon || account?.icon}
                fromName={viewingTx.fromAccountName || account?.name}
                fromColor={account?.color}
                toIcon={viewingTx.toAccountIcon || toAccount?.icon}
                toName={viewingTx.toAccountName || toAccount?.name}
                toColor={toAccount?.color}
                size="md"
              />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-3xl shadow-lg">
              {isAdjustment ? '⚙️' : viewingTx.categoryIcon || '💵'}
            </div>
          )}
          <div>
            <h4 className="text-xl font-bold text-white break-words whitespace-pre-wrap">
              {isAdjustment
                ? (settings.language === 'ar' ? 'تعديل رصيد يدوي' : 'Manual Balance Adjustment')
                : isTransfer
                ? (settings.language === 'ar'
                    ? `من ${viewingTx.fromAccountName || account?.name || 'حساب'} إلى ${viewingTx.toAccountName || toAccount?.name || 'حساب'}`
                    : `From ${viewingTx.fromAccountName || account?.name || 'Account'} → To ${viewingTx.toAccountName || toAccount?.name || 'Account'}`)
                : viewingTx.description || viewingTx.categoryName || 'Transaction'}
            </h4>
            <p className="text-xs text-zinc-400 mt-0.5">
              {formatFullDateTime(viewingTx.date, viewingTx.time, settings.language)}
            </p>
          </div>

          {/* Account indicator */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800/80 text-xs font-medium text-zinc-300">
              {isTransfer ? (
                <span className="flex items-center gap-1.5">
                  <span>{account?.icon} {account?.name}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-blue-400" />
                  <span>{toAccount?.icon} {toAccount?.name}</span>
                </span>
              ) : (
                <span>{account?.icon} {account?.name}</span>
              )}
            </div>

            {Boolean(viewingTx.isFromRecurring || viewingTx.recurringRuleId) && (
              <button
                type="button"
                onClick={() => {
                  closeTxDetailsModal();
                  const rule = viewingTx.recurringRuleId
                    ? recurringTransactions.find((r) => r.id === viewingTx.recurringRuleId)
                    : undefined;
                  if (rule) {
                    openEditRecurringModal(rule);
                  } else {
                    setIsRecurringModalOpen(true);
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-semibold text-amber-300 shadow-sm shadow-amber-950/40 transition active:scale-95 cursor-pointer group"
                title={settings.language === 'ar' ? 'عرض وإدارة القاعدة المتكررة' : 'View & manage recurring rule'}
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0 group-hover:rotate-180 transition-transform duration-500" />
                <span>
                  {settings.language === 'ar' ? 'معاملة متكررة تلقائياً' : 'Automated Recurring Transaction'}
                </span>
                <span className="text-[10px] text-amber-400 underline underline-offset-2 ml-1 rtl:mr-1 rtl:ml-0 font-normal">
                  {settings.language === 'ar' ? 'إدارة' : 'Manage'}
                </span>
              </button>
            )}

            {isTransfer && Boolean(viewingTx.transferFee && viewingTx.transferFee > 0) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-xs font-mono font-bold text-amber-300">
                <span>
                  {t('transferFeeBadgeLabel').replace(
                    '{fee}',
                    formatCurrency(viewingTx.transferFee!, currencySymbol, settings.language)
                  )}
                </span>
              </span>
            )}
          </div>

          {Boolean(viewingTx.feeOfTransferId) && (
            <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-300">
              {t('linkedTransferFeeNotice').replace('{date}', viewingTx.date)}
            </div>
          )}
        </div>

        {/* Balance Breakdown: Dual-Account Breakdown for Transfers, Single-Account 3-Box for Income/Expense */}
        {isAdjustment ? (
          <div className="p-4 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-3">
            <div className="text-xs font-bold text-zinc-400 uppercase tracking-wider pb-1 border-b border-zinc-800/60">
              {settings.language === 'ar' ? 'تفاصيل تعديل الرصيد' : 'Balance Adjustment Breakdown'}
            </div>

            {/* Row 1: Previous Balance */}
            <div className="flex items-center justify-between py-2 border-b border-zinc-800/50">
              <div className="text-xs text-zinc-300">
                <span className="font-semibold">{settings.language === 'ar' ? 'الرصيد السابق' : 'Previous Balance'}</span>
                <span className="text-[10px] text-zinc-500 ms-1.5">({settings.language === 'ar' ? 'Previous Balance' : 'الرصيد السابق'})</span>
              </div>
              <span className="text-sm font-mono font-bold text-zinc-200">
                {formatCurrency(prevBalance, currencySymbol, settings.language)}
              </span>
            </div>

            {/* Row 2: New Balance */}
            <div className="flex items-center justify-between py-2 border-b border-zinc-800/50">
              <div className="text-xs text-zinc-300">
                <span className="font-semibold">{settings.language === 'ar' ? 'الرصيد الجديد' : 'New Balance'}</span>
                <span className="text-[10px] text-zinc-500 ms-1.5">({settings.language === 'ar' ? 'New Balance' : 'الرصيد الجديد'})</span>
              </div>
              <span className="text-sm font-mono font-black text-white">
                {formatCurrency(newBalance, currencySymbol, settings.language)}
              </span>
            </div>

            {/* Row 3: Net Change */}
            <div className="flex items-center justify-between py-2">
              <div className="text-xs text-zinc-300">
                <span className="font-semibold">{settings.language === 'ar' ? 'صافي التغيير' : 'Net Change'}</span>
                <span className="text-[10px] text-zinc-500 ms-1.5">({settings.language === 'ar' ? 'Net Change' : 'صافي التغيير'})</span>
              </div>
              <span
                className={`text-sm font-mono font-bold ${
                  isDeltaPositive
                    ? 'text-emerald-400'
                    : isDeltaZero
                    ? 'text-zinc-400'
                    : 'text-red-400'
                }`}
              >
                {isDeltaPositive ? '+' : isDeltaZero ? '' : '-'}
                {formatCurrency(Math.abs(delta), currencySymbol, settings.language)}
              </span>
            </div>
          </div>
        ) : isTransfer && transferBalances ? (
          <div className="space-y-3">
            {/* Source Account (From) Card */}
            <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-base">{transferBalances.fromAccountIcon}</span>
                  <span className="text-xs font-bold text-white truncate max-w-[150px]">
                    {transferBalances.fromAccountName}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                    {settings.language === 'ar' ? 'المحول منه' : 'Source'}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-red-400">
                  -{formatCurrency(
                    transferBalances.amount + (viewingTx.transferFee && viewingTx.transferFee > 0 ? viewingTx.transferFee : 0),
                    currencySymbol,
                    settings.language
                  )}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/60 text-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 block tracking-wider">
                    {t('balanceBefore')}
                  </span>
                  <span className="text-xs font-mono font-bold text-zinc-200 mt-0.5 block truncate">
                    {formatCurrency(transferBalances.fromBalanceBefore, currencySymbol, settings.language)}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/60 text-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 block tracking-wider">
                    {t('balanceAfter')}
                  </span>
                  <span className="text-xs font-mono font-bold text-red-400 mt-0.5 block truncate">
                    {formatCurrency(transferBalances.fromBalanceAfter, currencySymbol, settings.language)}
                  </span>
                </div>
              </div>
            </div>

            {/* Destination Account (To) Card */}
            <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-base">{transferBalances.toAccountIcon}</span>
                  <span className="text-xs font-bold text-white truncate max-w-[150px]">
                    {transferBalances.toAccountName}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                    {settings.language === 'ar' ? 'المحول إليه' : 'Destination'}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  +{formatCurrency(transferBalances.amount, currencySymbol, settings.language)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/60 text-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 block tracking-wider">
                    {t('balanceBefore')}
                  </span>
                  <span className="text-xs font-mono font-bold text-zinc-200 mt-0.5 block truncate">
                    {formatCurrency(transferBalances.toBalanceBefore, currencySymbol, settings.language)}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/60 text-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 block tracking-wider">
                    {t('balanceAfter')}
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-400 mt-0.5 block truncate">
                    {formatCurrency(transferBalances.toBalanceAfter, currencySymbol, settings.language)}
                  </span>
                </div>
              </div>
            </div>

            {Boolean(viewingTx.transferFee && viewingTx.transferFee > 0) && (
              <div className="p-3 rounded-2xl bg-amber-950/20 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-200 font-medium">
                  {t('parentTransferFeeBreakdown')}
                </span>
                <span className="font-mono font-bold text-amber-300 shrink-0">
                  -{formatCurrency(viewingTx.transferFee!, currencySymbol, settings.language)}
                </span>
              </div>
            )}
          </div>
        ) : (
          historicalBalances && (
            <div className="space-y-3">
              {/* Optional Tax / Extra Fee Breakdown Card */}
              {Boolean(viewingTx.taxAmount && viewingTx.taxAmount > 0) && (
                <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-2">
                  <div className="text-[11px] font-bold text-zinc-300 flex items-center justify-between">
                    <span>{t('taxExtraFeeLabel')}</span>
                    <span className="font-mono text-amber-300 font-bold">
                      +{formatCurrency(viewingTx.taxAmount!, currencySymbol, settings.language)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center font-mono pt-1">
                    <div className="p-2 rounded-xl bg-zinc-950/80 border border-zinc-800/60">
                      <span className="text-[9px] uppercase font-bold text-zinc-400 block font-sans truncate">
                        {t('amountBeforeTax')}
                      </span>
                      <span className="text-xs font-bold text-zinc-200 mt-0.5 block truncate">
                        {formatCurrency(viewingTx.amount, currencySymbol, settings.language)}
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30">
                      <span className="text-[9px] uppercase font-bold text-amber-300/80 block font-sans truncate">
                        {t('taxAmount')}
                      </span>
                      <span className="text-xs font-bold text-amber-300 mt-0.5 block truncate">
                        +{formatCurrency(viewingTx.taxAmount!, currencySymbol, settings.language)}
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                      <span className="text-[9px] uppercase font-bold text-emerald-300/80 block font-sans truncate">
                        {t('totalAfterTax')}
                      </span>
                      <span className="text-xs font-bold text-emerald-300 mt-0.5 block truncate">
                        {formatCurrency(viewingTx.amount + viewingTx.taxAmount!, currencySymbol, settings.language)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {/* Balance Before */}
                <div className="p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 text-center flex flex-col justify-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
                    {t('balanceBefore')}
                  </span>
                  <span className="text-xs font-mono font-bold text-zinc-200 mt-1 truncate">
                    {formatCurrency(historicalBalances.balanceBefore, currencySymbol, settings.language)}
                  </span>
                </div>

                {/* Transaction Amount / Total */}
                <div className="p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 text-center flex flex-col justify-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider truncate">
                    {viewingTx.taxAmount && viewingTx.taxAmount > 0 ? t('totalAfterTax') : t('transactionAmount')}
                  </span>
                  <span
                    className={`text-xs font-mono font-black mt-1 truncate ${
                      viewingTx.type === 'income'
                        ? 'text-emerald-400'
                        : viewingTx.type === 'expense'
                        ? 'text-red-400'
                        : 'text-blue-400'
                    }`}
                  >
                    {viewingTx.type === 'income' ? '+' : viewingTx.type === 'expense' ? '-' : ''}
                    {formatCurrency(
                      viewingTx.amount + (viewingTx.taxAmount && viewingTx.taxAmount > 0 ? viewingTx.taxAmount : 0),
                      currencySymbol,
                      settings.language
                    )}
                  </span>
                </div>

                {/* Balance After */}
                <div className="p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 text-center flex flex-col justify-center">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
                    {t('balanceAfter')}
                  </span>
                  <span className="text-xs font-mono font-bold text-white mt-1 truncate">
                    {formatCurrency(historicalBalances.balanceAfter, currencySymbol, settings.language)}
                  </span>
                </div>
              </div>
            </div>
          )
        )}

        {/* Full Multiline Note Display in Details View */}
        {Boolean(viewingTx.description && viewingTx.description.trim() !== '') && (
          <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-1.5 text-left rtl:text-right">
            <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider block">
              {t('addNotes')}
            </span>
            <p className="text-sm text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
              {viewingTx.description}
            </p>
          </div>
        )}

        {/* Debt / Loan / Settlement Breakdown */}
        {(viewingTx.debtDirection || viewingTx.isDebtSettlement) && (
          <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 space-y-2.5 text-start">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/70">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <HandCoins className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{t('debtToggleTitle')}</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  viewingTx.isDebtSettlement
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35'
                    : viewingTx.debtDirection === 'lent'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                }`}
              >
                {viewingTx.isDebtSettlement
                  ? t('debtModeSettle')
                  : viewingTx.debtDirection === 'lent'
                  ? t('debtModeLent')
                  : t('debtModeBorrowed')}
              </span>
            </div>

            {viewingTx.debtDirection && (() => {
              const entries = getTransactionDebtEntries(viewingTx);
              const linkedSettlements = transactions.filter(
                (st) =>
                  st.isDebtSettlement &&
                  Array.isArray(st.settlementAllocations) &&
                  st.settlementAllocations.some((a) => a.debtTxId === viewingTx.id)
              );
              return (
                <div className="space-y-2">
                  {entries.map((entry) => {
                    const settled = Math.max(0, entry.amount - entry.remainingAmount);
                    const pct = entry.amount > 0 ? Math.min(100, (settled / entry.amount) * 100) : 0;
                    const isSettled = entry.remainingAmount <= 0.009;
                    return (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-xl bg-zinc-950/75 border border-zinc-800/70 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span dir="auto" className="font-bold text-white truncate">
                            {entry.personName}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              isSettled
                                ? 'text-zinc-400'
                                : viewingTx.debtDirection === 'lent'
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {isSettled
                              ? t('debtSettledBadge')
                              : t('debtRemainingShort').replace(
                                  '{amount}',
                                  formatCurrency(entry.remainingAmount, currencySymbol, settings.language)
                                )}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono tabular-nums">
                          <span>
                            {settings.language === 'ar' ? 'الأصل:' : 'Original:'}{' '}
                            {formatCurrency(entry.amount, currencySymbol, settings.language)}
                          </span>
                          {settled > 0.009 && (
                            <span className="text-sky-300">
                              {settings.language === 'ar' ? 'المسدّد:' : 'Settled:'}{' '}
                              {formatCurrency(settled, currencySymbol, settings.language)}
                            </span>
                          )}
                        </div>
                        {entry.amount > 0 && settled > 0.009 && (
                          <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                viewingTx.debtDirection === 'lent' ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                        {!isSettled && entry.remainingAmount > 0.009 && (
                          <button
                            type="button"
                            onClick={() => {
                              const debtTxId = viewingTx.id;
                              const direction = viewingTx.debtDirection!;
                              const entryId = entry.id;
                              const rem = entry.remainingAmount;
                              handleAnimatedClose();
                              setTimeout(() => {
                                openAddTxModalWithDebt?.({
                                  enabled: true,
                                  direction,
                                  isSettlement: true,
                                  suggestedAmount: rem,
                                  preselectedDebts: [{ debtTxId, debtEntryId: entryId }],
                                });
                              }, 190);
                            }}
                            className="w-full py-1.5 mt-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[11px] font-bold cursor-pointer active:scale-[0.98] transition"
                          >
                            {t('debtModeSettle')} ({formatCurrency(entry.remainingAmount, currencySymbol, settings.language)})
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {linkedSettlements.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                        {settings.language === 'ar' ? 'سجل التسويات المرتبطة' : 'Settlement History'}
                      </div>
                      {linkedSettlements.map((st) => {
                        const appliedForTx = (st.settlementAllocations || [])
                          .filter((a) => a.debtTxId === viewingTx.id)
                          .reduce((sum, a) => sum + (a.appliedAmount || 0), 0);
                        return (
                          <div
                            key={st.id}
                            className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-zinc-950/60 border border-zinc-800/60 text-zinc-300"
                          >
                            <span>{st.date}{st.description ? ` · ${st.description}` : ''}</span>
                            <span className="font-mono font-bold text-sky-300 tabular-nums">
                              {formatCurrency(appliedForTx, currencySymbol, settings.language)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {viewingTx.isDebtSettlement &&
              Array.isArray(viewingTx.settlementAllocations) &&
              viewingTx.settlementAllocations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-zinc-400 font-medium">
                    {t('debtDistributionPreview')}
                  </div>
                  {viewingTx.settlementAllocations.map((alloc, idx) => {
                    const sourceDebt = transactions.find((tItem) => tItem.id === alloc.debtTxId);
                    const matchedEntry = sourceDebt
                      ? getTransactionDebtEntries(sourceDebt).find((e) => e.id === alloc.debtEntryId)
                      : undefined;
                    const label =
                      matchedEntry?.personName ||
                      sourceDebt?.description ||
                      sourceDebt?.categoryName ||
                      alloc.debtTxId;
                    return (
                      <div
                        key={`${alloc.debtTxId}-${alloc.debtEntryId || idx}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-zinc-950/75 border border-zinc-800/70 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[9px] font-bold shrink-0">
                            #{idx + 1}
                          </span>
                          <span dir="auto" className="font-semibold text-white truncate">
                            {label}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-emerald-400 shrink-0 tabular-nums">
                          {formatCurrency(alloc.appliedAmount, currencySymbol, settings.language)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
          </div>
        )}

        {/* Linked Bill Split Shortcut (Reopen collaborative bill page) */}
        {viewingTx.billSplit?.id && (
          <button
            type="button"
            onClick={() => {
              const billId = viewingTx.billSplit!.id;
              handleAnimatedClose();
              setTimeout(() => {
                openBillSplit(billId);
              }, 190);
            }}
            className="w-full flex items-center justify-between gap-3 p-3.5 min-h-[48px] rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition cursor-pointer active:scale-[0.98]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ReceiptText className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0 text-start">
                <div className="text-xs font-extrabold text-emerald-200 truncate">
                  {t('billOpenFromTransaction')}
                </div>
                <div dir="auto" className="text-[11px] text-zinc-300 truncate">
                  {viewingTx.billSplit.title}
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-emerald-400 rtl:rotate-180 shrink-0" />
          </button>
        )}

        {/* Action Buttons at Bottom */}
        <div className="flex gap-3 pt-2">
          {/* Delete Button (Red) */}
          <button
            type="button"
            onClick={handleDelete}
            className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-red-600/20 hover:bg-red-600/30 text-red-400 border border-red-500/30 text-sm font-semibold active:scale-95 transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t('deleteTransaction')}</span>
          </button>

          {/* Edit Button (Blue) - Available for all transactions including initial/adjustment */}
          <button
            type="button"
            onClick={handleEdit}
            className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold active:scale-95 shadow-lg shadow-blue-900/30 transition cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            <span>{t('editTransaction')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
