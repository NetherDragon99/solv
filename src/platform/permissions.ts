/**
 * Platform Adapter — unified 5-state permissions interface.
 * Concrete Android runtime/special-access permissions are implemented in Phase 2 (SolvSmsPlugin).
 */
import { getPlatform, isNativeShell } from './runtime';

export type PermissionName =
  | 'notifications'
  | 'sms_read'
  | 'sms_receive'
  | 'notification_listener'
  | 'camera'
  | 'battery_optimization';

export type PermissionState =
  | 'granted'
  | 'prompt'
  | 'denied_can_retry'
  | 'permanently_denied'
  | 'unsupported';

export interface PermissionCheckResult {
  name: PermissionName;
  state: PermissionState;
  canOpenSettings: boolean;
}

export async function checkPermission(name: PermissionName): Promise<PermissionCheckResult> {
  try {
    if (name === 'notifications') {
      if (typeof Notification === 'undefined') {
        return { name, state: 'unsupported', canOpenSettings: false };
      }
      if (Notification.permission === 'granted') return { name, state: 'granted', canOpenSettings: false };
      if (Notification.permission === 'denied') return { name, state: 'permanently_denied', canOpenSettings: isNativeShell() };
      return { name, state: 'prompt', canOpenSettings: false };
    }
    if (name === 'camera') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return { name, state: 'unsupported', canOpenSettings: false };
      }
      try {
        const perm = await navigator.permissions?.query?.({ name: 'camera' as PermissionName as never });
        if (perm?.state === 'granted') return { name, state: 'granted', canOpenSettings: false };
        if (perm?.state === 'denied') return { name, state: 'permanently_denied', canOpenSettings: isNativeShell() };
      } catch {
        // browsers like Safari don't expose camera in navigator.permissions
      }
      return { name, state: 'prompt', canOpenSettings: false };
    }
    // SMS / NotificationListener / Battery Optimization are Android-native only (wired in Phase 2)
    if (isNativeShell() && getPlatform() === 'android') {
      return { name, state: 'prompt', canOpenSettings: true };
    }
    return { name, state: 'unsupported', canOpenSettings: false };
  } catch {
    return { name, state: 'unsupported', canOpenSettings: false };
  }
}

export async function requestPermission(name: PermissionName): Promise<PermissionCheckResult> {
  try {
    if (name === 'notifications' && typeof Notification !== 'undefined') {
      const res = await Notification.requestPermission();
      return {
        name,
        state: res === 'granted' ? 'granted' : res === 'denied' ? 'permanently_denied' : 'denied_can_retry',
        canOpenSettings: isNativeShell(),
      };
    }
    return checkPermission(name);
  } catch {
    return { name, state: 'unsupported', canOpenSettings: false };
  }
}

export async function openOsPermissionSettings(_name?: PermissionName): Promise<boolean> {
  // Wired to native Android Settings intents in Phase 2
  return false;
}
