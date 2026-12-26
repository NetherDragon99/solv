import {
  IS_BETA_BUILD,
  checkBetaAvailability,
  STABLE_BASE_URL,
  BETA_BASE_URL,
  switchChannelWithHistoryUnwind,
  setPreferredChannel,
} from '../utils/channel';
import {
  CURRENT_APP_VERSION,
  formatVersionLabel,
  formatFullVersionWithBuild,
  isAutoUpdateEnabled,
  setAutoUpdateEnabled,
  checkForAppUpdates,
  applyLatestAppUpdate,
  checkForNewerOfficialRelease,
  type StableReleaseCheckResult,
} from '../utils/versionChecker';
import {
  applyUpdateSafely,
  getIsUpdateReady,
  getLatestPreUpdateSnapshot,
  restoreFromPreUpdateSnapshot,
} from '../utils/autoUpdateService';
import { saveItemToIndexedDB } from '../utils/indexedDB';
import { exportAllDataAsJSON } from '../utils/storage';
import { clearUnconfirmedCameraPrices } from '../utils/cameraCatalog';
import { useNavigation } from '../context/NavigationContext';
import { isNativeShell } from '../platform/runtime';
import { JoinBetaWarningModal } from './JoinBetaWarningModal';
import { ExportCustomizeModal } from './ExportCustomizeModal';
import { ImportCustomizeModal } from './ImportCustomizeModal';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Sliders,
  Calendar,
  Coins,
  Globe,
  Moon,
  Sun,
  Monitor,
  MessageSquare,
  Bell,
  Shield,
  KeyRound,
  Clock,
  Lock,
  Search,
  Check,
  ChevronRight,
  RefreshCw,
  Download,
  Upload,
  Folder,
  RotateCw,
  Sparkles,
  ExternalLink,
  Loader2,
  Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { WeekStartDay, ThemeMode, MessageLanguageMode } from '../types';
import {
  DEFAULT_TOAST_DURATION_SECONDS,
  MIN_TOAST_DURATION_SECONDS,
  MAX_TOAST_DURATION_SECONDS,
} from '../utils/constants';
import { WORLD_CURRENCIES, CurrencyOption } from '../utils/currencies';
import {
  loadSecuritySettings,
  saveSecuritySettings,
  isBiometricAvailable,
  isAppLockEnabledLocally,
  setAppLockEnabledLocally,
  getAppLockGracePeriod,
  setAppLockGracePeriod,
} from '../utils/security';
import { PasscodeVerificationModal } from './PasscodeVerificationModal';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const {
    settings,
    updateSettings,
    setIsPinModalOpen,
    setIsTransferFeesModalOpen,
    isExportModalOpen,
    setIsExportModalOpen,
    isImportModalOpen,
    setIsImportModalOpen,
    lockApp,
    showToast,
    showConfirm,
    accounts,
    categories,
    transactions,
    recurringTransactions,
    t,
    repairAppLedgerAndBudgets,
  } = useApp();

  const isArabic = settings.language === 'ar';

  const currencyMenuRef = useRef<HTMLDivElement | null>(null);
  const [currencySearch, setCurrencySearch] = useState('');
  const [currencyDropdownOpen, setCurrencyDropdownOpen] = useState(false);

  // Security & App Lock State
  const [securitySettings, setSecuritySettings] = useState(() => loadSecuritySettings());
  const [localLockEnabled, setLocalLockEnabled] = useState(() => isAppLockEnabledLocally());
  const [gracePeriod, setGracePeriod] = useState(() => getAppLockGracePeriod());
  const [isBioSupported, setIsBioSupported] = useState<boolean>(true);
  const [passcodeModal, setPasscodeModal] = useState<{
    isOpen: boolean;
    mode: 'disable_lock' | 'change_grace';
    targetGrace?: number;
  }>({ isOpen: false, mode: 'disable_lock' });

  const { getPushedFramesCount } = useNavigation();
  const [autoUpdateEnabled, setAutoUpdateState] = useState(() => isAutoUpdateEnabled());
  const [isBetaAvailable, setIsBetaAvailable] = useState<boolean | null>(null);
  const [isJoinBetaModalOpen, setIsJoinBetaModalOpen] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateStep, setUpdateStep] = useState<string | null>(null);
  const [isUpdateReady, setIsUpdateReady] = useState(() => getIsUpdateReady());
  const [newerStableInfo, setNewerStableInfo] = useState<StableReleaseCheckResult | null>(null);
  const [isStableNoticeDismissed, setIsStableNoticeDismissed] = useState(false);
  const [isRepairing, setIsRepairing] = useState(false);

  useEffect(() => {
    const onUpdateReady = () => setIsUpdateReady(true);
    window.addEventListener('mm_update_ready', onUpdateReady);
    return () => window.removeEventListener('mm_update_ready', onUpdateReady);
  }, []);

  useEffect(() => {
    if (!IS_BETA_BUILD) return;
    let active = true;
    checkForNewerOfficialRelease()
      .then((res) => {
        if (!active || !res?.hasNewerStable) return;
        try {
          const dismissed = sessionStorage.getItem('mm_dismiss_stable_notice');
          if (dismissed === res.stableVersion) return;
        } catch {}
        setNewerStableInfo(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleDismissStableNotice = () => {
    setIsStableNoticeDismissed(true);
    try {
      if (newerStableInfo?.stableVersion) {
        sessionStorage.setItem('mm_dismiss_stable_notice', newerStableInfo.stableVersion);
      }
    } catch {}
  };

  const handleSwitchToStable = async () => {
    const confirmed = await showConfirm({
      title: isArabic ? 'الانتقال إلى النسخة المستقرة' : 'Switch to Official Stable',
      message: t('confirmSwitchToStable'),
      confirmText: isArabic ? 'الانتقال الآن' : 'Switch Now',
    });
    if (confirmed) {
      setPreferredChannel('stable');
      if (newerStableInfo?.stableBaseUrl) {
        window.location.href = newerStableInfo.stableBaseUrl;
      }
    }
  };

  const handleApplyUpdateNow = async () => {
    setIsCheckingUpdate(true);
    setUpdateStep(isArabic ? 'جاري تطبيق التحديث بأمان...' : 'Applying update safely...');
    try {
      await applyUpdateSafely({ force: true });
    } catch (err: any) {
      setIsCheckingUpdate(false);
      setUpdateStep(null);
      showToast(err?.message || 'Failed to apply update', 'error');
    }
  };

  const handleManualCheckAndUpdate = async () => {
    if (isCheckingUpdate) return;
    setIsCheckingUpdate(true);
    setUpdateStep(isArabic ? 'جاري فحص التحديثات...' : 'Checking for updates...');

    try {
      const res = await checkForAppUpdates();
      if (res.hasUpdate) {
        setUpdateStep(
          isArabic
            ? `تم العثور على إصدار جديد (v${res.latestVersion})! جاري التثبيت...`
            : `New version (v${res.latestVersion}) found! Installing...`
        );
        showToast(
          isArabic
            ? `تم توفر إصدار جديد (v${res.latestVersion})! جاري تحديث التطبيق الآن...`
            : `New version available (v${res.latestVersion})! Updating app now...`,
          'info'
        );
        setTimeout(() => {
          Promise.resolve(
            applyLatestAppUpdate((step) => {
              if (step === 'service_worker') {
                setUpdateStep(isArabic ? 'تحديث مشغل الخدمة...' : 'Updating Service Worker...');
              } else if (step === 'cache_cleanup') {
                setUpdateStep(isArabic ? 'مسح الذاكرة المؤقتة القديمة...' : 'Clearing outdated caches...');
              } else if (step.startsWith('downloading')) {
                const pct = step.includes(':') ? step.split(':')[1] : '';
                setUpdateStep(
                  isArabic
                    ? `جاري تحميل التحديث الداخلي${pct ? ` (${pct}%)` : '...'}`
                    : `Downloading internal update${pct ? ` (${pct}%)` : '...'}`
                );
              } else if (step.startsWith('verifying')) {
                setUpdateStep(isArabic ? 'جاري التحقق من سلامة التحديث...' : 'Verifying update integrity...');
              } else if (step.startsWith('extracting')) {
                setUpdateStep(isArabic ? 'جاري تجهيز التحديث الداخلي...' : 'Preparing internal update...');
              } else if (step === 'reloading') {
                setUpdateStep(isArabic ? 'إعادة تشغيل التطبيق بالنسخة الجديدة...' : 'Reloading into new version...');
              }
            })
          )
            .catch(() => {})
            .finally(() => {
              setUpdateStep(null);
              setIsCheckingUpdate(false);
            });
        }, 500);
      } else {
        setUpdateStep(null);
        setIsCheckingUpdate(false);
        showToast(
          isArabic
            ? 'تطبيقك مُحدّث بالكامل إلى أحدث إصدار!'
            : 'Your app is up to date with the latest version!',
          'success'
        );
      }
    } catch (err) {
      console.warn('[SettingsModal] Manual update check error:', err);
      setUpdateStep(null);
      setIsCheckingUpdate(false);
      showToast(
        isArabic ? 'تعذر فحص التحديثات في الوقت الحالي' : 'Could not check for updates right now',
        'error'
      );
    }
  };

  const handleRestorePreUpdateSnapshot = async () => {
    try {
      const snapshot = await getLatestPreUpdateSnapshot();
      if (!snapshot) {
        showToast(t('noPreUpdateSnapshotFound'), 'info');
        return;
      }

      const dateStr = new Date(snapshot.timestamp).toLocaleString(isArabic ? 'ar-EG' : 'en-US');
      const confirmPrompt = `${t('confirmRestorePreUpdateSnapshot')}\n\n${t('snapshotDate')}: ${dateStr}\n${t('snapshotVersion')}: ${snapshot.versionLabel || snapshot.version}`;

      const confirmed = await showConfirm({
        title: isArabic ? 'استعادة نسخة ما قبل التحديث' : 'Restore Pre-Update Snapshot',
        message: confirmPrompt,
        confirmText: isArabic ? 'استعادة الآن' : 'Restore Now',
      });
      if (confirmed) {
        const ok = await restoreFromPreUpdateSnapshot(snapshot.id);
        if (ok) {
          showToast(t('preUpdateSnapshotRestored'), 'success');
          setTimeout(() => {
            window.location.reload();
          }, 600);
        } else {
          showToast(isArabic ? 'فشلت الاستعادة من النسخة' : 'Failed to restore snapshot', 'error');
        }
      }
    } catch (err) {
      console.error('[SettingsModal] Error restoring pre-update snapshot:', err);
      showToast(isArabic ? 'حدث خطأ أثناء الاستعادة' : 'Error during restoration', 'error');
    }
  };

  useEffect(() => {
    if (!IS_BETA_BUILD) {
      checkBetaAvailability().then(setIsBetaAvailable).catch(() => setIsBetaAvailable(false));
    }
  }, []);

  const handleToggleAutoUpdate = () => {
    const nextVal = !autoUpdateEnabled;
    setAutoUpdateState(nextVal);
    setAutoUpdateEnabled(nextVal);
    showToast(
      isArabic
        ? nextVal
          ? 'تم تفعيل التحديث التلقائي في الخلفية'
          : 'تم تعطيل التحديث التلقائي'
        : nextVal
        ? 'Automatic background updates enabled'
        : 'Automatic background updates disabled',
      'info'
    );
  };

  const handleToggleJoinBeta = () => {
    if (isBetaAvailable === false) {
      showToast(t('betaNotAvailable'), 'info');
      return;
    }
    setIsJoinBetaModalOpen(true);
  };

  const handleConfirmJoinBeta = async (downloadBackup: boolean) => {
    try {
      const snapshotPayload = {
        version: CURRENT_APP_VERSION,
        versionLabel: formatVersionLabel(CURRENT_APP_VERSION),
        type: 'pre_beta_safety_backup',
        backupDate: new Date().toISOString(),
        timestamp: Date.now(),
        accounts,
        categories,
        transactions,
        settings,
        recurringTransactions,
      };
      await saveItemToIndexedDB('mm_pre_beta_backup', snapshotPayload);

      if (downloadBackup) {
        exportAllDataAsJSON({ accounts, categories, transactions, settings, recurringTransactions });
      }

      const isReachable = await checkBetaAvailability(true);
      if (!isReachable) {
        showToast(t('betaUnreachableToast'), 'error');
        setIsJoinBetaModalOpen(false);
        return;
      }

      setPreferredChannel('beta');
      updateSettings({ joinBeta: true });

      showToast(t('switchingToBetaToast'), 'info');
      setIsJoinBetaModalOpen(false);

      const frames = typeof getPushedFramesCount === 'function' ? getPushedFramesCount() : 1;
      setTimeout(() => {
        switchChannelWithHistoryUnwind(BETA_BASE_URL, frames);
      }, 350);
    } catch (err) {
      console.error('Error switching to beta channel:', err);
      showToast(isArabic ? 'حدث خطأ أثناء الانتقال للبيتا' : 'Error switching to Beta', 'error');
      setIsJoinBetaModalOpen(false);
    }
  };

  const handleLeaveBeta = async () => {
    const confirmed = await showConfirm({
      title: isArabic ? 'العودة إلى النسخة المستقرة' : 'Leave Beta Channel',
      message: t('confirmLeaveBeta'),
      confirmText: isArabic ? 'العودة للمستقرة' : 'Leave Beta',
    });
    if (confirmed) {
      setPreferredChannel('stable');
      updateSettings({ joinBeta: false });
      showToast(t('leavingBetaToast'), 'info');
      const frames = typeof getPushedFramesCount === 'function' ? getPushedFramesCount() : 1;
      setTimeout(() => {
        switchChannelWithHistoryUnwind(STABLE_BASE_URL, frames);
      }, 350);
    }
  };

  useEffect(() => {
    isBiometricAvailable().then(setIsBioSupported).catch(() => setIsBioSupported(false));
  }, []);

  useEffect(() => {
    if (isOpen) {
      setSecuritySettings(loadSecuritySettings());
      setLocalLockEnabled(isAppLockEnabledLocally());
      setGracePeriod(getAppLockGracePeriod());
    }
  }, [isOpen]);

  // Click outside auto-closes currency dropdown
  useEffect(() => {
    if (!currencyDropdownOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (currencyMenuRef.current && !currencyMenuRef.current.contains(e.target as Node)) {
        setCurrencyDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [currencyDropdownOpen]);

  const filteredCurrencies = useMemo(() => {
    if (!currencySearch.trim()) return WORLD_CURRENCIES;
    const q = currencySearch.toLowerCase().trim();
    return WORLD_CURRENCIES.filter((c) => {
      const matchCode = c.code.toLowerCase().includes(q);
      const matchSymbol = c.symbol.toLowerCase().includes(q);
      const matchEn = c.name.en.toLowerCase().includes(q);
      const matchAr = c.name.ar.toLowerCase().includes(q);
      return matchCode || matchSymbol || matchEn || matchAr;
    });
  }, [currencySearch]);

  const activeCurrency = useMemo(() => {
    return (
      WORLD_CURRENCIES.find((c) => c.symbol === settings.currencySymbol) ||
      WORLD_CURRENCIES[2]
    );
  }, [settings.currencySymbol]);

  const handleSelectCurrency = (cur: CurrencyOption) => {
    updateSettings({ currencySymbol: cur.symbol });
    setCurrencyDropdownOpen(false);
    showToast(
      isArabic
        ? `تم تغيير العملة إلى ${cur.name.ar} (${cur.symbol})`
        : `Currency changed to ${cur.name.en} (${cur.symbol})`,
      'success'
    );
  };

  const isAppLockOn = Boolean(
    securitySettings.isLockEnabled && localLockEnabled && securitySettings.pinHash
  );

  if (!isOpen) return null;

  return (
    <div
      className="modal-safe-overlay fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md transition-opacity duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] flex flex-col bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden text-zinc-100 min-w-0"
        onClick={(e) => e.stopPropagation()}
        dir={isArabic ? 'rtl' : 'ltr'}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-zinc-800/80 flex items-center justify-between shrink-0 bg-zinc-900/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-blue-950/40">
              <Sliders className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-white truncate">
                {t('settingsModalTitle')}
              </h3>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {t('settingsModalDesc')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-zinc-850 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 min-w-0">
          {/* Section 1: Primary Currency */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              <span>{isArabic ? 'العملة الأساسية' : 'Primary Currency'}</span>
            </label>
            <div ref={currencyMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setCurrencyDropdownOpen(!currencyDropdownOpen)}
                className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-semibold text-white hover:border-zinc-700 transition cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-amber-500/20 text-amber-400 font-bold flex items-center justify-center text-xs">
                    {activeCurrency.symbol}
                  </span>
                  <span>
                    {activeCurrency.code} — {isArabic ? activeCurrency.name.ar : activeCurrency.name.en}
                  </span>
                </div>
                <span className="text-zinc-500 text-[10px]">▼</span>
              </button>

              {currencyDropdownOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute z-40 left-0 right-0 mt-1 rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl p-2 max-h-56 overflow-y-auto space-y-1"
                >
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                    <input
                      type="text"
                      value={currencySearch}
                      onChange={(e) => setCurrencySearch(e.target.value)}
                      placeholder={isArabic ? 'ابحث في العملات...' : 'Search currencies...'}
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 outline-none focus:border-blue-500"
                    />
                  </div>
                  {filteredCurrencies.map((c) => {
                    const isCurSelected = c.symbol === settings.currencySymbol;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => handleSelectCurrency(c)}
                        className={`w-full min-h-[40px] flex items-center justify-between px-2.5 py-2 rounded-xl text-left text-xs transition cursor-pointer ${
                          isCurSelected
                            ? 'bg-blue-600/20 text-white font-bold'
                            : 'text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-mono font-bold text-amber-400 inline-block w-8">
                            {c.symbol}
                          </span>
                          {c.code} — {isArabic ? c.name.ar : c.name.en}
                        </span>
                        {isCurSelected && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Cycle & Date Preferences */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-400" />
              <span>{isArabic ? 'إعدادات دورة الحسابات' : 'Cycle & Calendar Preferences'}</span>
            </h4>

            {/* Week Start Day */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">{t('weekStartDay')}</label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                {(['saturday', 'sunday', 'monday'] as WeekStartDay[]).map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => updateSettings({ weekStartDay: day })}
                    className={`min-h-[40px] py-1.5 text-xs font-semibold rounded-lg capitalize transition cursor-pointer ${
                      settings.weekStartDay === day
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {t(day)}
                  </button>
                ))}
              </div>
            </div>

            {/* Default Month Start Day */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">{t('defaultMonthStartDay')}</label>
              <select
                value={settings.defaultMonthStartDay}
                onChange={(e) =>
                  updateSettings({ defaultMonthStartDay: parseInt(e.target.value, 10) })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white outline-none cursor-pointer focus:border-blue-500"
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {isArabic ? `اليوم ${d} من الشهر` : `Day ${d} of month`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Section 3: Appearance & Language */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>{isArabic ? 'اللغة والمظهر' : 'Language & Appearance'}</span>
            </h4>

            {/* Language Toggle */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">{t('language')}</label>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => updateSettings({ language: 'en' })}
                  className={`min-h-[44px] py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                    settings.language === 'en'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  English (LTR)
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ language: 'ar' })}
                  className={`min-h-[44px] py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                    settings.language === 'ar'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  العربية (RTL)
                </button>
              </div>
            </div>

            {/* Advisor & Budget Message Language Toggle */}
            <div>
              <label className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isArabic ? 'لغة ونبرة رسائل الميزانية' : 'Advisor & Budget Message Language'}</span>
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                {(
                  [
                    {
                      value: 'app' as MessageLanguageMode,
                      label: isArabic ? 'لغة التطبيق' : 'Follow App',
                    },
                    {
                      value: 'ar_eg' as MessageLanguageMode,
                      label: 'مصري 🇪🇬',
                    },
                    {
                      value: 'en' as MessageLanguageMode,
                      label: 'English',
                    },
                  ] as const
                ).map((opt) => {
                  const activeMsgLang: MessageLanguageMode = settings.messageLanguage ?? 'app';
                  const isSelected = activeMsgLang === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateSettings({ messageLanguage: opt.value })}
                      className={`min-h-[44px] px-2 py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-600 text-white shadow-md'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500 leading-relaxed">
                {isArabic
                  ? 'يتحكم في لغة ونبرة نصائح الميزانية وتأثير المصاريف فقط بدون تغيير قوائم التطبيق.'
                  : 'Changes the language & tone of budget advice and expense insights only.'}
              </p>
            </div>

            {/* Theme Mode Toggle (Dark / Light / System) */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">{t('theme')}</label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => updateSettings({ themeMode: 'dark' as ThemeMode })}
                  className={`min-h-[44px] flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                    settings.themeMode === 'dark'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 text-indigo-300" />
                  <span>{t('darkMode')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ themeMode: 'light' as ThemeMode })}
                  className={`min-h-[44px] flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                    settings.themeMode === 'light'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  <span>{t('lightMode')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ themeMode: 'system' as ThemeMode })}
                  className={`min-h-[44px] flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold rounded-lg transition active:scale-[0.97] cursor-pointer ${
                    (settings.themeMode ?? 'system') === 'system'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{isArabic ? 'تلقائي' : 'System'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Section 3b: In-App Notification (Toast) Duration & Manual Dismiss */}
          {(() => {
            const toastSec = Math.min(
              MAX_TOAST_DURATION_SECONDS,
              Math.max(
                MIN_TOAST_DURATION_SECONDS,
                Math.round(settings.toastDurationSeconds ?? DEFAULT_TOAST_DURATION_SECONDS)
              )
            );
            const manualOnly = Boolean(settings.toastManualDismissOnly);
            const sliderPercent =
              ((toastSec - MIN_TOAST_DURATION_SECONDS) /
                (MAX_TOAST_DURATION_SECONDS - MIN_TOAST_DURATION_SECONDS)) *
              100;
            const presets = [3, 5, 8, 12];
            return (
              <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{isArabic ? 'مدة الإشعارات داخل التطبيق' : 'In-App Notification Duration'}</span>
                  </h4>
                  <span className="text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {manualOnly
                      ? isArabic
                        ? 'يدوي'
                        : 'Manual'
                      : `${toastSec}${isArabic ? 'ث' : 's'}`}
                  </span>
                </div>

                {/* Preset Quick Pills */}
                <div
                  className={`space-y-3 transition-opacity ${
                    manualOnly ? 'opacity-45 pointer-events-none' : ''
                  }`}
                >
                  <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                    {presets.map((sec) => {
                      const isActive = toastSec === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          disabled={manualOnly}
                          onClick={() => updateSettings({ toastDurationSeconds: sec })}
                          className={`min-h-[44px] py-1.5 text-xs font-semibold font-mono tabular-nums rounded-lg transition active:scale-[0.97] cursor-pointer ${
                            isActive
                              ? 'bg-emerald-600 text-white shadow-md'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {sec}
                          {isArabic ? 'ث' : 's'}
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Styled Track Slider (3s - 15s) */}
                  <div className="space-y-1.5 px-1">
                    <div className="relative h-8 flex items-center select-none">
                      <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${sliderPercent}%` }}
                        />
                      </div>
                      <div
                        className="pointer-events-none absolute top-1/2 w-5 h-5 rounded-full bg-white border-2 border-emerald-500 shadow-md"
                        style={{
                          insetInlineStart: `${sliderPercent}%`,
                          transform: isArabic ? 'translate(50%, -50%)' : 'translate(-50%, -50%)',
                        }}
                      />
                      <input
                        type="range"
                        aria-label={isArabic ? 'مدة الإشعارات بالثواني' : 'Notification duration in seconds'}
                        min={MIN_TOAST_DURATION_SECONDS}
                        max={MAX_TOAST_DURATION_SECONDS}
                        step={1}
                        disabled={manualOnly}
                        value={toastSec}
                        onChange={(e) =>
                          updateSettings({ toastDurationSeconds: parseInt(e.target.value, 10) })
                        }
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-500">
                      <span>{MIN_TOAST_DURATION_SECONDS}{isArabic ? 'ث' : 's'}</span>
                      <span>{isArabic ? 'الافتراضي 5ث' : 'Default 5s'}</span>
                      <span>{MAX_TOAST_DURATION_SECONDS}{isArabic ? 'ث' : 's'}</span>
                    </div>
                  </div>
                </div>

                {/* Manual Dismiss Only Toggle */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={manualOnly}
                  onClick={() => updateSettings({ toastManualDismissOnly: !manualOnly })}
                  className="w-full min-h-[48px] px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between gap-3 text-start transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      {isArabic ? 'إغلاق يدوي فقط' : 'Require Manual Close'}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                      {isArabic
                        ? 'الإشعارات تفضل ظاهرة لحد ما تقفلها بنفسك من علامة (×).'
                        : 'Keep notifications on screen until you tap the close button.'}
                    </div>
                  </div>
                  <div
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      manualOnly ? 'bg-emerald-600' : 'bg-zinc-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        manualOnly
                          ? isArabic
                            ? '-translate-x-5'
                            : 'translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </div>
                </button>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {isArabic
                      ? 'الإشعارات المهمة (اللي فيها زر تراجع أو إعادة توازن) مدتها لا تقل عن 7 ثواني تلقائياً.'
                      : 'Important actionable alerts (Undo, Rebalance) always stay at least 7s.'}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      showToast(
                        manualOnly
                          ? isArabic
                            ? 'إشعار تجريبي — هيفضل ظاهر لحد ما تقفله بنفسك من ×'
                            : 'Test notification — stays open until you dismiss it'
                          : isArabic
                          ? `إشعار تجريبي — هيختفي تلقائياً بعد ${toastSec} ثواني`
                          : `Test notification — auto-dismisses in ${toastSec}s`,
                        'info'
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-bold shrink-0 transition active:scale-[0.97] cursor-pointer"
                  >
                    {isArabic ? 'تجربة' : 'Test'}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Section 4: Transfer Fees & Taxes Shortcut */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <Coins className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-white truncate">
                  {t('openTransferFeesModal')}
                </h4>
                <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                  {t('transferFeesModalDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                setIsTransferFeesModalOpen(true);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-750 text-amber-300 text-xs font-bold border border-amber-500/30 transition cursor-pointer flex items-center gap-1 shrink-0 active:scale-95"
            >
              <span>{isArabic ? 'فتح' : 'Open'}</span>
              <ChevronRight className={`w-3.5 h-3.5 ${isArabic ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Section 5: App Security & Biometric Lock */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-blue-400" />
                <span>{t('securityLock')}</span>
              </h4>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAppLockOn}
                  onChange={(e) => {
                    if (e.target.checked) {
                      if (!securitySettings.pinHash) {
                        setIsPinModalOpen(true);
                      } else {
                        setAppLockEnabledLocally(true);
                        setLocalLockEnabled(true);
                        const updated = { ...securitySettings, isLockEnabled: true };
                        saveSecuritySettings(updated);
                        setSecuritySettings(updated);
                        showToast(t('appLockEnabledSuccess'), 'success');
                      }
                    } else {
                      setPasscodeModal({
                        isOpen: true,
                        mode: 'disable_lock',
                      });
                    }
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600" />
              </label>
            </div>

            {isAppLockOn && (
              <div className="space-y-3 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setIsPinModalOpen(true)}
                  className="w-full min-h-[44px] py-2.5 px-3.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-300 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    <span>{isArabic ? 'تغيير رمز PIN' : 'Change 4-Digit PIN'}</span>
                  </span>
                  <span className="text-[11px] text-blue-400 font-bold">{isArabic ? 'تعديل' : 'Edit'}</span>
                </button>

                {/* Grace Period Selection */}
                <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-blue-400" />
                      <span>{t('gracePeriod')}</span>
                    </span>
                    <span className="text-[11px] text-zinc-400 font-mono">
                      {gracePeriod === 0
                        ? t('graceImmediately')
                        : gracePeriod === 1
                        ? t('grace1Min')
                        : gracePeriod === 5
                        ? t('grace5Min')
                        : t('grace15Min')}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                    {[
                      { value: 0, label: t('graceImmediately') },
                      { value: 1, label: '1m' },
                      { value: 5, label: '5m' },
                      { value: 15, label: '15m' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          if (gracePeriod === opt.value) return;
                          setPasscodeModal({
                            isOpen: true,
                            mode: 'change_grace',
                            targetGrace: opt.value,
                          });
                        }}
                        className={`min-h-[38px] py-1 px-1 rounded-lg text-[11px] font-semibold transition cursor-pointer border text-center ${
                          gracePeriod === opt.value
                            ? 'bg-blue-600/30 border-blue-500 text-blue-300 shadow-sm'
                            : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-zinc-500 leading-relaxed">
                    {t('gracePeriodDesc')}
                  </p>
                </div>

                {/* Biometric Hardware Status */}
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
                  <span className="text-zinc-400 flex items-center gap-1.5">
                    <span>{isArabic ? 'البصمة / Face ID:' : 'Biometrics:'}</span>
                  </span>
                  {!isBioSupported ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-[10px] font-medium border border-zinc-700">
                      {isArabic ? 'العتاد غير مدعوم على هذا الجهاز' : 'Hardware not supported'}
                    </span>
                  ) : securitySettings.isBiometricEnabled ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold border border-emerald-500/30">
                      {isArabic ? 'مفعل بنجاح' : 'Enabled & Active'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-[10px] font-medium border border-zinc-700">
                      {isArabic ? 'معطل' : 'Disabled'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    lockApp();
                  }}
                  className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-400 font-bold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{isArabic ? 'قفل التطبيق الآن' : 'Lock Application Now'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Section 6: Data & Backups */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
              <Download className="w-4 h-4 text-blue-400" />
              <span>{isArabic ? 'إدارة البيانات والنسخ الاحتياطي' : 'Data & Backups'}</span>
            </h4>

            {/* Custom Data Export */}
            <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                  <Download className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h5 className="text-xs font-bold text-white truncate">
                    {isArabic ? 'تصدير البيانات المخصصة' : 'Custom Data Export'}
                  </h5>
                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {isArabic ? 'تصدير التقارير والمعاملات' : 'Export reports & transactions'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExportModalOpen(true)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition cursor-pointer active:scale-95 shrink-0"
              >
                {isArabic ? 'تخصيص' : 'Customize'}
              </button>
            </div>

            {/* Custom Data Import */}
            <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-600/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h5 className="text-xs font-bold text-white truncate">
                    {isArabic ? 'استيراد البيانات المخصص' : 'Custom Data Import'}
                  </h5>
                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {isArabic ? 'معاينة ودمج أو استبدال الأقسام' : 'Preview, merge, or replace'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 hover:text-white text-xs font-semibold transition cursor-pointer active:scale-95 shrink-0"
              >
                {isArabic ? 'استيراد' : 'Import'}
              </button>
            </div>

            {/* Restore from Pre-Update Snapshot */}
            <button
              type="button"
              onClick={handleRestorePreUpdateSnapshot}
              className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-xl bg-zinc-950/60 hover:bg-zinc-850 active:scale-98 border border-zinc-800/60 text-zinc-300 hover:text-white text-xs font-semibold transition cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                  <Folder className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">{t('restorePreUpdateSnapshot')}</span>
              </div>
              <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 shrink-0 ${isArabic ? 'rotate-180' : ''}`} />
            </button>

            {/* Repair & Recalculate App Data */}
            <button
              type="button"
              disabled={isRepairing}
              onClick={async () => {
                if (isRepairing || !repairAppLedgerAndBudgets) return;
                setIsRepairing(true);
                try {
                  const result = await repairAppLedgerAndBudgets();
                  showToast(
                    isArabic
                      ? `✅ تم الإصلاح: ${result.balancesCorrected} رصيد · ${result.debtBalancesFixed} دين · ${result.orderRepaired} ترتيب`
                      : `✅ Repaired: ${result.balancesCorrected} balances · ${result.debtBalancesFixed} debts · ${result.orderRepaired} order`,
                    'success',
                    undefined,
                    5000
                  );
                } catch {
                  showToast(isArabic ? 'حدث خطأ أثناء الإصلاح' : 'Repair encountered an error', 'error');
                } finally {
                  setIsRepairing(false);
                }
              }}
              className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-xl bg-zinc-950/60 hover:bg-zinc-850 active:scale-98 border border-zinc-800/60 text-amber-300 hover:text-amber-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                  {isRepairing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                </div>
                <div className="min-w-0">
                  <span className="block truncate">
                    {isArabic ? 'إصلاح وإعادة حساب البيانات' : 'Repair & Recalculate App Data'}
                  </span>
                  <span className="block text-[10px] text-zinc-500 mt-0.5 truncate">
                    {isArabic
                      ? 'يصلح الأرصدة والترتيب والميزانية الذكية والديون'
                      : 'Fixes balances, ordering, smart budget & debts'}
                  </span>
                </div>
              </div>
              {!isRepairing && <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 shrink-0 ${isArabic ? 'rotate-180' : ''}`} />}
            </button>

            {/* Clear Unconfirmed Camera Price Guesses */}
            <button
              type="button"
              onClick={() => {
                const count = clearUnconfirmedCameraPrices();
                showToast(
                  count > 0
                    ? t('clearCameraEstimatesDone').replace('{count}', String(count))
                    : t('clearCameraEstimatesNone'),
                  'info',
                  undefined,
                  4500
                );
              }}
              className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-xl bg-zinc-950/60 hover:bg-zinc-850 active:scale-98 border border-zinc-800/60 text-sky-300 hover:text-sky-200 text-xs font-semibold transition cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0 text-start">
                <div className="w-7 h-7 rounded-lg bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <span className="block truncate">
                    {t('clearCameraEstimatesTitle')}
                  </span>
                  <span className="block text-[10px] text-zinc-500 mt-0.5 truncate">
                    {t('clearCameraEstimatesDesc')}
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 shrink-0 ${isArabic ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Section 7: App Updates & Release Channel Preferences */}
          <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-3.5">
            <div className="flex items-center justify-between min-w-0">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 text-emerald-400" />
                <span>{isArabic ? 'تحديثات التطبيق والقناة' : 'App Updates & Channel Preferences'}</span>
              </h4>
              <span className="text-[10px] text-zinc-400 font-mono">
                {formatFullVersionWithBuild(CURRENT_APP_VERSION)}
              </span>
            </div>

            {/* Auto-Update Toggle */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/60">
              <div className="min-w-0 pr-2 rtl:pr-0 rtl:pl-2">
                <span className="text-xs font-bold text-white block">
                  {isArabic ? 'التحديث التلقائي في الخلفية' : 'Background Auto-Update'}
                </span>
                <span className="text-[11px] text-zinc-400 block mt-0.5 leading-normal">
                  {isArabic
                    ? 'التحقق الدوري وتطبيق تحسينات وإصلاحات التطبيق تلقائياً'
                    : 'Check and install updates automatically in the background'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoUpdateEnabled}
                onClick={handleToggleAutoUpdate}
                className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                  autoUpdateEnabled ? 'bg-emerald-600' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-4.5 h-4.5 rounded-full bg-white shadow-sm transition-transform absolute top-0.75 ${
                    autoUpdateEnabled
                      ? (isArabic ? 'right-1' : 'left-5.5')
                      : (isArabic ? 'right-5.5' : 'left-1')
                  }`}
                />
              </button>
            </div>

            {/* Join / Leave Beta Switch (Web/PWA only — native Android uses separate Beta/Stable APKs) */}
            {!isNativeShell() && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/60">
              <div className="min-w-0 pr-2 rtl:pr-0 rtl:pl-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>{isArabic ? 'قناة البيتا التجريبية' : 'Beta Preview Channel'}</span>
                  {IS_BETA_BUILD && (
                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40 uppercase">
                      Active
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-zinc-400 block mt-0.5 leading-normal">
                  {IS_BETA_BUILD
                    ? (isArabic ? 'أنت تستخدم إصدار البيتا حالياً' : 'You are currently on the Beta testing channel')
                    : (isArabic ? 'تجربة أحدث الميزات قبل إطلاقها الرسمي' : 'Try early features before official release')}
                </span>
              </div>
              {IS_BETA_BUILD ? (
                <button
                  type="button"
                  onClick={handleLeaveBeta}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold transition active:scale-95 shrink-0 cursor-pointer"
                >
                  {isArabic ? 'العودة للمستقرة' : 'Leave Beta'}
                </button>
              ) : (
                <button
                  type="button"
                  role="switch"
                  disabled={isBetaAvailable === false}
                  aria-checked={false}
                  onClick={handleToggleJoinBeta}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                    isBetaAvailable === false
                      ? 'opacity-40 cursor-not-allowed bg-zinc-800 border border-zinc-700'
                      : 'bg-zinc-700 cursor-pointer'
                  }`}
                >
                  <span
                    className={`block w-4.5 h-4.5 rounded-full bg-white shadow-sm transition-transform absolute top-0.75 ${
                      isArabic ? 'right-5.5' : 'left-1'
                    }`}
                  />
                </button>
              )}
            </div>
            )}

            {/* Official Stable Release Notice for Beta Channel Users (Web/PWA only) */}
            {!isNativeShell() && IS_BETA_BUILD && newerStableInfo && !isStableNoticeDismissed && (
              <div className="p-3 rounded-2xl bg-gradient-to-r from-blue-950/70 to-indigo-950/70 border border-blue-500/40 text-white relative shadow-sm">
                <button
                  type="button"
                  onClick={handleDismissStableNotice}
                  className="absolute top-2 right-2 rtl:right-auto rtl:left-2 p-1 text-zinc-400 hover:text-white rounded-lg transition cursor-pointer"
                  title={isArabic ? 'إغلاق' : 'Dismiss'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <div className="flex items-start gap-2.5 pr-6 rtl:pr-0 rtl:pl-6">
                  <div className="w-7 h-7 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-400 shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-200 leading-snug">
                      {t('newerOfficialReleaseAvailable')}
                    </p>
                    <p className="text-[10px] text-zinc-400 font-mono mt-0.5">
                      v{newerStableInfo.stableVersion}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchToStable}
                  className="mt-2.5 w-full min-h-[40px] py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/20 transition cursor-pointer"
                >
                  <span>{t('switchToStable')}</span>
                  <ExternalLink className={`w-3.5 h-3.5 ${isArabic ? 'rotate-180' : ''}`} />
                </button>
              </div>
            )}

            {/* Update Ready Notice */}
            {isUpdateReady && (
              <div className="p-3 rounded-2xl bg-gradient-to-r from-emerald-950/80 to-teal-950/80 border border-emerald-500/40 text-white flex items-center justify-between gap-2 shadow-sm animate-in fade-in">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-200 truncate">
                      {t('updateReadyTitle')}
                    </p>
                    <p className="text-[10px] text-zinc-400 truncate">
                      {t('updateReadyTapToApply')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleApplyUpdateNow}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-[11px] font-bold shrink-0 transition cursor-pointer shadow-md shadow-emerald-600/20"
                >
                  {t('updateNow')}
                </button>
              </div>
            )}

            {/* In-App Progress Indicator during Update Checking & Applying */}
            {updateStep && (
              <div className="p-2.5 rounded-xl bg-purple-950/40 border border-purple-500/30 flex items-center gap-2 text-purple-300 text-[11px] animate-in fade-in">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-purple-400" />
                <span className="truncate">{updateStep}</span>
              </div>
            )}

            {/* Manual Check & Update Now Button */}
            <button
              type="button"
              disabled={isCheckingUpdate}
              onClick={handleManualCheckAndUpdate}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-750 active:scale-98 border border-zinc-700 text-zinc-200 hover:text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {isCheckingUpdate ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
                  <span>{isArabic ? 'جارٍ الفحص والتحديث...' : 'Checking & Updating...'}</span>
                </>
              ) : (
                <>
                  <RotateCw className="w-3.5 h-3.5 text-purple-400" />
                  <span>{isArabic ? 'فحص وتحديث الآن' : 'Check & Update Now'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-900/60 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-98 text-white font-bold text-xs transition cursor-pointer shadow-lg shadow-blue-950/30 flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>{isArabic ? 'حفظ وإغلاق' : 'Done'}</span>
          </button>
        </div>
      </div>

      {/* High-Severity Join Beta Warning Modal */}
      <JoinBetaWarningModal
        isOpen={isJoinBetaModalOpen}
        onClose={() => setIsJoinBetaModalOpen(false)}
        onConfirm={handleConfirmJoinBeta}
      />

      {/* Passcode Verification Modal for Disabling Lock or Changing Grace Period */}
      <PasscodeVerificationModal
        isOpen={passcodeModal.isOpen}
        title={
          passcodeModal.mode === 'disable_lock'
            ? t('confirmPinToDisable')
            : t('confirmPinToChangeGrace')
        }
        description={
          passcodeModal.mode === 'disable_lock'
            ? t('confirmPinToDisable')
            : t('confirmPinToChangeGrace')
        }
        onSuccess={() => {
          if (passcodeModal.mode === 'disable_lock') {
            setAppLockEnabledLocally(false);
            setLocalLockEnabled(false);
            const updated = { ...securitySettings, isLockEnabled: false };
            saveSecuritySettings(updated);
            setSecuritySettings(updated);
            setPasscodeModal({ isOpen: false, mode: 'disable_lock' });
            showToast(t('appLockDisabled'), 'info');
          } else if (passcodeModal.mode === 'change_grace' && passcodeModal.targetGrace !== undefined) {
            const newGrace = passcodeModal.targetGrace;
            setAppLockGracePeriod(newGrace);
            setGracePeriod(newGrace);
            setPasscodeModal({ isOpen: false, mode: 'disable_lock' });
            showToast(t('gracePeriodUpdated'), 'success');
          }
        }}
        onCancel={() => {
          setPasscodeModal({ isOpen: false, mode: 'disable_lock' });
        }}
      />

      {/* Persistent Customize Export Modal */}
      <ExportCustomizeModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />

      {/* Persistent Customize Import Modal */}
      <ImportCustomizeModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />
    </div>
  );
};
