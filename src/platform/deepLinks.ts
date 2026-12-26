/**
 * Platform Adapter — Native Deep Link Handler (`solv://` URLs via Capacitor App plugin).
 * Routes incoming links like `solv://open?bill=...` or `solv://?share=link_...` directly
 * into the live bill split or shared account viewer without losing parameters.
 */

import { isCapacitorShell } from './runtime';

export interface ParsedDeepLink {
  billId?: string;
  shareId?: string;
  sharedData?: string;
}

export function parseDeepLinkUrl(rawUrl: string): ParsedDeepLink | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl);
    const params = u.searchParams;
    const billId = params.get('bill')?.trim() || undefined;
    const rawLink = params.get('link')?.trim();
    const shareId =
      params.get('share')?.trim() ||
      params.get('sharedAccountId')?.trim() ||
      (rawLink ? `link_${rawLink}` : undefined);
    const sharedData = params.get('data')?.trim() || params.get('sharedData')?.trim() || undefined;

    if (!billId && !shareId && !sharedData) {
      return null;
    }
    return { billId, shareId, sharedData };
  } catch {
    return null;
  }
}

interface CapacitorAppPluginLike {
  getLaunchUrl?: () => Promise<{ url?: string } | null>;
  addListener?: (
    eventName: 'appUrlOpen',
    listener: (event: { url?: string }) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
}

function getCapacitorAppPlugin(): CapacitorAppPluginLike | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { App?: CapacitorAppPluginLike } } }).Capacitor;
  return cap?.Plugins?.App ?? null;
}

/**
 * Subscribes to native `solv://` launch & resume deep links.
 * Returns a cleanup function. No-ops safely on Web/PWA.
 */
export function subscribeToNativeDeepLinks(
  onDeepLink: (parsed: ParsedDeepLink) => void
): () => void {
  if (!isCapacitorShell()) return () => {};
  const appPlugin = getCapacitorAppPlugin();
  if (!appPlugin) return () => {};

  let disposed = false;
  let lastHandledUrl = '';

  const dispatchUrl = (url?: string) => {
    if (disposed || !url || url === lastHandledUrl) return;
    const parsed = parseDeepLinkUrl(url);
    if (!parsed) return;
    lastHandledUrl = url;
    onDeepLink(parsed);
  };

  // Cold-start launch URL
  if (typeof appPlugin.getLaunchUrl === 'function') {
    appPlugin
      .getLaunchUrl()
      .then((res) => {
        if (res?.url) dispatchUrl(res.url);
      })
      .catch(() => {});
  }

  // Warm-start / resumed URL
  let removeHandle: (() => Promise<void>) | null = null;
  if (typeof appPlugin.addListener === 'function') {
    Promise.resolve(
      appPlugin.addListener('appUrlOpen', (ev) => {
        if (ev?.url) dispatchUrl(ev.url);
      })
    )
      .then((handle) => {
        if (disposed) {
          handle?.remove?.().catch?.(() => {});
        } else {
          removeHandle = handle?.remove ?? null;
        }
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    if (removeHandle) {
      removeHandle().catch(() => {});
    }
  };
}
