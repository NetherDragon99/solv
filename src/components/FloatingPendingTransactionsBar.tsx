import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  CheckCheck,
  CheckSquare,
  Pencil,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppContext';
import {
  DeviceSmsMessage,
  markAllPendingSmsRejected,
  markSmsMessageRejected,
  markSmsMessagesRejected,
} from '../utils/smsInboxStore';
import { formatCurrency } from '../utils/dateCycle';
import { isNativeSmsSupported } from '../platform/sms';

interface FloatingPendingTransactionsBarProps {
  pendingItems: DeviceSmsMessage[];
  onAcceptItem: (msg: DeviceSmsMessage) => void;
  onQuickApproveItems: (msgs: DeviceSmsMessage[]) => void;
  onOpenInbox: () => void;
}

export const FloatingPendingTransactionsBar: React.FC<FloatingPendingTransactionsBarProps> = ({
  pendingItems,
  onAcceptItem,
  onQuickApproveItems,
  onOpenInbox,
}) => {
  const { settings, t } = useAppData();
  const isArabic = settings.language === 'ar';
  const currencySymbol = settings.currencySymbol || '£';
  const isNativeAndroid = isNativeSmsSupported();

  const visibleItems = useMemo(
    () =>
      pendingItems.filter(
        (m) =>
          m.status === 'pending_approval' &&
          m.proposal?.isFinancialTransaction &&
          (isNativeAndroid || m.source === 'camera_queue')
      ),
    [pendingItems, isNativeAndroid]
  );

  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    const valid = new Set(visibleItems.map((m) => m.id));
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)));
    if (visibleItems.length <= 1 && isSelecting) {
      setIsSelecting(false);
    }
  }, [visibleItems, isSelecting]);

  if (visibleItems.length === 0) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedItems = visibleItems.filter((m) => selectedIds.includes(m.id));
  const hasMultiple = visibleItems.length > 1;

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      style={{ top: 'max(64px, calc(env(safe-area-inset-top) + 56px))' }}
      className="fixed inset-x-0 z-[100] pointer-events-none px-3 sm:px-5"
    >
      <div className="max-w-3xl mx-auto pointer-events-auto rounded-2xl bg-[var(--bg-secondary)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl p-2.5 space-y-2">
        {/* Top Header Strip with Sequential Count + Batch Controls */}
        <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
          {isNativeAndroid ? (
            <button
              type="button"
              onClick={onOpenInbox}
              className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--accent-primary)] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('smsFloatingPendingTitle')} ({visibleItems.length})
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--accent-primary)]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('smsFloatingPendingTitle')} ({visibleItems.length})
              </span>
            </div>
          )}

          {hasMultiple && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (isSelecting) {
                    setIsSelecting(false);
                    setSelectedIds([]);
                  } else {
                    setIsSelecting(true);
                  }
                }}
                className={`min-h-[30px] px-2.5 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer active:scale-95 transition-colors ${
                  isSelecting
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <CheckSquare className="w-3 h-3" />
                <span>
                  {isSelecting
                    ? isArabic
                      ? 'إلغاء التحديد'
                      : 'Cancel'
                    : isArabic
                    ? 'تحديد'
                    : 'Select'}
                </span>
              </button>

              {!isSelecting ? (
                <>
                  <button
                    type="button"
                    onClick={() => onQuickApproveItems(visibleItems)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[var(--status-success)] text-black text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer active:scale-95"
                  >
                    <CheckCheck className="w-3 h-3" />
                    <span>{isArabic ? 'قبول الكل' : 'Accept All'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => markAllPendingSmsRejected()}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer active:scale-95"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{isArabic ? 'رفض الكل' : 'Reject All'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={selectedItems.length === 0}
                    onClick={() => {
                      onQuickApproveItems(selectedItems);
                      setSelectedIds([]);
                      setIsSelecting(false);
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[var(--status-success)] text-black text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-40"
                  >
                    <Check className="w-3 h-3 stroke-[2.5]" />
                    <span>
                      {isArabic
                        ? `قبول المحدد (${selectedItems.length})`
                        : `Accept (${selectedItems.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedItems.length === 0}
                    onClick={() => {
                      markSmsMessagesRejected(selectedIds);
                      setSelectedIds([]);
                      setIsSelecting(false);
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-40"
                  >
                    <X className="w-3 h-3" />
                    <span>
                      {isArabic
                        ? `رفض (${selectedItems.length})`
                        : `Reject (${selectedItems.length})`}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Sequential Horizontal Snap-Scrollable Cards Row */}
        <div className="flex items-stretch gap-2.5 overflow-x-auto snap-x snap-mandatory pb-0.5 overscroll-contain">
          {visibleItems.map((msg, idx) => {
            const p = msg.proposal!;
            const isIncome = p.type === 'income';
            const isTransfer = p.type === 'transfer';
            const isChecked = selectedIds.includes(msg.id);

            return (
              <div
                key={msg.id}
                onClick={() => {
                  if (isSelecting) toggleSelect(msg.id);
                }}
                style={{ contain: 'layout style' }}
                className={`snap-start shrink-0 w-[290px] sm:w-[330px] rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-colors ${
                  isChecked
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] cursor-pointer'
                    : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {isSelecting && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(msg.id);
                        }}
                        className="shrink-0 text-[var(--accent-primary)] cursor-pointer"
                        aria-label="Select item"
                      >
                        {isChecked ? (
                          <CheckSquare className="w-4.5 h-4.5" />
                        ) : (
                          <Square className="w-4.5 h-4.5 text-[var(--text-tertiary)]" />
                        )}
                      </button>
                    )}

                    {msg.thumbnailDataUrl ? (
                      <img
                        src={msg.thumbnailDataUrl}
                        alt=""
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                        className="w-9 h-9 rounded-lg object-cover shrink-0 border border-[var(--border-subtle)]"
                      />
                    ) : (
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isIncome
                            ? 'bg-[var(--status-success)]/15 text-[var(--status-success)]'
                            : isTransfer
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'bg-[var(--status-danger)]/15 text-[var(--status-danger)]'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDown className="w-4 h-4" />
                        ) : isTransfer ? (
                          <ArrowLeftRight className="w-4 h-4" />
                        ) : (
                          <ArrowUp className="w-4 h-4" />
                        )}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          dir="auto"
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[var(--bg-secondary)] text-[var(--text-secondary)] truncate max-w-[125px]"
                        >
                          {msg.sender}
                        </span>
                        {hasMultiple && (
                          <span className="text-[9.5px] font-mono font-bold text-[var(--text-tertiary)] shrink-0">
                            {idx + 1}/{visibleItems.length}
                          </span>
                        )}
                      </div>
                      <div
                        dir="auto"
                        className="text-xs font-extrabold text-[var(--text-primary)] truncate mt-0.5"
                      >
                        {p.merchantOrTitle}
                      </div>
                    </div>
                  </div>

                  <div className="text-end shrink-0">
                    <div
                      className={`text-sm font-mono font-black tabular-nums ${
                        isIncome
                          ? 'text-[var(--status-success)]'
                          : isTransfer
                          ? 'text-[var(--accent-primary)]'
                          : 'text-[var(--status-danger)]'
                      }`}
                    >
                      {isIncome ? '+' : isTransfer ? '' : '-'}
                      {formatCurrency(p.amount, currencySymbol, settings.language)}
                    </div>
                    {p.feeOrTax && p.feeOrTax > 0 ? (
                      <div className="text-[10px] font-mono tabular-nums text-[var(--status-warning)]">
                        +{formatCurrency(p.feeOrTax, currencySymbol, settings.language)}
                      </div>
                    ) : null}
                  </div>
                </div>

                {!isSelecting && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onQuickApproveItems([msg])}
                      className="flex-1 min-h-[36px] px-2.5 rounded-xl bg-[var(--status-success)] text-black text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer active:scale-[0.97]"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{isArabic ? 'قبول سريع' : 'Quick Add'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAcceptItem(msg)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer active:scale-[0.97]"
                      title={isArabic ? 'تعديل قبل الحفظ' : 'Edit before saving'}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'تعديل' : 'Edit'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markSmsMessageRejected(msg.id)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--status-danger)] text-[11px] font-bold flex items-center justify-center cursor-pointer active:scale-[0.97]"
                      aria-label={t('billRejectBtn')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
