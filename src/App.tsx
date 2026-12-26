/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useRef } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { NavigationProvider, useNavigation, navigateBack } from './context/NavigationContext';
import { useKeyboardInset } from './hooks/useKeyboardInset';
import { HomeView } from './views/HomeView';
import { BudgetView } from './views/BudgetView';
import { InsightsView } from './views/InsightsView';
import { AccountsView } from './views/AccountsView';
import { CalculatorView } from './views/CalculatorView';
import { Navigation } from './components/Navigation';
import { Sidebar } from './components/Sidebar';
import { TransactionModal } from './components/TransactionModal';
import { TransactionDetailsModal } from './components/TransactionDetailsModal';
import { AccountModal } from './components/AccountModal';
import { CategoryModal } from './components/CategoryModal';
import { SyncConflictModal } from './components/SyncConflictModal';
import { EmojiPickerModal } from './components/EmojiPickerModal';

const AccountDetailsView = React.lazy(() =>
  import('./components/AccountDetailsView').then((m) => ({ default: m.AccountDetailsView }))
);
const UserProfileModal = React.lazy(() =>
  import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal }))
);
const ResetPeriodModal = React.lazy(() =>
  import('./components/ResetPeriodModal').then((m) => ({ default: m.ResetPeriodModal }))
);
const AdvancedFilterModal = React.lazy(() =>
  import('./components/AdvancedFilterModal').then((m) => ({ default: m.AdvancedFilterModal }))
);
const SmartBudgetModal = React.lazy(() =>
  import('./components/SmartBudgetModal').then((m) => ({ default: m.SmartBudgetModal }))
);
const SettingsModal = React.lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const TransferFeesModal = React.lazy(() =>
  import('./components/TransferFeesModal').then((m) => ({ default: m.TransferFeesModal }))
);
const PinSetupModal = React.lazy(() =>
  import('./components/PinSetupModal').then((m) => ({ default: m.PinSetupModal }))
);
const RecurringTransactionsModal = React.lazy(() =>
  import('./components/RecurringTransactionsModal').then((m) => ({ default: m.RecurringTransactionsModal }))
);
const SharedAccountsHubModal = React.lazy(() =>
  import('./components/SharedAccountsHubModal').then((m) => ({ default: m.SharedAccountsHubModal }))
);
const StandaloneShareView = React.lazy(() =>
  import('./components/StandaloneShareView').then((m) => ({ default: m.StandaloneShareView }))
);

const loadAppFeaturesModal = () =>
  import('./components/AppFeaturesModal').then((m) => ({ default: m.AppFeaturesModal }));
let AppFeaturesModal = React.lazy(loadAppFeaturesModal);

import { BillSplitPage } from './components/BillSplitPage';
import { clearCorruptActiveDraftIfNeeded } from './utils/billSplitStore';
const BillSplitGuestView = React.lazy(() =>
  import('./components/BillSplitGuestView').then((m) => ({ default: m.BillSplitGuestView }))
);
const CameraTransactionScannerModal = React.lazy(() =>
  import('./components/CameraTransactionScannerModal').then((m) => ({
    default: m.CameraTransactionScannerModal,
  }))
);
const DeviceMessagesModal = React.lazy(() =>
  import('./components/DeviceMessagesModal').then((m) => ({ default: m.DeviceMessagesModal }))
);
const loadDebtsView = () =>
  import('./views/DebtsView').then((m) => ({ default: m.DebtsView }));
let DebtsView = React.lazy(loadDebtsView);
import { FloatingPendingTransactionsBar } from './components/FloatingPendingTransactionsBar';
import {
  DeviceSmsMessage,
  flushOfflineQueuedMessagesAndScans,
  hydrateSmsInboxFromIndexedDB,
  ingestSmsMessages,
  loadSmsInboxSync,
  markSmsMessageAccepted,
  reconcileAndSyncNativeSmsSettings,
  syncRecentDeviceSmsFromAndroid,
} from './utils/smsInboxStore';
import {
  drainNativeSmsQueue,
  getPendingOverlayOpenMessageId,
  isNativeSmsSupported,
  subscribeToNativeSmsEvents,
} from './platform/sms';
import { hydrateProductCatalogFromIndexedDB } from './utils/cameraCatalog';
import { formatDateToYYYYMMDD, formatTimeToHHMM } from './utils/dateCycle';

interface LazyChunkErrorBoundaryProps {
  isOpen: boolean;
  isArabic: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

interface LazyChunkErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  errorMessage?: string;
  retryCount: number;
}

class LazyChunkErrorBoundary extends React.Component<
  LazyChunkErrorBoundaryProps,
  LazyChunkErrorBoundaryState
> {
  state: LazyChunkErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    retryCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<LazyChunkErrorBoundaryState> {
    const msg = String(error?.message || error || '');
    const isChunkError =
      /chunk|dynamically imported module|importing a module script|failed to fetch|loading css|network/i.test(
        msg
      );
    return { hasError: true, isChunkError, errorMessage: msg };
  }

  componentDidCatch(error: Error) {
    console.error('[LazyChunkErrorBoundary] Module load/render error:', error);
  }

  handleRetry = () => {
    if (this.state.isChunkError && (typeof navigator === 'undefined' || navigator.onLine)) {
      window.location.reload();
      return;
    }
    AppFeaturesModal = React.lazy(loadAppFeaturesModal);
    DebtsView = React.lazy(loadDebtsView);
    this.setState((prev) => ({
      hasError: false,
      isChunkError: false,
      errorMessage: undefined,
      retryCount: prev.retryCount + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      if (!this.props.isOpen) return null;
      const { isArabic, onClose } = this.props;
      return (
        <div
          onClick={onClose}
          dir={isArabic ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 text-center space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">
              {isArabic ? 'تعذر تحميل النافذة' : 'Failed to Load Module'}
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {this.state.isChunkError
                ? isArabic
                  ? 'يتطلب هذا الجزء تحديث الصفحة أو اتصالاً بالإنترنت لإكمال التحميل.'
                  : 'This module needs a quick page reload or connection to finish loading.'
                : isArabic
                ? 'حدث خطأ غير متوقع أثناء عرض هذه النافذة.'
                : 'An unexpected error occurred while rendering this module.'}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                {isArabic ? 'إغلاق' : 'Close'}
              </button>
              <button
                type="button"
                onClick={this.handleRetry}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition cursor-pointer"
              >
                {isArabic ? 'إعادة المحاولة' : 'Retry'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.retryCount}>{this.props.children}</React.Fragment>;
  }
}

class BillsRuntimeErrorBoundary extends React.Component<
  LazyChunkErrorBoundaryProps,
  { hasError: boolean; retryCount: number }
> {
  state = { hasError: false, retryCount: 0 };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('[BillsRuntimeErrorBoundary] Error rendering Bills:', error);
  }

  handleResetAndRetry = () => {
    try {
      clearCorruptActiveDraftIfNeeded();
    } catch {}
    this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
  };

  render() {
    if (this.state.hasError) {
      if (!this.props.isOpen) return null;
      const { isArabic, onClose } = this.props;
      return (
        <div
          onClick={onClose}
          dir={isArabic ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 text-center space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">
              {isArabic ? 'تعذر فتح الفاتورة الحالية' : 'Could Not Open Current Bill'}
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {isArabic
                ? 'تم حفظ جميع فواتيرك بأمان. اضغط لإعادة المحاولة بمسودة جديدة.'
                : 'Your saved bills are safe. Tap below to retry with a clean draft.'}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                {isArabic ? 'إغلاق' : 'Close'}
              </button>
              <button
                type="button"
                onClick={this.handleResetAndRetry}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition cursor-pointer"
              >
                {isArabic ? 'إعادة المحاولة' : 'Retry'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.retryCount}>{this.props.children}</React.Fragment>;
  }
}
import { WhatsNewModal } from './components/WhatsNewModal';
import { ExitConfirmModal } from './components/ExitConfirmModal';
import { AppLockScreen } from './components/AppLockScreen';
import { MultiSelectActionBar } from './components/MultiSelectActionBar';
import { ToastContainer } from './components/Toast';
import { CustomDialogModal } from './components/CustomDialogModal';
import {
  checkForAppUpdates,
  applyLatestAppUpdate,
  CURRENT_APP_VERSION,
  isAutoUpdateEnabled,
} from './utils/versionChecker';
import { TabType } from './types';
import { loadAutoBackupConfig, isBackupDue, executeAutoBackup } from './utils/autoBackup';
import { decodeShareSnapshot } from './utils/sharing';
import { listenToMyNumericIdInbox, publishUserProfileCard } from './utils/shareFolders';
import { cleanNumericId, getOrCreateNumericId } from './utils/userId';
import { auth, getCachedAuthUser } from './utils/firebase';
import { flushOfflineQueue } from './utils/persistQueue';
import { ShareFolderModal } from './components/ShareFolderModal';
import { RemainingBalanceModal } from './components/RemainingBalanceModal';
import { installPwa } from './utils/pwaInstall';
import { isStoredSchemaNewer } from './utils/schemaGuard';
import { SchemaGuardNotice } from './components/SchemaGuardNotice';
import { BetaInstallBanner } from './components/BetaInstallBanner';
import { InstallChoiceHost } from './components/InstallChoiceModal';
import { openInstallChoice } from './utils/installChoice';
import { reconcileBetaChannelStartup, purgeOtherChannelCaches } from './utils/autoUpdateService';
import { isNativeShell } from './platform/runtime';
import { subscribeToNativeDeepLinks } from './platform/deepLinks';
import {
  isNativeAndroidUpdaterSupported,
  markNativeUpdateNotified,
  notifyNativeAppReady,
  resumePendingNativeApkInstall,
  stageNativeOtaInBackground,
  type NativeUpdateProgress,
} from './platform/updater';

// Run channel reconciliation and cross-channel cache cleanup immediately at module load
// (before any React tree mounts) so the right SW scope is active from the first paint.
reconcileBetaChannelStartup();
purgeOtherChannelCaches().catch(() => {});


const TABS: TabType[] = ['home', 'budget', 'insights', 'accounts', 'calculator'];

const MainAppContent: React.FC = () => {
  useKeyboardInset();
  const {
    currentTab,
    setCurrentTab,
    selectedAccountId,
    setSelectedAccountId,
    isEmojiPickerOpen,
    closeEmojiPicker,
    selectEmoji,
    showToast,
    settings,
    accounts,
    categories,
    transactions,
    isFeaturesModalOpen,
    setIsFeaturesModalOpen,
    isWhatsNewOpen,
    setIsWhatsNewOpen,
    isFilterModalOpen,
    setIsFilterModalOpen,
    isResetPeriodModalOpen,
    setIsResetPeriodModalOpen,
    isUserProfileModalOpen,
    setIsUserProfileModalOpen,
    isCategoryModalOpen,
    closeCategoryModal,
    isAccountModalOpen,
    closeAccountModal,
    viewingTx,
    closeTxDetailsModal,
    isAddTxModalOpen,
    closeAddTxModal,
    editingTx,
    closeEditTxModal,
    isSidebarOpen,
    setIsSidebarOpen,
    isAppLocked,
    unlockApp,
    isPinModalOpen,
    setIsPinModalOpen,
    isSmartBudgetModalOpen,
    isSettingsModalOpen,
    isTransferFeesModalOpen,
    isRecurringModalOpen,
    setIsRecurringModalOpen,
    isSharedHubModalOpen,
    setIsSharedHubModalOpen,
    isEditingSpace,
    setIsEditingSpace,
    editingShareId,
    setEditingShareId,
    openAddTxModal,
    addTransaction,
    isTxMultiSelect,
    clearTxSelection,
    isCategoryMultiSelect,
    clearCategorySelection,
    activeSharedId,
    activeSharedSnapshot,
    openSharedLiveView,
    closeSharedLiveView,
    activeLiveBillId,
    openLiveBillView,
    closeLiveBillView,
    isBillSplitOpen,
    closeBillSplit,
    isCameraScannerOpen,
    setIsCameraScannerOpen,
    isDeviceMessagesOpen,
    setIsDeviceMessagesOpen,
    openAddTxModalWithDraft,
    customDialogState,
    closeCustomDialog,
    shareModalState,
    closeShareModal,
    remainingBalanceModalState,
    closeRemainingBalanceModal,
    isAccountMultiSelect,
    clearAccountSelection,
    clearGlobalSelection,
    isDebtsViewOpen,
    setIsDebtsViewOpen,
    pendingTrivialDebtPrompt,
    waiveDebtRemainders,
    dismissTrivialDebtPrompt,
    t,
  } = useApp();

  const isNativeAndroidSms = isNativeSmsSupported();
  const filterVisibleProposals = (messages: DeviceSmsMessage[]) =>
    messages.filter(
      (m) =>
        m.status === 'pending_approval' &&
        m.proposal?.isFinancialTransaction &&
        (isNativeAndroidSms || m.source === 'camera_queue')
    );

  const [pendingSmsProposals, setPendingSmsProposals] = useState<DeviceSmsMessage[]>(() =>
    filterVisibleProposals(loadSmsInboxSync().messages)
  );

  const handleOpenMessageAsDraft = (msg: DeviceSmsMessage) => {
    const p = msg.proposal;
    const msgDate = new Date(msg.receivedAt || Date.now());
    let matchedAccId: string | undefined;
    if (p?.accountHint) {
      const hint = p.accountHint.toLowerCase();
      const found = accounts.find(
        (a) =>
          a.name.toLowerCase().includes(hint) ||
          hint.includes(a.name.toLowerCase()) ||
          (a.notes && a.notes.toLowerCase().includes(hint))
      );
      if (found) matchedAccId = found.id;
    }
    openAddTxModalWithDraft({
      source: msg.source === 'camera_queue' ? 'camera' : 'sms',
      type: p?.type || 'expense',
      amount: p?.amount && p.amount > 0 ? p.amount : undefined,
      taxOrFeeAmount: p?.feeOrTax && p.feeOrTax > 0 ? p.feeOrTax : undefined,
      description: p?.merchantOrTitle || msg.body.slice(0, 80),
      categoryHint: p?.categoryHint,
      accountId: matchedAccId,
      date: formatDateToYYYYMMDD(msgDate),
      time: formatTimeToHHMM(msgDate),
      smsMessageId: msg.id,
      productItem: msg.productMeta
        ? {
            ...msg.productMeta,
            thumbnailDataUrl: msg.thumbnailDataUrl,
          }
        : undefined,
    });
  };

  const quickApproveDepsRef = useRef({
    accounts,
    categories,
    settings,
    addTransaction,
    showToast,
    handleOpenMessageAsDraft,
  });
  quickApproveDepsRef.current = {
    accounts,
    categories,
    settings,
    addTransaction,
    showToast,
    handleOpenMessageAsDraft,
  };

  const handleQuickApproveMessages = (msgs: DeviceSmsMessage[]) => {
    const { accounts: curAccs, categories: curCats, settings: curSettings, addTransaction: addTx, showToast: toast } =
      quickApproveDepsRef.current;
    const isAr = curSettings.language === 'ar';
    const validMsgs = msgs.filter((m) => m && m.proposal && m.proposal.amount > 0);
    if (validMsgs.length === 0) {
      if (msgs[0]) quickApproveDepsRef.current.handleOpenMessageAsDraft(msgs[0]);
      return;
    }

    const defaultAccount = curAccs.find((a) => !a.isPrivate) || curAccs[0];
    if (!defaultAccount) {
      toast(isAr ? 'أضف حساباً أولاً لتسجيل المعاملة' : 'Create an account first to save transactions', 'error');
      return;
    }

    let addedCount = 0;
    for (const msg of validMsgs) {
      const p = msg.proposal!;
      const msgDate = new Date(msg.receivedAt || Date.now());
      let account = defaultAccount;
      if (p.accountHint) {
        const hint = p.accountHint.toLowerCase();
        const found = curAccs.find(
          (a) =>
            a.name.toLowerCase().includes(hint) ||
            hint.includes(a.name.toLowerCase()) ||
            (a.notes && a.notes.toLowerCase().includes(hint))
        );
        if (found) account = found;
      }

      const txType = p.type === 'transfer' && curAccs.length < 2 ? 'expense' : p.type;
      let toAccountId: string | undefined;
      if (txType === 'transfer') {
        const toAcc =
          (p.toAccountHint
            ? curAccs.find(
                (a) =>
                  a.id !== account.id &&
                  a.name.toLowerCase().includes(p.toAccountHint!.toLowerCase())
              )
            : undefined) || curAccs.find((a) => a.id !== account.id);
        toAccountId = toAcc?.id;
      }

      let matchedCat = undefined;
      if (txType !== 'transfer') {
        const typeCats = curCats.filter((c) => c.type === txType);
        if (p.categoryHint) {
          const ch = p.categoryHint.toLowerCase();
          matchedCat = typeCats.find(
            (c) => c.name.toLowerCase().includes(ch) || ch.includes(c.name.toLowerCase())
          );
        }
        if (!matchedCat) matchedCat = typeCats[0];
      }

      const createdId = addTx({
        type: txType,
        amount: p.amount,
        taxAmount: txType !== 'transfer' && p.feeOrTax && p.feeOrTax > 0 ? p.feeOrTax : undefined,
        transferFee: txType === 'transfer' && p.feeOrTax && p.feeOrTax > 0 ? p.feeOrTax : undefined,
        date: formatDateToYYYYMMDD(msgDate),
        time: formatTimeToHHMM(msgDate),
        accountId: account.id,
        toAccountId,
        categoryId: matchedCat?.id,
        categoryName: matchedCat?.name,
        categoryIcon: matchedCat?.icon,
        description: p.merchantOrTitle || msg.sender || msg.body.slice(0, 80),
      });
      markSmsMessageAccepted(msg.id, createdId);
      addedCount++;
    }

    if (addedCount > 0) {
      toast(
        isAr
          ? addedCount === 1
            ? 'تمت إضافة المعاملة بنجاح ✓'
            : `تمت إضافة ${addedCount} معاملات بنجاح ✓`
          : addedCount === 1
          ? 'Transaction added ✓'
          : `Added ${addedCount} transactions ✓`,
        'success'
      );
    }
  };

  useEffect(() => {
    hydrateProductCatalogFromIndexedDB().catch(() => {});
    hydrateSmsInboxFromIndexedDB()
      .then((b) => {
        setPendingSmsProposals(filterVisibleProposals(b.messages));
      })
      .catch(() => {});

    const syncPending = () => {
      const b = loadSmsInboxSync();
      setPendingSmsProposals(filterVisibleProposals(b.messages));
    };
    window.addEventListener('sms_inbox_updated', syncPending);

    // Native Android SMS / NotificationListener / Truecaller Overlay bridge
    let unsubNativeSms = () => {};
    const runNativeSync = async () => {
      if (!isNativeAndroidSms) return;
      try {
        await reconcileAndSyncNativeSmsSettings(settings.language, settings.currencySymbol || '£');
        const [drained, openEditId] = await Promise.all([
          drainNativeSmsQueue(),
          getPendingOverlayOpenMessageId(),
        ]);

        if (drained.length > 0) {
          const added = await ingestSmsMessages(
            drained.map((d) => ({
              id: d.id,
              sender: d.sender,
              body: d.body,
              receivedAt: d.receivedAt,
              source: d.source,
              packageName: d.packageName,
              overlayAction: d.overlayAction,
            })),
            settings.language
          );

          const quickApprovedIds = new Set(
            drained.filter((d) => d.overlayAction === 'quick_approve').map((d) => d.id)
          );
          const editTargetIds = new Set(
            drained.filter((d) => d.overlayAction === 'open_edit').map((d) => d.id)
          );
          if (openEditId) editTargetIds.add(openEditId);

          const latestBundle = loadSmsInboxSync();
          const toQuickApprove = latestBundle.messages.filter(
            (m) => quickApprovedIds.has(m.id) && m.status === 'pending_approval'
          );
          if (toQuickApprove.length > 0) {
            handleQuickApproveMessages(toQuickApprove);
          }

          const toEdit = latestBundle.messages.find((m) => editTargetIds.has(m.id));
          if (toEdit) {
            quickApproveDepsRef.current.handleOpenMessageAsDraft(toEdit);
          } else if (added.some((m) => m.status === 'pending_approval')) {
            const pendingNow = loadSmsInboxSync().messages.filter(
              (m) => m.status === 'pending_approval' && m.proposal?.isFinancialTransaction
            ).length;
            if (pendingNow > 0) {
              quickApproveDepsRef.current.showToast(
                settings.language === 'ar'
                  ? `تم رصد ${pendingNow} معاملة مالية جديدة من رسائل الجهاز`
                  : `Detected ${pendingNow} new transaction(s) from device messages`,
                'info',
                {
                  label: settings.language === 'ar' ? 'مراجعة' : 'Review',
                  onClick: () => setIsDeviceMessagesOpen(true),
                },
                8000
              );
            }
          }
        } else if (openEditId) {
          const target = loadSmsInboxSync().messages.find((m) => m.id === openEditId);
          if (target) quickApproveDepsRef.current.handleOpenMessageAsDraft(target);
        }

        // Pull recent SMS automatically when user enabled native SMS reading
        const cfg = loadSmsInboxSync();
        if (cfg.smsEnabled) {
          await syncRecentDeviceSmsFromAndroid(settings.language, { daysBack: 7, limit: 60 });
        }
      } catch (err) {
        console.warn('[App] Native SMS sync note:', err);
      }
    };

    if (isNativeAndroidSms) {
      runNativeSync();
      unsubNativeSms = subscribeToNativeSmsEvents({
        onCaptured: async (record) => {
          const added = await ingestSmsMessages(
            [
              {
                id: record.id,
                sender: record.sender,
                body: record.body,
                receivedAt: record.receivedAt,
                source: record.source,
                packageName: record.packageName,
                overlayAction: record.overlayAction,
              },
            ],
            settings.language
          );
          if (added.some((m) => m.status === 'pending_approval')) {
            quickApproveDepsRef.current.showToast(
              settings.language === 'ar'
                ? `وصلت معاملة مالية جديدة من ${record.sender}`
                : `New financial transaction from ${record.sender}`,
              'info'
            );
          }
        },
        onOpenEdit: async (messageId) => {
          await runNativeSync();
          const target = loadSmsInboxSync().messages.find((m) => m.id === messageId);
          if (target) quickApproveDepsRef.current.handleOpenMessageAsDraft(target);
        },
      });
    }

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        runNativeSync();
      }
    };

    const onReconnect = () => {
      flushOfflineQueuedMessagesAndScans(settings.language, settings.currencySymbol || '£').catch(
        () => {}
      );
    };
    window.addEventListener('online', onReconnect);
    if (isNativeAndroidSms) {
      window.addEventListener('focus', onFocusOrVisible);
      document.addEventListener('visibilitychange', onFocusOrVisible);
    }
    if (navigator.onLine) {
      onReconnect();
    }

    return () => {
      window.removeEventListener('sms_inbox_updated', syncPending);
      window.removeEventListener('online', onReconnect);
      if (isNativeAndroidSms) {
        window.removeEventListener('focus', onFocusOrVisible);
        document.removeEventListener('visibilitychange', onFocusOrVisible);
      }
      unsubNativeSms();
    };
  }, [isNativeAndroidSms, settings.language, settings.currencySymbol, setIsDeviceMessagesOpen]);

  const appShellRef = useRef<HTMLDivElement | null>(null);
  const barsHiddenRef = useRef<boolean>(false);
  const setBarsHidden = (hidden: boolean) => {
    if (barsHiddenRef.current === hidden) return;
    barsHiddenRef.current = hidden;
    appShellRef.current?.setAttribute('data-bars-hidden', hidden ? 'true' : 'false');
  };
  const [updating, setUpdating] = useState(false);
  const { isExitModalOpen, cancelExit, confirmExit, exitHint } = useNavigation();

  const isAnyModalOpen =
    isSidebarOpen ||
    isCategoryModalOpen ||
    isAccountModalOpen ||
    !!viewingTx ||
    isAddTxModalOpen ||
    isPinModalOpen ||
    isRecurringModalOpen ||
    isSettingsModalOpen ||
    isTransferFeesModalOpen ||
    isEmojiPickerOpen ||
    isFeaturesModalOpen ||
    isWhatsNewOpen ||
    isFilterModalOpen ||
    isResetPeriodModalOpen ||
    isUserProfileModalOpen ||
    isSharedHubModalOpen ||
    isExitModalOpen ||
    !!customDialogState ||
    shareModalState.isOpen ||
    !!remainingBalanceModalState?.isOpen ||
    !!selectedAccountId ||
    isBillSplitOpen ||
    isCameraScannerOpen ||
    isDeviceMessagesOpen ||
    isDebtsViewOpen;

  // Capture PWA beforeinstallprompt event immediately in React state and window.deferredPwaPrompt
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState<any>(() => {
    if (typeof window !== 'undefined') {
      return (window as any).deferredPwaPrompt || (window as any).deferredPWAInstallPrompt || null;
    }
    return null;
  });

  useEffect(() => {
    const handleBeforeInstall = (e: any) => {
      e.preventDefault?.();
      (window as any).deferredPwaPrompt = e;
      (window as any).deferredPWAInstallPrompt = e;
      setDeferredPwaPrompt(e);
      window.dispatchEvent(new CustomEvent('pwa-install-ready', { detail: e }));
    };

    const handleAppInstalled = () => {
      (window as any).deferredPwaPrompt = null;
      (window as any).deferredPWAInstallPrompt = null;
      setDeferredPwaPrompt(null);
      showToast(
        settings.language === 'ar'
          ? 'تم تثبيت التطبيق بنجاح على جهازك!'
          : 'App installed successfully to your device!',
        'success'
      );
    };

    const handleTriggerInstall = () => {
      installPwa({
        isArabic: settings.language === 'ar',
        showToast,
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('trigger-pwa-install', handleTriggerInstall);

    if ((window as any).deferredPwaPrompt || (window as any).deferredPWAInstallPrompt) {
      setDeferredPwaPrompt((window as any).deferredPwaPrompt || (window as any).deferredPWAInstallPrompt);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('trigger-pwa-install', handleTriggerInstall);
    };
  }, [settings.language, showToast]);

  // Force unlock screen orientation to support landscape & portrait mode in installed PWAs and mobile browsers
  useEffect(() => {
    const unlockOrientation = () => {
      try {
        if (typeof screen !== 'undefined') {
          if (screen.orientation && typeof (screen.orientation as any).unlock === 'function') {
            const res = (screen.orientation as any).unlock();
            if (res && typeof res.catch === 'function') res.catch(() => {});
          } else if (typeof (screen as any).unlockOrientation === 'function') {
            (screen as any).unlockOrientation();
          } else if (typeof (screen as any).mozUnlockOrientation === 'function') {
            (screen as any).mozUnlockOrientation();
          } else if (typeof (screen as any).msUnlockOrientation === 'function') {
            (screen as any).msUnlockOrientation();
          }
        }
      } catch {}
    };

    unlockOrientation();

    window.addEventListener('orientationchange', unlockOrientation);
    window.addEventListener('resize', unlockOrientation);
    return () => {
      window.removeEventListener('orientationchange', unlockOrientation);
      window.removeEventListener('resize', unlockOrientation);
    };
  }, []);

  

  // Background Auto Backup Loop (reads latest state via ref so interval is never torn down on edits)
  const autoBackupStateRef = useRef({ accounts, categories, transactions, settings });
  autoBackupStateRef.current = { accounts, categories, transactions, settings };

  useEffect(() => {
    const checkAndExecuteBackup = async () => {
      try {
        const config = loadAutoBackupConfig();
        if (isBackupDue(config)) {
          await executeAutoBackup(autoBackupStateRef.current);
        }
      } catch (e) {
        console.warn('Background auto backup error:', e);
      }
    };

    checkAndExecuteBackup();
    const interval = setInterval(checkAndExecuteBackup, 60000); // Check every minute
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkAndExecuteBackup();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Native solv:// Deep Link handler (opens shared bills or shared accounts directly in-app)
  useEffect(() => {
    return subscribeToNativeDeepLinks((parsed) => {
      if (parsed.billId) {
        openLiveBillView(parsed.billId);
        return;
      }
      if (parsed.shareId || parsed.sharedData) {
        const snap = parsed.sharedData ? decodeShareSnapshot(parsed.sharedData) : undefined;
        openSharedLiveView(parsed.shareId, snap);
      }
    });
  }, [openLiveBillView, openSharedLiveView]);

  // Trigger profile cloud-registration on startup when signed in, and every time UserProfileModal, SharedAccountsHubModal, or ShareFolderModal is opened
  useEffect(() => {
    const syncProfileToCloud = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const realFb = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null;
      const user = realFb || getCachedAuthUser();
      if (!user) return;
      const clean16 = cleanNumericId(settings.userProfile?.numericId) || getOrCreateNumericId();
      if (clean16.length === 16) {
        publishUserProfileCard({
          numericId: clean16,
          name: settings.userProfile?.name || user.displayName || 'User',
          avatar: settings.userProfile?.avatarEmoji || '👤',
          photoURL: settings.userProfile?.customAvatarUrl || user.photoURL || '',
          uid: user.uid,
        }).catch((e) => console.warn('[App] Offline profile sync skipped:', e));
      }
    };

    syncProfileToCloud();

    const handleOnline = () => {
      flushOfflineQueue();
      syncProfileToCloud();
    };
    window.addEventListener('online', handleOnline);

    const unsub = auth.onAuthStateChanged((user) => {
      if (user) syncProfileToCloud();
    });

    return () => {
      unsub();
      window.removeEventListener('online', handleOnline);
    };
  }, [
    isUserProfileModalOpen,
    isSharedHubModalOpen,
    shareModalState?.isOpen,
    settings.userProfile?.numericId,
    settings.userProfile?.name,
    settings.userProfile?.avatarEmoji,
    settings.userProfile?.customAvatarUrl,
  ]);

  

  // Unified GPU scroll tracker (zero React re-renders during scroll)
  const lastScrollTopRef = useRef<number>(0);
  const accumulatedDeltaRef = useRef<number>(0);
  const sliderRafRef = useRef<number | null>(null);

  useEffect(() => {
    const handleWindowScroll = () => {
      if (isAnyModalOpen || selectedAccountId) return;
      const currentScrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
      const prevScrollTop = lastScrollTopRef.current;
      const deltaY = currentScrollTop - prevScrollTop;
      lastScrollTopRef.current = currentScrollTop;

      if (currentScrollTop <= 30 || deltaY < -1) {
        accumulatedDeltaRef.current = 0;
        setBarsHidden(false);
      } else if (deltaY > 8 && currentScrollTop > 45) {
        setBarsHidden(true);
      }
    };

    window.addEventListener('scroll', handleWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleWindowScroll);
  }, [isAnyModalOpen, selectedAccountId]);

  const handleScrollCapture = (e: React.UIEvent) => {
    // Never trigger scroll-hide while a modal, secondary sub-view, or drawer is active
    if (isAnyModalOpen || selectedAccountId) return;

    const target = e.target as HTMLElement;
    if (!target || typeof target.scrollTop !== 'number') return;

    // Ignore scrolls originating from inside modal overlays, sidebars, or dropdowns
    if (target.closest?.('[role="dialog"], [data-modal], .modal-container-anim, .overflow-y-auto.fixed, [data-no-header-scroll], aside')) {
      return;
    }
    // Ignore purely horizontal slider container scrolls
    if (target.classList?.contains('tabs-slider')) {
      return;
    }

    // Only respond to primary view tab containers
    const tabContainer = target.closest?.('[data-tab]');
    if (!tabContainer && !target.hasAttribute?.('data-tab')) {
      return;
    }

    const currentScrollTop = target.scrollTop;
    const prevScrollTop = lastScrollTopRef.current;
    const deltaY = currentScrollTop - prevScrollTop;
    lastScrollTopRef.current = currentScrollTop;

    if (currentScrollTop <= 30) {
      accumulatedDeltaRef.current = 0;
      setBarsHidden(false);
      return;
    }

    if (deltaY < -1) {
      accumulatedDeltaRef.current = 0;
      setBarsHidden(false);
      return;
    }

    if (deltaY > 0) {
      accumulatedDeltaRef.current = Math.max(0, accumulatedDeltaRef.current) + deltaY;
      if (accumulatedDeltaRef.current > 10 && currentScrollTop > 45) {
        setBarsHidden(true);
      }
    }
  };

  useEffect(() => {
    lastScrollTopRef.current = 0;
    accumulatedDeltaRef.current = 0;
    setBarsHidden(false);
  }, [currentTab]);

  // Native CSS Horizontal Page Swiping Engine across Main Views
  const tabSliderRef = useRef<HTMLDivElement>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const targetTabRef = useRef<TabType | null>(null);
  const isUserTouchingRef = useRef<boolean>(false);
  const isHandScrollingRef = useRef<boolean>(false);
  const programmaticScrollTimerRef = useRef<any>(null);
  const scrollSettleTimerRef = useRef<any>(null);

  // Home Page Edge Pulling gesture to open Sidebar with 1:1 real-time drag
  const homePullRef = useRef<{
    startX: number;
    startY: number;
    isPullingSidebar: boolean;
  } | null>(null);

  const handleHomeTouchStart = (e: React.TouchEvent) => {
    if (currentTab !== 'home') return;
    const touch = e.touches[0];
    homePullRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      isPullingSidebar: false,
    };
  };

  const handleHomeTouchMove = (e: React.TouchEvent) => {
    if (!homePullRef.current || currentTab !== 'home') return;
    const touch = e.touches[0];
    const deltaX = touch.clientX - homePullRef.current.startX;
    const deltaY = touch.clientY - homePullRef.current.startY;
    const isRtl = settings.language === 'ar';
    const isPullingTowardsSidebar = isRtl ? deltaX < 0 : deltaX > 0;

    if (!homePullRef.current.isPullingSidebar) {
      // If user starts vertical scrolling first, cancel sidebar pull so native vertical scroll proceeds
      if (Math.abs(deltaY) > 8 && Math.abs(deltaY) >= Math.abs(deltaX)) {
        homePullRef.current = null;
        return;
      }
      // If pulling towards sidebar with clear horizontal dominant intent
      if (isPullingTowardsSidebar && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        homePullRef.current.isPullingSidebar = true;
        window.dispatchEvent(
          new CustomEvent('mm-sidebar-drag', {
            detail: { phase: 'start', deltaX: 0, clientX: touch.clientX, isRtl },
          })
        );
      } else if (!isPullingTowardsSidebar && Math.abs(deltaX) > 10) {
        // Swiping towards budget, let native scroll handle it
        homePullRef.current = null;
        return;
      }
    }

    if (homePullRef.current?.isPullingSidebar) {
      window.dispatchEvent(
        new CustomEvent('mm-sidebar-drag', {
          detail: { phase: 'move', deltaX, clientX: touch.clientX, isRtl },
        })
      );
    }
  };

  const handleHomeTouchEnd = (e: React.TouchEvent) => {
    if (!homePullRef.current) return;
    if (homePullRef.current.isPullingSidebar) {
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - homePullRef.current.startX;
      const isRtl = settings.language === 'ar';
      window.dispatchEvent(
        new CustomEvent('mm-sidebar-drag', {
          detail: { phase: 'end', deltaX, clientX: touch.clientX, isRtl },
        })
      );
    }
    homePullRef.current = null;
  };

  const handleHomeTouchCancel = () => {
    if (homePullRef.current?.isPullingSidebar) {
      window.dispatchEvent(
        new CustomEvent('mm-sidebar-drag', {
          detail: { phase: 'end', deltaX: 0, clientX: 0, isRtl: settings.language === 'ar' },
        })
      );
    }
    homePullRef.current = null;
  };

  const prefersReducedMotion = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // rAF-throttled horizontal slider tracker using scrollLeft/clientWidth (zero per-frame getBoundingClientRect loops)
  const syncSliderTabFromScroll = () => {
    sliderRafRef.current = null;
    const container = tabSliderRef.current;
    if (!container) return;
    const paneWidth = Math.max(1, container.clientWidth);
    const scrollOffset = Math.abs(container.scrollLeft);

    if (isProgrammaticScrollRef.current && !isUserTouchingRef.current && targetTabRef.current) {
      const targetIndex = TABS.indexOf(targetTabRef.current);
      if (targetIndex >= 0) {
        const distToTarget = Math.abs(scrollOffset - targetIndex * paneWidth);
        if (distToTarget < 12) {
          isProgrammaticScrollRef.current = false;
          targetTabRef.current = null;
        } else {
          return;
        }
      }
    }

    const idx = Math.min(TABS.length - 1, Math.max(0, Math.round(scrollOffset / paneWidth)));
    const closestTab = TABS[idx] || currentTab;
    if (closestTab !== currentTab) {
      isHandScrollingRef.current = true;
      setCurrentTab(closestTab);
    }
  };

  const handleSliderScroll = () => {
    if (sliderRafRef.current === null) {
      sliderRafRef.current = window.requestAnimationFrame(syncSliderTabFromScroll);
    }
    if (scrollSettleTimerRef.current) clearTimeout(scrollSettleTimerRef.current);
    scrollSettleTimerRef.current = setTimeout(() => {
      if (isProgrammaticScrollRef.current && targetTabRef.current) return;
      const c = tabSliderRef.current;
      if (!c) return;
      const paneWidth = Math.max(1, c.clientWidth);
      const idx = Math.min(TABS.length - 1, Math.max(0, Math.round(Math.abs(c.scrollLeft) / paneWidth)));
      const finalTab = TABS[idx];
      if (finalTab && finalTab !== currentTab) {
        isHandScrollingRef.current = true;
        setCurrentTab(finalTab);
      }
    }, 65);
  };

  useEffect(() => {
    return () => {
      if (sliderRafRef.current !== null) window.cancelAnimationFrame(sliderRafRef.current);
      if (scrollSettleTimerRef.current) clearTimeout(scrollSettleTimerRef.current);
      if (programmaticScrollTimerRef.current) clearTimeout(programmaticScrollTimerRef.current);
    };
  }, []);

  // Synchronize the slider when currentTab is updated programmatically (from bottom navigation or internal links)
  useEffect(() => {
    // If this tab change was triggered by user hand-scrolling,
    // do NOT call scrollIntoView because the user's hand is already actively moving the page!
    if (isHandScrollingRef.current) {
      isHandScrollingRef.current = false;
      return;
    }

    const container = tabSliderRef.current;
    if (!container) return;
    const targetIndex = TABS.indexOf(currentTab);
    if (targetIndex < 0) return;
    const targetPane = container.children[targetIndex] as HTMLElement;
    if (!targetPane) return;

    const paneWidth = Math.max(1, container.clientWidth);
    const distance = Math.abs(Math.abs(container.scrollLeft) - targetIndex * paneWidth);
    if (distance < 8) return;

    targetTabRef.current = currentTab;
    isProgrammaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current) clearTimeout(programmaticScrollTimerRef.current);

    targetPane.scrollIntoView({
      behavior: prefersReducedMotion ? 'instant' : 'smooth',
      inline: 'start',
      block: 'nearest',
    });

    programmaticScrollTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      targetTabRef.current = null;
    }, 1200);
  }, [currentTab, prefersReducedMotion]);

  // Handle scrollend event to cleanly unlock programmatic scroll once animation completes
  useEffect(() => {
    const container = tabSliderRef.current;
    if (!container) return;

    const handleScrollEnd = () => {
      if (isProgrammaticScrollRef.current) {
        isProgrammaticScrollRef.current = false;
        targetTabRef.current = null;
      }
    };

    container.addEventListener('scrollend', handleScrollEnd);
    return () => container.removeEventListener('scrollend', handleScrollEnd);
  }, []);

  // Ensure instant alignment on language direction change or initial mount
  useEffect(() => {
    const container = tabSliderRef.current;
    if (!container) return;
    const targetIndex = TABS.indexOf(currentTab);
    if (targetIndex < 0) return;
    const targetPane = container.children[targetIndex] as HTMLElement;
    if (!targetPane) return;

    targetPane.scrollIntoView({
      behavior: 'instant',
      inline: 'start',
      block: 'nearest',
    });
  }, [settings.language]);
  const updatingRef = useRef(updating);
  updatingRef.current = updating;

  const [nativeUpdateProgress, setNativeUpdateProgress] = useState<
    (NativeUpdateProgress & { version?: string }) | null
  >(null);

  useEffect(() => {
    const onProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<(NativeUpdateProgress & { version?: string }) | null>).detail;
      setNativeUpdateProgress(detail || null);
    };
    window.addEventListener('solv_native_update_progress', onProgress);
    return () => window.removeEventListener('solv_native_update_progress', onProgress);
  }, []);

  // Auto-check for newest updates on every app open and resume
  useEffect(() => {
    // Mark current Android OTA bundle healthy on clean mount (clears 2-boot rollback guard)
    notifyNativeAppReady().catch(() => {});

    let checkInProgress = false;

    const triggerApplyUpdate = () => {
      setUpdating(true);
      updatingRef.current = true;
      Promise.resolve(applyLatestAppUpdate())
        .catch((err) => {
          console.warn('Apply update failed:', err);
          if (isNativeShell()) {
            openInstallChoice();
          }
        })
        .finally(() => {
          if (isNativeShell()) {
            setUpdating(false);
            updatingRef.current = false;
          }
        });
    };

    const performUpdateCheck = async () => {
      // Resume any verified APK waiting for "Allow installs from solv" permission
      if (isNativeShell()) {
        const resumed = await resumePendingNativeApkInstall().catch(() => 'none' as const);
        if (resumed === 'installer_launched') return;
      }

      if (checkInProgress || updatingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      checkInProgress = true;
      try {
        // Native Android: silent background OTA download + non-intrusive "Update Now" confirmation toast
        if (isNativeAndroidUpdaterSupported()) {
          const staged = isAutoUpdateEnabled()
            ? await stageNativeOtaInBackground(CURRENT_APP_VERSION)
            : await (async () => {
                const res = await checkForAppUpdates();
                return res.hasUpdate ? { status: 'apk_available' as const, version: res.latestVersion } : { status: 'no_update' as const };
              })();

          if (staged.status === 'ota_staged' && staged.version) {
            if (markNativeUpdateNotified('ota', staged.version)) {
              showToast(
                settings.language === 'ar'
                  ? `تم تحميل التحديث الداخلي (v${staged.version}) في الخلفية وجاهز للتطبيق!`
                  : `Internal update (v${staged.version}) downloaded & ready to apply!`,
                'info',
                {
                  label: settings.language === 'ar' ? 'تحديث الآن' : 'Update Now',
                  onClick: () => {
                    triggerApplyUpdate();
                  },
                },
                15000
              );
            }
            return;
          }
          if (staged.status === 'apk_available' && staged.version) {
            if (markNativeUpdateNotified('apk', staged.version)) {
              showToast(
                settings.language === 'ar'
                  ? `يتوفر تحديث رئيسي جديد لتطبيق أندرويد (v${staged.version})`
                  : `A new Android app upgrade (v${staged.version}) is available`,
                'info',
                {
                  label: settings.language === 'ar' ? 'تحديث الآن' : 'Update Now',
                  onClick: () => {
                    triggerApplyUpdate();
                  },
                },
                15000
              );
            }
            return;
          }
          return;
        }

        const res = await checkForAppUpdates();
        if (res.hasUpdate) {
          if (isAutoUpdateEnabled()) {
            setUpdating(true);
            showToast(
              settings.language === 'ar'
                ? `تم توفر إصدار أحدث (v${res.latestVersion})! جاري التحديث التلقائي...`
                : `New version (v${res.latestVersion}) available! Updating automatically...`,
              'info'
            );
            setTimeout(() => {
              triggerApplyUpdate();
            }, 1200);
          } else {
            showToast(
              settings.language === 'ar'
                ? `يتوفر إصدار جديد للتطبيق (v${res.latestVersion})`
                : `A new version (v${res.latestVersion}) is available`,
              'info',
              {
                label: settings.language === 'ar' ? 'تحديث الآن' : 'Update Now',
                onClick: () => {
                  triggerApplyUpdate();
                },
              },
              10000
            );
          }
        }
      } catch (e) {
        console.warn('Update check failed:', e);
      } finally {
        checkInProgress = false;
      }
    };

    const onNativeApkUpdateStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<{ status?: string; version?: string; error?: string }>).detail;
      if (detail?.status === 'needs_install_permission') {
        showToast(
          settings.language === 'ar'
            ? 'فعّل خيار السماح بتثبيت التطبيقات من solv ثم ارجع للتطبيق ليكمل التحديث تلقائياً.'
            : 'Enable "Allow from this source" for solv, then return to finish installing the update.',
          'info',
          undefined,
          9000
        );
      } else if (detail?.status === 'error') {
        showToast(
          settings.language === 'ar'
            ? 'تعذر التحديث المباشر — تم فتح نافذة التحميل لتثبيت أحدث إصدار.'
            : 'Direct update failed — opening the download screen so you can install the latest version.',
          'error',
          undefined,
          6000
        );
        openInstallChoice();
      }
    };

    performUpdateCheck();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        performUpdateCheck();
      }
    };

    window.addEventListener('focus', performUpdateCheck);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('solv_native_apk_update_status', onNativeApkUpdateStatus);

    return () => {
      window.removeEventListener('focus', performUpdateCheck);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('solv_native_apk_update_status', onNativeApkUpdateStatus);
    };
  }, [settings.language]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentTab]);

  // Background Scroll Lock (Safe Hotfix): Locks scrolling without position:fixed or touch-target freezing
  useEffect(() => {
    (window as any).__isAnyModalOpen = isAnyModalOpen;
    if (isAnyModalOpen) {
      document.body.style.overflow = 'hidden';

      return () => {
        document.body.style.overflow = '';
      };
    } else {
      document.body.style.overflow = '';
      // Restore bars visibility when all overlays/sub-pages are closed
      setBarsHidden(false);
    }
  }, [isAnyModalOpen]);

  if (activeLiveBillId) {
    return (
      <React.Suspense fallback={null}>
        <BillSplitGuestView billId={activeLiveBillId} onExit={closeLiveBillView} />
      </React.Suspense>
    );
  }

  if (activeSharedId || activeSharedSnapshot) {
    return (
      <React.Suspense fallback={null}>
        <StandaloneShareView
          shareId={activeSharedId || undefined}
          sharedDataSnapshot={activeSharedSnapshot || undefined}
          onExploreApp={closeSharedLiveView}
        />
      </React.Suspense>
    );
  }

  return (
    <div className="w-full h-full max-h-full bg-zinc-950 flex justify-center text-white selection:bg-emerald-600 selection:text-white overflow-hidden">
      {/* Responsive Container Frame across Mobile, Tablet & Desktop (Landscape & Portrait adaptive) */}
      <div
        ref={appShellRef}
        data-bars-hidden="false"
        onScrollCapture={handleScrollCapture}
        className="w-full max-w-none md:max-w-7xl landscape:max-w-none h-full max-h-full bg-black relative shadow-2xl flex flex-col overflow-hidden"
      >
        <ToastContainer />
        {!isAnyModalOpen && pendingSmsProposals.length > 0 && (
          <FloatingPendingTransactionsBar
            pendingItems={pendingSmsProposals}
            onAcceptItem={handleOpenMessageAsDraft}
            onQuickApproveItems={handleQuickApproveMessages}
            onOpenInbox={() => setIsDeviceMessagesOpen(true)}
          />
        )}
        <CustomDialogModal
          dialogState={customDialogState}
          onClose={closeCustomDialog}
          isArabic={settings.language === 'ar'}
        />

        {/* Global Tiny Remaining Debt Cleanup Prompt ("مبلغ عبيط") after Settlement */}
        {pendingTrivialDebtPrompt.length > 0 && (
          <div
            className="fixed inset-0 z-[320] flex items-end sm:items-center justify-center p-4 bg-black/75 backdrop-blur-sm overscroll-contain"
            role="dialog"
            aria-modal="true"
            onClick={dismissTrivialDebtPrompt}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-2xl p-4 space-y-3 text-[var(--text-primary)]"
              style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
            >
              <div className="space-y-1">
                <h4 className="text-sm font-black">
                  {t('debtTrivialPromptTitle')}
                </h4>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t('debtTrivialPromptDesc')}
                </p>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto overscroll-contain">
                {pendingTrivialDebtPrompt.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]"
                  >
                    <span dir="auto" className="text-xs font-bold truncate">
                      {item.displayLabel}
                    </span>
                    <span dir="ltr" className="text-xs font-mono font-black tabular-nums text-[var(--status-warning)] shrink-0">
                      {item.remainingAmount} {settings.currencySymbol || '£'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={dismissTrivialDebtPrompt}
                  className="min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] text-xs font-bold cursor-pointer active:scale-[0.97]"
                >
                  {t('debtTrivialKeepBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    waiveDebtRemainders(
                      pendingTrivialDebtPrompt.map((item) => ({
                        debtTxId: item.debtTxId,
                        debtEntryId: item.debtEntryId,
                      }))
                    );
                    showToast(t('debtTrivialWaivedToast'), 'success');
                  }}
                  className="min-h-[44px] rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold cursor-pointer active:scale-[0.97]"
                >
                  {t('debtTrivialWaiveBtn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main View Display with Isolated Per-Tab Heights */}
        <div className="flex-1 min-h-0 flex flex-col relative w-full">
          {selectedAccountId && (
            <div className="fixed inset-0 z-40 bg-black animate-in slide-in-from-right rtl:slide-in-from-left duration-250 flex flex-col overflow-y-auto overscroll-contain">
              <div className="w-full max-w-none md:max-w-7xl landscape:max-w-none mx-auto min-h-full flex flex-col bg-black">
                <React.Suspense fallback={null}>
                  <AccountDetailsView />
                </React.Suspense>
              </div>
            </div>
          )}

          {isBillSplitOpen && (
            <div className="fixed inset-0 z-40 bg-[var(--bg-primary)] animate-in slide-in-from-right rtl:slide-in-from-left duration-250 flex flex-col overflow-hidden">
              <BillsRuntimeErrorBoundary
                isOpen={isBillSplitOpen}
                isArabic={settings.language === 'ar'}
                onClose={closeBillSplit}
              >
                <BillSplitPage />
              </BillsRuntimeErrorBoundary>
            </div>
          )}

          {isDebtsViewOpen && (
            <div className="fixed inset-0 z-40 bg-[var(--bg-primary)] animate-in slide-in-from-right rtl:slide-in-from-left duration-250 flex flex-col overflow-hidden">
              <LazyChunkErrorBoundary
                isOpen={isDebtsViewOpen}
                isArabic={settings.language === 'ar'}
                onClose={() => setIsDebtsViewOpen(false)}
              >
                <React.Suspense
                  fallback={
                    <div className="w-full h-[100dvh] bg-[var(--bg-primary)] p-6 space-y-4">
                      <div className="h-12 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
                      <div className="h-24 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
                      <div className="h-44 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
                    </div>
                  }
                >
                  <DebtsView />
                </React.Suspense>
              </LazyChunkErrorBoundary>
            </div>
          )}

          {/* Native CSS Horizontal Scroll-Snap Slider Across Main Views */}
          <div
            ref={tabSliderRef}
            onScroll={handleSliderScroll}
            onTouchStart={() => {
              isUserTouchingRef.current = true;
              isProgrammaticScrollRef.current = false;
              targetTabRef.current = null;
            }}
            onTouchEnd={() => {
              isUserTouchingRef.current = false;
            }}
            onTouchCancel={() => {
              isUserTouchingRef.current = false;
            }}
            className="tabs-slider w-full flex-1 min-h-0 flex flex-row overflow-x-auto overflow-y-hidden snap-x snap-mandatory no-scrollbar"
            style={{
              scrollSnapType: 'x mandatory',
              WebkitOverflowScrolling: 'touch',
              overscrollBehaviorX: 'contain',
              scrollbarWidth: 'none',
            }}
          >
            {/* Tab 0: Home */}
            <div
              data-tab="home"
              onTouchStart={handleHomeTouchStart}
              onTouchMove={handleHomeTouchMove}
              onTouchEnd={handleHomeTouchEnd}
              onTouchCancel={handleHomeTouchCancel}
              className="w-full min-w-full h-full flex-shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain flex flex-col"
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: '100%',
                height: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                overflowY: 'auto',
                overflowX: 'hidden',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <HomeView isBarsVisible={true} />
            </div>

            {/* Tab 1: Budget */}
            <div
              data-tab="budget"
              className="w-full min-w-full h-full flex-shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain flex flex-col"
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: '100%',
                height: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                overflowY: 'auto',
                overflowX: 'hidden',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <BudgetView isBarsVisible={true} />
            </div>

            {/* Tab 2: Insights */}
            <div
              data-tab="insights"
              className="w-full min-w-full h-full flex-shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain flex flex-col"
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: '100%',
                height: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                overflowY: 'auto',
                overflowX: 'hidden',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <InsightsView isBarsVisible={true} />
            </div>

            {/* Tab 3: Accounts */}
            <div
              data-tab="accounts"
              className="w-full min-w-full h-full flex-shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain flex flex-col"
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: '100%',
                height: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                overflowY: 'auto',
                overflowX: 'hidden',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <AccountsView isBarsVisible={true} />
            </div>

            {/* Tab 4: Calculator */}
            <div
              data-tab="calculator"
              className="w-full min-w-full h-full flex-shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain flex flex-col pb-20 md:pb-28 landscape:pb-14"
              style={{
                flex: '0 0 100%',
                width: '100%',
                minWidth: '100%',
                height: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
                overflowY: 'auto',
                overflowX: 'hidden',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <CalculatorView isBarsVisible={true} />
            </div>
          </div>
          <MultiSelectActionBar />
          <Navigation isBarsVisible={true} />
        </div>

        {/* Slide-over & Conditionally Mounted Popups */}
        <BetaInstallBanner />
        <InstallChoiceHost />
        <Sidebar />
        {(isAddTxModalOpen || !!editingTx) && <TransactionModal />}
        {!!viewingTx && <TransactionDetailsModal />}
        {isAccountModalOpen && <AccountModal />}
        {isCategoryModalOpen && <CategoryModal />}
        <SyncConflictModal />
        {shareModalState.isOpen && <ShareFolderModal />}
        {!!remainingBalanceModalState?.isOpen && <RemainingBalanceModal />}

        <React.Suspense fallback={null}>
          {isUserProfileModalOpen && <UserProfileModal />}
          {isResetPeriodModalOpen && <ResetPeriodModal />}
          {isFilterModalOpen && <AdvancedFilterModal />}

          {isSharedHubModalOpen && (
            <SharedAccountsHubModal
              isOpen={isSharedHubModalOpen}
              onClose={navigateBack}
            />
          )}

          {isRecurringModalOpen && (
            <RecurringTransactionsModal
              isOpen={isRecurringModalOpen}
              onClose={navigateBack}
              onOpenAddModal={() => openAddTxModal()}
            />
          )}

          {isPinModalOpen && (
            <PinSetupModal
              isOpen={isPinModalOpen}
              onClose={navigateBack}
            />
          )}

          {isCameraScannerOpen && (
            <CameraTransactionScannerModal
              isOpen={isCameraScannerOpen}
              onClose={() => setIsCameraScannerOpen(false)}
              onOpenPrefilledTransaction={openAddTxModalWithDraft}
            />
          )}

          {isNativeAndroidSms && isDeviceMessagesOpen && (
            <DeviceMessagesModal
              isOpen={isDeviceMessagesOpen}
              onClose={() => setIsDeviceMessagesOpen(false)}
              onAcceptProposalToModal={handleOpenMessageAsDraft}
              onCreateManualFromMessage={handleOpenMessageAsDraft}
              onQuickApproveItems={handleQuickApproveMessages}
            />
          )}

          {isFeaturesModalOpen && (
            <LazyChunkErrorBoundary
              isOpen={isFeaturesModalOpen}
              isArabic={settings.language === 'ar'}
              onClose={navigateBack}
            >
              <AppFeaturesModal
                isOpen={isFeaturesModalOpen}
                onClose={navigateBack}
              />
            </LazyChunkErrorBoundary>
          )}

          {isSmartBudgetModalOpen && (
            <SmartBudgetModal
              isOpen={isSmartBudgetModalOpen}
              onClose={navigateBack}
            />
          )}

          {isSettingsModalOpen && (
            <SettingsModal
              isOpen={isSettingsModalOpen}
              onClose={navigateBack}
            />
          )}

          {isTransferFeesModalOpen && (
            <TransferFeesModal
              isOpen={isTransferFeesModalOpen}
              onClose={navigateBack}
            />
          )}
        </React.Suspense>

        {/* Automatic What's New on First Launch of each version */}
        <WhatsNewModal />

        {/* Android Exit Confirmation Modal */}
        <ExitConfirmModal
          isOpen={isExitModalOpen}
          onClose={cancelExit}
          onConfirmExit={confirmExit}
          exitHint={exitHint}
        />

        {/* Global Emoji Picker */}
        {isEmojiPickerOpen && (
          <EmojiPickerModal
            isOpen={isEmojiPickerOpen}
            onClose={closeEmojiPicker}
            onSelect={selectEmoji}
          />
        )}

        {/* Live Native Android APK/OTA Download Progress Overlay */}
        {nativeUpdateProgress && (
          <div
            role="status"
            aria-live="polite"
            dir={settings.language === 'ar' ? 'rtl' : 'ltr'}
            className="fixed inset-0 z-[360] flex items-center justify-center p-5 bg-black/75 backdrop-blur-md"
          >
            <div className="w-full max-w-xs rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-strong)] p-5 shadow-2xl space-y-3.5 text-center">
              <div className="text-sm font-extrabold text-[var(--text-primary)]">
                {nativeUpdateProgress.kind === 'apk'
                  ? settings.language === 'ar'
                    ? `جاري تحميل تحديث التطبيق${nativeUpdateProgress.version ? ` (v${nativeUpdateProgress.version})` : ''}`
                    : `Downloading App Update${nativeUpdateProgress.version ? ` (v${nativeUpdateProgress.version})` : ''}`
                  : settings.language === 'ar'
                  ? `جاري تطبيق التحديث الداخلي${nativeUpdateProgress.version ? ` (v${nativeUpdateProgress.version})` : ''}`
                  : `Applying Internal Update${nativeUpdateProgress.version ? ` (v${nativeUpdateProgress.version})` : ''}`}
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-transform duration-200 ease-out"
                  style={{
                    transformOrigin: settings.language === 'ar' ? 'right center' : 'left center',
                    transform: `scaleX(${Math.max(0.05, Math.min(1, nativeUpdateProgress.progress / 100))})`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                <span>
                  {nativeUpdateProgress.phase === 'verifying'
                    ? settings.language === 'ar'
                      ? 'جاري التحقق من الأمان (SHA-256)...'
                      : 'Verifying integrity (SHA-256)...'
                    : nativeUpdateProgress.phase === 'extracting'
                    ? settings.language === 'ar'
                      ? 'جاري تجهيز الملفات...'
                      : 'Preparing files...'
                    : settings.language === 'ar'
                    ? 'جاري التحميل...'
                    : 'Downloading...'}
                </span>
                <span className="font-bold text-emerald-400">
                  {Math.round(nativeUpdateProgress.progress)}%
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Biometric & PIN App Lock Screen */}
        <AppLockScreen
          isLocked={isAppLocked}
          onUnlocked={unlockApp}
        />
      </div>
    </div>
  );
};

export default function App() {
  const [newerSchemaDetected] = useState(() => isStoredSchemaNewer());

  if (newerSchemaDetected) {
    return <SchemaGuardNotice />;
  }

  return (
    <AppProvider>
      <NavigationProvider>
        <MainAppContent />
      </NavigationProvider>
    </AppProvider>
  );
}
