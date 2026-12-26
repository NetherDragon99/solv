import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  ClipboardPaste,
  Copy,
  Eye,
  FileUp,
  Layers,
  Link2,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useAppData, useAppActions } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import {
  addWatchedSenderRule,
  analyzeExistingMessagesForRule,
  DeviceSmsMessage,
  flushOfflineQueuedMessagesAndScans,
  getSmsWebhookUrl,
  ingestSmsMessages,
  isMessageMatchingWatchedRules,
  loadSmsInboxSync,
  markAllPendingSmsRejected,
  markSmsMessageRejected,
  markSmsMessagesRejected,
  parseImportedSmsContent,
  parseSmsLocallyHeuristic,
  processSingleMessageWithAi,
  reconcileAndSyncNativeSmsSettings,
  regenerateSmsWebhookToken,
  removeWatchedSenderRule,
  saveSmsInbox,
  syncRecentDeviceSmsFromAndroid,
  updateNativeSmsPreferences,
  WatchedSenderRule,
} from '../utils/smsInboxStore';
import {
  getNativeSmsPermissions,
  isNativeSmsSupported,
  openNotificationListenerSettings,
  openOverlayPermissionSettings,
  requestNativeSmsPermissions,
  testNativeOverlay,
  type NativeAutoProcessMode,
  type NativeSmsPermissionsStatus,
} from '../platform/sms';
import { formatCurrency } from '../utils/dateCycle';

const SMS_ONBOARDING_SEEN_KEY = 'mm_sms_onboarding_seen_v1';

type PeriodDaysOption = 7 | 30 | 90 | 0; // 0 = All

interface DeviceMessagesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAcceptProposalToModal: (msg: DeviceSmsMessage) => void;
  onCreateManualFromMessage: (msg: DeviceSmsMessage) => void;
  onQuickApproveItems?: (msgs: DeviceSmsMessage[]) => void;
}

export const DeviceMessagesModal: React.FC<DeviceMessagesModalProps> = ({
  isOpen,
  onClose,
  onAcceptProposalToModal,
  onCreateManualFromMessage,
  onQuickApproveItems,
}) => {
  const { settings, t } = useAppData();
  const { showToast, showConfirm } = useAppActions();
  const isArabic = settings.language === 'ar';
  const currencySymbol = settings.currencySymbol || '£';
  const isNativeAndroid = isNativeSmsSupported();

  const [activeTab, setActiveTab] = useState<'approved' | 'device'>('approved');
  const [periodDays, setPeriodDays] = useState<PeriodDaysOption>(30);
  const [customFromDate, setCustomFromDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [bundleVersion, setBundleVersion] = useState<number>(0);

  // Native Android permissions, sync & multi-select review state
  const [nativePerms, setNativePerms] = useState<NativeSmsPermissionsStatus>({
    smsRead: false,
    smsReceive: false,
    notificationListener: false,
    overlay: false,
    postNotifications: false,
  });
  const [isSyncingDeviceSms, setIsSyncingDeviceSms] = useState<boolean>(false);
  const [showControlsPanel, setShowControlsPanel] = useState<boolean>(true);
  const [isSelectingPending, setIsSelectingPending] = useState<boolean>(false);
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);

  // Paste / Import & Webhook Setup Drawer (fallback tools)
  const [showAddMessagesSheet, setShowAddMessagesSheet] = useState<boolean>(false);
  const [showWebhookSetup, setShowWebhookSetup] = useState<boolean>(false);
  const [showSetupWizard, setShowSetupWizard] = useState<boolean>(false);
  const [pasteSender, setPasteSender] = useState<string>('');
  const [pasteBody, setPasteBody] = useState<string>('');
  const [newWatchInput, setNewWatchInput] = useState<string>('');
  const [copiedWebhook, setCopiedWebhook] = useState<boolean>(false);
  const [recentlyAddedRule, setRecentlyAddedRule] = useState<WatchedSenderRule | null>(null);
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dismissWizardLocal = () => {
    try {
      localStorage.setItem(SMS_ONBOARDING_SEEN_KEY, '1');
    } catch {}
    setShowSetupWizard(false);
  };

  useBackInterceptor('sms_setup_wizard', isOpen && showSetupWizard, dismissWizardLocal);
  useBackInterceptor('sms_add_sheet', isOpen && showAddMessagesSheet, () =>
    setShowAddMessagesSheet(false)
  );
  useBackInterceptor('sms_webhook_setup', isOpen && showWebhookSetup, () =>
    setShowWebhookSetup(false)
  );

  useEffect(() => {
    const refresh = () => setBundleVersion((v) => v + 1);
    window.addEventListener('sms_inbox_updated', refresh);
    return () => window.removeEventListener('sms_inbox_updated', refresh);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const refreshPerms = () => {
      if (isNativeAndroid) {
        getNativeSmsPermissions().then(setNativePerms).catch(() => {});
        reconcileAndSyncNativeSmsSettings(settings.language, currencySymbol).catch(() => {});
      }
    };
    refreshPerms();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshPerms();
    };
    window.addEventListener('focus', refreshPerms);
    document.addEventListener('visibilitychange', onVisible);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSetupWizard) {
          setShowSetupWizard(false);
        } else if (showAddMessagesSheet) setShowAddMessagesSheet(false);
        else if (showWebhookSetup) setShowWebhookSetup(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('focus', refreshPerms);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isNativeAndroid, showSetupWizard, showAddMessagesSheet, showWebhookSetup, onClose]);

  const handleToggleSmsReading = async () => {
    const nextEnabled = !bundle.smsEnabled;
    if (nextEnabled && (!nativePerms.smsRead || !nativePerms.smsReceive)) {
      const perms = await requestNativeSmsPermissions();
      setNativePerms(perms);
      if (!perms.smsRead) {
        showToast(
          isArabic
            ? 'يرجى منح صلاحية قراءة الرسائل (SMS) لتفعيل رصد رسائل البنوك والمحافظ'
            : 'Please grant SMS permission to detect bank & wallet messages',
          'info'
        );
        return;
      }
    }
    await updateNativeSmsPreferences({ smsEnabled: nextEnabled }, settings.language, currencySymbol);
    if (nextEnabled) {
      setIsSyncingDeviceSms(true);
      try {
        const added = await syncRecentDeviceSmsFromAndroid(settings.language, { daysBack: 14, limit: 80 });
        showToast(
          isArabic
            ? `تم تفعيل قراءة الرسائل وجلب ${added.length} رسالة حديثة ✓`
            : `SMS reading enabled — imported ${added.length} recent message(s) ✓`,
          'success'
        );
      } finally {
        setIsSyncingDeviceSms(false);
      }
    }
  };

  const handleManualSyncAndroidSms = async () => {
    if (isSyncingDeviceSms) return;
    if (!nativePerms.smsRead) {
      const perms = await requestNativeSmsPermissions();
      setNativePerms(perms);
      if (!perms.smsRead) {
        showToast(
          isArabic ? 'لم يتم منح صلاحية قراءة رسائل الجهاز' : 'SMS read permission not granted',
          'error'
        );
        return;
      }
    }
    setIsSyncingDeviceSms(true);
    try {
      const days = periodDays > 0 ? periodDays : 30;
      const added = await syncRecentDeviceSmsFromAndroid(settings.language, { daysBack: days, limit: 120 });
      showToast(
        isArabic
          ? added.length > 0
            ? `تم جلب ${added.length} رسالة جديدة من الجهاز ✓`
            : 'كل رسائل الجهاز الحديثة محدثة بالفعل'
          : added.length > 0
          ? `Fetched ${added.length} new device SMS ✓`
          : 'Device SMS inbox is already up to date',
        'success'
      );
    } finally {
      setIsSyncingDeviceSms(false);
    }
  };

  const handleToggleNotificationsReading = async () => {
    const nextEnabled = !bundle.notificationsEnabled;
    if (nextEnabled && !nativePerms.notificationListener) {
      await updateNativeSmsPreferences({ notificationsEnabled: true }, settings.language, currencySymbol);
      showToast(
        isArabic
          ? 'فعّل تطبيق solv من قائمة "الوصول للإشعارات" ثم ارجع للتطبيق'
          : 'Enable solv under Android Notification Access, then return to the app',
        'info',
        undefined,
        7000
      );
      await openNotificationListenerSettings();
      return;
    }
    await updateNativeSmsPreferences({ notificationsEnabled: nextEnabled }, settings.language, currencySymbol);
  };

  const handleToggleOverlayPopup = async () => {
    const nextEnabled = !bundle.overlayEnabled;
    if (nextEnabled && !nativePerms.overlay) {
      await updateNativeSmsPreferences({ overlayEnabled: true }, settings.language, currencySymbol);
      showToast(
        isArabic
          ? 'اسمح لتطبيق solv بـ "الظهور فوق التطبيقات الأخرى" ثم ارجع للتطبيق'
          : 'Grant "Display over other apps" for solv, then return to the app',
        'info',
        undefined,
        7000
      );
      await openOverlayPermissionSettings();
      return;
    }
    await updateNativeSmsPreferences({ overlayEnabled: nextEnabled }, settings.language, currencySymbol);
  };

  const handleChangeAutoMode = async (mode: NativeAutoProcessMode) => {
    await updateNativeSmsPreferences({ autoProcessMode: mode }, settings.language, currencySymbol);
  };

  const handlePreviewOverlay = async () => {
    if (!nativePerms.overlay) {
      showToast(
        isArabic ? 'فعّل صلاحية الظهور فوق التطبيقات أولاً' : 'Grant overlay permission first',
        'info'
      );
      await openOverlayPermissionSettings();
      return;
    }
    const ok = await testNativeOverlay();
    if (!ok) {
      showToast(
        isArabic ? 'تعذر عرض معاينة النافذة العائمة' : 'Could not show floating overlay preview',
        'error'
      );
    }
  };

  const bundle = useMemo(() => {
    void bundleVersion;
    return loadSmsInboxSync();
  }, [bundleVersion]);

  const webhookUrl = useMemo(() => {
    void bundleVersion;
    return getSmsWebhookUrl();
  }, [bundleVersion]);

  const filteredDeviceMessages = useMemo(() => {
    const now = Date.now();
    let minTs = 0;
    if (customFromDate) {
      const parsed = new Date(`${customFromDate}T00:00:00`).getTime();
      if (Number.isFinite(parsed)) minTs = parsed;
    } else if (periodDays > 0) {
      minTs = now - periodDays * 24 * 60 * 60 * 1000;
    }

    const q = searchQuery.trim().toLowerCase();
    return bundle.messages.filter((m) => {
      if (m.source === 'camera_queue') return false;
      if (minTs > 0 && m.receivedAt < minTs) return false;
      if (q) {
        const hay = `${m.sender} ${m.domain || ''} ${m.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bundle.messages, periodDays, customFromDate, searchQuery]);

  const approvedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bundle.messages.filter((m) => {
      const isWatched =
        m.source === 'camera_queue' ||
        m.status !== 'unanalyzed' ||
        isMessageMatchingWatchedRules(m, bundle.watchedSenders);
      if (!isWatched) return false;
      if (q) {
        const hay = `${m.sender} ${m.domain || ''} ${m.body} ${m.proposal?.merchantOrTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bundle.messages, bundle.watchedSenders, searchQuery]);

  const pendingCount = useMemo(
    () =>
      bundle.messages.filter(
        (m) => m.status === 'pending_approval' || m.status === 'queued_offline'
      ).length,
    [bundle.messages]
  );

  if (!isOpen) return null;

  const dismissWizardAndRemember = () => {
    try {
      localStorage.setItem(SMS_ONBOARDING_SEEN_KEY, '1');
    } catch {}
    setShowSetupWizard(false);
  };

  // Triggers the native Browser Clipboard Permission prompt ("Allow solv to read clipboard?") to import copied SMS in 1 tap!
  const handleQuickClipboardPermissionPaste = async () => {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      setShowSetupWizard(false);
      setShowAddMessagesSheet(true);
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        showToast(t('smsClipboardEmptyToast'), 'info');
        return;
      }
      const parsed = parseImportedSmsContent(clipText, pasteSender.trim() || 'SMS');
      if (parsed.length === 0) {
        showToast(t('smsClipboardEmptyToast'), 'info');
        return;
      }
      await ingestSmsMessages(
        parsed.map((p) => ({ ...p, source: 'paste' as const })),
        settings.language
      );
      dismissWizardAndRemember();
      setActiveTab('device');
      showToast(t('smsImportedSuccessToast'), 'success');
    } catch {
      // Browser denied clipboard read or needs manual paste -> open manual paste sheet
      dismissWizardAndRemember();
      setShowAddMessagesSheet(true);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1500);
    } catch {
      showToast(t('billLiveCopyFailedToast'), 'error');
    }
  };

  const handleWatchSenderOrDomain = (pattern: string, kind: 'sender' | 'domain' = 'sender') => {
    const rule = addWatchedSenderRule(pattern, kind);
    if (rule) {
      setRecentlyAddedRule(rule);
      showToast(t('smsSenderWatchedToast'), 'success');
    }
  };

  const handlePasteSubmit = async () => {
    const parsed = parseImportedSmsContent(pasteBody, pasteSender.trim() || 'SMS');
    if (parsed.length === 0) return;
    await ingestSmsMessages(
      parsed.map((p) => ({ ...p, source: 'paste' as const })),
      settings.language
    );
    setPasteBody('');
    setPasteSender('');
    setShowAddMessagesSheet(false);
    showToast(t('smsImportedSuccessToast'), 'success');
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseImportedSmsContent(text, 'SMS');
      if (parsed.length === 0) {
        showToast(t('smsImportEmptyToast'), 'error');
        return;
      }
      await ingestSmsMessages(
        parsed.map((p) => ({ ...p, source: 'import' as const })),
        settings.language
      );
      setShowAddMessagesSheet(false);
      setActiveTab('device');
      showToast(t('smsImportedSuccessToast'), 'success');
    } catch {
      showToast(t('smsImportEmptyToast'), 'error');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-fullscreen="true"
      dir={isArabic ? 'rtl' : 'ltr'}
      className="fixed inset-0 h-[100dvh] max-h-[100dvh] w-full z-[300] bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col overflow-hidden"
    >
      {/* Top Header */}
      <header
        style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
        className="px-4 pb-3 bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <MessageSquareText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold truncate">{t('smsInboxTitle')}</h2>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              {t('smsInboxSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleQuickClipboardPermissionPaste}
            title={t('smsQuickClipboardBtn')}
            className="min-h-[44px] px-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--accent-primary)] flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
          >
            <ClipboardPaste className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">{t('smsQuickClipboardBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSetupWizard(true)}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-[0.97] ${
              showWebhookSetup || showSetupWizard
                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--text-on-accent)]'
                : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-primary)]'
            }`}
          >
            <Link2 className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{t('smsSetupGuideBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAddMessagesSheet((v) => !v);
              setShowWebhookSetup(false);
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t('smsAddOrImportBtn')}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Optional Webhook Auto-Forwarding Setup Card */}
      {showWebhookSetup && (
        <div className="px-4 py-3.5 bg-[var(--bg-secondary)] border-b border-[var(--border-strong)] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-[var(--accent-primary)]">
              {t('smsWebhookCardTitle')}
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await showConfirm({
                  title: t('smsRegenerateWebhookBtn'),
                  message: t('smsRegenerateWebhookConfirm'),
                  isDanger: true,
                });
                if (ok) {
                  regenerateSmsWebhookToken();
                  showToast(t('billLiveRegeneratedToast'), 'success');
                }
              }}
              className="text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--status-danger)] flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t('smsRegenerateWebhookBtn')}</span>
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
            {t('smsWebhookCardDesc')}
          </p>
          <div className="flex items-center gap-2">
            <div
              dir="ltr"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[11px] font-mono truncate text-[var(--text-primary)]"
            >
              {webhookUrl}
            </div>
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-[0.97]"
            >
              {copiedWebhook ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedWebhook ? t('billCopiedBtn') : t('billCopyLinkBtn')}</span>
            </button>
          </div>
          <div
            dir="ltr"
            className="px-3 py-2 rounded-xl bg-[var(--bg-tertiary)] text-[10px] font-mono text-[var(--text-secondary)] overflow-x-auto"
          >
            {'POST JSON: { "sender": "CIB", "body": "تم خصم 250 ج.م..." }'}
          </div>
        </div>
      )}

      {/* Optional Paste / Import Messages Drawer */}
      {showAddMessagesSheet && (
        <div className="px-4 py-3.5 bg-[var(--bg-secondary)] border-b border-[var(--border-strong)] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-[var(--text-primary)]">
              {t('smsPasteOrImportTitle')}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xml,.json,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleImportFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--accent-primary)] flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{t('smsImportFileBtn')}</span>
            </button>
          </div>

          <input
            type="text"
            dir="auto"
            value={pasteSender}
            onChange={(e) => setPasteSender(e.target.value)}
            placeholder={t('smsSenderPlaceholder')}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <textarea
            rows={3}
            dir="auto"
            value={pasteBody}
            onChange={(e) => setPasteBody(e.target.value)}
            placeholder={t('smsBodyPlaceholder')}
            className="w-full p-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)] resize-none"
          />
          <button
            type="button"
            disabled={!pasteBody.trim()}
            onClick={handlePasteSubmit}
            className="w-full min-h-[44px] rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer active:scale-[0.97]"
          >
            <ClipboardPaste className="w-4 h-4" />
            <span>{t('smsSavePastedBtn')}</span>
          </button>
        </div>
      )}

      {/* 2-Tab Segmented Control + Native Android Controls Panel */}
      <div className="px-4 pt-3 pb-2 bg-[var(--bg-primary)] space-y-2.5 shrink-0">
        {isNativeAndroid && (
          <div className="rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowControlsPanel((v) => !v)}
                className="flex items-center gap-2 text-xs font-extrabold text-[var(--text-primary)] cursor-pointer"
              >
                <Smartphone className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <span>{isArabic ? 'إعدادات الرصد التلقائي لأندرويد' : 'Android Auto-Detection Controls'}</span>
              </button>
              <button
                type="button"
                disabled={isSyncingDeviceSms}
                onClick={handleManualSyncAndroidSms}
                className="min-h-[34px] px-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-primary)]/35 text-[var(--accent-primary)] text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingDeviceSms ? 'animate-spin' : ''}`} />
                <span>{isArabic ? 'جلب آخر الرسائل' : 'Sync SMS'}</span>
              </button>
            </div>

            {showControlsPanel && (
              <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                {/* 1. SMS Reading Toggle */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      <MessageSquareText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>{isArabic ? 'قراءة رسائل SMS الواردة' : 'Read Incoming SMS'}</span>
                      {nativePerms.smsRead && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-bold">
                          {isArabic ? 'مصرح ✓' : 'Allowed ✓'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(bundle.smsEnabled && nativePerms.smsRead)}
                    onClick={handleToggleSmsReading}
                    className={`w-11 h-6 rounded-full relative transition-colors shrink-0 cursor-pointer ${
                      bundle.smsEnabled && nativePerms.smsRead ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`block w-4.5 h-4.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        bundle.smsEnabled && nativePerms.smsRead
                          ? isArabic
                            ? 'right-1'
                            : 'left-5.5'
                          : isArabic
                          ? 'right-5.5'
                          : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                {/* 2. App Notifications Listener Toggle */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span>{isArabic ? 'قراءة إشعارات التطبيقات المالية' : 'Read Financial App Notifications'}</span>
                      {nativePerms.notificationListener && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-bold">
                          {isArabic ? 'مصرح ✓' : 'Allowed ✓'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(bundle.notificationsEnabled && nativePerms.notificationListener)}
                    onClick={handleToggleNotificationsReading}
                    className={`w-11 h-6 rounded-full relative transition-colors shrink-0 cursor-pointer ${
                      bundle.notificationsEnabled && nativePerms.notificationListener ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`block w-4.5 h-4.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        bundle.notificationsEnabled && nativePerms.notificationListener
                          ? isArabic
                            ? 'right-1'
                            : 'left-5.5'
                          : isArabic
                          ? 'right-5.5'
                          : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                {/* 3. Truecaller-Style Floating Overlay Toggle + Preview */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 flex-wrap">
                      <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>{isArabic ? 'النافذة العائمة من خارج التطبيق' : 'Floating Popup Outside App'}</span>
                      {nativePerms.overlay && (
                        <button
                          type="button"
                          onClick={handlePreviewOverlay}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-bold cursor-pointer active:scale-95"
                        >
                          {isArabic ? 'معاينة' : 'Preview'}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(bundle.overlayEnabled && nativePerms.overlay)}
                    onClick={handleToggleOverlayPopup}
                    className={`w-11 h-6 rounded-full relative transition-colors shrink-0 cursor-pointer ${
                      bundle.overlayEnabled && nativePerms.overlay ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`block w-4.5 h-4.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        bundle.overlayEnabled && nativePerms.overlay
                          ? isArabic
                            ? 'right-1'
                            : 'left-5.5'
                          : isArabic
                          ? 'right-5.5'
                          : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                {/* 4. Auto-Process Mode Selector */}
                <div className="pt-1 space-y-1">
                  <div className="text-[10.5px] font-bold text-[var(--text-secondary)] flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>{isArabic ? 'المعالجة التلقائية للرسائل الواردة:' : 'Auto-processing mode:'}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]">
                    {(
                      [
                        { id: 'all_financial', ar: 'كل المالية تلقائياً', en: 'All Financial' },
                        { id: 'watched_only', ar: 'المختارين فقط', en: 'Watched Only' },
                        { id: 'off', ar: 'يدوي فقط', en: 'Manual Only' },
                      ] as const
                    ).map((opt) => {
                      const active = (bundle.autoProcessMode || 'all_financial') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleChangeAutoMode(opt.id)}
                          className={`min-h-[32px] px-1.5 rounded-lg text-[10px] font-extrabold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-primary)] text-white'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {isArabic ? opt.ar : opt.en}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('approved')}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'approved'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{t('smsTabApproved')}</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[var(--status-warning)] text-black text-[10px] font-mono font-black">
                {pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('device')}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'device'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{t('smsTabDeviceAll')}</span>
            <span className="text-[10px] font-mono opacity-80">({filteredDeviceMessages.length})</span>
          </button>
        </div>

        {/* Search + Period Filter Row */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute inset-inline-start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              dir="auto"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('smsSearchPlaceholder')}
              className="w-full min-h-[42px] ps-9 pe-8 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute inset-inline-end-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-tertiary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {activeTab === 'device' && (
            <HorizontalScrollStrip className="flex items-center gap-1 overflow-x-auto">
              {([7, 30, 90, 0] as PeriodDaysOption[]).map((d) => {
                const active = !customFromDate && periodDays === d;
                const label =
                  d === 0
                    ? t('allTime')
                    : d === 7
                    ? t('smsFilter7d')
                    : d === 30
                    ? t('smsFilter30d')
                    : t('smsFilter90d');
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setCustomFromDate('');
                      setPeriodDays(d);
                    }}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-[11px] font-bold shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <input
                type="date"
                value={customFromDate}
                onChange={(e) => setCustomFromDate(e.target.value)}
                aria-label={t('customRange')}
                className="min-h-[38px] px-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              />
            </HorizontalScrollStrip>
          )}
        </div>

        {/* Optional Banner After Watching a Sender: "Analyze past messages from this sender too?" */}
        {recentlyAddedRule && (
          <div className="p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-primary)] flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-[var(--text-primary)]">
              {t('smsAnalyzePastPrompt').replace('{sender}', recentlyAddedRule.pattern)}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isBatchAnalyzing}
                onClick={async () => {
                  const rule = recentlyAddedRule;
                  setIsBatchAnalyzing(true);
                  await analyzeExistingMessagesForRule(
                    rule,
                    filteredDeviceMessages,
                    settings.language
                  );
                  setIsBatchAnalyzing(false);
                  setRecentlyAddedRule(null);
                  setActiveTab('approved');
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                {isBatchAnalyzing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t('smsAnalyzePastConfirmBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setRecentlyAddedRule(null)}
                className="min-h-[36px] px-2.5 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-secondary)] cursor-pointer"
              >
                {t('laterBtn')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Scrollable List */}
      <div
        style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
        className="flex-1 overflow-y-auto overscroll-contain px-4 py-2 space-y-3"
      >
        {/* Watched Senders & Domains Bar */}
        <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
              {t('smsWatchedSendersTitle')} ({bundle.watchedSenders.length})
            </span>
            <button
              type="button"
              onClick={() => flushOfflineQueuedMessagesAndScans(settings.language, currencySymbol)}
              className="text-[11px] font-bold text-[var(--accent-primary)] flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t('smsProcessOfflineQueueBtn')}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              dir="auto"
              value={newWatchInput}
              onChange={(e) => setNewWatchInput(e.target.value)}
              placeholder={t('smsAddWatchPlaceholder')}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="button"
              disabled={!newWatchInput.trim()}
              onClick={() => {
                const raw = newWatchInput.trim();
                const isDomain = raw.includes('.') || raw.startsWith('@');
                handleWatchSenderOrDomain(raw, isDomain ? 'domain' : 'sender');
                setNewWatchInput('');
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold disabled:opacity-45 cursor-pointer active:scale-[0.97]"
            >
              {t('billAddGuestBtn')}
            </button>
          </div>

          {bundle.watchedSenders.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {bundle.watchedSenders.map((rule) => (
                <span
                  key={rule.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-primary)]/40 text-xs font-bold text-[var(--accent-primary)]"
                >
                  <span dir="auto">{rule.pattern}</span>
                  <button
                    type="button"
                    onClick={() => removeWatchedSenderRule(rule.id)}
                    aria-label={t('billDeleteBtn')}
                    className="hover:text-[var(--status-danger)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Batch Actions Strip for Pending Approvals */}
        {activeTab === 'approved' && pendingCount > 0 && (() => {
          const pendingList = approvedMessages.filter(
            (m) => m.status === 'pending_approval' && m.proposal?.isFinancialTransaction
          );
          if (pendingList.length === 0) return null;
          const selectedPending = pendingList.filter((m) => selectedPendingIds.includes(m.id));
          return (
            <div className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-strong)] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--accent-primary)]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isArabic
                    ? `${pendingList.length} معاملة بانتظار قرارك`
                    : `${pendingList.length} pending transaction(s)`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {pendingList.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isSelectingPending) {
                        setIsSelectingPending(false);
                        setSelectedPendingIds([]);
                      } else {
                        setIsSelectingPending(true);
                      }
                    }}
                    className={`min-h-[34px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer active:scale-95 ${
                      isSelectingPending
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{isSelectingPending ? (isArabic ? 'إلغاء' : 'Cancel') : (isArabic ? 'تحديد مجموعة' : 'Select')}</span>
                  </button>
                )}

                {isSelectingPending ? (
                  <>
                    <button
                      type="button"
                      disabled={selectedPending.length === 0}
                      onClick={() => {
                        onQuickApproveItems?.(selectedPending);
                        setSelectedPendingIds([]);
                        setIsSelectingPending(false);
                      }}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--status-success)] text-black text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{isArabic ? `قبول المحدد (${selectedPending.length})` : `Accept (${selectedPending.length})`}</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPending.length === 0}
                      onClick={() => {
                        markSmsMessagesRejected(selectedPendingIds);
                        setSelectedPendingIds([]);
                        setIsSelectingPending(false);
                      }}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{isArabic ? `رفض (${selectedPending.length})` : `Reject (${selectedPending.length})`}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onQuickApproveItems?.(pendingList)}
                      className="min-h-[34px] px-3 rounded-xl bg-[var(--status-success)] text-black text-[11px] font-extrabold flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'قبول الكل' : 'Accept All'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markAllPendingSmsRejected()}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[11px] font-bold flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'رفض الكل' : 'Reject All'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* Messages List for Active Tab */}
        {(activeTab === 'approved' ? approvedMessages : filteredDeviceMessages).length === 0 ? (
          <div className="p-8 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-center space-y-3">
            <MessageSquareText className="w-10 h-10 mx-auto text-[var(--text-tertiary)]" />
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {activeTab === 'approved' ? t('smsEmptyApprovedDesc') : t('smsEmptyDeviceDesc')}
            </p>
            <button
              type="button"
              onClick={() => setShowSetupWizard(true)}
              className="min-h-[42px] px-4 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
            >
              <Link2 className="w-4 h-4" />
              <span>{t('smsSetupGuideBtn')}</span>
            </button>
          </div>
        ) : (
          (activeTab === 'approved' ? approvedMessages : filteredDeviceMessages).map((msg) => {
            const isWatched = isMessageMatchingWatchedRules(msg, bundle.watchedSenders);
            const p = msg.proposal;

            return (
              <div
                key={msg.id}
                style={{ contain: 'layout style' }}
                className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    {isSelectingPending && msg.status === 'pending_approval' && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPendingIds((prev) =>
                            prev.includes(msg.id)
                              ? prev.filter((id) => id !== msg.id)
                              : [...prev, msg.id]
                          )
                        }
                        className="text-[var(--accent-primary)] shrink-0 cursor-pointer"
                        aria-label="Toggle select"
                      >
                        {selectedPendingIds.includes(msg.id) ? (
                          <CheckSquare className="w-4.5 h-4.5" />
                        ) : (
                          <Square className="w-4.5 h-4.5 text-[var(--text-tertiary)]" />
                        )}
                      </button>
                    )}
                    <span
                      dir="auto"
                      className="px-2.5 py-0.5 rounded-lg bg-[var(--bg-tertiary)] text-xs font-extrabold text-[var(--text-primary)] truncate max-w-[160px]"
                    >
                      {msg.sender}
                    </span>
                    {msg.domain && (
                      <span
                        dir="ltr"
                        className="text-[11px] font-mono text-[var(--text-secondary)] truncate"
                      >
                        @{msg.domain}
                      </span>
                    )}
                    <span className="text-[10px] font-mono tabular-nums text-[var(--text-tertiary)]">
                      {new Date(msg.receivedAt).toLocaleDateString(isArabic ? 'ar-EG' : 'en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>

                  {/* Status Pill */}
                  <div className="flex items-center gap-1.5">
                    {msg.status === 'queued_offline' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--status-warning)]/15 text-[var(--status-warning)] text-[10px] font-bold flex items-center gap-1">
                        <WifiOff className="w-3 h-3" />
                        <span>{t('smsStatusQueuedOffline')}</span>
                      </span>
                    )}
                    {msg.status === 'analyzing' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] text-[10px] font-bold flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>{t('smsStatusAnalyzing')}</span>
                      </span>
                    )}
                    {msg.status === 'pending_approval' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] text-[10px] font-bold">
                        {t('smsStatusPendingApproval')}
                      </span>
                    )}
                    {msg.status === 'accepted' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--status-success)]/15 text-[var(--status-success)] text-[10px] font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t('smsStatusAccepted')}</span>
                      </span>
                    )}
                    {msg.status === 'rejected' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] text-[10px] font-bold">
                        {t('smsStatusRejected')}
                      </span>
                    )}
                    {msg.status === 'ignored_non_financial' && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] text-[10px] font-bold">
                        {t('smsStatusIgnoredOtp')}
                      </span>
                    )}
                  </div>
                </div>

                {/* Raw SMS Body */}
                <p
                  dir="auto"
                  className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap break-words"
                >
                  {msg.body}
                </p>

                {/* AI Extracted Summary Card if Available */}
                {p && p.isFinancialTransaction && (
                  <div className="p-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        dir="auto"
                        className="text-xs font-extrabold text-[var(--text-primary)] truncate"
                      >
                        {p.merchantOrTitle}
                      </div>
                      {p.categoryHint && (
                        <div className="text-[10px] text-[var(--text-secondary)]">
                          {p.categoryHint}
                        </div>
                      )}
                    </div>
                    <div className="text-end shrink-0 font-mono tabular-nums">
                      <div className="text-sm font-black text-[var(--text-primary)]">
                        {formatCurrency(p.amount, currencySymbol, settings.language)}
                      </div>
                      {p.feeOrTax && p.feeOrTax > 0 ? (
                        <div className="text-[10px] text-[var(--status-warning)]">
                          +{formatCurrency(p.feeOrTax, currencySymbol, settings.language)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isWatched && msg.source !== 'camera_queue' && (
                      <button
                        type="button"
                        onClick={() => handleWatchSenderOrDomain(msg.sender, 'sender')}
                        className="min-h-[36px] px-3 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{t('smsWatchSenderBtn')}</span>
                      </button>
                    )}

                    {msg.domain &&
                      !bundle.watchedSenders.some(
                        (w) => w.pattern.toLowerCase() === msg.domain!.toLowerCase()
                      ) && (
                        <button
                          type="button"
                          onClick={() => handleWatchSenderOrDomain(msg.domain!, 'domain')}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-bold cursor-pointer active:scale-[0.97]"
                        >
                          {t('smsWatchDomainBtn')} (@{msg.domain})
                        </button>
                      )}

                    {msg.status === 'unanalyzed' && (
                      <button
                        type="button"
                        onClick={() => processSingleMessageWithAi(msg.id, settings.language)}
                        className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>{t('smsAnalyzeWithAiBtn')}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {msg.status === 'pending_approval' ? (
                      <>
                        {onQuickApproveItems && p && p.amount > 0 && (
                          <button
                            type="button"
                            onClick={() => onQuickApproveItems([msg])}
                            className="min-h-[36px] px-3 rounded-xl bg-[var(--status-success)] text-black text-xs font-extrabold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>{isArabic ? 'قبول سريع' : 'Quick Add'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onAcceptProposalToModal(msg);
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isArabic ? 'تعديل' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => markSmsMessageRejected(msg.id)}
                          className="min-h-[36px] px-2.5 rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--status-danger)] text-xs font-bold cursor-pointer active:scale-[0.97]"
                        >
                          {t('billRejectBtn')}
                        </button>
                      </>
                    ) : (
                      msg.status !== 'accepted' && (
                        <button
                          type="button"
                          onClick={() => {
                            // Works 100% offline using local heuristic prefill if AI hasn't analyzed yet!
                            const enriched: DeviceSmsMessage = msg.proposal
                              ? msg
                              : {
                                  ...msg,
                                  proposal: parseSmsLocallyHeuristic(msg.sender, msg.body),
                                };
                            onClose();
                            onCreateManualFromMessage(enriched);
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                        >
                          <Plus className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                          <span>{t('smsCreateTxDirectlyBtn')}</span>
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const b = loadSmsInboxSync();
                        b.messages = b.messages.filter((x) => x.id !== msg.id);
                        saveSmsInbox(b);
                      }}
                      aria-label={t('billDeleteBtn')}
                      className="min-w-[36px] min-h-[36px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] hover:text-[var(--status-danger)] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* First-Time Guided Setup & Permission Modal for Web / PWA SMS Connection */}
      {showSetupWizard && (
        <div
          data-fullscreen="true"
          className="fixed inset-0 h-[100dvh] z-[320] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={dismissWizardAndRemember}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}
            className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[22px] sm:rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-strong)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                  {t('smsOnboardingTitle')}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t('smsOnboardingWhyNote')}
                </p>
              </div>
              <button
                type="button"
                onClick={dismissWizardAndRemember}
                aria-label={t('cancel')}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Option 1: Automatic Live SMS Webhook (iOS Shortcuts / Android Forwarder) */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--accent-primary)]">
                <Link2 className="w-4 h-4 shrink-0" />
                <span>{t('smsOnboardingStep1Title')}</span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {t('smsOnboardingStep1Desc')}
              </p>
              <div className="flex items-center gap-2">
                <div
                  dir="ltr"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[11px] font-mono truncate text-[var(--text-primary)]"
                >
                  {webhookUrl}
                </div>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-[0.97]"
                >
                  {copiedWebhook ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedWebhook ? t('billCopiedBtn') : t('billCopyLinkBtn')}</span>
                </button>
              </div>
            </div>

            {/* Option 2: Import Last 30 Days File (.xml / .json / .txt) */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--text-primary)]">
                <FileUp className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <span>{t('smsOnboardingStep2Title')}</span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {t('smsOnboardingStep2Desc')}
              </p>
              <button
                type="button"
                onClick={() => {
                  dismissWizardAndRemember();
                  fileInputRef.current?.click();
                }}
                className="w-full min-h-[42px] px-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-strong)] text-xs font-extrabold text-[var(--accent-primary)] flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
              >
                <FileUp className="w-4 h-4" />
                <span>{t('smsImportFileBtn')}</span>
              </button>
            </div>

            {/* Option 3: 1-Tap Clipboard Permission Read or Manual Paste */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--text-primary)]">
                <ClipboardPaste className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <span>{t('smsOnboardingStep3Title')}</span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {t('smsOnboardingStep3Desc')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleQuickClipboardPermissionPaste}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>{t('smsAllowClipboardBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissWizardAndRemember();
                    setShowAddMessagesSheet(true);
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
                >
                  {t('smsAddOrImportBtn')}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={dismissWizardAndRemember}
              className="w-full min-h-[42px] rounded-xl bg-[var(--bg-tertiary)] text-xs font-bold text-[var(--text-secondary)] cursor-pointer active:scale-[0.97]"
            >
              {t('smsOnboardingDoneBtn')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
