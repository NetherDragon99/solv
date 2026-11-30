import React, { useEffect, useState } from 'react';
import { useAppActions, useAppData, useAppUI } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import { Home, Target, PieChart, Landmark, Calculator, Plus, Camera, ReceiptText, Wallet } from 'lucide-react';
import { getActiveBillDraft } from '../utils/billSplitStore';

export const Navigation: React.FC<{ isBarsVisible?: boolean }> = React.memo(({ isBarsVisible: propBarsVisible }) => {
  const { budgetAlerts, settings, t } = useAppData();
  const {
    currentTab,
    selectedAccountId,
    isHeaderVisible,
    isSidebarOpen,
    isUserProfileModalOpen,
    isSharedHubModalOpen,
    isFeaturesModalOpen,
    isRecurringModalOpen,
    isPinModalOpen,
    isSmartBudgetModalOpen,
    isAddTxModalOpen,
    editingTx,
    viewingTx,
    isWhatsNewOpen,
    isEditingSpace,
    editingShareId,
    isAccountModalOpen,
    isCategoryModalOpen,
    isResetPeriodModalOpen,
    isFilterModalOpen,
    shareModalState,
    remainingBalanceModalState,
    activeSharedId,
    activeSharedSnapshot,
    activeShareDetailFolder,
    isBillSplitOpen,
    isCameraScannerOpen,
    isDeviceMessagesOpen,
    isTxMultiSelect,
    isCategoryMultiSelect,
    isAccountMultiSelect,
    isGlobalMultiSelect,
  } = useAppUI();
  const {
    setCurrentTab,
    openAddTxModal,
    openAddAccountModal,
    openAddCategoryModal,
    openBillSplit,
    setIsCameraScannerOpen,
  } = useAppActions();

  const { isDebtsViewOpen } = useAppUI();
  const isRtl = settings.language === 'ar';
  const [isFabMenuOpen, setIsFabMenuOpen] = useState<boolean>(false);
  const [hasActiveBillDraft, setHasActiveBillDraft] = useState<boolean>(() => Boolean(getActiveBillDraft()));

  useBackInterceptor('fab_menu', isFabMenuOpen, () => setIsFabMenuOpen(false));

  useEffect(() => {
    const syncDraft = () => setHasActiveBillDraft(Boolean(getActiveBillDraft()));
    window.addEventListener('bill_splits_updated', syncDraft);
    return () => window.removeEventListener('bill_splits_updated', syncDraft);
  }, []);

  useEffect(() => {
    setIsFabMenuOpen(false);
  }, [currentTab]);

  useEffect(() => {
    if (!isFabMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFabMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFabMenuOpen]);

  const isAnySubPageOrModalOpen = Boolean(
    selectedAccountId ||
    isSidebarOpen ||
    isUserProfileModalOpen ||
    isSharedHubModalOpen ||
    isFeaturesModalOpen ||
    isRecurringModalOpen ||
    isPinModalOpen ||
    isSmartBudgetModalOpen ||
    isAddTxModalOpen ||
    editingTx ||
    viewingTx ||
    isWhatsNewOpen ||
    isEditingSpace ||
    editingShareId ||
    isAccountModalOpen ||
    isCategoryModalOpen ||
    isResetPeriodModalOpen ||
    isFilterModalOpen ||
    shareModalState?.isOpen ||
    remainingBalanceModalState?.isOpen ||
    activeSharedId ||
    activeSharedSnapshot ||
    activeShareDetailFolder ||
    isBillSplitOpen ||
    isDebtsViewOpen ||
    isCameraScannerOpen ||
    isDeviceMessagesOpen ||
    isTxMultiSelect ||
    isCategoryMultiSelect ||
    isAccountMultiSelect ||
    isGlobalMultiSelect
  );

  const isNavVisible = (propBarsVisible !== undefined ? propBarsVisible : isHeaderVisible) && !isAnySubPageOrModalOpen;

  // Floating Action Button (+):
  // Hide on calculator tab, subpages, open modals, multi-select mode
  const showFab = currentTab !== 'calculator' && !isAnySubPageOrModalOpen;
  const usesExpandableFabMenu = currentTab === 'home' || currentTab === 'insights';

  // Floating action button click handler:
  const handleFabClick = () => {
    if (currentTab === 'accounts') {
      openAddAccountModal();
    } else if (currentTab === 'budget') {
      openAddCategoryModal();
    } else {
      setIsFabMenuOpen((prev) => !prev);
    }
  };

  const getFabAriaLabel = () => {
    if (currentTab === 'accounts') return t('addAccount');
    if (currentTab === 'budget') return t('addCategory');
    return t('addTransaction');
  };

  const tabs = [
    { key: 'home' as const, label: t('home'), icon: Home },
    { key: 'budget' as const, label: t('budget'), icon: Target },
    { key: 'insights' as const, label: t('insights'), icon: PieChart },
    { key: 'accounts' as const, label: t('accounts'), icon: Landmark },
    { key: 'calculator' as const, label: t('calculator'), icon: Calculator },
  ];

  const activeIndex = tabs.findIndex((tab) => tab.key === currentTab);

  return (
    <>
      {/* Backdrop when expandable + menu is open */}
      {showFab && usesExpandableFabMenu && isFabMenuOpen && (
        <div
          onClick={() => setIsFabMenuOpen(false)}
          className="fixed inset-0 z-[29] bg-black/45 transition-opacity duration-200"
        />
      )}

      {/* Floating Action Button (+) with Spring Pop-Out Menu (Add Tx / Camera / Bills) */}
      {showFab && (
        <div
          data-hidden={!isNavVisible ? 'true' : undefined}
          className="app-auto-fab fixed bottom-24 md:bottom-28 landscape:bottom-20 end-4 md:end-8 pointer-events-none z-30 flex flex-col items-end gap-2.5"
        >
          {usesExpandableFabMenu && (
            <div
              aria-hidden={!isFabMenuOpen}
              className={`flex flex-col items-end gap-2 origin-bottom-right rtl:origin-bottom-left transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                isFabMenuOpen
                  ? 'pointer-events-auto opacity-100 scale-100 translate-y-0'
                  : 'pointer-events-none opacity-0 scale-50 translate-y-8'
              }`}
            >
              {/* 1. Split Bill (Bills) */}
              <button
                type="button"
                tabIndex={isFabMenuOpen ? 0 : -1}
                onClick={() => {
                  setIsFabMenuOpen(false);
                  openBillSplit();
                }}
                className="relative min-h-[44px] ps-4 pe-3 py-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-strong)] shadow-xl flex items-center gap-2.5 text-xs font-extrabold text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
              >
                <span>{t('fabMenuBills')}</span>
                <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center relative">
                  <ReceiptText className="w-4 h-4" />
                  {hasActiveBillDraft && (
                    <span className="absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-[var(--status-warning)]" />
                  )}
                </span>
              </button>

              {/* 2. Add by Smart Camera */}
              <button
                type="button"
                tabIndex={isFabMenuOpen ? 0 : -1}
                onClick={() => {
                  setIsFabMenuOpen(false);
                  setIsCameraScannerOpen(true);
                }}
                className="min-h-[44px] ps-4 pe-3 py-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-strong)] shadow-xl flex items-center gap-2.5 text-xs font-extrabold text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
              >
                <span>{t('fabMenuCamera')}</span>
                <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                  <Camera className="w-4 h-4" />
                </span>
              </button>

              {/* 3. Add Regular Transaction */}
              <button
                type="button"
                tabIndex={isFabMenuOpen ? 0 : -1}
                onClick={() => {
                  setIsFabMenuOpen(false);
                  openAddTxModal();
                }}
                className="min-h-[44px] ps-4 pe-3 py-2 rounded-full bg-[var(--accent-primary)] border border-[var(--accent-primary)] shadow-xl flex items-center gap-2.5 text-xs font-extrabold text-[var(--text-on-accent)] cursor-pointer active:scale-[0.97]"
              >
                <span>{t('fabMenuAddTx')}</span>
                <span className="w-8 h-8 rounded-full bg-black/20 flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleFabClick}
            aria-expanded={usesExpandableFabMenu ? isFabMenuOpen : undefined}
            aria-label={getFabAriaLabel()}
            className="pointer-events-auto min-w-[44px] min-h-[44px] w-14 h-14 md:w-16 md:h-16 rounded-full bg-gradient-to-br from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 active:scale-95 text-black flex items-center justify-center shadow-2xl shadow-emerald-950/70 border border-emerald-300/40 transition cursor-pointer"
          >
            <Plus
              className={`w-7 h-7 md:w-8 md:h-8 stroke-[2.5] transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                usesExpandableFabMenu && isFabMenuOpen ? 'rotate-45' : 'rotate-0'
              }`}
            />
          </button>
        </div>
      )}

      {/* Bottom Nav Bar with 5 tabs and responsive tablet scaling */}
      <nav
        data-hidden={!isNavVisible ? 'true' : undefined}
        onWheel={(e) => {
          if (!isNavVisible || activeIndex < 0) return;
          const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
          if (Math.abs(dy) < 4) return;
          const now = Date.now();
          const lastAt = Number(e.currentTarget.dataset.wheelAt || '0');
          if (now - lastAt < 220) return;
          const rawDir = dy > 0 ? 1 : -1;
          const step = isRtl ? -rawDir : rawDir;
          const nextIdx = (activeIndex + step + tabs.length) % tabs.length;
          const nextTab = tabs[nextIdx];
          if (nextTab && nextTab.key !== currentTab) {
            e.currentTarget.dataset.wheelAt = String(now);
            setCurrentTab(nextTab.key);
          }
        }}
        className="app-auto-nav fixed bottom-0 left-0 right-0 z-20 bg-[#07090b]/95 border-t border-zinc-800/80 safe-area-bottom"
      >
        <div className="w-full max-w-md md:max-w-3xl lg:max-w-5xl mx-auto h-16 md:h-20 px-2 md:px-6 grid grid-cols-5 items-center relative">
          {/* Fluid Sliding Active Indicator (Inversion fixed for RTL Arabic) */}
          {activeIndex !== -1 && (
            <div
              className="absolute top-1 bottom-1 md:top-2 md:bottom-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 transition-all duration-300 ease-out pointer-events-none"
              style={{
                width: `${100 / tabs.length}%`,
                left: isRtl
                  ? `${(tabs.length - 1 - activeIndex) * (100 / tabs.length)}%`
                  : `${activeIndex * (100 / tabs.length)}%`,
              }}
            />
          )}

          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setCurrentTab(tab.key)}
                className={`flex flex-col md:flex-row md:gap-2 landscape:flex-row landscape:gap-1.5 items-center justify-center py-1 md:py-2 transition-colors duration-200 z-10 cursor-pointer h-full ${
                  isActive ? 'text-emerald-400 font-bold' : 'text-zinc-500 hover:text-zinc-300 font-medium'
                }`}
              >
                <div
                  className={`p-1 rounded-xl transition-transform duration-200 relative ${
                    isActive ? 'scale-110 text-emerald-400' : 'text-zinc-400'
                  }`}
                >
                  <Icon className="w-5 h-5 md:w-7 md:h-7" />
                  {tab.key === 'budget' && budgetAlerts.length > 0 && (
                    <span
                      className={`absolute top-0 right-0 w-2 h-2 md:w-2.5 md:h-2.5 rounded-full ${
                        budgetAlerts.some((a) => a.status === 'danger')
                          ? 'bg-red-500'
                          : 'bg-amber-400'
                      }`}
                    />
                  )}
                </div>
                <span className="text-[10px] md:text-sm font-medium mt-0.5 tracking-tight whitespace-nowrap truncate max-w-full px-1">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
});
