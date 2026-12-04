/**
 * Platform Adapter — Android hardware/predictive back button & native app exit.
 * Bridges Capacitor @capacitor/app into NavigationContext without breaking Web or Node tests.
 */
import { isCapacitorShell } from './runtime';

interface CapAppPlugin {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (data: { canGoBack: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
  exitApp?: () => Promise<void>;
}

function getCapAppPlugin(): CapAppPlugin | null {
  if (!isCapacitorShell() || typeof window === 'undefined') return null;
  try {
    const cap = (window as unknown as { Capacitor?: { Plugins?: { App?: CapAppPlugin } } }).Capacitor;
    return cap?.Plugins?.App ?? null;
  } catch {
    return null;
  }
}

/**
 * Registers the Android hardware Back button with NavigationContext.
 * Returns an unsubscribe cleanup function; no-ops safely outside Capacitor.
 */
export function registerNativeBackButton(onBack: () => void): () => void {
  const plugin = getCapAppPlugin();
  if (!plugin?.addListener) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;

  plugin
    .addListener('backButton', () => {
      onBack();
    })
    .then((h) => {
      if (removed) {
        h.remove().catch(() => {});
      } else {
        handle = h;
      }
    })
    .catch(() => {});

  return () => {
    removed = true;
    handle?.remove().catch(() => {});
  };
}

/** Exits the Android native app cleanly when the user confirms exit. Returns true if handled natively. */
export function exitNativeApp(): boolean {
  const plugin = getCapAppPlugin();
  if (!plugin?.exitApp) return false;
  try {
    plugin.exitApp().catch(() => {});
    return true;
  } catch {
    return false;
  }
}
