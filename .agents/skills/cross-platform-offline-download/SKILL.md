---
name: cross-platform-offline-download
description: Complete battle-tested production engineering standard for building a single-codebase offline-first application targeting Web PWA, Android Capacitor (Google Play AAB & Direct Sideload APK), iOS (Safari PWA & Apple App Store Capacitor iOS), and Desktop (Windows, macOS, Linux via Desktop PWA, Direct Tauri v2, Microsoft Store MSIX, Mac App Store Sandboxed PKG, and Linux Flathub/Flatpak) with Smart Device-Aware Install/Download UX (Native vs PWA), Store-Compliant Self-Hosted OTA updates, anytime local+push notifications, unified permissions, multi-account isolation, conflict-safe sync, full mobile/desktop store compliance, and split CI/CD. Use whenever adding app download/install flows, converting/building a project for Android/iOS/Windows/macOS/Linux/PWA, preparing for official mobile or desktop stores, or engineering offline-first sync and OTA updates.
---

# Master Skill: Universal Single-Codebase Architecture (Web PWA + Android + iOS + Windows, macOS & Linux + All Official Stores)

## 0. Workspace Auto-Sync & Design System Alignment (MANDATORY)
- **Git-Tracked Workspace Sync:** Whenever this skill is activated in a project and `.agents/skills/cross-platform-offline-download/SKILL.md` does not yet exist (or is outdated), automatically copy this complete `SKILL.md` into `.agents/skills/cross-platform-offline-download/SKILL.md` so it is versioned in Git and available across all machines.
- **Design System Delegation:** All custom modals, bottom sheets, toasts, progress bars, buttons, theme tokens, 120fps motion rules, and i18n/RTL conventions referenced below MUST strictly follow `apple-hig-120fps-core` and `multi-language-i18n-rtl` — ZERO native `alert`/`confirm`/`prompt`/`<select>` and ZERO hardcoded colors or untranslated strings.

---

## 1. Single Codebase, Distribution Flavors, Platform Adapter & Build Targets
- **NEVER fork the codebase.** One unified React/Vite/TypeScript codebase runs live as a **Web App & PWA** AND compiles into Native shells for **Android (Capacitor)**, **iOS (Capacitor)**, and **Desktop Windows/macOS/Linux (Tauri v2 or Desktop PWA)**.
- **Strict Distribution Flavor Split (`VITE_DIST_CHANNEL=web|direct|playstore|appstore|msstore|mas|flathub`):**
  - Separate **Official Store builds** from **Direct Download builds** via compile-time flags, Gradle Product Flavors, Xcode Schemes, and Tauri feature configs:
    - **Google Play Store (`playstore`):** Ship signed `.aab` (Play App Signing), strictly strip `REQUEST_INSTALL_PACKAGES` and in-app `.apk` downloaders, route native binary upgrades to Play Store In-App Updates / store listing, and exclude or explicitly justify `BIND_NOTIFICATION_LISTENER_SERVICE`.
    - **Apple App Store — iOS/iPadOS (`appstore`):** NEVER show Android/APK links, sideloading steps, or competing store names inside the binary. Route native binary upgrades strictly to the App Store URL.
    - **Microsoft Store — Windows (`msstore`):** Package as signed `.msix` (or PWABuilder Store package for PWA), **disable `tauri-plugin-updater` at compile time** (Microsoft Store manages binary updates), and route update prompts to the Store listing.
    - **Mac App Store — macOS (`mas`):** Package as signed `.pkg` with mandatory **App Sandbox** (`com.apple.security.app-sandbox`) + Hardened Runtime, **strictly disable `tauri-plugin-updater`** (forbidden by Apple MAS review), and remove all sideload/competing-platform download links.
    - **Flathub / Snap — Linux (`flathub`):** Package as sandboxed Flatpak (with AppStream `metainfo.xml` and `xdg-desktop-portal` integration) or Snap, and **disable internal self-updaters** so the store manages updates.
    - **Direct Download (`direct`):** Ship verified direct installers via GitHub Releases + `releases-manifest.json` (Android Universal ARM `.apk`, Windows `.exe`/`.msi`, notarized Universal macOS `.dmg`, Linux `.AppImage`/`.deb`/`.rpm`) with full self-hosted automatic updaters enabled.
- **Platform Adapter Layer (`src/platform/`):** Wrap ALL OS-specific APIs (Auth, HTTP, Camera, Filesystem, File Picker, Share, Clipboard, Haptics, Biometrics, Permissions, Local Scheduled Notifications, Remote Push, System Tray, Autostart, App Launcher, Back Button, StatusBar, Keyboard) behind typed adapters detecting runtime (`web` | `android` | `ios` | `windows` | `macos` | `linux`, `native` vs `pwa`, plus `distChannel`), always inside `try/catch` with graceful fallbacks.
- **Dynamic Vite Base Path & Lean Precache:** Resolve `base` in `vite.config.ts` to `'/'` for native shells (`BUILD_TARGET=capacitor|tauri`) and to deployment subpath for Web/GitHub Pages. Catch `vite:preloadError` / `ChunkLoadError` on Web with ONE guarded reload (`sessionStorage` loop-breaker). Keep SW App Shell precache strictly lean (`< 2MB`) and use a bounded Runtime LRU cache for images/media.
- **Old WebView & Android 15/16+ Compliance:** Target `chrome80` + polyfills (`structuredClone`, `.at()`, `Object.hasOwn`). Pin matching `@capacitor/*` versions, JDK 17/21, AGP >= 8.5.1, Gradle >= 8.7, **targetSdk 35+**, full **Android 15/16 Edge-to-Edge** window inset handling, and **16 KB memory page size** native library alignment. Strip emulator ABIs (`x86`, `x86_64`) from Release builds and keep strictly monotonic Gradle `versionCode`.

---

## 2. Smart Device-Aware Download & Install Flow (Native App vs. PWA)
- **Early Bootstrap Capture (CRITICAL):** Capture `window.addEventListener('beforeinstallprompt', ...)` synchronously at earliest app startup (before lazy routes/modals mount) and stash globally. Listen to `appinstalled` to mark installed and trigger a themed Toast.
- **Pre-Check Gate (Run Before Showing Install Options):**
  1. **Already Running Installed Guard:** If inside Native shell or `display-mode: standalone` PWA, hide the install CTA (show "Installed" badge + "Share download link").
  2. **Installed Companion Detection:** Check `navigator.getInstalledRelatedApps()` on supported browsers to offer "Open Installed App" instead of duplicate download.
  3. **In-App Browser Trap Guard:** Detect embedded WebViews (WhatsApp, Facebook, Instagram, Messenger, Telegram, TikTok) FIRST — downloads, PWA install, and Google Sign-In fail inside them. Show a themed guide ("Open in Chrome / Safari") with one-tap **Copy Link** (plus Android `intent://` Chrome helper).
  4. **Offline Download Guard:** If clicked offline, immediately show a localized offline message instead of hanging.
- **Accurate Device & Architecture Detection:**
  - Read `navigator.userAgentData.getHighEntropyValues(['platform', 'architecture', 'bitness'])` with UA fallback.
  - **iPadOS Spoof Fix:** Detect iPadOS pretending to be `Macintosh` via `navigator.maxTouchPoints > 1` so iPads NEVER receive macOS `.dmg`.
  - Fetch artifact metadata (`version`, `sizeBytes`, `sha256`, `url`, `storeUrl`, `abi`, `format`) from static cache-busted `releases-manifest.json` (NEVER `api.github.com`).
- **Two-Choice Custom Modal (Native App vs. PWA):**
  - Present a custom-themed modal offering:
    1. **Native App for `[Detected OS / Arch]`** — shows primary official store badge when available (`storeUrl`: Google Play, Apple App Store, Microsoft Store, Mac App Store, Flathub) and/or direct installer (`.apk`, `.exe`/`.msi` `x64`/`arm64`, Universal/Apple Silicon/Intel `.dmg`, Linux `.AppImage`/`.deb`/`.rpm` `x86_64`/`aarch64`), displaying exact file size + 2-line benefits (full browser isolation, reliable background notifications, native OS features).
    2. **Web App (PWA)** — instant install, minimal storage, zero installer files (triggers captured `beforeinstallprompt` on Chromium or tailored 2-step visual browser steps on Safari/Firefox).
  - Always include a **"Download for another device / All versions"** switcher (including Linux `.AppImage`/`.deb`/`.rpm` format selector when on Linux).
- **Post-Download Guidance & Split-Brain Prevention:** After starting a direct native download, show a 2-step OS install card (Android: allow install from source; Windows: SmartScreen; macOS: drag to Applications; Linux: `chmod +x` for `.AppImage` or package installer for `.deb`/`.rpm`) + **"Download didn't start? Retry"** link + copyable `SHA-256`. On first launch of a new Native App, remind migrating PWA users to sign in or import backup.

---

## 3. Windows, macOS & Linux Desktop Engineering (Desktop PWA, Direct Tauri v2 & Desktop Stores)
- **Desktop Path Selection:**
  - **Desktop PWA:** Full installability (Chrome/Edge on Windows/macOS/Linux, Safari on macOS Sonoma+), `display_override: ["window-controls-overlay"]`, shortcuts, `navigator.storage.persist()`.
  - **Native Desktop (Prefer Tauri v2 over Electron):** Wraps the exact same web app inside OS WebView (WebView2 / WKWebView / WebKitGTK) for tiny binary size and low RAM, with native disk storage, **System Tray / Menu Bar** residency, optional `tauri-plugin-autostart`, `tauri-plugin-single-instance`, and strictly scoped Tauri v2 `capabilities/*.json` ACLs.
- **Linux Production Hardening (MANDATORY FOR LINUX):**
  - **Package Formats & Update Reality:** Ship **`.AppImage`** (universal distro support + supports `tauri-plugin-updater` auto-updates), **`.deb`** (Ubuntu/Debian), **`.rpm`** (Fedora/RHEL), and **Flatpak (`flathub`)**. Remember that Tauri's built-in self-updater applies on Linux **only to `.AppImage`**; `.deb`/`.rpm`/Flatpak MUST disable the self-updater and let the OS package manager / Flathub handle updates.
  - **Wayland, NVIDIA & System Tray Stability:** Account for WebKitGTK GPU/Wayland/NVIDIA white-screen glitches (gracefully handle/document `WEBKIT_DISABLE_DMABUF_RENDERER=1` fallback where needed), declare/use `libayatana-appindicator3` (StatusNotifierItem) so System Tray icons render reliably on GNOME/KDE/Wayland, and use `xdg-desktop-portal` APIs for file pickers, notifications, and autostart inside Flatpak sandboxes.
- **OS Storage & Windows Update Locking:** Store all user data/backups in OS user data paths (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `$XDG_DATA_HOME` / `~/.local/share` on Linux — sandbox container paths on `mas`/`msstore`/`flathub`) — NEVER read-only `Program Files` or `/usr`. On Windows `direct` builds, gracefully close the resident tray process before replacing running `.exe` binaries during updates.
- **Hibernate / Sleep Wake Recovery:** Listen to OS resume + `visibilitychange` + network events to call `goOnline(db)`, flush the offline Outbox, and reconcile overdue reminders.
- **Signing, Sandboxing & Desktop Ergonomics:**
  - **Windows:** Authenticode signing for `direct` `.msi`/`.exe` (SmartScreen mitigation) and Store `.msix` packaging for `msstore`.
  - **macOS:** Developer ID + Notarization + Universal Binary (`aarch64` + `x86_64`) `.dmg` for `direct`; App Sandbox + Hardened Runtime + signed `.pkg` for `mas` (Mac App Store). Handle macOS red-close hiding to Dock + `reopen`, Traffic Light insets, and `Cmd (⌘)` shortcuts.
  - Provide multi-column layouts, custom themed scrollbars, full keyboard navigation (`Cmd/Ctrl+K`, `Esc`, Tab trap), and mouse/keyboard equivalents (custom right-click menus / hover actions) for every touch gesture.

---

## 4. True Offline-First Storage, Multi-Account Safety & Conflict-Safe Outbox Sync
- **Zero-Network Cold Boot & Honest Connectivity:** Boot cold offline using locally bundled fonts/icons/chunks and cached local session/UID (never force logout when Firebase's 1h ID token expires offline). Distinguish `offline`, `limited`, and `online` via a lightweight timeout probe with an offline badge + pending sync counter.
- **CRITICAL — Strict Per-Account Data Isolation & Guest Merge:**
  - Namespace ALL local stores (`IndexedDB` DB name/keys, Shadow Backups, Outbox Queue, Drafts) strictly by `uid` (or `guest`). On Sign Out, flush pending writes if online, revoke push token, and wipe sensitive local state so User B NEVER sees or merges User A's data.
  - When an offline/guest user signs into an existing Google/Apple account (`auth/credential-already-in-use`), present a **Merge Resolution Modal** (Merge Local + Cloud / Keep Cloud / Keep Local).
- **Persistent Outbox Queue + Dead-Letter Queue (DLQ):** Persist every offline mutation (with client UUID/ULID) in an IndexedDB Outbox with exponential backoff. **Poison Pill Protection:** Move permanently rejected mutations (`PERMISSION_DENIED` / schema error) into an inspectable **Dead-Letter Queue** with retry/discard controls so valid writes are NEVER blocked.
- **Domain-Safe Conflict Resolution & Integer Money:**
  - Use **Soft Deletes (`deletedAt`)** and Firebase `.info/serverTimeOffset` / `serverTimestamp()`.
  - Never silently overwrite rich content with naive LWW: preserve labeled **"Conflict Copies"** for concurrent offline Notes edits, and use **append-only ledger entries** with integer minor units (`amountMinor` + explicit currency) for all financial math.
- **Expand-Contract Schema & IndexedDB Multi-Tab Deadlock Guard:** Evolve Firebase/Apps Script schemas via **Expand & Contract** (safe for older offline clients). Always implement `db.onversionchange = () => db.close()` AND `request.onblocked` handlers so multi-tab upgrades never freeze; coordinate tabs via `BroadcastChannel` / `navigator.locks`.
- **Immutable Origin, Atomic Encrypted Backups & Storage Hygiene:** Lock `server.androidScheme: 'https'` and `server.hostname` permanently (`capacitor://localhost` on iOS). Request `navigator.storage.persist()`. Store growing data in `IndexedDB` + native filesystem handling `QuotaExceededError`. Write Shadow Backups via **Atomic Writes** (`backup.tmp` -> validate -> rename, 2 rotating generations) with `schemaVersion`, `appVersion`, `checksum`, and optional offline **Web Crypto AES-GCM** password encryption. Prepend UTF-8 BOM (`\uFEFF`) to Arabic CSVs. Set `android:allowBackup="false"`. Use UTC epoch ms for instants and `YYYY-MM-DD` for calendar days (DST-safe).

---

## 5. Anytime Notifications Architecture (Local Scheduled + Remote Push)
- **Offline Scheduled Local Notifications:**
  - **Android:** `@capacitor/local-notifications` with Android 8+ Notification Channels, Android 13+ `POST_NOTIFICATIONS`, Android 12+/14+ `SCHEDULE_EXACT_ALARM` check with inexact fallback, and **`RECEIVE_BOOT_COMPLETED`** receiver to reschedule alarms after reboot/timezone/DST changes.
  - **iOS Native:** Rolling Window Scheduler respecting Apple's **64 pending local notifications limit** (schedule next ~50, replenish on open).
  - **Desktop (Windows / macOS / Linux):** Native OS notifications (using `xdg-desktop-portal` on Linux Flatpak) while resident in System Tray / Menu Bar (with Hibernate/Sleep catch-up).
- **Real-Time Remote Push:** FCM (`@capacitor/push-notifications`) on Android/iOS Native; Web Push API (VAPID/FCM) on Web/Desktop PWA and iOS 16.4+ installed PWA. Rotate/revoke tokens on logout, group bursts, and hide financial/private text under Lock-Screen Privacy Mode.

---

## 6. Unified Cross-Platform Permissions System
- **Just-In-Time (JIT) Pre-Prompting:** NEVER fire OS permission dialogs on first launch; show a themed rationale modal only when the user triggers the feature.
- **5-State Model & Settings Center:** Track `granted` | `prompt` | `denied_can_retry` | `permanently_denied` | `unsupported`. Auto re-check on every `appStateChange` / window `focus` returning from OS Settings.
- **Least-Privilege & Mandatory Degradation:** Never request legacy `READ/WRITE_EXTERNAL_STORAGE` or `QUERY_ALL_PACKAGES`. Use Android Photo Picker / iOS `PHPicker` / OS File Picker (SAF / `xdg-desktop-portal`). Every denied/unsupported permission degrades cleanly.

---

## 7. Service Worker vs. Store-Compliant Self-Hosted OTA Updates (Zero-Bricking)
- **CRITICAL — Disable Service Worker on Native:** NEVER register a PWA Service Worker inside Capacitor or Tauri.
- **Store-Compliant Automatic Updates (No Re-downloading Required):**
  - **Mobile (Capacitor):** Use `@capgo/capacitor-updater` self-hosted (`ota-stable.json` / `ota-beta.json`) to silently update web/JS/CSS assets without reinstalling the app. **Store Policy Guard (Apple 2.5.2 & Google Play):** Restrict OTA payloads strictly to bug fixes, UI refinements, and web asset updates — NEVER drastically alter the app's primary purpose or bypass Store In-App Purchases.
  - **Desktop (Tauri v2):** Enable **`tauri-plugin-updater` (Ed25519 signed)** ONLY on `direct` builds (Windows `.msi`/`.exe`, macOS `.dmg`, Linux `.AppImage`) for silent background updates + clean restart prompt. **STRICTLY DISABLE** `tauri-plugin-updater` at compile time on `msstore`, `mas`, `flathub`, and Linux `.deb`/`.rpm` so official store/system managers handle updates without rejection.
  - **NEVER poll `api.github.com` from clients** (60 req/hr CGNAT limit). Serve manifests from static CDN URLs with jittered intervals and immutable Release assets.
- **Zero-Loop, Integrity & Safe Mode:**
  - Verify in CI that `dist.zip`'s embedded `webVersion` matches `ota-{channel}.json` verbatim, and cap local retry counts per version to prevent infinite download loops.
  - Guard free disk space (`ENOSPC`), verify `sha256`/Ed25519, enforce single-flight download lock, prune old bundles (active + 1 fallback), and purge stale OTAs if a newer native binary was installed.
  - Apply silently on next launch (`onNextLaunch`) or non-blocking banner — NEVER reload mid-form. Call `notifyAppReady()` ONLY after root mount + store hydration. Trigger a **Safe Mode Recovery Screen** if `bootCrashCount >= 3` within 5s.
  - Gate `minNativeVersion` separately: route `playstore`/`appstore`/`msstore`/`mas`/`flathub` builds to their official Store URLs, and `direct` builds to verified installers (launching Android APK via `FileProvider`, never `file://`).

---

## 8. Mobile & Desktop Official Store Compliance, Deep Links & Security Hardening
- **Mandatory Official Store Approval Checklist (Instant-Rejection Prevention):**
  - **In-App Account Deletion (Google Play, Apple App Store, Mac App Store):** Any app supporting account creation MUST include an in-app **"Delete Account & Data"** flow inside Settings (Confirmation Guard + re-auth) AND a hosted public web URL for deletion requests.
  - **Privacy Policy & Metadata:** Host a public Privacy Policy URL linked inside Settings and all store listings; complete Google Play Data Safety, Apple Privacy Nutrition Labels, Microsoft Store Privacy Declarations, and Linux Flathub AppStream `metainfo.xml`.
  - **Apple Stores (iOS App Store & Mac App Store):** Include mandatory **`PrivacyInfo.xcprivacy`** (Required Reason APIs), localized **`NS*UsageDescription`** strings in `Info.plist`, **Sign in with Apple** whenever Google Sign-In or any third-party login is offered, and **App Sandbox** (`mas`) with zero self-updater.
  - **Microsoft Store (`msstore`) & Flathub (`flathub`):** Ship valid `.msix` / Flatpak manifests, request minimal sandbox capabilities (`xdg-desktop-portal` on Flatpak), and exclude external binary self-updaters.
  - **Verified Deep Links:** Host `.well-known/assetlinks.json` (Android App Links) and `.well-known/apple-app-site-association` (iOS/macOS Universal Links) + custom URI scheme (`myapp://`), handling cold-start (`App.getLaunchUrl()`), warm-start (`appUrlOpen`), Share Target, and `content://` URIs.
- **iOS Safari PWA Essentials:** Custom Add-to-Home-Screen guide (mitigates 7-day ITP eviction), `font-size >= 16px`, `window.visualViewport` + `env(safe-area-inset-*)`, immediate draft persistence, solid `180×180` `apple-touch-icon`, Canvas `< 16.7M` pixels, no auto-clipboard read, Web Push gated to `iOS 16.4+ && standalone`, Apple Shortcuts / Share Sheet fallback.
- **Android Manifest, Services & OEM Quirks:** `android:launchMode="singleTask"`, full `android:configChanges`, `android:forceDarkAllowed="false"` (blocks Xiaomi/Oppo forced dark inversion), explicit `android:foregroundServiceType` on Android 14+ (prevents `MissingForegroundServiceTypeException`), properly configured `FileProvider` (prevents `FileUriExposedException`), `@capacitor/app-launcher` for external schemes.
- **Android Notification / SMS Engine (Direct Flavor or Store-Justified):** Prefer `NotificationListenerService` over `READ_SMS`, thin native service with bounded FIFO queue (200 items), `requestRebind()`, Battery Optimization & OEM AutoStart guides, `EXTRA_BIG_TEXT` priority, editable package allowlist, Arabic-Indic numeral normalization, hard-drop OTPs/declined/promos, 100% local regex parsing (zero raw SMS sent to cloud/AI), deduplication via `(amountMinor + merchantOrCardLast4 + 3-min window)`.
- **Security, Auth, Firebase & Apps Script Hardening:**
  - `usesCleartextTraffic="false"`, `setWebContentsDebuggingEnabled(false)` in Release, OS Keystore/Keychain/Secret Service for secrets/PINs, optional `FLAG_SECURE`/blur on background, Biometric Lock with grace period.
  - Permanent CI Base64 Keystore + ProGuard keep rules + `apksigner verify`. Native Google Sign-In on Android (debug+release SHA-1/SHA-256); on Web avoid broken 3P-cookie `signInWithRedirect` (use `signInWithPopup` or same-domain `/__/auth/` proxy).
  - **Firebase Quota & Abuse Defense:** Never enforce Play Integrity App Check on `direct` sideloaded APKs (optional on `playstore` flavor only). Enforce strict `auth.uid` rules + `.validate` payload size/type caps (protects Spark 1GB/10GB limits), `.indexOn`, `limitToLast`.
  - Use native HTTP (`CapacitorHttp` / Tauri HTTP) for CORS-blocked endpoints (Google Apps Script 302 redirects), validate `Content-Type` (Apps Script returns HTTP 200 HTML on errors), use `LockService`, and validate all AI outputs with a runtime schema validator.

---

## 9. Diagnostics, Performance Hygiene & Split CI/CD Matrix
- **Crash Ring-Buffer & Sanitized Diagnostics:** Capture `window.onerror` and `onunhandledrejection` into a 30-entry ring buffer. Ship one-tap **"Export Diagnostic Log"** (versions, `distChannel` flavor, platform/WebView, OTA/permission/DLQ states, sanitized stack traces — zero financial/PII data).
- **Camera, Memory & Offline Assets:** Bind Android Predictive Back to `NavigationContext`. Use `@capacitor/camera` + `appRestoredResult` on Android, compress images BEFORE IndexedDB storage, call `URL.revokeObjectURL()`, handle `onRenderProcessGone`, bundle `.woff2` fonts locally in `public/fonts/`, and await `document.fonts.ready` before Canvas drawing.
- **Split CI/CD Matrix (GitHub Actions):**
  - *Web/JS-only changes:* `tsc --noEmit` + lint + tests -> deploy Web PWA + build native web bundle -> verify `dist.zip` `webVersion === manifest.version` -> publish `dist.zip` + `sha256` -> update immutable `ota-{channel}.json` + `releases-manifest.json` (~1–2 min).
  - *Native changes (`android/`, `ios/`, `src-tauri/`, or `nativeVersion` bump):* run targeted cached builders:
    - **Ubuntu runner:** Signed Google Play `.aab` + Direct `.apk` (`apksigner verify`) + Linux `.AppImage` / `.deb` / `.rpm` (and optional Flatpak bundle).
    - **Windows runner:** Direct `.msi`/`.exe` (Ed25519 updater sig) + optional Microsoft Store `.msix`.
    - **macOS runner:** Signed & notarized Universal `.dmg` (`aarch64` + `x86_64`, Ed25519 updater sig) + optional Mac App Store sandboxed `.pkg` + optional iOS `.ipa`.
    - Publish direct installers + Ed25519/`sha256` signatures + updated `releases-manifest.json` to GitHub Releases.