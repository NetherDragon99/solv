/**
 * Platform Adapter — native Android SMS & bank NotificationListener interface.
 * Concrete Kotlin SolvSmsPlugin is implemented in Phase 2; on Web/iOS/Desktop all calls degrade cleanly.
 */
import { getPlatform, isCapacitorShell } from './runtime';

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
}

export function isNativeSmsSupported(): boolean {
  return isCapacitorShell() && getPlatform() === 'android';
}

export async function listNativeSmsSenders(): Promise<NativeSmsSenderSummary[]> {
  // Wired to SolvSmsPlugin.listSenders() in Phase 2
  return [];
}

export async function readNativeSmsMessages(_opts: {
  senders?: string[];
  sinceMs?: number;
  limit?: number;
}): Promise<NativeSmsMessageRecord[]> {
  // Wired to SolvSmsPlugin.readMessages() in Phase 2
  return [];
}

export async function drainNativeSmsQueue(): Promise<NativeSmsMessageRecord[]> {
  // Wired to SolvSmsPlugin.drainQueue() in Phase 2
  return [];
}
