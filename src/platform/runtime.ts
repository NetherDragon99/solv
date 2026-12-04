/**
 * Platform Adapter — runtime detection.
 * One codebase runs as: Web/PWA, Android (Capacitor), and Desktop (Tauri v2).
 * Every OS-specific API must go through src/platform/* and fall back safely.
 */

export type PlatformId = 'web' | 'android' | 'ios' | 'windows' | 'macos' | 'linux';
export type DistChannel = 'web' | 'direct';

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function getCapacitor(): CapacitorGlobal | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap ?? null;
}

/** True when running inside the Tauri desktop shell. */
export function isTauriShell(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

/** True when running inside the Capacitor Android/iOS shell. */
export function isCapacitorShell(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

/** True for any standalone native shell (Android app or desktop app). Service Worker is never used there. */
export function isNativeShell(): boolean {
  return isCapacitorShell() || isTauriShell();
}

/** Build-time distribution channel. 'direct' = GitHub Releases installers, 'web' = hosted PWA. */
export const DIST_CHANNEL: DistChannel =
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_DIST_CHANNEL === 'direct'
    ? 'direct'
    : 'web';

function detectDesktopFromUserAgent(): PlatformId {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isTouchMac =
    typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  // iPadOS pretends to be a Mac: it must NEVER be treated as macOS (no .dmg for iPads).
  if (/iphone|ipad|ipod/.test(ua) || isTouchMac) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/windows/.test(ua)) return 'windows';
  if (/mac os x|macintosh/.test(ua)) return 'macos';
  if (/linux|x11|cros/.test(ua)) return 'linux';
  return 'web';
}

export function getPlatform(): PlatformId {
  try {
    const capPlatform = getCapacitor()?.getPlatform?.();
    if (capPlatform === 'android' || capPlatform === 'ios') return capPlatform;
  } catch {
    // fall through to UA detection
  }
  return detectDesktopFromUserAgent();
}

export function isMobilePlatform(p: PlatformId = getPlatform()): boolean {
  return p === 'android' || p === 'ios';
}

export function isDesktopPlatform(p: PlatformId = getPlatform()): boolean {
  return p === 'windows' || p === 'macos' || p === 'linux';
}

export interface DeviceInfo {
  platform: PlatformId;
  architecture: 'x64' | 'arm64' | 'arm' | 'x86' | 'unknown';
  isNative: boolean;
}

/** Accurate device + CPU architecture (user-agent client hints first, UA fallback). */
export async function detectDeviceInfo(): Promise<DeviceInfo> {
  const platform = getPlatform();
  let architecture: DeviceInfo['architecture'] = 'unknown';
  try {
    const uaData = (
      navigator as unknown as {
        userAgentData?: { getHighEntropyValues?: (hints: string[]) => Promise<Record<string, string>> };
      }
    ).userAgentData;
    if (uaData?.getHighEntropyValues) {
      const high = await uaData.getHighEntropyValues(['architecture', 'bitness']);
      const arch = (high.architecture || '').toLowerCase();
      if (arch.includes('arm')) architecture = 'arm64';
      else if (arch.includes('x86')) architecture = high.bitness === '32' ? 'x86' : 'x64';
    }
  } catch {
    // ignore, use UA fallback below
  }
  if (architecture === 'unknown' && typeof navigator !== 'undefined') {
    const ua = navigator.userAgent.toLowerCase();
    if (/arm64|aarch64/.test(ua)) architecture = 'arm64';
    else if (/x86_64|win64|x64|amd64|wow64/.test(ua)) architecture = 'x64';
    else if (/arm/.test(ua)) architecture = 'arm';
    else if (platform === 'macos') architecture = 'arm64'; // modern Macs default to Apple Silicon
  }
  return { platform, architecture, isNative: isNativeShell() };
}

/** Embedded browsers (WhatsApp, Facebook, Instagram, Messenger, Telegram, TikTok) cannot install or download reliably. */
export function detectInAppBrowser(): string | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Messenger/i.test(ua)) return 'Messenger';
  if (/WhatsApp/i.test(ua)) return 'WhatsApp';
  if (/Telegram/i.test(ua)) return 'Telegram';
  if (/musical_ly|TikTok|BytedanceWebview/i.test(ua)) return 'TikTok';
  return null;
}
