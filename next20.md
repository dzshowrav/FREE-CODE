# FREE-CODE Reliability, Performance & UX Upgrade Plan (`next20.md`)

> **Scope:** Implements suggestions **#1**, **#2**, **#3**, and **#5** (5a, 5b, 5c) cleanly without modifying the `opencode/` submodule.
> **Baseline:** `main` (`v1.0.55` @ `f2a4314` + 15 uncommitted verified `v1.0.56` files: 4-source live MCP search, GitHub README config extractor, Docker multi-runtime badges, `freecode-core` pre-seed/tablet CI fix, `--fc-bg-secondary`/`--fc-radius-xs` opaque `QueueTray` fix, active working card glow animations).
> **Target Output:** Ship clean, minimal, verified phases with `tsc --noEmit` (0 errors), `bun test` (100% pass), `vitest` (100% pass), and `vite build` (significantly reduced initial JS entry chunk).

---

## Executive Summary

| # | Phase | Problem (Verified in Codebase) | Impact | Risk |
|---|---|---|---|---|
| **#1** | **Phase 1** | `opencode-runtime/src/freecode-entry.ts:75` calls `existsSync(initialRoot)` while line `7` only imports `readFileSync` — silently throws `ReferenceError` inside `try/catch` and skips `process.chdir(initialRoot)`. | High (correct startup workspace cwd) | Tiny |
| **#3** | **Phase 2** | Undefined CSS tokens (like `--fc-bg-secondary` and `--fc-radius-xs` fixed earlier) silently compile to `transparent` / invalid values with zero test failure. | High (prevents UI transparency regressions forever) | Tiny |
| **#2** | **Phase 3** | Main frontend bundle is **`1,506.41 kB`** (`370.76 kB` gzip) because 15+ heavy modals/drawers (`TerminalDrawer` `84K`, `WorkspaceHubModal` `68K`, `SettingsScreen` `64K`, etc.) are eagerly imported in `App.tsx`. | High (faster Android WebView cold launch & lower RAM) | Medium |
| **#5a** | **Phase 4** | `MarketplaceView.tsx` splits installed MCPs into `Active` / `Needs attention`, but `Discover` cards do **not** show an `Installed` pill or quick connect/disconnect/remove action when a server is already installed. | Medium (clearer UX, no duplicate install confusion) | Low |
| **#5b** | **Phase 5** | `opencode/packages/core/src/models-dev.ts:1170` uses `Effect.timeout("10 seconds")` for background `models.dev` refresh (seen as `http.span=10174ms` error in tablet CI logs) even though `build-server.mjs` already compiles the bundled offline snapshot. | Medium (faster offline/slow-network boot & cleaner logs) | Low |
| **#5c** | **Phase 6** | Turn-complete haptic already exists at `App.tsx:1516-1518`, but relies on single-session `streamStartMsRef.current` — switching sessions or completing a background turn loses accurate elapsed timing (`0ms` → missed buzz, or wrong session's elapsed time → false buzz). | Low-Medium (accurate haptics across sessions) | Tiny |

> **Recommended Release Grouping:**
> - **Option A (cleanest):** Ship current 15 verified files + Phases **1, 2** as **`v1.0.56`**, then Phases **3, 4, 5, 6** as **`v1.0.57`**.
> - **Option B (single drop):** Complete Phases 1–6 together and ship as **`v1.0.56`**.

---

## Phase 1 — Fix Silent `existsSync` Bug in `freecode-entry.ts` (#1)

### Exact Root Cause
- File: `opencode-runtime/src/freecode-entry.ts`
  - Line `7`: `import { readFileSync } from "node:fs"`
  - Line `75`: `if (initialRoot && existsSync(initialRoot)) { process.chdir(initialRoot) }`
- Wrapped in `try { ... } catch {}`, so the `ReferenceError: existsSync is not defined` is swallowed on every boot.

### Exact Changes
1. Update `opencode-runtime/src/freecode-entry.ts:7`:
   ```ts
   import { existsSync, readFileSync } from "node:fs"
   ```
2. Check no other unimported Node fs symbol exists in `freecode-entry.ts` (verify with `bun build --no-bundle --target=node`).

### Verification
- `bun build --no-bundle --target=node opencode-runtime/src/freecode-entry.ts > /dev/null`
- Smoke test in Bun with a temp directory set via `getActiveRootDir` confirming `existsSync` resolves cleanly with zero `ReferenceError`.
- Existing `bun test opencode-runtime/tests/` stays `16/16` pass.

---

## Phase 2 — Automated CSS Token Integrity Guard (#3)

### Goal
Ensure no future commit can ever reference an undefined `var(--fc-*)` CSS custom property without failing Vitest immediately.

### Exact Changes
1. Add a dedicated test in `frontend/src/test/ui.test.tsx`:
   - Recursively walk `frontend/src/` for `.ts`, `.tsx`, `.css` files (excluding `node_modules`).
   - Collect all custom property definitions: `/(--fc-[a-z0-9-]+)\s*:/gi`.
   - Collect all `var(...)` references **without** an inline fallback:
     - Regex: `/var\(\s*(--fc-[a-z0-9-]+)\s*\)/gi` (intentionally ignores `var(--fc-term-cursor, #e96824)` which already has a safe fallback!).
   - Allowlist genuinely runtime-injected CSS variables set via JS `style={{ ["--fc-..."]: ... }}`:
     - Collect dynamic inline definitions matching `/\["?(--fc-[a-z0-9-]+)"?\]\s*:/gi` AND `setProperty("--fc-..."` automatically so zero false positives occur (e.g., `--fc-work-radius`)!
   - Assert `missing.length === 0` with a clear error listing `{ token, files }`.
2. Double-check every theme token (`--fc-bg-secondary`, `--fc-radius-xs`, etc.) is defined in **both** `:root, [data-theme="light"]` and `[data-theme="dark"]` blocks inside `frontend/src/styles/tokens.css` (assert parity for `--fc-bg-*`, `--fc-border*`, `--fc-text-*`, `--fc-work-*`).

### Edge Cases Covered
- Inline fallback variables (`var(--fc-term-cursor, #e96824)`) → allowed.
- Inline JSX runtime variables (`--fc-work-radius`) → auto-detected and allowed.
- Light vs dark theme parity → catches a token defined in only one theme!

### Verification
- Temporarily verify logic matches zero missing tokens across all of `frontend/src/`.
- `vitest run` passes with the new guard active.

---

## Phase 3 — Frontend Bundle Code-Splitting (`React.lazy` + `Suspense` + `manualChunks`) (#2)

### Current Verified Baseline
- Main entry bundle: `index-*.js` = **`1,506.41 kB`** (`370.76 kB` gzip)
- Secondary chunk: `index-*.js` = **`304.76 kB`** (`112.62 kB` gzip)
- Heavy dependencies in `frontend/package.json`:
  - `mermaid` (`^13.0.0`)
  - `@xterm/xterm` (`^6.0.0`), `@xterm/addon-fit`, `@xterm/addon-web-links`
  - `marked` (`^18.4.4`)
  - `lucide-react` (`^0.468.0`)
  - `react` / `react-dom` (`^19.0.0`)
- Heaviest components eagerly imported in `frontend/src/App.tsx`:
  - `TerminalDrawer.tsx` (`84K` + pulls in `@xterm/*`)
  - `WorkspaceHubModal.tsx` (`68K` + pulls in `MemoryManagerPanel` `44K` & `MarketplaceView` `44K`)
  - `SettingsScreen.tsx` (`64K`)
  - `StudioMediaModal.tsx` (`40K`)
  - `RemoteSyncModal.tsx` (`36K`)
  - `WorkspaceWelcomeScreen.tsx` (`28K`)
  - `DevToolsModal.tsx` (`24K`)
  - `ArtifactPanel.tsx` (`24K`)
  - `SecurityCredentialsModal.tsx` (`20K`)
  - `RuntimeControlModal.tsx` (`20K`)
  - `SessionInspectorModal.tsx` (`16K`)
  - `AppUpdateModal.tsx` (`16K`)
  - `ContextUsageModal.tsx` (`11K`)

### Target Architecture
1. **Keep Eager (Critical First-Paint Path Only):**
   - `BootstrapSplash`, `LaunchSplash`, `CustomClipboardBar`, `ChatThread`, `SessionDrawer`, `ToastStack`, `Tooltip`, `CommandPalette`, `PermissionDialog`, `FormPromptDialog`, `AttachmentSheet`, `ModelPickerSheet`, `ConfirmActionModal`.
2. **Convert to `React.lazy()` (Named-Export Wrapper Pattern):**
   - Because components use named exports (`export const SettingsScreen = ...`), wrap cleanly:
     ```ts
     const LazyTerminalDrawer = React.lazy(() =>
       import("./components/TerminalDrawer").then((m) => ({ default: m.TerminalDrawer })),
     );
     ```
   - Apply to: `TerminalDrawer`, `WorkspaceHubModal`, `SettingsScreen`, `StudioMediaModal`, `RemoteSyncModal`, `WorkspaceWelcomeScreen`, `DevToolsModal`, `ArtifactPanel`, `SecurityCredentialsModal`, `RuntimeControlModal`, `SessionInspectorModal`, `AppUpdateModal`, `ContextUsageModal`.
   - **Conditional Mount Rule:** Only render inside `<Suspense fallback={<PanelLoadingFallback />}>` when the modal/tab/drawer is **actually open** (e.g., `terminalOpen`, `hubOpen`, `activeTab === "settings"`, `artifactOpen`, etc.) — otherwise React fetches the chunk eagerly!
   - **Wait — Pre-existing Test Guard Check:**
     - `frontend/src/test/ui.test.tsx:2551` checks `expect(appSrc).toMatch(/<WorkspaceHubModal[\s\S]{0,600}onToast=\{pushToast\}/);`!
     - **Fix cleanly:** Alias the lazy component to the exact same identifier or preserve the JSX tag name cleanly (`const WorkspaceHubModal = React.lazy(...)`) and update import lines only — zero test breakage AND preserves clean readability!
   - **Type-Only Imports Stay Type-Only:** Keep `import type { HubTab, RegisteredToolInfo } from "./components/WorkspaceHubModal"` and `import type { LocalPreviewArtifact } from "./components/ArtifactPanel"`.
3. **Sub-Lazy Tabs inside `WorkspaceHubModal.tsx`:**
   - Lazy-load `MarketplaceView` (`44K`) and `MemoryManagerPanel` (`44K`) only when their respective tab is selected (keeps Hub opening instant!).
4. **`frontend/vite.config.ts` `manualChunks` Configuration:**
   - Android WebView runs with `base: "./"` and Vite serves local assets via `appassets.androidplatform.net` (ES modules supported natively — already proven by Mermaid dynamic chunks in current build output!).
   - Add safe vendor chunk splitting (avoid circular chunks between React and UI libs):
     ```ts
     build: {
       outDir: path.resolve(__dirname, "../app/src/main/assets/www"),
       emptyOutDir: true,
       sourcemap: false,
       rollupOptions: {
         output: {
           manualChunks(id) {
             if (!id.includes("node_modules")) return;
             if (id.includes("@xterm")) return "vendor-xterm";
             if (id.includes("mermaid") || id.includes("d3-") || id.includes("dagre") || id.includes("cytoscape")) {
               return "vendor-mermaid";
             }
             if (id.includes("lucide-react")) return "vendor-icons";
             if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("scheduler")) {
               return "vendor-react";
             }
             if (id.includes("marked")) return "vendor-markdown";
           },
         },
       },
     },
     ```
5. **Offline-Safe `Suspense` Fallback & `ErrorBoundary`:**
   - Wrap lazy panels in `<ErrorBoundary fallbackTitle="Panel failed to load">` + a tiny DZ Ember skeleton/spinner (`PanelLoadingFallback` using `--fc-bg-surface`, zero native chrome!).
   - On Android WebView asset reloads (e.g., after in-app APK update), an `ErrorBoundary` catches stale chunk hash errors cleanly with a retry button instead of crashing the app.
6. **Optional Smart Idle Prefetch:**
   - Once the initial chat screen is idle (`requestIdleCallback` with `setTimeout` fallback after `3s`), optionally do NOT prefetch `vendor-xterm`/`vendor-mermaid` until user taps Terminal or renders a diagram — keep RAM ultra-low on Android!

### Expected Metrics (Verify After Build)
- Main entry chunk (`index-*.js`): target **`< 500 kB`** raw (down from **`1,506 kB`**), **`< 150 kB`** gzip (down from **`371 kB`**).
- `vendor-xterm` loaded **only** when Terminal opens.
- `vendor-mermaid` loaded **only** when a Mermaid block renders.
- Zero `> 500 kB` warning on main entry chunk.

### Risks & Mitigations
- **Risk 1:** `base: "./"` relative dynamic imports fail inside WebView if nested route changes URL path.
  - **Mitigation:** App is a single-page state router (URL path never mutates from `/index.html`), already using 50+ dynamic chunks (`dist-*.js`) in production APK without issue. Still verify asset paths in `app/src/main/assets/www/index.html` and Android emulator CI.
- **Risk 2:** `vitest` async timing when opening lazy modals in tests.
  - **Mitigation:** Tests that mount `<App />` and click Settings/Hub must use `await waitFor(...)` / `findByText(...)`. Check all existing `ui.test.tsx` tests pass without flakiness.
- **Risk 3:** Circular dependency in `manualChunks`.
  - **Mitigation:** Inspect `vite build` output for zero circular chunk warnings and verify in Chromium/WebView CI.

---

## Phase 4 — `MarketplaceView` `Installed` Badge & Quick Action Sync (#5a)

### Goal
When browsing `Discover` in `MarketplaceView.tsx`, users should immediately see which MCP servers are **already installed** (connected, disconnected, or needs attention) and be able to **Manage / Disconnect / Remove** right on the card — zero duplicate-install guesswork.

### Exact Matching Logic
Create a pure helper in `frontend/src/components/MarketplaceView.tsx` (exported for unit tests):
- `normalizeMcpMatchKey(raw: string): string` — lowercase, strip leading `mcp-` / `reg-` / `npm-` / `gh-repo-` / `awesome-` prefixes and non-alphanumeric chars.
- Match a `Discover` `MarketplaceItem` (`item.kind === "mcp"`) against `safeMcpServers` (`McpServerInfo[]`):
  1. Exact normalized match on `item.id` (stripped prefix) vs `srv.name`
  2. Exact normalized match on `item.name` (last path segment for `io.github.org/repo` or `@scope/pkg`) vs `srv.name`
  3. Exact normalized match on `item.packageName` (if present) vs `srv.name`
- Returns `matchedServer: McpServerInfo | null` + `status: "connected" | "needs_auth" | "failed" | "disconnected" | "unknown"`.

### UI Changes (`frontend/src/components/MarketplaceView.tsx`)
1. On matched `Discover` MCP cards:
   - Show crisp status pill in badge row:
     - `connected` → emerald **`Installed · Active`** (`bg-[#39845B]/12 text-[#39845B] border-[#39845B]/35`)
     - `needs_auth` / `failed` → caution **`Installed · Attention`** (`bg-[var(--fc-caution-soft)] text-[var(--fc-caution)] border-[var(--fc-caution)]/35`)
     - otherwise → neutral **`Installed`**
   - Replace primary **`Review & Install`** button on that card with:
     - **`Remove`** (or **`Authenticate`** if `needs_auth`, **`Repair`** if `isEnvShebangError` via existing `diagnoseMcpUiError`!)
     - Keep **`Source`** link right next to it!
   - Optionally add a clean **`Connect`** / **`Disconnect`** toggle if `opencodeClient.connectMcpServer` / `disconnectMcpServer` is wired (`onRefreshHub()` called immediately after so **100% Bidirectional Full-Sync** stays instant with zero reload!).
2. Keep existing `Active` and `Needs attention` sections intact (no breaking change to existing UX or tests!).
3. When a user installs an item via the Security Review Modal, `onRefreshHub()` refreshes `mcpServers` → the Discover card automatically flips from `Review & Install` → `Installed · Active` dynamically!

### Verification
- Extend `MarketplaceView` test in `frontend/src/test/ui.test.tsx`:
  - Pass a `mcpServers` array containing a connected server matching a Discover item + a `needs_auth` server matching another.
  - Assert `Installed · Active` pill appears, `Review & Install` is replaced with `Remove` / `Authenticate`, and clicking `Remove` calls `opencodeClient.uninstallMarketplaceItem` + `onRefreshHub`.

---

## Phase 5 — Fast Offline `models.dev` Fallback (`10s` → `3s`) (#5b)

### Exact Root Cause (Verified in `opencode/packages/core/src/models-dev.ts`)
- `opencode-runtime/build-server.mjs:42-43` already compiles the bundled `models.dev` snapshot into `opencode-server.mjs`.
- Initial `ModelsDev.get()` returns the bundled snapshot immediately (lines `1225-1226`).
- However, background `refresh()` calls `fetchApi()`, which has hardcoded `Effect.timeout("10 seconds")` at `opencode/packages/core/src/models-dev.ts:1170`.
- On slow/offline Android networks (and in tablet CI logs: `ERROR (#497) http.span=10174ms: Failed to fetch models.dev`), the lock is held for over **10 seconds** and logs an `ERROR`.

### Exact Changes (Zero `opencode/` Submodule Edits!)
1. In `opencode-runtime/build-server.mjs` inside the existing `freecode:runtime-fixes` `transform(code, id)` plugin:
   - Match `norm.endsWith("/packages/core/src/models-dev.ts")`.
   - Replace `Effect.timeout("10 seconds")` with `Effect.timeout("3 seconds")`.
   - Downgrade `Effect.logError("Failed to fetch models.dev", { cause })` to `Effect.logWarning("models.dev refresh skipped (using bundled snapshot)", { cause })` so offline/captive-portal launches don't spam error-level logs while keeping full observability!
   - Guard the transform with a sanity assertion (`if (!updated.includes('timeout("3 seconds")')) console.warn(...)`) so future upstream submodule bumps are noticed immediately during build!
2. Rebuild runtime server bundle (`node opencode-runtime/build-server.mjs` — or verify via CI workflow `build-apk.yml`).

### Verification
- Run `build-server.mjs` locally (if Node/Bun deps exist) or confirm transform string match via unit test in `opencode-runtime/tests/`.
- In next GitHub Actions emulator CI run, verify `models.dev` offline span drops from **`10174ms` `ERROR`** to **`~3000ms` `WARN`** and startup proceeds smoothly using the bundled snapshot.

---

## Phase 6 — Per-Session Turn-Complete Haptic Upgrade (#5c)

### Exact Current Behavior (Verified in `frontend/src/App.tsx:1504-1521`)
```ts
const turnElapsedMs = streamStartMsRef.current ? Date.now() - streamStartMsRef.current : 0;
...
if (evType === "session.execution.succeeded" && turnElapsedMs > 5000) {
  triggerHaptic("confirm");
}
if (evType === "session.execution.failed") {
  triggerHaptic("reject");
  ...
}
```
- **Gap:** `streamStartMsRef.current` is a single scalar ref (cleared/overwritten on session switch and cleared only for `activeSessionRef.current`).
  - Switching sessions while Turn A runs causes Turn A's completion to see `turnElapsedMs = 0` (missed haptic) OR read Turn B's start time (false buzz)!

### Exact Changes (`frontend/src/App.tsx`)
1. Add `const sessionStartTimesRef = useRef<Map<string, number>>(new Map());` alongside `runningSessionsRef`.
2. Record start timestamp keyed by `sid` whenever:
   - A prompt/command/shell is submitted on `sid` (`sessionStartTimesRef.current.set(sid, Date.now())`), AND
   - `session.status` transitions to `"busy"` for a `sid` not yet recorded (`if (!map.has(sid)) map.set(sid, Date.now())`).
3. On `session.execution.succeeded` / `failed` / `interrupted` / `session.idle`:
   - Read `const startedAt = sessionStartTimesRef.current.get(sid) ?? (sid === activeSessionRef.current ? streamStartMsRef.current : 0);`
   - Compute `const turnElapsedMs = startedAt ? Date.now() - startedAt : 0;`
   - Always `sessionStartTimesRef.current.delete(sid);` on terminal event.
   - Fire `triggerHaptic("confirm")` ONLY on `session.execution.succeeded` when `turnElapsedMs > 5000` (respecting `getHapticIntensity()` from `frontend/src/utils/haptics.ts`).
   - Keep `triggerHaptic("reject")` on `session.execution.failed`.
4. Also avoid double-buzzing if both `session.execution.succeeded` and `session.idle` arrive back-to-back (deleting `sid` from `sessionStartTimesRef` on the first terminal event prevents duplicate feedback automatically!).

### Verification
- Add focused unit test in `frontend/src/test/ui.test.tsx` (source guard + `triggerHaptic` behavior check for `off` vs `medium` intensity and background session completion).
- Ensure no existing `next17.md` haptics tests regress.

---

## Global Verification Matrix (Run After All Phases)

1. **Backend runtime tests:**
   ```bash
   bun test opencode-runtime/tests/
   bun build --no-bundle --target=node opencode-runtime/src/freecode-entry.ts > /dev/null
   ```
2. **Frontend typecheck + tests + build:**
   ```bash
   cd frontend && \
     node node_modules/typescript/bin/tsc --noEmit && \
     node node_modules/vitest/vitest.mjs run --testTimeout=15000 && \
     node node_modules/vite/bin/vite.js build
   ```
3. **Bundle size audit:**
   - Compare `ls -lh app/src/main/assets/www/assets/*.js` against baseline (`1,506.41 kB` main chunk → target `< 500 kB`).
4. **GitHub Actions CI (after explicit user approval to push):**
   - `phone` & `tablet` emulator verification pass (check zero `freecode-core: Unauthorized`, zero chunk load errors, `models.dev` timeout `~3s`).
   - Release APK published with complete `## What's Changed` changelog.

---

## Files Expected to Change

| Phase | Files |
|---|---|
| **Phase 1 (#1)** | `opencode-runtime/src/freecode-entry.ts` |
| **Phase 2 (#3)** | `frontend/src/test/ui.test.tsx` |
| **Phase 3 (#2)** | `frontend/src/App.tsx`, `frontend/src/components/WorkspaceHubModal.tsx`, `frontend/vite.config.ts`, `frontend/src/test/ui.test.tsx` |
| **Phase 4 (#5a)** | `frontend/src/components/MarketplaceView.tsx`, `frontend/src/test/ui.test.tsx` |
| **Phase 5 (#5b)** | `opencode-runtime/build-server.mjs` |
| **Phase 6 (#5c)** | `frontend/src/App.tsx`, `frontend/src/test/ui.test.tsx` |

*(Zero edits inside `opencode/` submodule. Zero native Android Kotlin changes required.)*

---

## Rollback Strategy
- Each phase is independent and cleanly isolated by file/commit.
- If `manualChunks` or `React.lazy` triggers any WebView chunk quirk on older Android devices, reverting Phase 3 alone restores the eager bundle without losing Phases 1, 2, 4, 5, or 6.
- Phase 5 (`build-server.mjs` `3s` timeout) is strictly additive on top of the existing bundled snapshot; reverting the 1 transform restores upstream `10s`.
