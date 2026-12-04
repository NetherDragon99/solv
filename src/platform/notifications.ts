/**
 * Platform Adapter — local notifications interface (offline-capable, no FCM).
 * Phase 1 provides safe runtime-guarded stubs; Phase 2 wires @capacitor/local-notifications channels & boot reschedule.
 */
import { isNativeShell } from './runtime';

export interface LocalNotificationPayload {
  id: number;
  title: string;
  body: string;
  channelId?: 'sms_proposals' | 'reminders' | 'budget_alerts';
  scheduleAtMs?: number;
  extra?: Record<string, string>;
}

export async function scheduleLocalNotification(payload: LocalNotificationPayload): Promise<boolean> {
  try {
    if (isNativeShell()) {
      // Phase 2 wires @capacitor/local-notifications / Tauri notification plugin
      return false;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && !payload.scheduleAtMs) {
      new Notification(payload.title, { body: payload.body });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function cancelLocalNotification(_id: number): Promise<void> {
  // Wired in Phase 2
}
