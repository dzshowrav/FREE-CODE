# next16.md — Unified Composer Dock, Compact Retry Strip, Unified Toasts & `--fc-text-inverse` Fix (5 Phases)

## Goals
1. Fix blank white **Stop running task** circle and **active shell count** dot in dark mode (plus 22 orange buttons using undefined `var(--fc-text-inverse)`).
2. Unify duplicate notification systems so notifications show in **one place** (`QueueTray` on chat screen, top `ToastStack` fallback elsewhere).
3. Move the oversized ~170–190px `RetryStatusBanner` into a slim single-line row **inside `QueueTray`** with honest `1/10` numbering, `[Switch]` pill (reusing composer's own Stop button — zero duplicate Stop icon), expandable error popover, and fix stuck `Starting next attempt...` state.
4. Replace full-screen blocking `PermissionDialog` & `FormPromptDialog` popups and unify `InteractivePromptCard` into a **non-blocking Docked Action Sheet** right above `QueueTray` (chat stays readable/scrollable underneath, optional `[Expand]` for huge forms/commands).

*(User-initiated modals like `McpSecretsModal`, `SystemInstructionsModal`, `SettingsScreen`, and `WorkspaceHubModal` stay as-is.)*

---

## Phase 1: Define `--fc-text-inverse` & Fix All 24 Broken Controls
- **`frontend/src/styles/tokens.css`**
  - Add `--fc-text-inverse: #FFFFFF;` in light theme (`:root`, near line 106).
  - Add `--fc-text-inverse: #171310;` in dark theme (matching `--fc-bg-canvas`, near line 150).
- **Keep inverse-on-primary (`bg-[var(--fc-text-primary)]`):**
  - `frontend/src/components/ChatThread.tsx:1122` (`Stop running task` round button) → `text-[var(--fc-text-inverse)]`.
  - `frontend/src/components/ChatThread.tsx:1141` (`trayShells.length` badge on Send button) → `text-[var(--fc-text-inverse)]`.
- **Switch all 22 accent-background usages to `--fc-text-on-accent`** (keeps orange buttons crisp `#FFFFFF` in both light & dark modes):
  - `frontend/src/components/ui/ErrorBoundary.tsx:81`
  - `frontend/src/components/SystemInstructionsModal.tsx:265,402`
  - `frontend/src/components/RetryStatusBanner.tsx:86`
  - `frontend/src/components/MarketplaceView.tsx:549,713`
  - `frontend/src/components/composer/ComposerMetaBar.tsx:255,348`
  - `frontend/src/components/MemoryManagerPanel.tsx:569,614,760,797,922`
  - `frontend/src/components/PresentedFilesCard.tsx:89`
  - `frontend/src/components/InteractivePromptCard.tsx:190,198,251` (line 198 inner dot: `bg-[var(--fc-text-on-accent)]`)
  - `frontend/src/components/SuggestedInstallCard.tsx:129,205`
  - `frontend/src/components/DirectoryBrowserModal.tsx:157,206`
  - `frontend/src/generative/GenerativeUIBlock.tsx:579`
- **Verify:** Zero `bg-[var(--fc-accent)]` + `fc-text-inverse` matches; both themes define `--fc-text-inverse`.

---

## Phase 2: Unify Notifications Into One System (`QueueTray` vs `ToastStack`)
- **`frontend/src/components/composer/QueueTray.tsx`**
  - Add optional `tone?: "info" | "success" | "caution" | "danger"` to `TrayToastItem` so success/caution/danger notifications show subtle tone color dot/ring matching `ToastStack` semantics (keeps clock countdown + `localStorage` persistence).
  - Add optional compact dismiss `×` on hover/tap for tray toasts if long.
- **`frontend/src/App.tsx`**
  - Route `pushToast(message, tone)` based on whether the chat composer is currently visible (`activeTab === "chat" && !showWelcomeScreen`):
    - **Composer visible:** push ONLY to `trayToasts` (no duplicate top popup!).
    - **Composer hidden** (Settings, Welcome, Marketplace, etc.) **or persistent critical error**: fallback to top `ToastStack`.
  - Remove the duplicate back-to-back `pushToast(...)` + `setTrayToasts(...)` on permission mode switch (`App.tsx:2963-2967`).
  - Route `!shell` start/exit (`App.tsx:2133,2152`) through the same clean helper so every toast behaves consistently.

---

## Phase 3: Compact 1-Line Retry Strip Inside `QueueTray` + Stuck-State Fix
- **`frontend/src/components/composer/QueueTray.tsx`**
  - Accept optional `retry?: RetryStateInfo | null`, `onSwitchModel?: () => void` (composer already owns the Stop button — no duplicate `[■]` inside `QueueTray`).
  - Dynamically increase container max-height when `retry` is active (`max-h-[96px]`, inner `max-h-[78px]`) so interactive controls fit cleanly without clipping.
  - Render a single slim retry row (`~26px`):
    ```text
    ↻ Retry 1/10 · Overloaded · 4s   [Switch]
    ```
    - **Honest numbering:** backend `attempt: 2` (1st retry) displays as `1/10` (`Math.max(1, attempt - 1)` against `10`, `3` for timeout, `↻` for unreachable).
    - **Short error label + tap-to-expand popover:** `Overloaded` / `Rate limit` / `Timeout` / `Offline` / `Provider error`. Tapping the label toggles a small selectable raw-error popover anchored just above `QueueTray` (never stretches the tray!).
    - **Quiet threshold:** on first quick retry (`attempt <= 2` and initial delay `<= 3s`), keep neutral subtle styling; escalate to soft caution tint + highlighted `[Switch]` (`bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]`) once `attempt >= 3` or rate-limit/overload.
- **`frontend/src/components/RetryStatusBanner.tsx`**
  - Extract/reuse shared retry helper functions (`classifyRetryInfo`, `formatRetryLabel`) so `QueueTray` and any fallback view stay consistent with zero duplication.
- **`frontend/src/components/ChatThread.tsx`**
  - Remove `<RetryStatusBanner />` from inside the chat scroll list (`ChatThread.tsx:919-925`) and pass `retryState` + `onOpenModelPicker` into `<QueueTray />`.
- **`frontend/src/App.tsx`**
  - Clear `setRetryState(null)` on `session.text.delta`, `session.reasoning.delta`, and `session.tool.started` / `session.tool.completed` (in addition to `session.step.started`, `session.execution.*`, `session.idle`) so `Starting next attempt...` never lingers after streaming begins.

---

## Phase 4: Docked Permission & Question/Form Sheet Above Composer
- **New component: `frontend/src/components/composer/ComposerActionDock.tsx`**
  - Non-blocking docked panel perched right above `QueueTray` (`max-h-[40dvh]`, internally scrollable, zero full-screen dimming overlay — chat stays completely readable/scrollable underneath!).
  - Unified priority queue:
    1. **Permission (`pendingPermissions[0]`):**
       - 1-line header: icon + `SHELL` / action + queue badge `(1/2)` + optional `[Expand]` icon (`↗`) for very long commands.
       - Compact scrollable monospace resource preview (`max-h-[72px]`, `fc-selectable`).
       - Optional deny guidance behind a tiny `[+ Note]` toggle (no permanent tall input).
       - 1-row action buttons: `[Deny]`, `[Always]` (when `request.save?.length > 0`), `[Allow]` (`bg-[var(--fc-accent)] text-[var(--fc-text-on-accent)]`).
    2. **Agent / MCP Form (`pendingForms[0]`):**
       - Compact header + queue count + `[Expand]` icon (`↗`) for multi-field (`4+`) forms.
       - Compact inline fields/options + `[Cancel] [Submit]`.
    3. **Interactive Prompt (`InteractivePromptItem`):**
       - When active and composer visible, render active question/choices cleanly inside the dock (keeps resolved history inline in chat thread if answered!).
- **`frontend/src/App.tsx` & `frontend/src/components/ChatThread.tsx`**
  - Replace default blocking `PermissionDialog` & `FormPromptDialog` mounts with `ComposerActionDock` above `QueueTray`.
  - Keep existing `PermissionDialog` / `FormPromptDialog` ONLY as the optional expanded modal view triggered by the dock's `[Expand]` button (zero lost capability, zero duplication of submission handlers).

```text
╭─ SHELL · Approve? (1/2)             [↗] ─╮  ← ComposerActionDock (no dimming!)
│  freecode-pkg install php                │
│  [Deny]  [+ Note]  [Always]  [Allow]     │
╭─ ↻ Retry 1/10 · Overloaded · 4s  [Switch] ─╮  ← QueueTray (toasts + shells + retry)
╭─ +  Ask anything...              [■][↑] ─╮  ← Composer
```

---

## Phase 5: Tests, Audit & Build Verification
- **`frontend/src/test/ui.test.tsx`**
  - Assert `tokens.css` defines `--fc-text-inverse` in both light and dark themes, and zero `bg-[var(--fc-accent)]` usages pair with `--fc-text-inverse`.
  - Assert unified toast routing (composer visible → `QueueTray` only, no duplicate `ToastStack`; composer hidden → `ToastStack`).
  - Update retry tests for `QueueTray` compact 1-line row (`1/10`, short label, raw error popover, `Switch model` only — no duplicate Stop icon) and `retryState` clearing on `session.text.delta` / `session.reasoning.delta` / `session.tool.*`.
  - Add `ComposerActionDock` test covering Permission (`[Deny]`, `[+ Note]`, `[Always]`, `[Allow]`, `[↗] Expand`), Form (`[Cancel]`, `[Submit]`), and zero native `<select>/<dialog>/<datalist>`.
- **Verification:**
  - Full Vitest suite: `node node_modules/vitest/vitest.mjs run`
  - Vite production build: `node node_modules/vite/bin/vite.js build`
  - Confirm `opencode/` submodule untouched (`git -C opencode status --short`).
  - **Do NOT commit, tag, or push** without explicit permission.
