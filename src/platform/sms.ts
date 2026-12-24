/**
 * Platform Adapter — Native Android SMS, Financial NotificationListener & Truecaller-style Floating Overlay.
 * Bridges directly to com.solv.app.SolvSmsPlugin on Capacitor Android.
 * On Web / PWA / iOS / Desktop, `isNativeSmsSupported()` is false and all functions safely no-op.
 */
import { getPlatform, isCapacitorShell } from './runtime';

export type NativeAutoProcessMode = 'all_financial' | 'watched_only' | 'off';

export interface NativeSmsPermissionsStatus {
  smsRead: boolean;
  smsReceive: boolean;
  notificationListener: boolean;
  overlay: boolean;
  postNotifications: boolean;
}

export interface NativeSmsConfig {
  smsEnabled: boolean;
  notificationsEnabled: boolean;
  autoProcessMode: NativeAutoProcessMode;
  overlayEnabled: boolean;
  watchedSenders: string[];
  language?: 'ar' | 'en';
  currency?: string;
}

export interface NativeSmsSenderSummary {
  sender: string;
  count: number;
  lastReceivedAt: number;
  preview: string;
}

export interface NativeSmsMessageRecord {
  id: string;
  sender: string;
  body: string;
  receivedAt: number;
  source: 'native_sms' | 'native_notification';
  packageName?: string;
  overlayAction?: 'pending' | 'quick_approve' | 'open_edit' | 'rejected';
  isFinancial?: boolean;
  parsedAmount?: number;
  parsedType?: 'expense' | 'income' | 'transfer';
}

interface SolvSmsBridge {
  getPermissionsStatus(): Promise<NativeSmsPermissionsStatus>;
  requestSmsPermissions(): Promise<NativeSmsPermissionsStatus>;
  openNotificationListenerSettings(): Promise<{ opened: boolean }>;
  openOverlayPermissionSettings(): Promise<{ opened: boolean }>;
  getConfig(): Promise<NativeSmsConfig>;
  updateConfig(opts: Partial<NativeSmsConfig>): Promise<{ ok: boolean }>;
  listSenders(opts?: { limitDays?: number }): Promise<{ senders: NativeSmsSenderSummary[]; permissionMissing?: boolean }>;
  readRecentMessages(opts?: {
    senders?: string[];
    sinceMs?: number;
    limit?: number;
  }): Promise<{ messages: NativeSmsMessageRecord[]; permissionMissing?: boolean }>;
  drainQueue(): Promise<{ messages: NativeSmsMessageRecord[] }>;
  testOverlay(): Promise<{ shown: boolean }>;
  getPendingOpenMessageId(): Promise<{ messageId?: string | null }>;
  addListener?(
    eventName: 'nativeSmsCaptured' | 'nativeSmsOpenEdit',
    listenerFunc: (data: any) => void
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
}

let cachedPlugin: SolvSmsBridge | null = null;

export function isNativeSmsSupported(): boolean {
  return isCapacitorShell() && getPlatform() === 'android';
}

function getSmsPlugin(): SolvSmsBridge | null {
  if (!isNativeSmsSupported() || typeof window === 'undefined') return null;
  if (cachedPlugin) return cachedPlugin;
  const capWin = window as unknown as {
    Capacitor?: {
      Plugins?: { SolvSms?: SolvSmsBridge };
      isPluginAvailable?: (name: string) => boolean;
    };
  };
  if (capWin.Capacitor?.isPluginAvailable && !capWin.Capacitor.isPluginAvailable('SolvSms')) {
    return null;
  }
  if (capWin.Capacitor?.Plugins?.SolvSms) {
    cachedPlugin = capWin.Capacitor.Plugins.SolvSms;
    return cachedPlugin;
  }
  return null;
}

export function hasNativeSmsPlugin(): boolean {
  return getSmsPlugin() !== null;
}

const DEFAULT_PERMS: NativeSmsPermissionsStatus = {
  smsRead: false,
  smsReceive: false,
  notificationListener: false,
  overlay: false,
  postNotifications: false,
};

export async function getNativeSmsPermissions(): Promise<NativeSmsPermissionsStatus> {
  const plugin = getSmsPlugin();
  if (!plugin) return DEFAULT_PERMS;
  try {
    return await plugin.getPermissionsStatus();
  } catch {
    return DEFAULT_PERMS;
  }
}

export async function requestNativeSmsPermissions(): Promise<NativeSmsPermissionsStatus> {
  const plugin = getSmsPlugin();
  if (!plugin) return DEFAULT_PERMS;
  try {
    return await plugin.requestSmsPermissions();
  } catch {
    return DEFAULT_PERMS;
  }
}

export async function openNotificationListenerSettings(): Promise<boolean> {
  const plugin = getSmsPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.openNotificationListenerSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openOverlayPermissionSettings(): Promise<boolean> {
  const plugin = getSmsPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.openOverlayPermissionSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function getNativeSmsConfig(): Promise<NativeSmsConfig | null> {
  const plugin = getSmsPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getConfig();
  } catch {
    return null;
  }
}

export async function updateNativeSmsConfig(patch: Partial<NativeSmsConfig>): Promise<boolean> {
  const plugin = getSmsPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.updateConfig(patch);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function listNativeSmsSenders(limitDays = 30): Promise<NativeSmsSenderSummary[]> {
  const plugin = getSmsPlugin();
  if (!plugin) return [];
  try {
    const res = await plugin.listSenders({ limitDays });
    return Array.isArray(res?.senders) ? res.senders : [];
  } catch {
    return [];
  }
}

export async function readNativeSmsMessages(opts: {
  senders?: string[];
  sinceMs?: number;
  limit?: number;
} = {}): Promise<NativeSmsMessageRecord[]> {
  const plugin = getSmsPlugin();
  if (!plugin) return [];
  try {
    const res = await plugin.readRecentMessages(opts);
    return Array.isArray(res?.messages) ? res.messages : [];
  } catch {
    return [];
  }
}

export async function drainNativeSmsQueue(): Promise<NativeSmsMessageRecord[]> {
  const plugin = getSmsPlugin();
  if (!plugin) return [];
  try {
    const res = await plugin.drainQueue();
    return Array.isArray(res?.messages) ? res.messages : [];
  } catch {
    return [];
  }
}

export async function getPendingOverlayOpenMessageId(): Promise<string | null> {
  const plugin = getSmsPlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.getPendingOpenMessageId();
    return res?.messageId || null;
  } catch {
    return null;
  }
}

export async function testNativeOverlay(): Promise<boolean> {
  const plugin = getSmsPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.testOverlay();
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

export function subscribeToNativeSmsEvents(handlers: {
  onCaptured?: (record: NativeSmsMessageRecord) => void;
  onOpenEdit?: (messageId: string) => void;
}): () => void {
  const plugin = getSmsPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};

  let disposed = false;
  const removers: Array<() => Promise<void>> = [];

  if (handlers.onCaptured) {
    Promise.resolve(
      plugin.addListener('nativeSmsCaptured', (data: NativeSmsMessageRecord) => {
        if (!disposed && data?.body) {
          handlers.onCaptured?.(data);
        }
      })
    )
      .then((h) => {
        if (disposed) h?.remove?.().catch?.(() => {});
        else if (h?.remove) removers.push(h.remove);
      })
      .catch(() => {});
  }

  if (handlers.onOpenEdit) {
    Promise.resolve(
      plugin.addListener('nativeSmsOpenEdit', (data: { messageId?: string }) => {
        if (!disposed && data?.messageId) {
          handlers.onOpenEdit?.(data.messageId);
        }
      })
    )
      .then((h) => {
        if (disposed) h?.remove?.().catch?.(() => {});
        else if (h?.remove) removers.push(h.remove);
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    removers.forEach((fn) => fn().catch(() => {}));
  };
}
