---
name: apple-hig-120fps-core
description: Master Apple HIG-inspired Frontend Design System, 120fps ProMotion engineering standard, and native-grade list gesture system. Enforces zero native browser UI (no alert/confirm/prompt/select/date inputs), strict Light/Dark CSS color tokens, GPU-only 120fps performance, bespoke SVG brand loaders & skeletons, storytelling hero CTA buttons, high-impact confirmation & unsaved-changes guards, numeric inputs without pre-filled zero, custom Calendar & Analog Clock pickers, universal Mobile-to-TV & notch safe-area support, smart desktop horizontal wheel scrolling, long-press multi-select + stacked multi-item drag reordering + 20% edge swipe + 5s countdown Undo bars, and clean History API routing without hash URLs. Use for every frontend UI, dashboard, web app, list/collection, or component build.
---

# Master Skill: Apple HIG Frontend Architecture, 120fps ProMotion & Native UI Gestures

## 0. Workspace Auto-Sync Rule (MANDATORY)
- Whenever this skill is activated in a project and `.agents/skills/apple-hig-120fps-core/SKILL.md` does not exist (or is outdated), **automatically copy** this complete `SKILL.md` into `.agents/skills/apple-hig-120fps-core/SKILL.md` so it is tracked by Git across all repositories and machines.

---

## 1. Zero Native Browser UI Rule (STRICTLY FORBIDDEN)
Never allow raw browser controls to break visual immersion:
- **BANNED Dialogs:** NEVER use `window.alert()`, `window.confirm()`, or `window.prompt()`.
  - Replace all confirmations, destructive warnings, and unsaved-changes prompts with a custom, animated, theme-matched **Confirmation Modal / Bottom Sheet** with clear visual hierarchy, safe default focus on Cancel, and `ESC`/backdrop dismiss.
  - Replace all alerts/errors/success messages with non-blocking, stackable **Custom Toast Notifications** (`z-index: 400`) with auto-dismiss, progress timer, and manual close.
- **BANNED Raw Form Controls:**
  - NEVER use unstyled native `<select>` dropdowns. Always build **Custom Dropdown / Popover Menus** with keyboard navigation, search/filter when needed, smooth scale-fade animation, and theme-matched surfaces.
  - NEVER use native browser `<input type="date">`, `<input type="time">`, or `<input type="datetime-local">` pickers. Always build a **Custom Interactive Calendar & Analog Clock Picker** matched to the active theme.
  - NEVER use raw browser checkboxes, radio buttons, or range sliders. Always build **Custom Styled Toggles, Checkboxes, Radios, and Sliders** with smooth spring transitions (`scale`/`translateX`).
- **Custom Scrollbars, Tap Highlights & Broken Media Fallbacks:**
  - Style all scrollbars globally (`::-webkit-scrollbar`, `::-webkit-scrollbar-track`, `::-webkit-scrollbar-thumb`, plus `scrollbar-width: thin; scrollbar-color: ...`) to be sleek (`6px`), unobtrusive, rounded (`9999px`), and colored with translucent theme tokens (`var(--border-strong)`), disappearing cleanly when idle.
  - Set `-webkit-tap-highlight-color: transparent;` globally and apply `user-select: none;` to all interactive UI chrome (buttons, tabs, nav items, badges, icons, draggable list items).
  - Style text selection (`::selection`) with `var(--accent-soft)` and `var(--accent-primary)`.
  - Every `<img>` or avatar MUST include an `onError` graceful fallback (initials monogram or theme-matched SVG placeholder) so a broken image icon never appears.

---

## 2. Strict Color Token Architecture & Zero-FOUC Theme System
- **ZERO Hardcoded Colors:** Never write hex, rgb, hsl, or static utility colors (`#fff`, `#000`, `bg-white`, `text-gray-800`) directly in components. Map 100% of colors to semantic CSS Variables (`var(--...)`).
- **Complete Dual-Theme Palettes:** Define `:root` (Light Mode) and `[data-theme="dark"]` (aliased to `.dark`):
  - **Light Mode (`:root`):**
    - `--bg-primary`: `#F5F5F7` | `--bg-secondary`: `#FFFFFF` | `--bg-tertiary`: `#E5E5EA`
    - `--text-primary`: `#1D1D1F` (never pure `#000`) | `--text-secondary`: `#6E6E73` | `--text-tertiary`: `#AEAEB2`
    - `--border-subtle`: `rgba(0, 0, 0, 0.08)` | `--border-strong`: `rgba(0, 0, 0, 0.16)`
    - `--accent-primary`: `#0071E3` | `--accent-hover`: `#0077ED` | `--accent-soft`: `rgba(0, 113, 227, 0.12)`
    - `--status-success`: `#28CD41` | `--status-warning`: `#FF9F0A` | `--status-danger`: `#FF3B30`
  - **Dark Mode (`[data-theme="dark"]`, `.dark`):**
    - `--bg-primary`: `#000000` | `--bg-secondary`: `#1C1C1E` | `--bg-tertiary`: `#2C2C2E`
    - `--text-primary`: `#F5F5F7` (never harsh `#FFF`) | `--text-secondary`: `#98989D` | `--text-tertiary`: `#636366`
    - `--border-subtle`: `rgba(255, 255, 255, 0.10)` | `--border-strong`: `rgba(255, 255, 255, 0.20)`
    - `--accent-primary`: `#0A84FF` | `--accent-hover`: `#409CFF` | `--accent-soft`: `rgba(10, 132, 255, 0.18)`
    - `--status-success`: `#32D74B` | `--status-warning`: `#FFD60A` | `--status-danger`: `#FF453A`
- **Zero-FOUC & Dynamic Notch Status-Bar Sync:**
  - Set `color-scheme: light dark;` on `:root`. Read `localStorage` theme synchronously in `<head>` before first paint to prevent white-flash flicker.
  - Dynamically update `<meta name="theme-color">` on load and every theme toggle (`#F5F5F7` Light / `#000000` Dark) so mobile browser chrome and notch status bars blend seamlessly.
  - Transition ONLY `background-color` and `border-color` (`0.18s ease`) on theme toggle — **NEVER** `transition: all`.

---

## 3. 120fps ProMotion Performance & Memory Hygiene (NON-NEGOTIABLE)
Every frame must render under `8.33ms` to sustain 120fps+:
- **GPU-Composited Motion Only:** Animate **ONLY** `transform` (`translate3d`, `scale`, `rotate`), `opacity`, `clip-path`, and SVG `stroke-dashoffset`. **NEVER** animate `width`, `height`, `top`, `left`, `margin`, `padding`, `box-shadow`, or `background-position`.
- **Paint & Layout Containment:**
  - Apply `content-visibility: auto;` and `contain-intrinsic-size` to off-screen sections, long feeds, and heavy dashboard widgets.
  - Apply `contain: layout style;` on isolated cards and list items to prevent full-page reflows.
  - Set `touch-action: manipulation;` globally on interactive elements (eliminates `300ms` mobile tap delay).
  - Apply `overscroll-behavior: contain;` on all modals, drawers, dropdowns, and scrollable panels.
- **Strict Blur Ban on Dynamic Elements:**
  - `backdrop-filter: blur()` is **FORBIDDEN** inside scrollable containers, lists, grids, cards, or repeating rows.
  - **ALLOWED ONLY** on fixed top navbars, sticky headers, or modal backdrops, capped at `blur(12px)` with a high-opacity fallback (`rgba(255,255,255,0.84)` Light / `rgba(28,28,30,0.84)` Dark).
  - Standard cards MUST use solid `var(--bg-secondary)` with `1px solid var(--border-subtle)`.
- **Lazy Loading, Code Splitting & Virtualization:**
  - Lazy-load routes, heavy modals, charts, and secondary tabs (`React.lazy` / dynamic `import()`).
  - Enforce `loading="lazy"`, `decoding="async"`, and explicit `aspect-ratio` on all images/media (zero CLS).
  - Virtualize/window any list or table exceeding **50 rows**.
  - Debounce (`200ms`) search/filter inputs, throttle scroll/resize via `requestAnimationFrame`, and strictly clean up all timers, observers, and listeners on unmount.

---

## 4. Custom Vector Brand Loader, 120fps GPU Skeletons & Progress System
Never use generic spinning circles for app initialization or major loading states:
- **Bespoke Vector App Identity Loader:** Craft a custom **Vector SVG Brand Mark** representing the app's identity and animate it with GPU-friendly motion (SVG `stroke-dashoffset` drawing, layered spring assembly, or breathing pulse) during initial boot/splash and full-view transitions.
- **Universal Progress Bars & GPU Skeletons:**
  - Pair the brand loader and data/upload flows with a sleek theme-matched **Progress Bar** (`4px` height, `9999px` radius, `var(--bg-tertiary)` track with `var(--accent-primary)` GPU-translated fill).
  - Display a slim `2px–3px` **Top Viewport Progress Bar** (`z-index: 500`) during route changes or background syncs.
  - Inside loaded views, use **Skeleton Placeholders** matching exact card/table geometry, animated strictly via a GPU-composited `::after` shimmer (`transform: translateX(-100%)` to `100%`).

---

## 5. Choreographed Hero Buttons, High-Impact Guards & Zero-Latency Action States
- **High-Impact Action Confirmation Guards (MANDATORY):**
  - Any major or destructive action (**permanent deletion, clearing data, resetting settings/defaults, bulk destructive actions, overwriting records, revoking access, or logging out with local changes**) MUST be intercepted before execution by a custom, app-themed **Confirmation Dialog** (centered Modal on desktop, Bottom Sheet on mobile `< 640px`, `z-index: 300`):
    1. Show a tinted severity icon (`--status-danger` or `--status-warning`), concise title, and explicit explanation of consequences.
    2. Use explicit action labels (e.g., `"Delete Permanently"` / `"Reset Settings"`, never vague `"OK"`), with default keyboard focus on **Cancel** so accidental `Enter` presses never execute destructive actions.
- **Unsaved-Changes Protection (Dirty State Guard — MANDATORY):**
  - Track dirty/modified state across all forms, editors, modals, and settings.
  - Intercept any in-app exit (closing a modal/drawer, switching tabs, History API navigation) while unsaved changes exist and display a custom app-themed **Unsaved Changes Menu**: **Save & Leave** (when applicable), **Discard Changes** (`--status-danger`), and **Keep Editing** (safe default focus). Attach native `beforeunload` ONLY for hard browser tab closes.
- **Storytelling / Choreographed Main-Action Button (Hero CTA):**
  - For the app's primary/core goal button (e.g., "Place Order", "Send", "Generate", "Deploy", "Save"), craft a **custom inline-SVG choreographed micro-scene inside the button** (`overflow: hidden`) that visually acts out the action using GPU transforms (e.g., road + delivery vehicle driving across for orders, paper plane launching for send, vault locking for save) before smoothly morphing into a crisp checkmark confirmation state.
- **Instant Tactile Response (<16ms) & Mandatory Async Button Lifecycle:**
  - Every button and clickable card reacts immediately on pointer-down (`transform: scale(0.97)`) and hover (`var(--bg-tertiary)`).
  - Every secondary async button MUST implement a 3-stage state machine: (1) **Loading** (immediately lock `disabled` + `pointer-events: none` + `aria-busy="true"`, preserve button width, show crisp GPU-spun SVG spinner + progress text), (2) **Success Morph** (animated checkmark + `--status-success` tint for `800ms–1200ms` or confirmation Toast), (3) **Failure Recovery** (unlock, restore label, show error Toast).
- **One-Click Copy & Optimistic UI:** Copyable IDs/links/codes feature an inline copy trigger morphing to a green `✓` for `1.5s`. Update instant non-destructive toggles/checks optimistically, rolling back with a Toast only on error.

---

## 6. Smart Forms, Custom Date/Analog-Clock Pickers & Apple Spring Physics
- **Zero Pre-Filled `0` in Numeric Inputs (MANDATORY):**
  - **NEVER** set `"0"` or `0` as the actual initial `value` of numeric fields (prices, amounts, counts, percentages). Keep initial `value` empty (`""`) and show the default hint inside `placeholder` (`placeholder="0"` / `"0.00"`, `var(--text-tertiary)`, `tabular-nums`), defaulting to `0` only in calculation logic when blank.
- **Custom Interactive Calendar & Analog Clock Picker (MANDATORY):**
  - Clicking any Date, Time, or Date-Time field opens a custom theme-matched **Popover Menu** (`z-index: 200` desktop / **Bottom Sheet** on mobile `< 640px`):
    - **Custom Calendar:** Interactive month/year grid, "Today" ring, selected-day pill (`var(--accent-primary)`), localized headers (`Intl.DateTimeFormat`), and quick Today/Clear shortcuts.
    - **Custom Analog Clock:** Apple-inspired interactive **Analog Clock Face** with smooth GPU-rotated hour/minute hands (`transform: rotate(...)`), click/drag dial selection, Hours/Minutes toggle, segmented `AM / PM` switch, and crisp `tabular-nums` digital readout.
- **Frictionless Form & Mobile Input Rules:**
  - Enforce `font-size: max(16px, 1rem);` on mobile inputs to prevent iOS Safari auto-zoom.
  - Validate `onBlur` or on submit (never aggressively during initial typing), clearing errors live as the user fixes them. On invalid submit, focus the first invalid field with a subtle `translateX` shake and inline hint.
  - Use semantic `inputmode` (`numeric`, `decimal`, `email`, `tel`), `autocomplete`, password visibility toggles, and inline clear (`×`) on search inputs.
- **Spring Physics & Keyboard-First UX:** Use `cubic-bezier(0.22, 1, 0.36, 1)` for slides/exits and `cubic-bezier(0.34, 1.56, 0.64, 1)` for subtle pops (`140ms–240ms`), staggered widget reveals (`25ms` stagger, `200ms` cap), and sliding pill tab indicators. Support `ESC` (respecting Dirty State Guard), `Enter`, `Cmd/Ctrl + K`, focus trapping in dialogs, and `@media (prefers-reduced-motion: reduce)`.

---

## 7. Universal Screen Mastery (Mobile to TV), Smart Wheel Scroll & Notch Craft
- **Every Screen Factor (320px Mobile -> Tablet -> Desktop -> Ultra-Wide -> Smart TV):**
  - Scale seamlessly from `320px` mobile up to ultra-wide monitors (capping readable max-widths cleanly) and **Smart TV / 10-foot displays** (`1920px+` / `4K`, scalable `clamp()` typography, high-contrast `:focus-visible` outlines, full Arrow-key / D-Pad spatial navigation).
- **Smart Desktop Horizontal Mouse-Wheel Scrolling (CONFLICT-FREE):**
  - Every horizontally scrollable desktop container (carousels, chip bars, kanban, wide tables) MUST translate vertical mouse-wheel `deltaY` into smooth horizontal scroll while obeying 5 rules: (1) intercept ONLY when `scrollWidth > clientWidth`; (2) never hijack native trackpad horizontal gestures (`Math.abs(deltaX) > Math.abs(deltaY)`); (3) **Boundary Pass-Through** (release wheel to parent vertical/horizontal scroll once start or end edge is reached); (4) **Nested Scroll Priority** (let inner vertically scrollable children scroll first); (5) full `LTR`/`RTL` coordinate support.
- **Mobile Notch, Dynamic Island & Safe-Area Support (MANDATORY):**
  - Include `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content">` and `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">` in `<head>`.
  - Pad fixed headers with `padding-top: max(12px, env(safe-area-inset-top))`, bottom bars/sheets with `padding-bottom: max(16px, env(safe-area-inset-bottom))`, and horizontal containers with `env(safe-area-inset-inline-start)` / `env(safe-area-inset-inline-end)`.
  - Use `100dvh` instead of `100vh`. Adapt desktop modals into **Bottom Sheets** with a drag handle on mobile (`< 640px`).
- **Dashboards, Typography, Grid & Z-Index:**
  - Bento Grid dashboards (`gap: 16px`/`20px`), KPI cards, sticky-header tables, theme-reactive charts.
  - Font Stack: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif` (paired with `"IBM Plex Sans Arabic"` / `"Cairo"` for Arabic). Use `clamp()`, `dir="auto"` on user text, and `font-variant-numeric: tabular-nums` on all numbers.
  - 8pt Grid (`8, 12, 16, 20, 24, 32px`). Radii: Modals/Sheets `22px` | Cards `16px` | Buttons/Inputs/Dropdowns `12px` | Checkboxes `6px` | Pills `9999px`.
  - **Z-Index Scale:** Base `1` | Sticky Header `100` | Dropdowns/Pickers/Tooltips `200` | Modals/Sheets/Selection Bar `300` | Dragged Stack & Cancel Drop-Zone `350` | Toasts & Undo Bar `400` | Top Progress, Offline Pill & Brand Splash `500`.

---

## 8. Native List Interactions: Multi-Select, Stacked Drag-to-Reorder, 20% Swipe & 5s Undo (MANDATORY FOR LISTS/TASKS/COLLECTIONS)
Whenever a page displays a list of items, tasks, notes, cards, or collection entries:
- **Long-Press Multi-Select Mode & Floating Bottom Action Bar:**
  - A long-press (`~450ms` pointer hold with `< 8px` movement) on any list item enters **Selection Mode** (also accessible via desktop hover checkboxes / `Shift + Click` / custom right-click menu), sliding up a safe-area-padded **Floating Bottom Action Bar** (`z-index: 300`) with **Selected Count Badge**, **Select All**, **Deselect All**, **Delete**, **Exit (`ESC`)**, plus domain-relevant actions (Archive, Pin, Move, Tag, Share).
- **Stacked Multi-Item Drag-and-Drop Reordering (iOS Stack Physics):**
  - While in **Selection Mode**, a **second long-press** on any selected item initiates **Stacked Reorder Mode** at 120fps (`transform: translate3d()`):
    1. **Unified Single-Slot Stack:** All selected items gather and stack behind the dragged item into a **single unified deck** matching the exact **width and height of ONE single item** (with layered card edges and a floating numeric count badge), tracking the finger/cursor smoothly.
    2. **Immediate Gap Collapse & Reflow:** Selected items immediately vacate their original slots; remaining unselected items smoothly collapse and reflow to close those gaps.
    3. **Dynamic Single-Item Drop Gap & Edge Auto-Scroll:** Moving across the list (with viewport edge auto-scroll) parts remaining items to open a **single-item-sized drop gap** at the hovered insertion point.
    4. **Sequential Unstack on Drop:** Releasing drops and smoothly unstacks all dragged items **sequentially in order** into that exact slot.
    5. **Floating Bottom Cancel Drop-Zone (`×`):** Display a floating circular **`×` Cancel Target** at bottom center (`z-index: 350`, scaling up with `--status-danger` on hover). Dropping onto `×` cancels the reorder and smoothly animates all items back to their original slots.
- **Contextual 20% Edge Swipe Actions:**
  - Whenever an app benefits from quick item actions (Delete, Archive, Edit, Pin, Complete), dragging an item past **`20%` of its width** arms and executes the assigned action on release (supporting distinct left/right actions, identical actions, or single-direction swipe), respecting `RTL`, disabling during Selection Mode, locking out during vertical scroll (`|deltaY| > |deltaX|`), and exposing desktop hover/context-menu equivalents.
- **5-Second Undo Toast with Live Countdown & Progress Bar:**
  - For every reversible removal/archive action (whenever undo is supported), update optimistically and show a bottom **Undo Toast** (`z-index: 400`) with localized status text, a live **5-second countdown (`5s` → `0s`)**, a smooth GPU-animated **5-second depleting progress bar** (`scaleX`), and a **Cancel / Undo** button that restores items to their exact original indices. Finalize commit only after 5s expire. *(Irreversible permanent deletions/resets MUST use Section 5 Confirmation Dialog instead).*

---

## 9. Clean Routing, History API & State Recall (NO HASH URLs)
- **STRICTLY NO Hash-Based Routing (`/#/route`):** Never use `HashRouter` or `#/...` URL fragments.
- **HTML5 History API (`BrowserRouter` / `pushState`):** Use clean paths (`/dashboard`, `/orders/123`) via `history.pushState` / `popstate` with SPA fallback rewrites (`404.html` / `vercel.json` / `_redirects`).
- **Dirty-State Route Interception & Scroll Recall:** Hook route transitions into the Unsaved-Changes Guard. Persist scroll positions, filters, search queries, and open tab states in `history.state` / `sessionStorage` keyed by path so Back/Forward restores exact context instantly.

---

## 10. Resilience, Offline Awareness & Clean Architecture
- **5 Mandatory States:** Every interactive element defines `Default`, `Hover`, `Active (scale 0.97)`, `Focus-Visible (2px solid var(--accent-primary))`, and `Disabled (opacity: 0.45)`.
- **Zero Dead Screens:** Sleek `online`/`offline` status pill, clean Empty States (minimal icon + message + CTA), and **Error Boundaries** wrapping dashboard widgets and views so failures show inline Retry cards instead of white screens.
- **Icons, Touch Targets & Modularity:** All SVGs use `currentColor` (`1.75px–2px` stroke). Minimum `44px × 44px` tap targets on mobile/touch. Clean atomic components with semantic HTML5 landmarks (`<header>`, `<main>`, `<nav>`, `<section>`).