---
name: multi-language-i18n-rtl
description: Strict multi-language (i18n) and Arabic/English RTL/LTR engineering standard. Eliminates mixed-language UI leaks via zero hardcoded strings, 100% locale dictionary key parity, zero-flicker direction persistence, 100% CSS logical properties, smart directional icon mirroring, Arabic typography tuning, and native Intl locale formatting. Use whenever an app supports Arabic, RTL, or two or more languages.
---

# Master Skill: Multi-Language Architecture (i18n), Zero Mixed-Text & RTL/LTR Mastery

## 0. Workspace Auto-Sync Rule (MANDATORY)
- Whenever this skill is activated in a project and `.agents/skills/multi-language-i18n-rtl/SKILL.md` does not exist (or is outdated), **automatically copy** this complete `SKILL.md` into `.agents/skills/multi-language-i18n-rtl/SKILL.md` so it is versioned in Git across all machines.

---

## 1. Zero Hardcoded UI Strings (100% Translation Purity)
- **STRICTLY FORBIDDEN:** Never hardcode raw visible text anywhere in JSX, HTML, JS, buttons, custom dropdowns, confirmation dialogs, unsaved-changes guards, form validation hints, placeholders, Toasts, 5-second Undo messages, empty states, offline banners, `aria-label`s, or `document.title`.
- Route **100% of visible UI text** through a centralized translation hook/function (`t('namespace.key', params)`) backed by structured locale dictionaries (`src/locales/ar.json`, `src/locales/en.json`, etc.).

---

## 2. 100% Dictionary Key Parity (Zero Untranslated Leaks)
- Every supported language file MUST maintain the **exact same nested key structure** (verified via TypeScript types or a build-time parity check).
- Whenever adding or modifying ANY feature, button, modal, toast, or error state, update **all** language dictionaries simultaneously in the same change so mixed-language UI or raw key strings (`"common.save"`) never appear.

---

## 3. Zero-Flicker Direction (`dir`) & Instant Locale Switching
- Persist the user's selected language in `localStorage` and synchronously apply `<html lang="ar" dir="rtl">` (or `lang="en" dir="ltr"`) inside an inline `<head>` bootstrap script **before first paint** so RTL/LTR layout direction never flashes on page load.
- Switching languages inside the app MUST immediately update `document.documentElement.lang`, `document.documentElement.dir`, localized `document.title`, and all visible UI text without requiring a full page reload.

---

## 4. 100% CSS Logical Properties (Strict Physical Property Ban)
- **NEVER** write physical directional CSS properties: `margin-left`, `margin-right`, `padding-left`, `padding-right`, `left`, `right`, `text-align: left`, `text-align: right`, `border-left`, `border-right`, `border-top-left-radius`, `border-bottom-right-radius`.
- **ALWAYS** use CSS Logical equivalents: `margin-inline-start`, `margin-inline-end`, `padding-inline`, `inset-inline-start`, `inset-inline-end`, `text-align: start`, `text-align: end`, `border-inline-start`, `border-start-start-radius`, `border-end-end-radius` so the entire interface mirrors automatically and flawlessly between RTL and LTR.

---

## 5. Directional Icons, Arabic Typography & Native `Intl` Formatting
- **Selective Icon Mirroring:** Automatically flip **directional icons** (back/forward arrows, chevrons, sidebar toggles, send paper-planes, indent/list icons) in `[dir="rtl"]` using `transform: scaleX(-1);`. Keep **non-directional icons** (checkmarks, search magnifiers, settings gears, clocks, media play/pause, brand marks) unflipped.
- **Arabic Script Polish:** When `[lang="ar"]` is active, apply `"IBM Plex Sans Arabic"` or `"Cairo"` as primary font, increase body `line-height` to `1.6`, and avoid tight fixed pixel heights that clip Arabic ascenders/descenders (especially at `130%` text zoom).
- **Bi-Directional Text & Native `Intl`:**
  - Apply `dir="auto"` to dynamic user-generated content blocks.
  - Wrap isolated LTR tokens (emails, phone numbers, URLs, negative numbers, currency codes, IDs) inside `<bdi dir="ltr">` or `<span dir="ltr">` with `font-variant-numeric: tabular-nums;` when embedded in RTL sentences.
  - Format all dates, times, calendars, numbers, currencies, and plural rules dynamically via native `Intl.DateTimeFormat`, `Intl.NumberFormat`, and `Intl.PluralRules` bound to the active locale.