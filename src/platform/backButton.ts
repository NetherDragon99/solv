/**
 * Platform Adapter — Android hardware/predictive back button & native app exit.
 * Bridges Capacitor @capacitor/app into NavigationContext without breaking Web or Node tests.
 */
import { isCapacitorShell } from './runtime';

interface CapPluginHandle {
  remove?: () => Promise<void> | void;
}

interface CapAppPlugin {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (data: { canGoBack: boolean }) => void
  ) => CapPluginHandle | Promise<CapPluginHandle>;
  exitApp?: () => Promise<void> | void;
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
 * Handles both synchronous handles (raw Capacitor.Plugins.App bridge) and Promise handles (@capacitor/app wrapper).
 * Returns an unsubscribe cleanup function; never throws outside or inside Capacitor.
 */
export function registerNativeBackButton(onBack: () => void): () => void {
  const plugin = getCapAppPlugin();
  if (!plugin?.addListener) return () => {};
  let removed = false;
  let handle: CapPluginHandle | null = null;

  try {
    const res = plugin.addListener('backButton', () => {
      onBack();
    });
    Promise.resolve(res)
      .then((h) => {
        if (!h) return;
        if (removed) {
          Promise.resolve(h.remove?.()).catch(() => {});
        } else {
          handle = h;
        }
      })
      .catch(() => {});
  } catch {
    // Ignore native bridge mismatch safely
  }

  return () => {
    removed = true;
    try {
      Promise.resolve(handle?.remove?.()).catch(() => {});
    } catch {}
  };
}

/** Exits the Android native app cleanly when the user confirms exit. Returns true if handled natively. */
export function exitNativeApp(): boolean {
  const plugin = getCapAppPlugin();
  if (!plugin?.exitApp) return false;
  try {
    Promise.resolve(plugin.exitApp()).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
