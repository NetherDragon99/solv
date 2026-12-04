/**
 * Stub for `virtual:pwa-register` used by native shell builds (Capacitor / Tauri).
 * Service Workers are NEVER registered inside native shells, so the PWA plugin is not loaded there.
 */
export interface RegisterSWOptions {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
  onRegistered?: (registration: ServiceWorkerRegistration | undefined) => void;
  onRegisterError?: (error: unknown) => void;
}

export function registerSW(_options?: RegisterSWOptions): (reloadPage?: boolean) => Promise<void> {
  return async () => {};
}
