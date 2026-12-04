import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Check, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { checkForAppUpdates, applyLatestAppUpdate } from '../utils/versionChecker';
import { openInstallChoice } from '../utils/installChoice';

export const PWAInstallButton: React.FC<{ compact?: boolean; deferredPrompt?: any }> = ({
  compact = false,
}) => {
  const { isInstalled, offlineStatus } = usePWAInstall();
  const { settings, showToast } = useApp();
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const handleInstallToHomeScreen = () => {
    openInstallChoice();
  };

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdates();
      if (result.hasUpdate) {
        showToast(
          settings.language === 'ar'
            ? `تم العثور على إصدار أحدث (v${result.latestVersion}). جارٍ التحديث الآن...`
            : `New version found (v${result.latestVersion}). Updating now...`,
          'info'
        );
        setTimeout(() => {
          applyLatestAppUpdate();
        }, 800);
      } else {
        showToast(
          settings.language === 'ar'
            ? 'تطبيق solv مُحدّث بالكامل إلى أحدث إصدار!'
            : 'solv is up to date with the latest version!',
          'success'
        );
      }
    } catch {
      showToast('Could not check for updates right now', 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="space-y-2 w-full">
      {isInstalled ? (
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
          <div className="flex items-center gap-2 text-emerald-400 font-medium">
            <Check className="w-4 h-4 shrink-0" />
            <span>
              {settings.language === 'ar'
                ? 'solv مثبت (جاهز للأوفلاين ✓)'
                : 'solv Installed (Offline Ready ✓)'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualUpdateCheck}
            disabled={checkingUpdate}
            aria-label="Check for updates"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleInstallToHomeScreen}
          className={`flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-semibold shadow-lg shadow-emerald-950/40 transition cursor-pointer ${
            compact ? 'px-3 py-1.5 text-xs' : 'w-full py-2.5 text-sm'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>
            {settings.language === 'ar'
              ? offlineStatus.isReady
                ? 'تثبيت solv (جاهز للأوفلاين)'
                : 'تثبيت تطبيق solv'
              : offlineStatus.isReady
              ? 'Install solv (Offline Ready)'
              : 'Install solv'}
          </span>
        </button>
      )}
    </div>
  );
};
