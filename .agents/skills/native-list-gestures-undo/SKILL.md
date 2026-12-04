---
name: native-list-gestures-undo
description: Native-grade touch, pointer, and desktop interaction system for lists, tasks, notes, cards, and collection pages. Implements long-press multi-select mode with contextual bottom action bar, iOS-style second-long-press stacked multi-item drag-and-drop reordering with single-slot collapse/reflow and floating bottom cancel drop-zone, contextual 20% edge swipe actions, and 5-second live-countdown Undo Toasts with depleting GPU progress bars. Use whenever building or upgrading pages with lists, tasks, notes, feeds, or sortable collections.
---

# Master Skill: Native List Interactions, Stacked Multi-Drag, Edge Swipe & 5s Undo

## 0. Workspace Auto-Sync & Design Alignment (MANDATORY)
- Whenever this skill is activated in a project and `.agents/skills/native-list-gestures-undo/SKILL.md` does not exist (or is outdated), **automatically copy** this complete `SKILL.md` into `.agents/skills/native-list-gestures-undo/SKILL.md` so it travels with Git across all machines.
- Follow the active Frontend Design System (`apple-hig-120fps-core`) for all colors, radii, 120fps GPU transforms, safe-area insets, and localized strings.

---

## 1. Long-Press Multi-Select Mode & Contextual Bottom Action Bar
Whenever a page displays a list of items, tasks, notes, cards, or collection entries:
- **Entering Selection Mode:**
  - A long-press (`~450ms` pointer hold with `< 8px` movement) on any list item smoothly enters **Selection Mode** (also accessible via desktop hover checkboxes / `Shift + Click` range selection / right-click context menu).
  - Display custom-themed selection indicators on items, set `user-select: none`, and slide up a sleek **Floating Bottom Action Bar** (`z-index: 300`, padded with `env(safe-area-inset-bottom)`).
- **Mandatory & Contextual Bulk Controls:**
  - Always include core controls: **Selected Count Badge** (`tabular-nums`), **Select All**, **Deselect All**, **Delete**, and a clean **Exit (`ESC` / Close)** button.
  - Dynamically include domain-relevant actions when appropriate for the app (e.g., Archive, Pin, Move, Tag, Export, Share, Mark Complete).

---

## 2. Stacked Multi-Item Drag-and-Drop Reordering (iOS Stack Physics)
While already in **Selection Mode**, performing a **second long-press** on any selected item initiates **Stacked Reorder Mode** (120fps GPU-composited):
1. **Unified Single-Slot Stack Deck:**
   - All currently selected items smoothly gather and stack behind the dragged card into a **single unified deck** matching the exact **width and height of ONE single item**.
   - Render subtle layered card edges beneath the top item plus a crisp floating count badge (`var(--accent-primary)`) showing how many items are bundled, tracking the user's finger/cursor smoothly via `transform: translate3d(x, y, 0)`.
2. **Immediate Vacancy Collapse & Reflow:**
   - All selected items immediately vacate their original list slots; the remaining unselected items smoothly animate and collapse to close those gaps and reflow cleanly into a continuous list.
3. **Dynamic Single-Item Drop Gap & Edge Auto-Scroll:**
   - As the finger/cursor moves across the list (triggering smooth viewport auto-scroll when approaching top/bottom screen edges), the remaining items smoothly part to open a **single-item-sized drop gap/placeholder** at the hovered insertion index.
4. **Sequential Unstack on Drop:**
   - Releasing the pointer smoothly drops and unstacks all dragged items **one after another in their preserved sequential order** into that exact insertion gap, committing the new order cleanly.
5. **Floating Bottom Cancel Drop-Zone (`×`) — Accidental Drag Recovery:**
   - Throughout the entire drag operation, display a sleek floating circular **`×` Cancel Target** anchored at the bottom center (`z-index: 350`, above safe-area bottom inset).
   - When the dragged stack hovers over the `×` zone, scale the target up smoothly with a `--status-danger` highlight. Releasing over the `×` immediately aborts the reorder and smoothly animates every selected item back to its exact original position.

---

## 3. Contextual 20% Edge Swipe Actions
Whenever an app's domain benefits from quick per-item actions (e.g., Delete, Archive, Edit, Pin, Complete):
- **20% Width Activation Threshold:**
  - Dragging a list item horizontally from its edge past **`20%` of the item's total width** arms the swipe action with a clear theme-matched background reveal (`--status-danger` for Delete, `--status-warning` for Archive, `--accent-primary` for Edit/Pin), subtle spring icon scale-up, and visual detent.
  - Releasing past the `20%` threshold executes the action smoothly; releasing before `20%` springs the item cleanly back to rest.
- **Flexible Direction Modes & Scroll Protection:**
  - Support distinct actions per direction (e.g., Right = Archive/Edit, Left = Delete), identical actions on both sides, or single-direction swipe depending on app requirements.
  - Automatically respect `RTL` / `LTR` directionality, disable swipe while Selection Mode is active, and immediately lock out horizontal swipe if initial pointer movement exceeds a vertical scroll angle (`|deltaY| > |deltaX|`).
  - On desktop/mouse devices, always expose equivalent hover quick-actions or a custom right-click context menu.

---

## 4. 5-Second Undo Toast with Live Countdown & Progress Bar
Whenever a reversible destructive or state-changing action occurs (e.g., Delete, Bulk Delete, Archive, Swipe-to-Remove — wherever the app supports undo):
1. **Immediate Optimistic UI Update:** Remove/update the affected item(s) smoothly in the UI right away while holding the snapshot in memory (deferring permanent backend/DB commit for 5 seconds).
2. **Floating Bottom Undo Bar (`z-index: 400`):** Display a sleek theme-matched bottom bar containing:
   - A clear localized status message (e.g., `"Item deleted"` / `"3 items archived"`).
   - A live **5-second countdown timer** (`5s` → `0s` with `tabular-nums`) paired with a smooth 120fps GPU-animated **depleting progress bar** (`transform: scaleX(1)` → `scaleX(0)`, `transform-origin: inline-start`).
   - A prominent **Cancel / Undo** button (also pausable on pointer hover if needed).
3. **Clean Restore vs. Commit:** Clicking **Cancel / Undo** aborts the pending commit and smoothly animates the item(s) back into their exact original indices and state. Once the 5 seconds expire (or if the user closes/navigates away cleanly), finalize the permanent commit.
4. **Irreversible Guard Boundary:** For actions where undo is NOT supported (permanent hard delete, factory reset), ALWAYS intercept BEFORE execution with a High-Impact Confirmation Dialog instead of relying on Undo.