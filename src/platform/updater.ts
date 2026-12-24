/**
 * Platform Adapter — Native Android Self-Hosted OTA & Direct APK Updater.
 * Talks to com.solv.app.SolvUpdaterPlugin:
 * - Silent OTA web-bundle updates when installed APK satisfies minNativeVersion
 * - Direct in-app signed APK download + SHA-256 verification + FileProvider installer when native code changes
 * - Automatic 2-boot rollback guard via notifyNativeAppReady()
 */

import { isCapacitorShell, getPlatform } from './runtime';
import { APP_CHANNEL } from '../utils/channel';
import {
  PUBLIC_WEB_BASE_URL,
  fetchReleasesManifest,
  resolveChannelRelease,
  isNewerVersion,
} from '../utils/releaseManifest';

export interface NativeAppInfo {
  nativeVersionName: string;
  nativeVersionCode: number;
  activeOtaVersion: string | null;
  lastRolledBackVersion: string | null;
  canRequestPackageInstalls: boolean;
  hasPendingApk: boolean;
}

export interface OtaManifest {
  schema: number;
  channel: 'stable' | 'beta';
  version: string;
  minNativeVersion: string;
  bundleUrl: string;
  sha256: string;
  sizeBytes: number;
  generatedAt?: string;
}

export interface NativeUpdatePlan {
  kind: 'ota' | 'apk';
  version: string;
  channel: 'stable' | 'beta';
  url: string;
  sha256: string;
  sizeBytes: number;
}

export interface NativeUpdateProgress {
  kind: 'ota' | 'apk';
  phase: 'downloading' | 'verifying' | 'extracting';
  progress: number;
}

export interface NativeUpdateApplyResult {
  status:
    | 'ota_applied'
    | 'ota_staged'
    | 'apk_available'
    | 'installer_launched'
    | 'needs_install_permission'
    | 'no_update'
    | 'fallback_modal'
    | 'error';
  version?: string;
  error?: string;
}

interface SolvUpdaterBridge {
  getAppInfo(): Promise<NativeAppInfo>;
  notifyAppReady(): Promise<{ ok: boolean }>;
  applyStagedOta?(): Promise<{ applied: boolean; path?: string }>;
  downloadAndApplyOta(opts: {
    url: string;
    sha256: string;
    version: string;
    reloadNow?: boolean;
  }): Promise<{ applied: boolean; version: string; path: string }>;
  downloadAndInstallApk(opts: {
    url: string;
    sha256?: string;
    version: string;
  }): Promise<{ status: 'installer_launched' | 'needs_install_permission'; path: string }>;
  resumePendingApkInstall(): Promise<{ status: 'installer_launched' | 'needs_install_permission' | 'none' }>;
  addListener?(
    eventName: 'updateProgress',
    listenerFunc: (data: NativeUpdateProgress) => void
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
}

let cachedPlugin: SolvUpdaterBridge | null = null;
let nativeUpdateInFlight = false;
let stagedOtaVersionInSession: string | null = null;
let lastNotifiedUpdateKey: string | null = null;
let cachedDetectedUpdatePlan: NativeUpdatePlan | null = null;

function broadcastDetectedPlan(plan: NativeUpdatePlan | null): void {
  cachedDetectedUpdatePlan = plan;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('solv_native_update_available', { detail: plan }));
  }
}

export function getLastDetectedNativeUpdatePlan(): NativeUpdatePlan | null {
  return cachedDetectedUpdatePlan;
}

export function markNativeUpdateNotified(kind: 'ota' | 'apk', version: string): boolean {
  const key = `${kind}:${version}`;
  if (lastNotifiedUpdateKey === key) return false;
  lastNotifiedUpdateKey = key;
  return true;
}

async function getUpdaterPlugin(): Promise<SolvUpdaterBridge | null> {
  if (!isCapacitorShell() || getPlatform() !== 'android') return null;
  if (cachedPlugin) return cachedPlugin;
  try {
    const capWin = window as unknown as {
      Capacitor?: { Plugins?: { SolvUpdater?: SolvUpdaterBridge } };
    };
    if (capWin.Capacitor?.Plugins?.SolvUpdater) {
      cachedPlugin = capWin.Capacitor.Plugins.SolvUpdater;
      return cachedPlugin;
    }
    const { registerPlugin } = await import('@capacitor/core');
    cachedPlugin = registerPlugin<SolvUpdaterBridge>('SolvUpdater');
    return cachedPlugin;
  } catch {
    return null;
  }
}

export function isNativeAndroidUpdaterSupported(): boolean {
  return isCapacitorShell() && getPlatform() === 'android';
}

export async function getNativeAppInfo(): Promise<NativeAppInfo | null> {
  const plugin = await getUpdaterPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getAppInfo();
  } catch {
    return null;
  }
}

/**
 * Signals to SolvUpdaterPlugin that the current bundle booted and mounted React cleanly.
 * Clears the 2-boot automatic rollback counter.
 */
export async function notifyNativeAppReady(): Promise<void> {
  const plugin = await getUpdaterPlugin();
  if (!plugin) return;
  try {
    await plugin.notifyAppReady();
  } catch {
    // Non-fatal
  }
}

/**
 * When the user returns from Android's "Allow installs from solv" settings page,
 * automatically resumes installing the already-downloaded & verified APK.
 */
export async function resumePendingNativeApkInstall(): Promise<'installer_launched' | 'needs_install_permission' | 'none'> {
  const plugin = await getUpdaterPlugin();
  if (!plugin) return 'none';
  try {
    const res = await plugin.resumePendingApkInstall();
    return res?.status || 'none';
  } catch {
    return 'none';
  }
}

export function getOtaManifestUrl(channel: 'stable' | 'beta' = APP_CHANNEL): string {
  return new URL(`ota-${channel}.json`, PUBLIC_WEB_BASE_URL).href;
}

export async function fetchOtaManifest(
  channel: 'stable' | 'beta' = APP_CHANNEL,
  timeoutMs = 5000
): Promise<OtaManifest | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const res = await fetch(`${getOtaManifestUrl(channel)}?_t=${Date.now()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) return null;
    const data = JSON.parse(text) as Partial<OtaManifest>;
    if (
      typeof data.version !== 'string' ||
      typeof data.minNativeVersion !== 'string' ||
      typeof data.bundleUrl !== 'string' ||
      !data.bundleUrl.startsWith('https://') ||
      typeof data.sha256 !== 'string' ||
      !/^[0-9a-fA-F]{64}$/.test(data.sha256)
    ) {
      return null;
    }
    return {
      schema: typeof data.schema === 'number' ? data.schema : 1,
      channel: data.channel === 'stable' ? 'stable' : 'beta',
      version: data.version.trim(),
      minNativeVersion: data.minNativeVersion.trim(),
      bundleUrl: data.bundleUrl.trim(),
      sha256: data.sha256.trim().toLowerCase(),
      sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
      generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : undefined,
    };
  } catch {
    return null;
  }
}

function getOtaRetryCount(version: string): number {
  try {
    return Number(localStorage.getItem(`mm_ota_retry_${version}`) || 0) || 0;
  } catch {
    return 0;
  }
}

function incrementOtaRetryCount(version: string): void {
  try {
    localStorage.setItem(`mm_ota_retry_${version}`, String(getOtaRetryCount(version) + 1));
  } catch {}
}

/**
 * Checks both static `ota-{channel}.json` (for silent JS/UI OTA updates) and
 * `releases-manifest.json` (for direct signed APK upgrades when native code changes).
 */
export async function resolveNativeAndroidUpdatePlan(currentVersion: string): Promise<NativeUpdatePlan | null> {
  if (!isNativeAndroidUpdaterSupported()) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const [appInfo, otaManifest, releasesManifest] = await Promise.all([
    getNativeAppInfo(),
    fetchOtaManifest(APP_CHANNEL, 5000),
    fetchReleasesManifest(5000),
  ]);

  const installedNativeVer = appInfo?.nativeVersionName || currentVersion;
  const needsNewerApkForOta = Boolean(
    otaManifest && isNewerVersion(installedNativeVer, otaManifest.minNativeVersion)
  );

  // 1. Prefer silent OTA web-bundle update if installed APK satisfies minNativeVersion
  if (otaManifest && isNewerVersion(currentVersion, otaManifest.version)) {
    const wasRolledBack = Boolean(appInfo?.lastRolledBackVersion && appInfo.lastRolledBackVersion === otaManifest.version);
    const retriesExhausted = getOtaRetryCount(otaManifest.version) >= 2;

    if (!needsNewerApkForOta && !wasRolledBack && !retriesExhausted) {
      const otaPlan: NativeUpdatePlan = {
        kind: 'ota',
        version: otaManifest.version,
        channel: otaManifest.channel,
        url: otaManifest.bundleUrl,
        sha256: otaManifest.sha256,
        sizeBytes: otaManifest.sizeBytes,
      };
      broadcastDetectedPlan(otaPlan);
      return otaPlan;
    }
  }

  // 2. Otherwise check if a newer signed Android APK is published in releases-manifest.json
  //    Trigger whenever either the running web version OR the installed native APK is older than the published APK.
  const resolved = resolveChannelRelease(releasesManifest);
  if (
    resolved &&
    resolved.release.version &&
    (isNewerVersion(currentVersion, resolved.release.version) ||
      isNewerVersion(installedNativeVer, resolved.release.version) ||
      needsNewerApkForOta)
  ) {
    const apk = resolved.release.artifacts.find(
      (a) => a.platform === 'android' && a.format.toLowerCase() === 'apk'
    );
    if (apk && isNewerVersion(installedNativeVer, resolved.release.version)) {
      const apkPlan: NativeUpdatePlan = {
        kind: 'apk',
        version: resolved.release.version,
        channel: resolved.channel,
        url: apk.url,
        sha256: apk.sha256,
        sizeBytes: apk.sizeBytes,
      };
      broadcastDetectedPlan(apkPlan);
      return apkPlan;
    }
  }

  broadcastDetectedPlan(null);
  return null;
}

/**
 * Silently downloads, SHA-256 verifies, and stages an OTA web bundle in the background
 * WITHOUT reloading or interrupting the user (`reloadNow: false`).
 * - If OTA is staged cleanly, returns `{ status: 'ota_staged', version }` so the UI can show
 *   a non-intrusive "Update Now" confirmation toast (and if ignored, the update applies on next launch).
 * - If a newer native APK is required instead, returns `{ status: 'apk_available', version }`.
 */
export async function stageNativeOtaInBackground(
  currentVersion: string
): Promise<NativeUpdateApplyResult> {
  if (nativeUpdateInFlight) {
    return { status: 'no_update' };
  }
  const plugin = await getUpdaterPlugin();
  if (!plugin) {
    return { status: 'fallback_modal' };
  }

  nativeUpdateInFlight = true;
  try {
    const plan = await resolveNativeAndroidUpdatePlan(currentVersion);
    if (!plan) {
      return { status: 'no_update' };
    }

    if (plan.kind === 'apk') {
      return { status: 'apk_available', version: plan.version };
    }

    if (stagedOtaVersionInSession === plan.version) {
      return { status: 'ota_staged', version: plan.version };
    }

    incrementOtaRetryCount(plan.version);
    await plugin.downloadAndApplyOta({
      url: plan.url,
      sha256: plan.sha256,
      version: plan.version,
      reloadNow: false,
    });
    stagedOtaVersionInSession = plan.version;
    return { status: 'ota_staged', version: plan.version };
  } catch (err: any) {
    console.warn('[NativeUpdater] Background OTA staging failed:', err);
    return {
      status: 'error',
      error: err?.message || String(err),
    };
  } finally {
    nativeUpdateInFlight = false;
  }
}

/**
 * Executes the resolved update directly inside Android:
 * - OTA: downloads zip, verifies SHA-256, extracts, reloads WebView seamlessly
 * - APK: downloads signed APK, verifies SHA-256, launches native FileProvider installer
 */
export async function applyNativeAndroidUpdate(
  currentVersion: string,
  onProgress?: (p: NativeUpdateProgress) => void
): Promise<NativeUpdateApplyResult> {
  if (nativeUpdateInFlight) {
    return { status: 'no_update' };
  }
  const plugin = await getUpdaterPlugin();
  if (!plugin) {
    return { status: 'fallback_modal' };
  }

  nativeUpdateInFlight = true;
  let listenerHandle: { remove: () => Promise<void> } | null = null;

  try {
    const plan = await resolveNativeAndroidUpdatePlan(currentVersion);
    if (!plan) {
      return { status: 'no_update' };
    }

    const emitLiveProgress = (p: NativeUpdateProgress) => {
      onProgress?.(p);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('solv_native_update_progress', { detail: { ...p, version: plan.version } }));
      }
    };

    if (typeof plugin.addListener === 'function') {
      try {
        const res = plugin.addListener('updateProgress', emitLiveProgress);
        listenerHandle = await Promise.resolve(res);
      } catch {
        // Non-fatal
      }
    }

    if (plan.kind === 'ota') {
      // If already staged in this session, switch immediately without re-downloading!
      if (stagedOtaVersionInSession === plan.version && typeof plugin.applyStagedOta === 'function') {
        try {
          const stagedRes = await plugin.applyStagedOta();
          if (stagedRes?.applied) {
            return { status: 'ota_applied', version: plan.version };
          }
        } catch {
          // Fall through to full downloadAndApplyOta if staged directory was cleared
        }
      }
      if (stagedOtaVersionInSession !== plan.version) {
        incrementOtaRetryCount(plan.version);
      }
      emitLiveProgress({ kind: 'ota', phase: 'downloading', progress: 0 });
      await plugin.downloadAndApplyOta({
        url: plan.url,
        sha256: plan.sha256,
        version: plan.version,
        reloadNow: true,
      });
      stagedOtaVersionInSession = plan.version;
      return { status: 'ota_applied', version: plan.version };
    }

    emitLiveProgress({ kind: 'apk', phase: 'downloading', progress: 0 });
    const apkRes = await plugin.downloadAndInstallApk({
      url: plan.url,
      sha256: plan.sha256,
      version: plan.version,
    });
    return {
      status: apkRes?.status || 'installer_launched',
      version: plan.version,
    };
  } catch (err: any) {
    console.warn('[NativeUpdater] Update failed:', err);
    return {
      status: 'error',
      error: err?.message || String(err),
    };
  } finally {
    nativeUpdateInFlight = false;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('solv_native_update_progress', { detail: null }));
    }
    if (listenerHandle?.remove) {
      try {
        await listenerHandle.remove();
      } catch {}
    }
  }
}
