/**
 * Platform Adapter — Native Android Share, Gallery Save, Image Clipboard, JSON Export & System Bars.
 * Bridges to com.solv.app.SolvNativeSharePlugin on Capacitor Android and degrades cleanly on Web/PWA.
 */

import { isCapacitorShell, getPlatform } from './runtime';

interface SolvNativeShareBridge {
  saveImageToGallery(opts: {
    base64: string;
    fileName: string;
    mimeType?: string;
  }): Promise<{ saved: boolean; path?: string }>;
  shareImage(opts: {
    base64: string;
    fileName: string;
    mimeType?: string;
    title?: string;
    text?: string;
  }): Promise<{ shared: boolean }>;
  shareText(opts: {
    title?: string;
    text?: string;
    url?: string;
  }): Promise<{ shared: boolean }>;
  copyImageToClipboard(opts: {
    base64: string;
    fileName: string;
    mimeType?: string;
  }): Promise<{ copied: boolean }>;
  saveFileToDownloads(opts: {
    base64: string;
    fileName: string;
    mimeType?: string;
  }): Promise<{ saved: boolean; path?: string }>;
  openExternalUrl(opts: { url: string }): Promise<{ opened: boolean }>;
  setSystemBarsTheme(opts: { isDark: boolean }): Promise<void>;
}

let cachedSharePlugin: SolvNativeShareBridge | null = null;

function isNativeAndroid(): boolean {
  return isCapacitorShell() && getPlatform() === 'android';
}

function getNativeSharePlugin(): SolvNativeShareBridge | null {
  if (!isNativeAndroid() || typeof window === 'undefined') return null;
  if (cachedSharePlugin) return cachedSharePlugin;
  const capWin = window as unknown as {
    Capacitor?: { Plugins?: { SolvNativeShare?: SolvNativeShareBridge }; isPluginAvailable?: (name: string) => boolean };
  };
  if (capWin.Capacitor?.isPluginAvailable && !capWin.Capacitor.isPluginAvailable('SolvNativeShare')) {
    return null;
  }
  if (capWin.Capacitor?.Plugins?.SolvNativeShare) {
    cachedSharePlugin = capWin.Capacitor.Plugins.SolvNativeShare;
    return cachedSharePlugin;
  }
  return null;
}

export function hasNativeSharePlugin(): boolean {
  return getNativeSharePlugin() !== null;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode blob'));
    reader.readAsDataURL(blob);
  });
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function triggerWebBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function saveReceiptImagePlatform(
  blob: Blob,
  fileName: string
): Promise<{ ok: boolean; target: 'gallery' | 'download' | 'unsupported'; path?: string }> {
  const safeName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      const base64 = await blobToBase64(blob);
      const res = await plugin.saveImageToGallery({
        base64,
        fileName: safeName,
        mimeType: 'image/png',
      });
      return { ok: Boolean(res?.saved), target: 'gallery', path: res?.path };
    } catch {
      return { ok: false, target: 'gallery' };
    }
  }
  if (isNativeAndroid()) {
    return { ok: false, target: 'unsupported' };
  }
  triggerWebBlobDownload(blob, safeName);
  return { ok: true, target: 'download' };
}

export async function shareReceiptImagePlatform(
  blob: Blob,
  fileName: string,
  title: string,
  text?: string
): Promise<'shared' | 'downloaded' | 'unsupported'> {
  const safeName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      const base64 = await blobToBase64(blob);
      await plugin.shareImage({
        base64,
        fileName: safeName,
        mimeType: 'image/png',
        title,
        text,
      });
      return 'shared';
    } catch {
      return 'unsupported';
    }
  }

  const file = new File([blob], safeName, { type: 'image/png' });
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  if (nav?.canShare?.({ files: [file] }) && nav?.share) {
    try {
      await nav.share({ files: [file], title, text });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'shared';
    }
  }

  if (isNativeAndroid()) {
    return 'unsupported';
  }

  triggerWebBlobDownload(blob, safeName);
  return 'downloaded';
}

export async function copyReceiptImagePlatform(
  blob: Blob,
  fileName: string = 'solv_receipt.png'
): Promise<boolean> {
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      const base64 = await blobToBase64(blob);
      const res = await plugin.copyImageToClipboard({
        base64,
        fileName: fileName.endsWith('.png') ? fileName : `${fileName}.png`,
        mimeType: 'image/png',
      });
      return Boolean(res?.copied);
    } catch {
      return false;
    }
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function shareTextPlatform(
  text: string,
  title: string,
  url?: string
): Promise<boolean> {
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      await plugin.shareText({ title, text, url });
      return true;
    } catch {
      return false;
    }
  }

  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  if (nav?.share) {
    try {
      await nav.share({ title, text, ...(url ? { url } : {}) });
      return true;
    } catch (err: any) {
      if (err?.name === 'AbortError') return true;
      return false;
    }
  }
  return false;
}

export async function saveJsonFilePlatform(
  jsonStr: string,
  fileName: string
): Promise<{ ok: boolean; target: 'downloads' | 'download' | 'unsupported'; path?: string }> {
  const safeName = fileName.endsWith('.json') ? fileName : `${fileName}.json`;
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      const base64 = utf8ToBase64(jsonStr);
      const res = await plugin.saveFileToDownloads({
        base64,
        fileName: safeName,
        mimeType: 'application/json',
      });
      return { ok: Boolean(res?.saved), target: 'downloads', path: res?.path };
    } catch {
      return { ok: false, target: 'downloads' };
    }
  }

  if (isNativeAndroid()) {
    return { ok: false, target: 'unsupported' };
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  triggerWebBlobDownload(blob, safeName);
  return { ok: true, target: 'download' };
}

export async function openExternalUrlPlatform(url: string): Promise<boolean> {
  const plugin = getNativeSharePlugin();
  if (plugin) {
    try {
      await plugin.openExternalUrl({ url });
      return true;
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export function syncAndroidSystemBars(isDark: boolean): void {
  const plugin = getNativeSharePlugin();
  if (!plugin) return;
  plugin.setSystemBarsTheme({ isDark }).catch(() => {});
}
