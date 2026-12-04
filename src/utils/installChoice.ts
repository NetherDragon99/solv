/**
 * Opens the "Install solv" choice modal (light PWA vs full standalone app) from anywhere in the app.
 * A single <InstallChoiceHost /> mounted in App.tsx listens for this event.
 */
export const OPEN_INSTALL_CHOICE_EVENT = 'solv_open_install_modal';

export function openInstallChoice(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_INSTALL_CHOICE_EVENT));
}
