import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useAppData, useAppActions } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  detectDeviceInfo,
  detectInAppBrowser,
  isNativeShell,
  type DeviceInfo,
} from '../platform/runtime';
import { installPwa, isStandaloneApp } from '../utils/pwaInstall';
import {
  artifactDisplayName,
  fetchReleasesManifest,
  formatBytes,
  isNewerVersion,
  pickArtifactsForDevice,
  resolveChannelRelease,
  type NativePlatform,
  type ReleaseArtifact,
  type ReleasesManifest,
} from '../utils/releaseManifest';
import { getPublicAppBaseUrl } from '../utils/channel';
import {
  applyNativeAndroidUpdate,
  getNativeAppInfo,
  isNativeAndroidUpdaterSupported,
  type NativeAppInfo,
} from '../platform/updater';
import { openExternalUrlPlatform, shareTextPlatform } from '../platform/nativeShare';
import { CURRENT_APP_VERSION } from '../utils/versionChecker';
import { OPEN_INSTALL_CHOICE_EVENT } from '../utils/installChoice';

interface InstallChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PLATFORM_ORDER: NativePlatform[] = ['android'];

export const InstallChoiceModal: React.FC<InstallChoiceModalProps> = ({ isOpen, onClose }) => {
  const { settings, t } = useAppData();
  const { showToast } = useAppActions();
  const isArabic = settings.language === 'ar';
  const { isInstalled, isIOS, deferredPrompt, offlineStatus } = usePWAInstall();

  const [device, setDevice] = useState<DeviceInfo>({
    platform: 'web',
    architecture: 'unknown',
    isNative: isNativeShell(),
  });
  const [inAppBrowser, setInAppBrowser] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [manifest, setManifest] = useState<ReleasesManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState<boolean>(false);
  const [hasRelatedApp, setHasRelatedApp] = useState<boolean>(false);
  const [showAllPlatforms, setShowAllPlatforms] = useState<boolean>(false);
  const [selectedLinuxFormat, setSelectedLinuxFormat] = useState<string>('appimage');
  const [downloadedArtifact, setDownloadedArtifact] = useState<ReleaseArtifact | null>(null);
  const [showPwaManualSteps, setShowPwaManualSteps] = useState<boolean>(false);
  const [nativeAppInfo, setNativeAppInfo] = useState<NativeAppInfo | null>(null);

  const handleClose = useCallback(() => {
    setDownloadedArtifact(null);
    setShowPwaManualSteps(false);
    setShowAllPlatforms(false);
    onClose();
  }, [onClose]);

  useBackInterceptor('install_choice_modal', isOpen, handleClose);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    setInAppBrowser(detectInAppBrowser());
    detectDeviceInfo()
      .then((info) => {
        if (active) setDevice(info);
      })
      .catch(() => {});

    if (isNativeAndroidUpdaterSupported()) {
      getNativeAppInfo()
        .then((info) => {
          if (active) setNativeAppInfo(info);
        })
        .catch(() => {});
    }

    // Check installed companion app if browser exposes getInstalledRelatedApps
    try {
      const nav = navigator as unknown as {
        getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>;
      };
      if (typeof nav.getInstalledRelatedApps === 'function') {
        nav
          .getInstalledRelatedApps()
          .then((apps) => {
            if (active && Array.isArray(apps) && apps.length > 0) {
              setHasRelatedApp(true);
            }
          })
          .catch(() => {});
      }
    } catch {}

    if (typeof navigator === 'undefined' || navigator.onLine) {
      setLoadingManifest(true);
      fetchReleasesManifest()
        .then((m) => {
          if (active) setManifest(m);
        })
        .finally(() => {
          if (active) setLoadingManifest(false);
        });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, handleClose]);

  const resolvedRelease = useMemo(() => resolveChannelRelease(manifest), [manifest]);
  const deviceSelection = useMemo(() => {
    if (!resolvedRelease) return { primary: null, sameDeviceAlternatives: [] };
    return pickArtifactsForDevice(resolvedRelease.release, device);
  }, [resolvedRelease, device]);

  const linuxArtifacts = useMemo(() => {
    if (!resolvedRelease) return [];
    return resolvedRelease.release.artifacts.filter((a) => a.platform === 'linux');
  }, [resolvedRelease]);

  const effectivePrimaryArtifact = useMemo(() => {
    if (device.platform === 'linux' && linuxArtifacts.length > 0) {
      return (
        linuxArtifacts.find((a) => a.format.toLowerCase() === selectedLinuxFormat) ||
        deviceSelection.primary
      );
    }
    return deviceSelection.primary;
  }, [device.platform, linuxArtifacts, selectedLinuxFormat, deviceSelection.primary]);

  const hasNativeUpdateAvailable = useMemo(() => {
    if (!device.isNative || !resolvedRelease || !effectivePrimaryArtifact) return false;
    const latestVer = resolvedRelease.release.version;
    if (isNewerVersion(CURRENT_APP_VERSION, latestVer)) return true;
    if (nativeAppInfo?.nativeVersionName && isNewerVersion(nativeAppInfo.nativeVersionName, latestVer)) {
      return true;
    }
    return false;
  }, [device.isNative, resolvedRelease, effectivePrimaryArtifact, nativeAppInfo]);

  const runningStandalone = isInstalled || isStandaloneApp() || device.isNative;

  const platformLabel = useCallback(
    (p: string) => {
      switch (p) {
        case 'android':
          return isArabic ? 'أندرويد (Android)' : 'Android';
        case 'ios':
          return isArabic ? 'آيفون / آيباد (iOS)' : 'iPhone / iPad';
        case 'windows':
          return isArabic ? 'ويندوز (Windows)' : 'Windows';
        case 'macos':
          return isArabic ? 'ماك (macOS)' : 'macOS';
        case 'linux':
          return isArabic ? 'لينكس (Linux)' : 'Linux';
        default:
          return isArabic ? 'جهازك' : 'Your Device';
      }
    },
    [isArabic]
  );

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined' || device.isNative) {
      return getPublicAppBaseUrl();
    }
    return window.location.href;
  }, [device.isNative]);

  const handleCopyText = async (text: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(toastMsg, 'success');
    } catch {
      showToast(text, 'info');
    }
  };

  const handleShareLink = async () => {
    const shared = await shareTextPlatform(t('installShareText'), 'solv', shareUrl);
    if (shared) return;
    await handleCopyText(shareUrl, t('installLinkCopied'));
  };

  const handleOpenInChromeAndroid = () => {
    try {
      const stripped = shareUrl.replace(/^https?:\/\//i, '');
      window.location.href = `intent://${stripped}#Intent;scheme=https;package=com.android.chrome;end`;
    } catch {
      handleCopyText(shareUrl, t('installLinkCopied'));
    }
  };

  const triggerArtifactDownload = async (artifact: ReleaseArtifact) => {
    if (!isOnline) {
      showToast(t('installOfflineNotice'), 'error');
      return;
    }

    // Inside Android native shell, download & launch Android installer directly (with live progress),
    // falling back to opening the direct HTTPS APK link in Android's browser if anything fails.
    if (
      device.isNative &&
      isNativeAndroidUpdaterSupported() &&
      artifact.platform === 'android' &&
      artifact.format.toLowerCase() === 'apk'
    ) {
      handleClose();
      const res = await applyNativeAndroidUpdate(CURRENT_APP_VERSION);
      if (res.status === 'installer_launched' || res.status === 'needs_install_permission') {
        if (res.status === 'needs_install_permission') {
          window.dispatchEvent(
            new CustomEvent('solv_native_apk_update_status', { detail: res })
          );
        }
        return;
      }
      if (res.status === 'error' || res.status === 'fallback_modal') {
        await openExternalUrlPlatform(artifact.url);
      }
      return;
    }

    setDownloadedArtifact(artifact);
    if (device.isNative) {
      await openExternalUrlPlatform(artifact.url);
      return;
    }
    try {
      const a = document.createElement('a');
      a.href = artifact.url;
      a.rel = 'noopener noreferrer';
      a.download = '';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      window.open(artifact.url, '_blank', 'noopener,noreferrer');
    }
  };

  const handlePwaInstallClick = async () => {
    if (!isOnline) {
      showToast(t('installOfflineNotice'), 'error');
      return;
    }
    // Synchronously invoke native Chromium prompt if held
    const hasPrompt =
      Boolean(deferredPrompt) ||
      Boolean(
        typeof window !== 'undefined' &&
          (window.deferredPwaPrompt || window.deferredPWAInstallPrompt)
      );
    if (hasPrompt) {
      const ok = await installPwa({
        isArabic,
        showToast,
        onInstalled: handleClose,
      });
      if (ok) return;
    }
    setShowPwaManualSteps(true);
  };

  const getPostDownloadSteps = (artifact: ReleaseArtifact): [string, string] => {
    if (artifact.platform === 'android') {
      return [t('installStepAndroid1'), t('installStepAndroid2')];
    }
    if (artifact.platform === 'windows') {
      return [t('installStepWindows1'), t('installStepWindows2')];
    }
    if (artifact.platform === 'macos') {
      return [t('installStepMac1'), t('installStepMac2')];
    }
    if (artifact.format.toLowerCase() === 'appimage') {
      return [t('installStepLinuxAppImage1'), t('installStepLinuxAppImage2')];
    }
    return [t('installStepLinuxPkg1'), t('installStepLinuxPkg2')];
  };

  if (!isOpen) return null;

  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      onClick={handleClose}
      className="modal-safe-overlay fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4 overflow-y-auto overscroll-contain"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92svh] flex flex-col rounded-t-[28px] sm:rounded-[28px] border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 px-5 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-primary)',
              }}
            >
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0 text-start">
              <h2 className="text-base font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                {t('installModalTitle')}
              </h2>
              <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                {t('installModalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('installCloseBtn')}
            className="w-10 h-10 rounded-full flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-tertiary)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {/* Gate 1: In-App Browser Trap */}
          {inAppBrowser && !device.isNative && (
            <div
              className="p-4 rounded-[20px] border space-y-3 text-start"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--status-warning) 10%, var(--bg-primary))',
                borderColor: 'color-mix(in srgb, var(--status-warning) 35%, transparent)',
              }}
            >
              <div className="flex items-start gap-2.5">
                <ExternalLink
                  className="w-5 h-5 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-warning)' }}
                />
                <div className="space-y-1">
                  <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {t('installInAppBrowserTitle').replace('{app}', inAppBrowser)}
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {t('installInAppBrowserDesc')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyText(shareUrl, t('installLinkCopied'))}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-[14px] font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--text-on-accent)',
                  }}
                >
                  <Copy className="w-4 h-4 shrink-0" />
                  <span>{t('installCopyLinkBtn')}</span>
                </button>
                {device.platform === 'android' && (
                  <button
                    type="button"
                    onClick={handleOpenInChromeAndroid}
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-[14px] border font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>{t('installOpenInChromeBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Gate 2: Offline Guard */}
          {!isOnline && (
            <div
              className="p-4 rounded-[20px] border flex items-start gap-3 text-start"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--status-danger) 10%, var(--bg-primary))',
                borderColor: 'color-mix(in srgb, var(--status-danger) 35%, transparent)',
              }}
            >
              <WifiOff className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--status-danger)' }} />
              <div className="space-y-1">
                <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t('installOfflineTitle')}
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {t('installOfflineNotice')}
                </p>
              </div>
            </div>
          )}

          {/* Gate 3: Installed Companion Detected */}
          {!runningStandalone && hasRelatedApp && (
            <div
              className="p-3.5 rounded-[18px] border flex items-center gap-3 text-start"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'color-mix(in srgb, var(--accent-primary) 35%, transparent)',
              }}
            >
              <Check className="w-5 h-5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
              <div className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                {t('installCompanionDetected')}
              </div>
            </div>
          )}

          {/* Post-Download Guided Card */}
          {downloadedArtifact ? (
            <div
              className="p-4 rounded-[22px] border space-y-4 text-start"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--accent-primary)',
              }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--status-success) 16%, transparent)',
                    color: 'var(--status-success)',
                  }}
                >
                  <Check className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {t('installDownloadStartedTitle')}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {platformLabel(downloadedArtifact.platform)} · {artifactDisplayName(downloadedArtifact)}
                    {downloadedArtifact.sizeBytes > 0 ? ` · ${formatBytes(downloadedArtifact.sizeBytes)}` : ''}
                  </div>
                </div>
              </div>

              {/* 2-Step OS Install Instructions */}
              <div className="space-y-2">
                {getPostDownloadSteps(downloadedArtifact).map((step, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 p-3 rounded-[14px] border"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                      {step}
                    </span>
                  </div>
                ))}
              </div>

              {/* Copyable SHA-256 */}
              {downloadedArtifact.sha256 && (
                <button
                  type="button"
                  onClick={() => handleCopyText(downloadedArtifact.sha256, t('installShaCopied'))}
                  className="w-full p-2.5 rounded-[12px] border flex items-center justify-between gap-2 text-start cursor-pointer transition active:scale-[0.99]"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-tertiary)' }}>
                      SHA-256
                    </div>
                    <div
                      dir="ltr"
                      className="text-[11px] font-mono truncate"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {downloadedArtifact.sha256}
                    </div>
                  </div>
                  <Copy className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                </button>
              )}

              {/* Split-Brain Data Migration Tip */}
              <div
                className="p-3 rounded-[14px] border text-xs leading-relaxed flex items-start gap-2"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-primary)' }} />
                <span>{t('installMigrationTip')}</span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => triggerArtifactDownload(downloadedArtifact)}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-[14px] font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--text-on-accent)',
                  }}
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>{t('installRetryDownloadBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDownloadedArtifact(null)}
                  className="min-h-[44px] px-4 py-2 rounded-[14px] border font-semibold text-xs transition active:scale-[0.98] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('back')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Already Installed State (Standalone PWA or Native Shell) */}
              {runningStandalone && (
                <div
                  className="p-4 rounded-[22px] border space-y-3 text-start"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--status-success) 16%, transparent)',
                        color: 'var(--status-success)',
                      }}
                    >
                      <Check className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                        {t('installAlreadyInstalledTitle')}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {device.isNative
                          ? t('installRunningNativeDesc')
                          : t('installRunningPwaDesc')}
                      </div>
                    </div>
                  </div>

                  {/* Newer Native Update Available */}
                  {hasNativeUpdateAvailable && effectivePrimaryArtifact && resolvedRelease && (
                    <button
                      type="button"
                      onClick={() => triggerArtifactDownload(effectivePrimaryArtifact)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-[14px] font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--text-on-accent)',
                      }}
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>
                        {t('installDownloadNewerNativeBtn').replace(
                          '{version}',
                          resolvedRelease.release.version
                        )}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleShareLink}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-[14px] border font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Share2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                    <span>{t('installShareDownloadLinkBtn')}</span>
                  </button>
                </div>
              )}

              {/* Main Choice Cards (Android: Full APK vs Light PWA; Desktop/iOS: Light PWA primary) */}
              {!runningStandalone && (
                <div className="space-y-3">
                  {/* Choice 1: Full Standalone Native App (Android APK) */}
                  {device.platform === 'android' ? (
                    <div
                      className="p-4 rounded-[22px] border space-y-3 text-start"
                      style={{
                        backgroundColor: 'var(--bg-primary)',
                        borderColor: 'color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <Smartphone className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                                {t('installNativeChoiceTitle').replace(
                                  '{os}',
                                  platformLabel(device.platform)
                                )}
                              </span>
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  color: 'var(--accent-primary)',
                                }}
                              >
                                {t('installRecommendedBadge')}
                              </span>
                            </div>
                            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {t('installNativeChoiceBenefits')}
                            </p>
                          </div>
                        </div>
                      </div>

                      {loadingManifest ? (
                        <div
                          className="min-h-[44px] rounded-[14px] flex items-center justify-center gap-2 text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-tertiary)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>{t('installCheckingReleases')}</span>
                        </div>
                      ) : effectivePrimaryArtifact && resolvedRelease ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => triggerArtifactDownload(effectivePrimaryArtifact)}
                            className="w-full min-h-[46px] px-4 py-2.5 rounded-[14px] font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--accent-primary)',
                              color: 'var(--text-on-accent)',
                            }}
                          >
                            <Download className="w-4 h-4 shrink-0" />
                            <span>
                              {t('installDownloadFileBtn').replace(
                                '{format}',
                                artifactDisplayName(effectivePrimaryArtifact)
                              )}
                            </span>
                            {effectivePrimaryArtifact.sizeBytes > 0 && (
                              <span className="text-xs opacity-90 font-mono tabular-nums">
                                ({formatBytes(effectivePrimaryArtifact.sizeBytes)})
                              </span>
                            )}
                          </button>
                          <div
                            className="flex items-center justify-between text-[11px] px-1"
                            style={{ color: 'var(--text-tertiary)' }}
                          >
                            <span>
                              {resolvedRelease.channel === 'beta'
                                ? `Beta v${resolvedRelease.release.version}`
                                : `v${resolvedRelease.release.version}`}
                            </span>
                            <span>{t('installDirectReleaseLabel')}</span>
                          </div>
                        </div>
                      ) : (
                        <div
                          className="p-3 rounded-[14px] border text-xs leading-relaxed"
                          style={{
                            backgroundColor: 'var(--bg-secondary)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {t('installNativePendingDesc').replace('{os}', platformLabel(device.platform))}
                        </div>
                      )}
                    </div>
                  ) : isIOS || device.platform === 'ios' ? (
                    /* iPhone / iPad Notice */
                    <div
                      className="p-3.5 rounded-[18px] border text-start space-y-1"
                      style={{
                        backgroundColor: 'var(--bg-primary)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                        {t('installIosOnlyPwaTitle')}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t('installIosOnlyPwaDesc')}
                      </p>
                    </div>
                  ) : null}

                  {/* Choice 2: Light Web App (PWA) — primary on Desktop/iOS, lightweight alternative on Android */}
                  <div
                    className="p-4 rounded-[22px] border space-y-3 text-start"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor:
                        device.platform === 'android'
                          ? 'var(--border-subtle)'
                          : 'color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                    }}
                  >
                    <div className="flex items-start gap-2.5">
                      <div
                        className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-tertiary)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Globe className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                            {t('installPwaChoiceTitle')}
                          </span>
                          {offlineStatus.isReady && (
                            <span
                              className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--status-success) 16%, transparent)',
                                color: 'var(--status-success)',
                              }}
                            >
                              {t('installOfflineReadyBadge')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {t('installPwaChoiceDesc')}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={handlePwaInstallClick}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-[14px] border font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                      style={
                        device.platform === 'android'
                          ? {
                              backgroundColor: 'var(--bg-secondary)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }
                          : {
                              backgroundColor: 'var(--accent-primary)',
                              borderColor: 'var(--accent-primary)',
                              color: 'var(--text-on-accent)',
                            }
                      }
                    >
                      <Sparkles
                        className="w-4 h-4 shrink-0"
                        style={{
                          color:
                            device.platform === 'android'
                              ? 'var(--accent-primary)'
                              : 'var(--text-on-accent)',
                        }}
                      />
                      <span>{t('installPwaNowBtn')}</span>
                    </button>

                    {showPwaManualSteps && (
                      <div
                        className="p-3 rounded-[14px] border space-y-2 text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-secondary)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                          {isIOS || device.platform === 'ios'
                            ? t('installPwaSafariStepsTitle')
                            : t('installPwaBrowserStepsTitle')}
                        </div>
                        <div>
                          1.{' '}
                          {isIOS || device.platform === 'ios'
                            ? t('installPwaSafariStep1')
                            : t('installPwaBrowserStep1')}
                        </div>
                        <div>
                          2.{' '}
                          {isIOS || device.platform === 'ios'
                            ? t('installPwaSafariStep2')
                            : t('installPwaBrowserStep2')}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* All Devices / Other Versions Switcher */}
              <div
                className="rounded-[20px] border overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowAllPlatforms((prev) => !prev)}
                  className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold cursor-pointer"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span>{t('installAllVersionsToggle')}</span>
                  {showAllPlatforms ? (
                    <ChevronUp className="w-4 h-4" style={{ color: 'var(--text-secondary)' }} />
                  ) : (
                    <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-secondary)' }} />
                  )}
                </button>

                {showAllPlatforms && (
                  <div
                    className="px-4 pb-4 pt-2 border-t space-y-2.5 text-start"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {PLATFORM_ORDER.map((plat) => {
                      const items =
                        resolvedRelease?.release.artifacts.filter((a) => a.platform === plat) || [];
                      return (
                        <div
                          key={plat}
                          className="p-3 rounded-[14px] border space-y-2"
                          style={{
                            backgroundColor: 'var(--bg-secondary)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                              {platformLabel(plat)}
                            </span>
                            {items.length === 0 && (
                              <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                                {t('installComingSoonLabel')}
                              </span>
                            )}
                          </div>
                          {items.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {items.map((art) => (
                                <button
                                  key={`${art.platform}-${art.format}-${art.arch}`}
                                  type="button"
                                  disabled={!isOnline}
                                  onClick={() => triggerArtifactDownload(art)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-[12px] border text-xs font-bold flex items-center gap-1.5 transition active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--bg-primary)',
                                    borderColor: 'var(--border-strong)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  <Download className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                                  <span>{artifactDisplayName(art)}</span>
                                  {art.sizeBytes > 0 && (
                                    <span
                                      className="text-[10px] font-mono tabular-nums"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {formatBytes(art.sizeBytes)}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/** Global host mounted once in App.tsx so any button can trigger the modal via openInstallChoice(). */
export const InstallChoiceHost: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handler = () => setIsOpen(true);
    window.addEventListener(OPEN_INSTALL_CHOICE_EVENT, handler);
    return () => window.removeEventListener(OPEN_INSTALL_CHOICE_EVENT, handler);
  }, []);

  return <InstallChoiceModal isOpen={isOpen} onClose={() => setIsOpen(false)} />;
};
