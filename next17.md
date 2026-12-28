# next17.md — Native Android Haptic Feedback System (3 Phases)

## Goals
1. Add crisp, Termux-like native Android haptic feedback using `View.performHapticFeedback()` (zero `VIBRATE` manifest permission required, respects Android system touch-feedback setting).
2. Add user-controllable **Haptic Feedback** setting (`Off` / `Light` / `Medium` / `Strong`, default `Medium`) synced 100% live between frontend & backend.
3. Wire only high-value, non-annoying interaction touchpoints — zero buzz during token streaming, scrolling, or normal typing.

---

## Phase 1: Native Bridge, Shared Helper & Backend Full-Sync
- **`app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt`**
  - Add `@JavascriptInterface fun triggerHaptic(kind: String)` posting to `webView.post { ... }` and calling `webView.performHapticFeedback(constant, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)` (Wait: respect global OS setting — omit `FLAG_IGNORE_VIEW_SETTING` so users who disabled OS touch haptics stay respected!).
  - Mapping:
    - `"tick"` → `HapticFeedbackConstants.CLOCK_TICK`
    - `"tap"` → `HapticFeedbackConstants.KEYBOARD_TAP`
    - `"confirm"` → API 30+: `HapticFeedbackConstants.CONFIRM`, else `HapticFeedbackConstants.VIRTUAL_KEY`
    - `"reject"` → API 30+: `HapticFeedbackConstants.REJECT`, else `HapticFeedbackConstants.LONG_PRESS`
    - `"long_press"` → `HapticFeedbackConstants.LONG_PRESS`
- **`frontend/src/bridge/nativeBridge.ts`**
  - Add `triggerHaptic?(kind: string): void` on native interface and `nativeBridge.triggerHaptic(kind)` wrapper (silent no-op in unsupported browsers; optional subtle `navigator.vibrate` fallback only for non-Android web testing when explicitly desired — default no-op keeps tests/desktop clean).
- **`frontend/src/utils/haptics.ts`** (new)
  - Types: `HapticKind = "tick" | "tap" | "confirm" | "reject" | "long_press"`, `HapticIntensity = "off" | "light" | "medium" | "strong"`.
  - Storage key: `freecode:haptics` (default `"medium"`).
  - Intensity gating:
    - `"off"` → suppresses everything.
    - `"light"` → downgrades `"tap"`/`"long_press"` to `"tick"`, keeps subtle `"confirm"`.
    - `"medium"` → exact semantic mapping (default).
    - `"strong"` → upgrades `"tick"` to `"tap"`, keeps `"confirm"` / `"reject"` / `"long_press"`.
  - Export `triggerHaptic(kind)`, `getHapticIntensity()`, `setHapticIntensity(level)`, and `subscribeHaptics(cb)`.
- **Backend bidirectional sync (matching `next12.md` `terminal/style` pattern):**
  - `opencode-runtime/src/freecode-core-mcp.ts`: add `"freecode.haptics.updated"` to `CORE_SSE_EVENTS` (`14` total).
  - `opencode-runtime/src/freecode-extensions.ts`: add auth-protected `GET/PUT /api/experimental/haptics` persisting `{ intensity }` atomically and emitting `"freecode.haptics.updated"`.
  - `frontend/src/api/opencodeClient.ts`: add `getHaptics()` and `setHaptics(intensity)`.
  - `frontend/src/App.tsx`: hydrate on connect & live-apply `"freecode.haptics.updated"` SSE event (zero manual reload).

---

## Phase 2: Settings Control & High-Value Touchpoints
- **`frontend/src/components/SettingsScreen.tsx`**
  - Add **Haptic feedback** card with custom DZ Ember segmented pills: `Off` | `Light` | `Medium` | `Strong` (plays a sample preview buzz on selection when not `Off`).
  - Optimistic update + rollback toast if backend sync fails.
- **High-Value Touchpoints (clean, tactile, zero spam):**
  - **`TerminalDrawer.tsx`:** extra keys (`ESC`, `TAB`, `CTRL`, `ALT`, arrows, `HOME`, `END`, `PGUP/PGDN`, `1/2`), `CTRL`/`ALT` lock ON (`tap`) / OFF (`tick`), long-press `quickBar` open (`long_press`), `Copy` (`confirm`).
  - **`ChatThread.tsx`:** `Send message` (`tap`), `Stop running task` (`reject`).
  - **`ComposerActionDock.tsx`:** permission arrival (`tap`), `Allow` / `Always` / `Submit` (`confirm`), `Deny` / `Cancel` (`reject`).
  - **`CustomClipboardBar.tsx`:** menu open (`long_press`), `Copy` (`confirm`).
  - **`CustomSwitch.tsx` & `ComposerMetaBar.tsx`:** toggle switch, `Read Only`/`Ask`/`Full`, `Agent`/`Effort` picker, theme toggle (`tick`).
  - **`App.tsx`:** long AI reply (`elapsed > 5s`) finished (`confirm`), execution failed (`reject`), MCP repair / secrets saved / branch checkout (`confirm`).
- **Strictly Excluded (anti-buzz rules):**
  - Token streaming (`session.text.delta` / `session.reasoning.delta`).
  - Vertical/horizontal scrolling & chip swiping.
  - Regular `<textarea>` / `<input>` typing (OS keyboard already handles it).
  - First quiet retry (`attempt <= 2`) & silent background SSE sync.

---

## Phase 3: Tests & Verification
- **`frontend/src/test/ui.test.tsx`**
  - Unit test `haptics.ts` intensity gating (`off` suppresses, `light` downgrades, `medium` exact, `strong` upgrades).
  - Test `SettingsScreen` haptic pills call `setHaptics`, update live on SSE `"freecode.haptics.updated"`, and contain zero native stock chrome.
  - Test `ComposerActionDock` (`Allow` → `confirm`, `Deny` → `reject`) and `TerminalDrawer` extra key haptic calls.
- **Checks:**
  - `FreeCodeBridge.kt` brace/symbol audit.
  - `bun` smoke check (`CORE_SSE_EVENTS` count = `14`, `GET/PUT /api/experimental/haptics`).
  - Full Vitest suite (`node node_modules/vitest/vitest.mjs run`).
  - Vite production build (`node node_modules/vite/bin/vite.js build`).
  - Confirm `opencode/` submodule untouched.
  - **Do NOT commit, tag, or push** without explicit permission.
