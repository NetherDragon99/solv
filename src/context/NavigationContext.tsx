import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useApp } from './AppContext';
import { CURRENT_APP_VERSION } from '../utils/versionChecker';
import { channelKey } from '../utils/channel';
import { TabType } from '../types';
import { registerNativeBackButton, exitNativeApp } from '../platform/backButton';

export interface NavigationContextType {
  goBack: () => void;
  isExitModalOpen: boolean;
  setIsExitModalOpen: (open: boolean) => void;
  confirmExit: () => void;
  cancelExit: () => void;
  exitHint: string | null;
  getPushedFramesCount: () => number;
  registerBackInterceptor: (id: string, onBack: () => void) => void;
  unregisterBackInterceptor: (id: string) => void;
}

export const NavigationContext = createContext<NavigationContextType | null>(null);

// Global safe helper so any UI button or handler can trigger deterministic Back navigation
export const navigateBack = () => {
  if (typeof window !== 'undefined') {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }
};

/**
 * Registers a component-local overlay/sheet/drawer in the global deterministic Back stack
 * so Browser / Mobile hardware Back closes the inner overlay back to its parent screen first,
 * and closing the overlay via an in-app button cleans up its history frame automatically.
 */
export function useBackInterceptor(
  id: string,
  isActive: boolean,
  onBack: () => void
): void {
  const ctx = useContext(NavigationContext);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const reg = ctx?.registerBackInterceptor;
  const unreg = ctx?.unregisterBackInterceptor;

  useEffect(() => {
    if (!isActive || !reg || !unreg) return;
    reg(id, () => onBackRef.current());
    return () => {
      unreg(id);
    };
  }, [id, isActive, reg, unreg]);
}

export const NavigationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const app = useApp();
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);
  const [exitHint, setExitHint] = useState<string | null>(null);
  const [activeInterceptorIds, setActiveInterceptorIds] = useState<string[]>([]);

  const isExitingAppRef = useRef(false);
  const appPushedFramesRef = useRef<number>(1);
  const initializedRef = useRef(false);
  const browserStackRef = useRef<string[]>(['root:home']);
  const ignorePopEventsRef = useRef<number>(0);
  const ignorePopResetTimerRef = useRef<number | null>(null);

  // Keep live references to app mutators and local interceptors to avoid stale closures inside popstate
  const appRef = useRef(app);
  appRef.current = app;

  const interceptorCallbacksRef = useRef<Map<string, () => void>>(new Map());
  const activeInterceptorIdsRef = useRef<string[]>([]);
  activeInterceptorIdsRef.current = activeInterceptorIds;

  const tabHistoryRef = useRef<TabType[]>(['home']);

  const registerBackInterceptor = useCallback((id: string, onBack: () => void) => {
    interceptorCallbacksRef.current.set(id, onBack);
    setActiveInterceptorIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const unregisterBackInterceptor = useCallback((id: string) => {
    interceptorCallbacksRef.current.delete(id);
    setActiveInterceptorIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev));
  }, []);

  // Synchronously reconcile tabHistoryRef so there is never an effect-order race
  const syncTabHistory = (curTab: TabType): TabType[] => {
    if (curTab === 'home') {
      tabHistoryRef.current = ['home'];
      return tabHistoryRef.current;
    }
    const cur = tabHistoryRef.current;
    if (cur[cur.length - 1] !== curTab) {
      tabHistoryRef.current = [
        'home',
        ...cur.slice(1).filter((t) => t !== curTab),
        curTab,
      ];
    }
    return tabHistoryRef.current;
  };

  // Compute current active visual stack descriptor (bottom-to-top, strictly matching handlePopState top-to-bottom)
  const computeActiveStack = useCallback((): string[] => {
    const s = appRef.current;
    const tabs = syncTabHistory(s.currentTab);
    const stack: string[] = ['root:home'];

    for (let i = 1; i < tabs.length; i++) {
      stack.push(`tab:${tabs[i]}`);
    }

    if (s.isTxMultiSelect || s.isCategoryMultiSelect || s.isAccountMultiSelect) {
      stack.push('mode:multiselect');
    }
    if (s.selectedAccountId) {
      stack.push(`subview:account_details:${s.selectedAccountId}`);
    }
    if (s.isBillSplitOpen) {
      stack.push(`subview:bill_split:${s.activeBillSplitId || 'draft'}`);
    }
    if (s.isDebtsViewOpen) {
      stack.push('subview:debts');
    }
    if (s.activeLiveBillId) {
      stack.push(`subview:live_bill:${s.activeLiveBillId}`);
    }
    if (s.activeSharedId || s.activeSharedSnapshot) {
      stack.push(`subview:standalone_share:${s.activeSharedId || 'snapshot'}`);
    }
    if (s.isSidebarOpen) {
      stack.push('modal:sidebar');
    }
    if (s.isSharedHubModalOpen) {
      stack.push('modal:shared_hub');
    }
    if (s.activeShareDetailFolder) {
      stack.push(`subview:share_detail:${s.activeShareDetailFolder.id || 'space'}`);
    }
    if (s.isEditingSpace || s.editingShareId) {
      stack.push('modal:editing_space');
    }
    if (s.shareModalState?.isOpen) {
      stack.push('modal:share');
    }
    if (s.remainingBalanceModalState?.isOpen) {
      stack.push('modal:remaining_balance');
    }
    if (s.isPinModalOpen) {
      stack.push('modal:pin');
    }
    if (s.isSmartBudgetModalOpen) {
      stack.push('modal:smart_budget');
      if (s.activePoolDrillDown) {
        stack.push(`modal:budget_pool_drilldown:${s.activePoolDrillDown}`);
      }
    }
    if (s.isSettingsModalOpen) {
      stack.push('modal:settings');
    }
    if (s.isExportModalOpen) {
      stack.push('modal:export');
    }
    if (s.isImportModalOpen) {
      stack.push('modal:import');
    }
    if (s.isTransferFeesModalOpen) {
      stack.push('modal:transfer_fees');
    }
    if (s.isRecurringModalOpen) {
      stack.push('modal:recurring');
    }
    if (s.isUserProfileModalOpen) {
      stack.push('modal:user_profile');
    }
    if (s.isFeaturesModalOpen) {
      stack.push('modal:features');
      if (s.selectedFeatureId) {
        stack.push(`subview:feature_guide:preview:${s.selectedFeatureId}`);
      }
    }
    if (s.isWhatsNewOpen) {
      stack.push('modal:whats_new');
    }
    if (s.isFilterModalOpen) {
      stack.push('modal:filter');
    }
    if (s.isResetPeriodModalOpen) {
      stack.push('modal:reset_period');
    }
    if (s.isDeviceMessagesOpen) {
      stack.push('modal:device_messages');
    }
    if (s.isCameraScannerOpen) {
      stack.push('modal:camera_scanner');
    }
    if (s.isAccountModalOpen) {
      stack.push('modal:account');
    }
    if (s.isCategoryModalOpen) {
      stack.push('modal:category');
    }
    if (s.viewingTx) {
      stack.push(`modal:view_tx:${s.viewingTx.id}`);
    }
    if (s.isAddTxModalOpen || s.editingTx) {
      stack.push(s.editingTx ? `modal:edit_tx:${s.editingTx.id}` : 'modal:add_tx');
    }
    if (s.isEmojiPickerOpen) {
      stack.push('modal:emoji_picker');
    }
    if (s.customDialogState) {
      stack.push('modal:custom_dialog');
    }

    for (const localId of activeInterceptorIdsRef.current) {
      stack.push(`local:${localId}`);
    }

    return stack;
  }, []);

  // 1. Root sentinel initialization on mount (base-path & query-param safe)
  useEffect(() => {
    try {
      const initStack = computeActiveStack();
      window.history.replaceState({ __mm_root: true, depth: 0 }, '', window.location.href);
      for (let i = 0; i < initStack.length; i++) {
        window.history.pushState(
          { __mm_frame: true, token: initStack[i], depth: i + 1 },
          '',
          window.location.href
        );
      }
      browserStackRef.current = initStack;
      appPushedFramesRef.current = initStack.length;
    } catch {}
    initializedRef.current = true;
  }, [computeActiveStack]);

  // 2. Self-healing bidirectional sync between UI stack and window.history:
  //    - Stack grows -> pushState new frame(s)
  //    - Lateral transition (e.g. Camera -> AddTxModal) -> replaceState top frame
  //    - Stack shrinks via in-app close/save/tab button -> unwind surplus history frame(s) via history.go(-delta)
  useEffect(() => {
    if (!initializedRef.current) return;

    const stack = computeActiveStack();
    const prev = browserStackRef.current;

    if (stack.length === prev.length && stack.every((tok, idx) => tok === prev[idx])) {
      return;
    }

    if (stack.length > prev.length) {
      try {
        for (let i = prev.length; i < stack.length; i++) {
          window.history.pushState(
            { __mm_frame: true, token: stack[i], depth: i + 1 },
            '',
            window.location.href
          );
          appPushedFramesRef.current++;
        }
      } catch {}
      browserStackRef.current = stack;
      return;
    }

    if (stack.length === prev.length) {
      try {
        window.history.replaceState(
          { __mm_frame: true, token: stack[stack.length - 1], depth: stack.length },
          '',
          window.location.href
        );
      } catch {}
      browserStackRef.current = stack;
      return;
    }

    // stack.length < prev.length -> closed in-app without popstate! Clean up orphan browser frame(s) silently.
    const delta = prev.length - stack.length;
    browserStackRef.current = stack;
    appPushedFramesRef.current = Math.max(1, appPushedFramesRef.current - delta);

    if (delta > 0 && typeof window !== 'undefined' && window.history.length > 1) {
      ignorePopEventsRef.current += 1;
      if (ignorePopResetTimerRef.current) {
        window.clearTimeout(ignorePopResetTimerRef.current);
      }
      ignorePopResetTimerRef.current = window.setTimeout(() => {
        ignorePopEventsRef.current = 0;
        ignorePopResetTimerRef.current = null;
      }, 350);
      try {
        // HTML5 history.go(-delta) traverses delta entries and dispatches a single popstate event
        window.history.go(-delta);
      } catch {
        ignorePopEventsRef.current = Math.max(0, ignorePopEventsRef.current - 1);
      }
    }
  }, [
    computeActiveStack,
    activeInterceptorIds,
    app.currentTab,
    app.isTxMultiSelect,
    app.isCategoryMultiSelect,
    app.isAccountMultiSelect,
    app.selectedAccountId,
    app.isBillSplitOpen,
    app.activeBillSplitId,
    app.isDebtsViewOpen,
    app.activeLiveBillId,
    app.activeSharedId,
    app.activeSharedSnapshot,
    app.isSidebarOpen,
    app.isSharedHubModalOpen,
    app.activeShareDetailFolder,
    app.isEditingSpace,
    app.editingShareId,
    app.shareModalState?.isOpen,
    app.remainingBalanceModalState?.isOpen,
    app.isPinModalOpen,
    app.isSmartBudgetModalOpen,
    app.activePoolDrillDown,
    app.isSettingsModalOpen,
    app.isExportModalOpen,
    app.isImportModalOpen,
    app.isTransferFeesModalOpen,
    app.isRecurringModalOpen,
    app.isUserProfileModalOpen,
    app.isFeaturesModalOpen,
    app.selectedFeatureId,
    app.featureGuideLayout,
    app.isWhatsNewOpen,
    app.isFilterModalOpen,
    app.isResetPeriodModalOpen,
    app.isDeviceMessagesOpen,
    app.isCameraScannerOpen,
    app.isAccountModalOpen,
    app.isCategoryModalOpen,
    app.viewingTx?.id,
    app.isAddTxModalOpen,
    app.editingTx?.id,
    app.isEmojiPickerOpen,
    app.customDialogState,
  ]);

  // 3. Popstate handler: Step-by-step hardware/browser Back resolution & Root Exit Sentinel
  useEffect(() => {
    const handlePopState = () => {
      if (
        isExitingAppRef.current ||
        (window as any).__mm_switching_channel ||
        (window as any).__mm_allow_exit
      ) {
        return;
      }

      // Ignore synthetic cleanup popstate triggered after an in-app close/save button
      if (ignorePopEventsRef.current > 0) {
        ignorePopEventsRef.current = Math.max(0, ignorePopEventsRef.current - 1);
        return;
      }

      const s = appRef.current;

      // NON-DISMISSIBLE MODAL: Replace vs Merge conflict gate must NEVER be closed by Back
      if (s.pendingSyncConflict) {
        try {
          window.history.pushState({ __mm_non_dismissible: true }, '', window.location.href);
        } catch {}
        return;
      }

      // App Lock: Lock screen must never be dismissed by Back
      if (s.isAppLocked) {
        try {
          window.history.pushState({ __mm_locked: true }, '', window.location.href);
        } catch {}
        return;
      }

      // If Exit Confirmation Modal is already showing: dismiss it and restore root frame
      if (isExitModalOpen) {
        setIsExitModalOpen(false);
        try {
          window.history.pushState(
            { __mm_frame: true, token: 'root:home', depth: 1 },
            '',
            window.location.href
          );
        } catch {}
        browserStackRef.current = ['root:home'];
        appPushedFramesRef.current = 1;
        return;
      }

      // Record that the browser just popped 1 frame if we were above root
      if (browserStackRef.current.length > 1) {
        browserStackRef.current = browserStackRef.current.slice(0, -1);
        appPushedFramesRef.current = Math.max(1, appPushedFramesRef.current - 1);
      }

      // Layer 0: Component-local inner sheets / popups / wizards (LIFO)
      const localIds = activeInterceptorIdsRef.current;
      if (localIds.length > 0) {
        const topId = localIds[localIds.length - 1];
        const cb = interceptorCallbacksRef.current.get(topId);
        if (cb) {
          cb();
          return;
        }
      }

      // Layer 1: Global Dialogs & Pickers
      if (s.customDialogState) {
        s.closeCustomDialog();
        return;
      }
      if (s.isEmojiPickerOpen) {
        s.closeEmojiPicker();
        return;
      }

      // Layer 2: Transactions & Cards
      if (s.isAddTxModalOpen || s.editingTx) {
        s.closeAddTxModal();
        s.closeEditTxModal();
        return;
      }
      if (s.viewingTx) {
        s.closeTxDetailsModal();
        return;
      }

      // Layer 3: Entity & Scanner Modals
      if (s.isCategoryModalOpen) {
        s.closeCategoryModal();
        return;
      }
      if (s.isAccountModalOpen) {
        s.closeAccountModal();
        return;
      }
      if (s.isCameraScannerOpen) {
        s.setIsCameraScannerOpen(false);
        return;
      }
      if (s.isDeviceMessagesOpen) {
        s.setIsDeviceMessagesOpen(false);
        return;
      }
      if (s.isResetPeriodModalOpen) {
        s.setIsResetPeriodModalOpen(false);
        return;
      }
      if (s.isFilterModalOpen) {
        s.setIsFilterModalOpen(false);
        return;
      }
      if (s.isWhatsNewOpen) {
        s.setIsWhatsNewOpen(false);
        try {
          localStorage.setItem(channelKey('last_seen_app_version'), CURRENT_APP_VERSION);
        } catch {}
        return;
      }
      if (s.isFeaturesModalOpen && s.selectedFeatureId) {
        s.setSelectedFeatureId(null);
        s.setFeatureGuideLayout('grid');
        return;
      }
      if (s.isFeaturesModalOpen) {
        s.setIsFeaturesModalOpen(false);
        s.setSelectedFeatureId(null);
        s.setFeatureGuideLayout('grid');
        return;
      }
      if (s.isUserProfileModalOpen) {
        s.setIsUserProfileModalOpen(false);
        return;
      }
      if (s.isRecurringModalOpen) {
        s.setIsRecurringModalOpen(false);
        return;
      }
      if (s.isTransferFeesModalOpen) {
        s.setIsTransferFeesModalOpen(false);
        return;
      }
      if (s.isImportModalOpen) {
        s.setIsImportModalOpen(false);
        return;
      }
      if (s.isExportModalOpen) {
        s.setIsExportModalOpen(false);
        return;
      }
      if (s.isSettingsModalOpen) {
        s.setIsSettingsModalOpen(false);
        return;
      }
      if (s.activePoolDrillDown) {
        s.setActivePoolDrillDown(null);
        return;
      }
      if (s.isSmartBudgetModalOpen) {
        s.setIsSmartBudgetModalOpen(false);
        return;
      }
      if (s.isPinModalOpen) {
        s.setIsPinModalOpen(false);
        return;
      }
      if (s.remainingBalanceModalState?.isOpen) {
        s.closeRemainingBalanceModal();
        return;
      }
      if (s.shareModalState?.isOpen) {
        s.closeShareModal();
        return;
      }

      // Layer 4: Shared Spaces & Sidebar
      if (s.isEditingSpace || s.editingShareId) {
        s.setIsEditingSpace(false);
        s.setEditingShareId(null);
        return;
      }
      if (s.activeShareDetailFolder) {
        s.setActiveShareDetailFolder(null);
        return;
      }
      if (s.isSharedHubModalOpen) {
        s.setIsSharedHubModalOpen(false);
        return;
      }
      if (s.isSidebarOpen) {
        s.setIsSidebarOpen(false);
        return;
      }

      // Layer 5: Full-Screen Subpages (Standalone Share, Live Bill Guest View, Bill Split, Account Details)
      if (s.activeSharedId || s.activeSharedSnapshot) {
        s.closeSharedLiveView();
        return;
      }
      if (s.activeLiveBillId) {
        s.closeLiveBillView();
        return;
      }
      if (s.isBillSplitOpen) {
        s.closeBillSplit();
        return;
      }
      if (s.isDebtsViewOpen) {
        s.setIsDebtsViewOpen(false);
        return;
      }
      if (s.selectedAccountId) {
        s.setSelectedAccountId(null);
        return;
      }

      // Layer 6: Multi-select Mode
      if (s.isTxMultiSelect || s.isCategoryMultiSelect || s.isAccountMultiSelect) {
        s.clearGlobalSelection();
        return;
      }

      // Layer 7: Main Navigation Tabs (step back through visited tabs in reverse order until Home)
      if (tabHistoryRef.current.length > 1) {
        tabHistoryRef.current = tabHistoryRef.current.slice(0, -1);
        const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1] || 'home';
        s.setCurrentTab(prevTab);
        return;
      }
      if (s.currentTab !== 'home') {
        tabHistoryRef.current = ['home'];
        s.setCurrentTab('home');
        return;
      }

      // ROOT LEVEL REACHED: User is on Home with zero modals/subpages open -> re-push sentinel & ask before exiting
      try {
        window.history.pushState(
          { __mm_frame: true, depth: 1, token: 'root:home' },
          '',
          window.location.href
        );
      } catch {}
      browserStackRef.current = ['root:home'];
      appPushedFramesRef.current = 1;
      setIsExitModalOpen(true);
    };

    window.addEventListener('popstate', handlePopState);
    const removeNativeBack = registerNativeBackButton(() => {
      navigateBack();
    });
    return () => {
      window.removeEventListener('popstate', handlePopState);
      removeNativeBack();
    };
  }, [isExitModalOpen]);

  const confirmExit = () => {
    isExitingAppRef.current = true;
    (window as any).__mm_allow_exit = true;

    if (exitNativeApp()) {
      return;
    }

    const frames = Math.max(1, appPushedFramesRef.current || 1);
    try {
      window.history.go(-(frames + 1));
    } catch {}

    setTimeout(() => {
      try {
        window.close();
      } catch {}

      setExitHint(appRef.current.t('exitAppHint'));
    }, 400);
  };

  const cancelExit = () => {
    setIsExitModalOpen(false);
    setExitHint(null);
    isExitingAppRef.current = false;
    (window as any).__mm_allow_exit = false;
  };

  return (
    <NavigationContext.Provider
      value={{
        goBack: navigateBack,
        isExitModalOpen,
        setIsExitModalOpen,
        confirmExit,
        cancelExit,
        exitHint,
        getPushedFramesCount: () => appPushedFramesRef.current,
        registerBackInterceptor,
        unregisterBackInterceptor,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
};

export const useNavigation = () => {
  const context = useContext(NavigationContext);
  if (!context) {
    return {
      goBack: navigateBack,
      isExitModalOpen: false,
      setIsExitModalOpen: () => {},
      confirmExit: () => {},
      cancelExit: () => {},
      exitHint: null,
      getPushedFramesCount: () => 1,
      registerBackInterceptor: () => {},
      unregisterBackInterceptor: () => {},
    };
  }
  return context;
};
