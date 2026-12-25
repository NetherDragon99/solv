import React, { memo } from 'react';
import { ArrowLeftRight, ArrowRight, Check, RefreshCw, Trash2 } from 'lucide-react';
import { Account, Transaction } from '../types';
import { formatCurrency } from '../utils/dateCycle';

export interface TransferCardProps {
  transaction: Transaction;
  fromAccount?: Account;
  toAccount?: Account;
  fromName?: string;
  toName?: string;
  fromIcon?: string;
  toIcon?: string;
  fromColor?: string;
  toColor?: string;
  currencySymbol?: string;
  language?: 'ar' | 'en';
  isSelected?: boolean;
  isMultiSelect?: boolean;
  timeFormatted?: string;
  historicalBalances?: {
    fromBalanceBefore?: number;
    fromBalanceAfter?: number;
    toBalanceBefore?: number;
    toBalanceAfter?: number;
    fromAccountName?: string;
    fromAccountIcon?: string;
    toAccountName?: string;
    toAccountIcon?: string;
  } | null;
  authorBadge?: React.ReactNode;
  canEdit?: boolean;
  onDeleteClick?: (tx: Transaction, title: string, icon?: string) => void;
  handlers?: any;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  className?: string;
}

function renderAccountIcon(icon?: string, name?: string, color?: string, defaultLetter = 'A') {
  const trimmedIcon = (icon || '').trim();
  if (trimmedIcon) {
    return (
      <span
        className="transfer-account-badge w-5 h-5 sm:w-6 sm:h-6 rounded-lg flex items-center justify-center text-xs shrink-0 select-none leading-none"
        style={color ? { borderColor: `${color}88` } : undefined}
      >
        {trimmedIcon}
      </span>
    );
  }
  const letter = (name || defaultLetter).trim().charAt(0).toUpperCase() || defaultLetter;
  return (
    <span
      className="transfer-account-badge w-5 h-5 sm:w-6 sm:h-6 rounded-lg flex items-center justify-center text-[10px] sm:text-[11px] font-bold shrink-0 select-none leading-none"
      style={color ? { borderColor: `${color}88` } : undefined}
    >
      {letter}
    </span>
  );
}

function getTransferPoolTag(
  tx: Transaction,
  isArabic: boolean
): { label: string; className: string } | null {
  const pool = tx.budgetPool;
  if (pool === 'savings' || (!pool && tx.isSavingsAllocation)) {
    return {
      label: isArabic ? 'تحويش' : 'Savings',
      className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    };
  }
  if (pool === 'fixed') {
    return {
      label: isArabic ? 'التزامات' : 'Fixed',
      className: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
    };
  }
  if (pool === 'outings') {
    return {
      label: isArabic ? 'خروجات' : 'Outings',
      className: 'bg-purple-500/15 text-purple-400 border-purple-500/35',
    };
  }
  if (pool === 'oneoff') {
    return {
      label: isArabic ? 'مرة واحدة' : 'One-Off',
      className: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/35',
    };
  }
  return null;
}

const TransferCardBase: React.FC<TransferCardProps> = ({
  transaction,
  fromAccount,
  toAccount,
  fromName,
  toName,
  fromIcon,
  toIcon,
  fromColor,
  toColor,
  currencySymbol = '£',
  language = 'ar',
  isSelected = false,
  isMultiSelect = false,
  timeFormatted = '',
  historicalBalances,
  authorBadge,
  canEdit = false,
  onDeleteClick,
  handlers,
  onClick,
  onContextMenu,
  className = '',
}) => {
  const isArabic = language === 'ar';

  const effectiveFromName =
    fromName ||
    fromAccount?.name ||
    transaction.fromAccountName ||
    (isArabic ? 'حساب' : 'Account');

  const effectiveToName =
    toName ||
    toAccount?.name ||
    transaction.toAccountName ||
    (isArabic ? 'حساب' : 'Account');

  const effectiveFromIcon = fromIcon || fromAccount?.icon || transaction.fromAccountIcon;
  const effectiveToIcon = toIcon || toAccount?.icon || transaction.toAccountIcon;
  const effectiveFromColor = fromColor || fromAccount?.color;
  const effectiveToColor = toColor || toAccount?.color;

  const defaultTransferLabel = isArabic ? 'تحويل بين الحسابات' : 'Account Transfer';
  const shortTransferBadge = isArabic ? 'تحويل' : 'Transfer';
  const trimmedDescription = (transaction.description || '').trim();
  const hasCustomDescription = trimmedDescription.length > 0;
  const primaryTitle = hasCustomDescription ? trimmedDescription : defaultTransferLabel;

  const transferTitle = isArabic
    ? `من ${effectiveFromName} إلى ${effectiveToName}`
    : `From ${effectiveFromName} → To ${effectiveToName}`;

  const poolTag = getTransferPoolTag(transaction, isArabic);

  // Dual Historical Balances resolution: check prop first, then transaction fields
  const fromBalBefore = historicalBalances?.fromBalanceBefore ?? transaction.fromBalanceBefore;
  const fromBalAfter = historicalBalances?.fromBalanceAfter ?? transaction.fromBalanceAfter;
  const toBalBefore = historicalBalances?.toBalanceBefore ?? transaction.toBalanceBefore;
  const toBalAfter = historicalBalances?.toBalanceAfter ?? transaction.toBalanceAfter;
  const fromAccIcon = historicalBalances?.fromAccountIcon || effectiveFromIcon || '🏦';
  const toAccIcon = historicalBalances?.toAccountIcon || effectiveToIcon || '🏦';
  const fromAccName = historicalBalances?.fromAccountName || effectiveFromName;
  const toAccName = historicalBalances?.toAccountName || effectiveToName;

  const hasDualBalances =
    (fromBalBefore !== undefined && fromBalAfter !== undefined) ||
    (toBalBefore !== undefined && toBalAfter !== undefined);

  const metaTimeOrDate = timeFormatted || transaction.date || '';

  return (
    <div
      {...handlers}
      onClick={(e) => {
        if (handlers?.onClick) {
          handlers.onClick(e);
        } else if (onClick) {
          onClick();
        }
      }}
      onContextMenu={(e) => {
        if (onContextMenu) {
          onContextMenu(e);
        } else if (handlers?.onContextMenu) {
          handlers.onContextMenu(e);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (handlers?.onClick) {
            handlers.onClick(e);
          } else if (onClick) {
            onClick();
          }
        }
      }}
      role="button"
      tabIndex={0}
      className={`tx-row-perf relative overflow-hidden flex flex-col p-3 sm:p-3.5 ps-3.5 sm:ps-4 rounded-2xl border transition-colors cursor-pointer group select-none ${
        isSelected
          ? 'bg-emerald-950/35 border-emerald-500/80 shadow-md shadow-emerald-950/50'
          : 'transfer-card active:scale-[0.99]'
      } ${className}`}
    >
      {/* Subtle Leading Accent Bar for Instant Visual Recognition */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 start-0 w-[3.5px] ${
          isSelected ? 'bg-emerald-500' : 'transfer-card-accent'
        }`}
      />

      {/* Row 1: Prominent 44x44 Transfer Icon + Title/Metadata + Amount */}
      <div className="flex items-center justify-between gap-2.5 w-full">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Multi-Select Checkbox */}
          {isMultiSelect && (
            <div className="shrink-0 flex items-center">
              <div
                className={`w-5 h-5 rounded-lg flex items-center justify-center transition-colors border ${
                  isSelected
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-zinc-950 border-zinc-700 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </div>
            </div>
          )}

          {/* Large 44x44 Leading Icon Tile — Exact Scale Alignment with Expense/Income Cards */}
          <div className="transfer-card-icon w-11 h-11 rounded-2xl flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-5 h-5 stroke-[2.25]" />
          </div>

          {/* Center Title, Badges & Time */}
          <div className="min-w-0 flex-1 text-start">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="text-sm font-bold text-white line-clamp-1 break-words group-hover:text-sky-300 transition-colors">
                {primaryTitle}
              </span>

              {hasCustomDescription && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-400/30 shrink-0">
                  {shortTransferBadge}
                </span>
              )}

              {poolTag && (
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${poolTag.className}`}
                >
                  {poolTag.label}
                </span>
              )}

              {Boolean(transaction.isFromRecurring || transaction.recurringRuleId) && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0"
                  title={isArabic ? 'معاملة متكررة تلقائياً' : 'Automated Recurring'}
                >
                  <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                  <span className="text-[9px]">{isArabic ? 'دورية' : 'Recurring'}</span>
                </span>
              )}
            </div>

            <div className="mt-0.5 text-xs text-zinc-400 flex items-center gap-1.5 flex-wrap min-w-0">
              {metaTimeOrDate && (
                <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                  {metaTimeOrDate}
                </span>
              )}
              {authorBadge}
            </div>
          </div>
        </div>

        {/* End Section: Formatted Transfer Amount (Always 100% Visible) + Optional Delete */}
        <div className="flex flex-col items-end shrink-0 text-end ps-1">
          <div className="flex items-center gap-1.5">
            <div className="text-sm sm:text-base font-mono tabular-nums font-bold text-sky-400 shrink-0 min-w-fit">
              {formatCurrency(transaction.amount, currencySymbol, isArabic ? 'ar' : 'en')}
            </div>

            {canEdit && onDeleteClick && !isMultiSelect && (
              <button
                type="button"
                onTouchStart={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteClick(transaction, transferTitle, '⇄');
                }}
                className="p-1 rounded-lg hover:bg-red-500/20 text-zinc-500 hover:text-red-400 transition-colors cursor-pointer shrink-0"
                title={isArabic ? 'حذف المعاملة' : 'Delete Transaction'}
                aria-label={isArabic ? 'حذف' : 'Delete'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {Boolean(transaction.transferFee && transaction.transferFee > 0) && (
            <span className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0">
              <span>
                {isArabic
                  ? `+ رسوم: ${formatCurrency(transaction.transferFee!, currencySymbol, 'ar')}`
                  : `+ Fee: ${formatCurrency(transaction.transferFee!, currencySymbol, 'en')}`}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Row 2: Full-Width Transfer Route Strip (Both Accounts Always Clearly Visible) */}
      <div className="transfer-route-strip mt-2.5 p-1.5 rounded-xl flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
        {/* Source Account (From) */}
        <div
          className="transfer-route-from flex items-center gap-1.5 px-2 py-1 rounded-lg min-w-0 flex-1"
          style={effectiveFromColor ? { borderColor: `${effectiveFromColor}66` } : undefined}
          title={effectiveFromName}
        >
          <span className="text-[10px] font-bold text-sky-400 shrink-0">
            {isArabic ? 'من' : 'From'}
          </span>
          {renderAccountIcon(effectiveFromIcon, effectiveFromName, effectiveFromColor, 'S')}
          <span className="text-xs font-semibold text-white truncate min-w-0 leading-tight">
            {effectiveFromName}
          </span>
        </div>

        {/* Directional Arrow Connector (Mirrored Automatically in RTL) */}
        <div
          aria-hidden="true"
          className="transfer-route-arrow w-6 h-6 rounded-full flex items-center justify-center shrink-0 shadow-sm"
        >
          <ArrowRight className="w-3.5 h-3.5 stroke-[2.5] rtl:rotate-180 transition-transform" />
        </div>

        {/* Destination Account (To) */}
        <div
          className="transfer-route-to flex items-center gap-1.5 px-2 py-1 rounded-lg min-w-0 flex-1"
          style={effectiveToColor ? { borderColor: `${effectiveToColor}66` } : undefined}
          title={effectiveToName}
        >
          <span className="text-[10px] font-bold text-emerald-400 shrink-0">
            {isArabic ? 'إلى' : 'To'}
          </span>
          {renderAccountIcon(effectiveToIcon, effectiveToName, effectiveToColor, 'D')}
          <span className="text-xs font-semibold text-white truncate min-w-0 leading-tight">
            {effectiveToName}
          </span>
        </div>
      </div>

      {/* Row 3: Dual Historical Balances (Before → After for Both Accounts) */}
      {hasDualBalances && (
        <div className="mt-2 pt-2 border-t border-sky-500/15 flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10px] font-mono tabular-nums w-full">
          {fromBalBefore !== undefined && fromBalAfter !== undefined && (
            <div className="transfer-balance-chip flex items-center gap-1 px-2 py-0.5 rounded-lg max-w-full min-w-0 break-words">
              <span className="text-xs shrink-0">{fromAccIcon}</span>
              <span className="font-semibold text-zinc-300 truncate max-w-[85px] sm:max-w-[120px]">
                {fromAccName}:
              </span>
              <span className="text-zinc-400">
                {formatCurrency(fromBalBefore, currencySymbol, isArabic ? 'ar' : 'en')}
              </span>
              <span className="text-red-400 font-bold rtl:rotate-180">→</span>
              <span className="font-bold text-red-400">
                {formatCurrency(fromBalAfter, currencySymbol, isArabic ? 'ar' : 'en')}
              </span>
            </div>
          )}

          {toBalBefore !== undefined && toBalAfter !== undefined && (
            <div className="transfer-balance-chip flex items-center gap-1 px-2 py-0.5 rounded-lg max-w-full min-w-0 break-words">
              <span className="text-xs shrink-0">{toAccIcon}</span>
              <span className="font-semibold text-zinc-300 truncate max-w-[85px] sm:max-w-[120px]">
                {toAccName}:
              </span>
              <span className="text-zinc-400">
                {formatCurrency(toBalBefore, currencySymbol, isArabic ? 'ar' : 'en')}
              </span>
              <span className="text-emerald-400 font-bold rtl:rotate-180">→</span>
              <span className="font-bold text-emerald-400">
                {formatCurrency(toBalAfter, currencySymbol, isArabic ? 'ar' : 'en')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const TransferCard = memo(TransferCardBase);
