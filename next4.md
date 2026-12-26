# FREE-CODE — Next4 Ultimate Root-Cause Analysis & Execution Plan (`next4.md`)

> **Status:** Planning complete — awaiting user approval (`phase 1` .. `phase 7`).
> **Baseline Commit:** `a6c8e90` (tag `v1.0.23`, 4/4 CI GREEN)
> **Scope:** Deep root-cause analysis of the last 23 screenshots (`/storage/emulated/0/Pictures/Screenshot/`), every user-reported bug, 4 extra bugs discovered directly in screenshots, 3 major new systems (**Mermaid View**, **Generative/Intelligent UI — DIL/OpenUI-style**, **Full MCP/Skills/Plugins Marketplace Library**), and **Token-Efficiency Defaults + Lean Global `AGENTS.md`**.
>
> **Hard Rules (Apply to EVERY Phase):**
> 1. **100% Bidirectional Full-Sync Rule:** Every frontend control has matching backend API/persistence/SSE events, and every backend field/state change updates the frontend dynamically with zero manual reload.
> 2. **Zero Native Stock Chrome:** No native `<select>`, `<dialog>`, `<datalist>`, stock checkboxes/radios/date/color/range, `alert()`/`confirm()`/`prompt()`, native scrollbars, or native ActionMode selection toolbar; `noValidate` on every `<form>`.
> 3. **Submodule Safety:** `opencode/` is a git submodule (`160000`). Do NOT rely on unpushed edits inside `opencode/` — apply backend overrides cleanly through `opencode-runtime/src/freecode-extensions.ts`, `opencode-runtime/build-server.mjs`, `BootstrapManager.kt`, and `~/.config/opencode/`.
> 4. **Security:** Never write plaintext API keys into `opencode.json`, logs, or crash reports. Never use `eval()` / `new Function()` / raw HTML injection to render LLM-generated UI.
> 5. **Heavy Builds:** Run Gradle/APK builds strictly on GitHub Actions (`ubuntu-latest`); run only `vitest` and `vite build` locally.
> 6. **Release Changelog Rule:** Every release/tag includes full bulleted `## What's Changed` notes with commit links and `**Full Changelog**:` compare link.

---

## 0. Master Root-Cause Registry (Verified Against Code & Screenshots)

| # | Issue / Feature | Evidence (Screenshot / Source) | Exact Verified Root Cause | Status |
|---|---|---|---|---|
| 1 | **Terminal text/UI completely broken** (`Permission denied`, no job control, `clear` fails, staircase wrapping) | `Screenshot_20261226-023144.jpg`, `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt:875-926`, `opencode-runtime/build-server.mjs:89-135`, `frontend/src/components/TerminalDrawer.tsx:212-220` | (a) `@lydell/node-pty` absent on Android so `build-server.mjs` fell back to raw `stdio: pipe` (no controlling TTY, no `setsid`/`TIOCSCTTY`, no `resize`, no `ONLCR`). (b) Missing `TERMINFO`/`TERMINFO_DIRS`. (c) `freecode-shell` wasn't enforced on `POST /api/pty`. (d) `convertEol: false` in `TerminalDrawer.tsx`. | ✅ Done (Phase 1) |
| 2 | **`Restart FREE-CODE engine` closes app and never restarts** | `Screenshot_20261226-084546.jpg`, `app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt:158-166, 453-473`, `frontend/src/App.tsx:1873-1899` | (a) `stopProcessOnly()` only killed parent `node`, leaving child processes/port (`EADDRINUSE`/`SQLITE_BUSY`). (b) `stopAgentLocked()` emitted `STOPPED` instead of `RESTARTING`, triggering UI teardown/splash flicker. (c) No persisted crash trace for OEM kills. | ✅ Done (Phase 1) |
| 3 | **Retrying attempt UX & deep root cause** | `Screenshot_20261226-004043.jpg`, `opencode/packages/core/src/model-retry.ts:12-90`, `opencode/packages/core/src/session/runner/retry.ts:65-71`, `opencode/packages/core/src/session/runner/step.ts:331-349`, `frontend/src/App.tsx:1003-1008` | **Backend:** `ModelRetry.policy` retries exponential `2s → 4s → 8s → 10s × 7` (**10 attempts max**, jittered, ~67–101s), honoring `Retry-After` up to 15 min; network-unreachable codes retry up to **1 hour** (30s cap); timeouts cap at **3 retries**; skips `ContextOverflow`, `PayloadTooLarge`, `MediaLimit`, and TLS cert failures. `retry.ts` emits `{ sessionID, assistantMessageID, attempt, at, error }`. **Frontend bug:** `App.tsx:1005` reads `ev.data?.message` (which does NOT exist on the event!), dropping `error` and `at` and rendering only a blind toast `Retrying request (attempt 4)...` with no reason, HTTP status, countdown timer, or Cancel/Switch-model control. | Planned (Phase 2) |
| 4 | **`:online` web search toggle causes `Model unavailable`** | `Screenshot_20261226-004440.jpg`, `004628`, `004655`, `frontend/src/App.tsx:1697-1701` | `handleSelectModel` blindly mutates `parsed.id = "${baseId}:online"` and sends it to `switchSessionModel()`. `opencode` strictly validates `model.id` against registered models — `nararouter/glm-5.3-flash-free:online` does NOT exist in `opencode.json` / `/api/model`, so server returns `Model unavailable`. | Planned (Phase 2) |
| 5 | **`Variant unavailable for nararouter/...: max`** | `Screenshot_20261226-043924.jpg`, `frontend/src/App.tsx:91, 1810-1815` | `App.tsx:1813` falls back to hardcoded `NARAROUTER_EFFORTS = ["none","minimal","low","medium","high","xhigh","max"]` whenever upstream `variants` is empty. When user selects `max` for a model that does not register that variant on the backend (e.g. `glm-5.3-flash-free`), backend rejects it. Also `activeVariant` is not cleared when switching to a model without that variant. | Planned (Phase 2) |
| 6 | **`nararouter/auto/bynara` returns `"The requested model does not exist."`** | `Screenshot_20261226-005832.jpg`, `opencode-runtime/src/freecode-extensions.ts:96, 705, 819-827`, `SettingsScreen.tsx:383`, `CustomProviderDrawer.tsx:88,430` | `freecode-extensions.ts` hardcodes `NARAROUTER_DEFAULT_MODEL = "auto/bynara"` inside `setupNaraRouter()`, even though NaraRouter's live `/v1/models` endpoint does not expose that slug for all keys/tiers. | Planned (Phase 2) |
| 7 | **`nararouter` MCP server stuck at `needs_auth` / `Unauthorized`** | `Screenshot_20261226-004750.jpg`, `opencode-runtime/src/freecode-extensions.ts:845-850`, `opencode/packages/core/src/mcp/client.ts:640` | `setupNaraRouter({ enableMcp: true })` writes `{ type: "remote", url: "https://router.bynara.id/mcp", enabled: true }` with **no `headers`**. `client.ts:640` natively supports `target.config.headers` — we must inject `Authorization: Bearer {env:NARAROUTER_API_KEY}` (after confirming `{env:...}` interpolation in config loader) or runtime-injected header without storing plaintext secrets on disk. | Planned (Phase 2) |
| 8 | **AI still identifies as `"OpenCode"` & errors mention `"OpenCode Go / Console"`** | `Screenshot_20261226-043924.jpg`, `005832`, `004043`, `opencode/packages/core/src/session/runner/prompt/system.txt:1`, `opencode/packages/core/src/session/to-session-error.ts:39,43,80,200` | `system.txt:1` literally reads: `"You are an AI agent running in OpenCode, a coding agent harness."` And `to-session-error.ts` emits `"OpenCode Go"` / `"OpenCode Console"` / `"OpenCode background service"` error copy. | Planned (Phase 2) |
| 9 | **Bootstrap screen shown on warm launches instead of Splash screen** | `Screenshot_20261226-005648_1.jpg`, `frontend/src/App.tsx:1873-1899` | Both first-run bootstrap and warm engine connect render the full 4-step `BootstrapSplash` card (`Environment setup` checklist). Warm launches should show a minimal animated **Logo Splash Screen** that dismisses instantaneously once connected. | Planned (Phase 3) |
| 10 | **`CustomClipboardBar` clipped off left edge + purple native selection handles** | `Screenshot_20261226-011837.jpg`, `frontend/src/components/ui/CustomClipboardBar.tsx:38-41, 155`, `frontend/src/styles/tokens.css:232-241` | `transform: translateX(-50%)` combined with `Math.max(12, clientX)` allows the bar's left half (`x - barWidth/2`) to go negative off-screen on narrow phones. Also `.fc-selectable` keeps `-webkit-touch-callout: default`, allowing OS teardrop selection handles on message text. | Planned (Phase 3) |
| 11 | **Double `FREE-CODE` logo in `SessionDrawer` footer** | `Screenshot_20261226-002937.jpg`, `frontend/src/components/SessionDrawer.tsx:399`, `frontend/src/components/ui/BrandMark.tsx:8` | `<BrandMark size={26} />` defaults `showWordmark = true` right next to the text `"FREE-CODE Workspace"`. | Planned (Phase 3) |
| 12 | **`ModelPickerSheet` clipped filter pills & `"OpenCode"` provider label** | `Screenshot_20261226-001503.jpg`, `frontend/src/components/ModelPickerSheet.tsx:121-162, 179` | Filter pill row lacks sufficient vertical height/padding (`min-h-[40px] py-1 shrink-0`) and header subtitle crowds pills under compact phone viewport. Provider display label `"OpenCode"` leaks instead of remapping to `"FREE-CODE"`. | Planned (Phase 3) |
| 13 | **NaraRouter `HTTP 401` on Test/Discover (already fixed)** | `Screenshot_20261226-002424.jpg` | Resolved in `v1.0.21` (`2ce9462`) via live Keystore→gateway `runtimeKeys` sync + SQLite `credential` table fallback. Re-verify during Phase 2. | ✅ Fixed (`v1.0.21`) |
| 14 | **New Feature: Mermaid Diagram View** | `Screenshot_20261226-020829.jpg`, `020811`, `https://github.com/mermaid-js/mermaid.git` | `MarkdownRenderer.tsx` currently renders `mermaid` code fences as plain syntax-highlighted text. Needs lazy-loaded `mermaid` renderer with top bar (`Source [>_]` vs `Preview [▷]` toggle + Copy + Zoom/Fullscreen). | Planned (Phase 4) |
| 15 | **New Feature: Generative / Intelligent UI (DIL / OpenUI-style)** | `Screenshot_20261226-022302.jpg`, `022249`, `022143`, `022117`, `https://www.openui.com/blog/how-chatgpt-intelligent-ui-works` | No interactive streaming UI runtime inside assistant responses yet. Needs a **safe declarative AST parser + React component registry** (NO `eval`!) supporting sliders, forms, radio cards, tables, charts, maps/coords, folder trees, architecture flow diagrams, and stateful submit callbacks back to chat. | Planned (Phase 5) |
| 16 | **New Feature: Full MCP, Skills & Plugins Marketplace Library** | `Screenshot_20261226-030713.jpg`, `030706`, `030639`, user registry list (MCP/Skills/Plugins) | App lacks searchable live directory discovery across official registries. **Honest engineering note:** hardcoding 10,000+ static URLs into the APK bloats size and immediately rots into dead links. Instead, build a **live cached paginated aggregator** hitting real APIs (Official MCP Registry `GET https://registry.modelcontextprotocol.io/v0/servers`, GitHub repos/trees, curated directory links including Smithery marked *directory-only after Oct 31, 2026*) with safety-review gate before installing any script. | Planned (Phase 6) |
| 17 | **New Feature: Token-Efficiency Defaults & Lean Global `AGENTS.md`** | User config guide, `opencode/packages/schema/src/config/compaction.ts:6-27`, `opencode/packages/schema/src/config/agent.ts:24` | Verified exact schema keys in upstream OpenCode: `compaction.auto`, `compaction.background`, `compaction.keep.tokens`, `compaction.buffer`, and `agents.<name>.steps`. Currently not tuned by default on low-RAM/free-model Android setups, and no lean `<30`-line global `AGENTS.md` is auto-provisioned or editable from UI. | Planned (Phase 7) |
| 18 | **New Real Animated Splash Screen Prototype** | `/storage/emulated/0/Download/ai_studio_code (5).html`, `Screenshot_20261226-005648_1.jpg`, `frontend/src/App.tsx:1873-1899` | Warm launches currently reuse the 4-step `BootstrapSplash` card. Must split strictly into two screens: keep `BootstrapSplash` **only** for first-run/re-bootstrap/error, and implement the exact animated FREE CODE ribbon-logo **Splash Screen** prototype (`logo-aura`, infinite loop lines `#infLoop`, blinking chevron eyes, gradient title, real progress bar, `settlePop` instant dismiss on `sseConnected`). | Planned (Phase 3) |
| 19 | **New Composer / Input Box Area Prototype + Live Queue Tray** | `/storage/emulated/0/Download/ai_studio_code (9).html`, `frontend/src/components/ChatThread.tsx:836` | Current composer lacks: tucked **Queue Tray** (clock-countdown toasts + live spinning running shell commands), live **`@files` / `$skills` / `/commands`** inline autocomplete popover, **`!` direct shell command execution**, **Stop + Send with active queue badge**, and bottom meta-pills (**Environment**, **Permission mode `Full/Ask/Read Only`**, **Git Branch switcher**, **Radial activity spinner**) wired 100% bidirectionally to backend. | Planned (Phase 8) |

---

## 1. Detailed Phased Implementation Plan

### Phase 1 — Critical Stability: Engine Restart & Terminal Core
**Goal:** Eliminate app crash/close on engine restart and make the embedded Linux terminal 100% usable like a native terminal.

1. **Bulletproof `Restart FREE-CODE engine`**
   - Files:
     - `app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt`
     - `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt`
     - `frontend/src/App.tsx`
     - `frontend/src/components/RuntimeControlModal.tsx`
   - Changes:
     - Add `AgentStatus.RESTARTING` enum state (never emit `STOPPED` during intentional restart so UI & notification stay alive seamlessly).
     - Track child PID (`proc.pid()` or shell helper/reflection on API 26–27 fallback) and kill the **process group** cleanly (`kill -TERM -$pid` → wait 2s → `kill -KILL -$pid`) inside `stopProcessOnly()` so orphaned child MCPs/PTYs never hold port or SQLite lock (`SQLITE_BUSY` / `EADDRINUSE`).
     - Wait until previous `activePort` actually binds free (or select a clean new loopback port with retry backoff) before launching the new `node` process.
     - Keep foreground notification mounted throughout `RESTARTING` (never call `stopForeground` on restart) to prevent OEM Android (ColorOS/Realme/Oppo) from killing the process.
     - Wrap `restartAgent()` and `FreeCodeBridge.restartAgentServer()` in strict `try/catch` that logs sanitized errors to `recentLogs` and surfaces a toast instead of crashing the app.
     - In `App.tsx`: on `RESTARTING`, show subtle inline status pill (`Restarting engine...`) and keep current chat visible instead of tearing down to `BootstrapSplash`; automatically increment `sseReconnectTick` and refresh server URL/port once `RUNNING`/`IDLE` arrives.
     - Add global `Thread.setDefaultUncaughtExceptionHandler` note in `FreeCodeApplication.kt` (persisting sanitized last crash trace to internal diagnostics file, zero secrets) so any future native crash is visible directly inside Diagnostics UI.

2. **Fix Embedded Terminal (`bash.bashrc`, Job Control, `terminfo`, Line Wrapping)**
   - Files:
     - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
     - `app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt`
     - `opencode-runtime/src/freecode-extensions.ts` (PTY shell launch check)
     - `frontend/src/components/TerminalDrawer.tsx`
   - Changes:
     - Always pass `TERMINFO="$PREFIX/share/terminfo"` and `TERMINFO_DIRS="$PREFIX/share/terminfo:/system/etc/terminfo"` in `applySandboxEnvironment()`, `freecode.bashrc`, and `OpencodeAgentService` env (fixes `clear` → `terminals database is inaccessible`!).
     - Ensure `BootstrapManager.ensureFreecodeShell()` writes `stty onlcr 2>/dev/null || true` inside `freecode.bashrc` and forces `--noprofile --rcfile "$PREFIX/etc/freecode.bashrc" -i` for interactive sessions AND `--noprofile --norc` for `-c` commands so `/data/data/com.termux/files/usr/etc/bash.bashrc` is **never** probed.
     - Add PTY wrapper verification (`setsid` / controlling TTY setup + `SHELL=$PREFIX/bin/freecode-shell` enforced on every PTY spawn request so bash gets a real controlling tty and process group → fixes `cannot set terminal process group` & `no job control`).
     - In `TerminalDrawer.tsx:219`, change `convertEol: false` → `convertEol: true` (fixes staircase wrapping cleanly across all outputs), sync theme with DZ Ember dark terminal palette, and verify `clear`, `ls --color`, arrow keys, Ctrl+C, and multi-tab resize all work smoothly.
     - Add unit tests verifying `freecode-shell` script flags, `TERMINFO` export, and `TerminalDrawer` `convertEol: true`.

---

### Phase 2 — Provider, Model, `:online`, Variant, MCP Auth, Retry UX & Rebrand
**Goal:** Make model switching, web search, reasoning efforts, MCP auth, error retry feedback, and app identity 100% accurate and synced.

1. **Fix `:online` Web Search Toggle (`Model unavailable`)**
   - Files: `frontend/src/App.tsx`, `opencode-runtime/src/freecode-extensions.ts`, `frontend/src/components/ChatThread.tsx`
   - Changes:
     - Stop blindly appending `:online` to `model.id` inside `App.tsx:1697-1701`.
     - Instead, check whether the provider's live model catalog actually exposes `${baseId}:online`.
       - If `${baseId}:online` exists in the catalog → select it cleanly.
       - Otherwise, for NaraRouter (`nararouter/*`), register/inject the `:online` plugin/request option (or dynamically synthesize the `:online` alias in `opencode.json` model map synced with backend reload only for NaraRouter chat models) OR disable/badge the toggle with a clear tooltip explaining the active model does not support `:online` web search.
     - Ensure bidirectional sync: switching to a non-NaraRouter model cleanly turns off `:online` state without leaving a broken slug in `localStorage`.

2. **Fix `Variant unavailable: max`**
   - Files: `frontend/src/App.tsx:91, 1810-1815`, `opencode-runtime/src/freecode-extensions.ts`
   - Changes:
     - Remove blind fallback `return NARAROUTER_EFFORTS` when `activeModelObj?.variants` is empty on upstream `/api/model`. Show **only** variants actually registered for the selected model!
     - When switching models, automatically validate `activeVariant` against the new model's real variants and reset to `undefined` (default) if unsupported — preventing `Variant unavailable` toasts.

3. **Fix `nararouter/auto/bynara` (`model does not exist`)**
   - Files: `opencode-runtime/src/freecode-extensions.ts:96, 705, 819-827`, `frontend/src/components/SettingsScreen.tsx:383`, `frontend/src/components/CustomProviderDrawer.tsx:88,430`
   - Changes:
     - Remove hardcoded assumption that `auto/bynara` always exists.
     - On `POST /api/experimental/nararouter/setup` (and Sync), discover real live models from `https://router.bynara.id/v1/models` using the active Keystore/runtime key, populate `models` in `opencode.json` with verified live IDs (preferring the first available chat/free model if no user default is saved), and expose a clean default-model picker in Settings.
     - Show clear UI feedback if discovery fails (e.g., invalid key / offline) without inserting a broken placeholder model ID.

4. **Fix `nararouter` MCP Server `needs_auth` / `Unauthorized`**
   - Files: `opencode-runtime/src/freecode-extensions.ts:845-850` (and verify config `{env:...}` interpolation in `opencode/packages/core/src/config/`)
   - Changes:
     - Verify whether `opencode` expands `{env:NARAROUTER_API_KEY}` inside `mcp.servers.nararouter.headers.Authorization`.
       - If yes: configure `headers: { Authorization: "Bearer {env:NARAROUTER_API_KEY}" }` (zero plaintext secret on disk!).
       - If not: inject the Authorization header dynamically at runtime in `opencode-runtime` proxy/env loader without writing plaintext keys to `opencode.json`.
     - Trigger MCP reload when the user saves/rotates/deletes their NaraRouter API key in `ApiKeyVault` so MCP status transitions live from `needs_auth` → `connected`.

5. **Deep Retry UX (`session.retry.scheduled`)**
   - Files: `frontend/src/App.tsx:1003-1008`, `frontend/src/components/ChatThread.tsx` (or new `RetryStatusBanner.tsx`), `frontend/src/sync/opencodeEvents.ts`
   - Changes:
     - Parse the **real** event payload from `opencode/packages/core/src/session/runner/retry.ts:65-71`: `{ sessionID, assistantMessageID, attempt, at, error }`.
     - Render a compact, calm DZ Ember inline retry banner directly in the active chat thread (instead of burying it in ephemeral toasts) showing:
       - Attempt counter (e.g., `Attempt 4 / 10`, or `Network reconnect` / `Timeout retry (X/3)`).
       - Exact decoded reason & HTTP/error type (e.g., `429 Rate Limit`, `Free usage limit reached`, `502 Bad Gateway`, `ENOTFOUND Offline`).
       - Live countdown timer derived from `at - Date.now()` (`Retrying in 8s...`).
       - Two action buttons: **Stop retrying** (aborts current session turn immediately) and **Switch model** (opens `ModelPickerSheet`).
     - Clear retry banner immediately when next chunk starts, session finishes, or user aborts.

6. **Rebrand AI Identity & Error Copy (`OpenCode` → `FREE-CODE`)**
   - Files: `opencode-runtime/build-server.mjs`, `opencode-runtime/src/freecode-extensions.ts`, `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt` (`FREECODE_ENV.md`)
   - Changes:
     - In `opencode-runtime/build-server.mjs` (build-time transform without touching the git submodule!), replace the base system prompt identity line from `system.txt` (`"You are an AI agent running in OpenCode, a coding agent harness."` → `"You are an AI agent running in FREE-CODE, a coding agent harness."`).
     - Add an explicit identity section in `~/.config/opencode/FREECODE_ENV.md` reinforcing: identify as **FREE-CODE** when asked what app/environment you run inside.
     - In `freecode-extensions.ts`, add a safe string sanitizer helper rewriting upstream UI/error copy (`"OpenCode Go"`, `"OpenCode Console"`, `"OpenCode background service"`) → `"FREE-CODE"` equivalents inside JSON/SSE error payloads (while preserving technical config paths like `~/.config/opencode/` and package names so nothing breaks functionally).

---

### Phase 3 — UI Polish & 4 Screenshot Bug Fixes
**Goal:** Resolve every visual defect spotted across the 23 screenshots.

1. **Split Real Animated Splash Screen Prototype vs 4-Step Bootstrap Screen** (`/storage/emulated/0/Download/ai_studio_code (5).html`, `Screenshot_20261226-005648_1.jpg`)
   - Files: `frontend/src/App.tsx:1873-1899`, `frontend/src/components/BootstrapSplash.tsx` (kept strictly for first-run/error), new `frontend/src/components/LaunchSplash.tsx`
   - Changes:
     - **Keep `BootstrapSplash` unchanged in its real role:** show the 4-step checklist card (`Install execution core`, `Provision Node.js & proot`, `Deploy engine`, `Health check`) **ONLY** when `!bootstrap.ready` or `bootstrap.error !== null` or user manually triggers re-bootstrap. NEVER use it as the normal app launch splash screen!
     - **Implement `LaunchSplash.tsx` faithfully from `ai_studio_code (5).html`:**
       - Dark radial canvas (`#171c26 → #0b0c0f`) centered `FREE CODE` ribbon SVG logo (`viewBox="0 0 400 250"`, `#halfA_main`, `#halfA_wing`, `#halfA_chevron`, `#exactLogoMask`, `#lineGlow`).
       - Spinning conic-gradient `.logo-aura`, two wide infinite-loop moving lines (`.loop-line.l1`, `.l2`, `stroke-dasharray: 44 56`, `infiniteGlide 2.4s`), and blinking middle chevron eyes (`naturalBlink 3.8s`).
       - Gradient `"FREE CODE"` title, live `.splash-status` label, and thin 3px `.splash-progress` bar.
       - **Real live engine state (NOT fake 3.4s timer):** map real startup phases (`"Initializing workspace..."` → `"Starting local engine..."` → `"Syncing models & tools..."` → `"Ready"`). The instant `sseConnected` becomes `true`, trigger `.just-completed` (`settlePop`) and fade out immediately into Chat!
       - Respect `prefers-reduced-motion` (disable spin/blink/glide, keep clean static logo + instant progress).

2. **Fix `CustomClipboardBar` Left-Edge Clipping & Native Selection Handles** (`Screenshot_20261226-011837.jpg`)
   - Files: `frontend/src/components/ui/CustomClipboardBar.tsx:38-41, 155`, `frontend/src/styles/tokens.css:232-241`
   - Changes:
     - Measure rendered bar width via ref (`useLayoutEffect`) and clamp `left` to `[halfWidth + 8, window.innerWidth - halfWidth - 8]` (with safe fallback halfWidth = 140 on first paint) so `Cut / Copy / Paste / All` NEVER clips off either screen edge.
     - Keep normal text selection inside `.fc-selectable` message/code blocks, tune `::selection` to DZ Ember peach (`#FFE4D1`), and suppress native Android floating ActionMode menu (`MainActivity.kt` `startActionMode`) cleanly while avoiding jarring OS chrome outside selectable text. Document any OS-level teardrop handle constraint transparently if WebView forces it during active range drag.

3. **Fix Double `FREE-CODE` Logo in `SessionDrawer`** (`Screenshot_20261226-002937.jpg`)
   - File: `frontend/src/components/SessionDrawer.tsx:399`
   - Change: `<BrandMark size={26} />` → `<BrandMark size={26} showWordmark={false} />`.

4. **Fix `ModelPickerSheet` Clipped Filter Pills & Provider Label** (`Screenshot_20261226-001503.jpg`)
   - File: `frontend/src/components/ModelPickerSheet.tsx:121-162, 179`
   - Changes:
     - Give the horizontal filter-pill strip `shrink-0 min-h-[42px] py-1 items-center` with proper gap and bottom margin so pills are never vertically squished/clipped on small phones.
     - Ensure header subtitle (`N live models`) sits comfortably inside `SlideOverDrawer` header spacing with zero overlap.
     - Remap provider display name `"OpenCode"` → `"FREE-CODE"` (UI label only; keep real `providerID` for API calls).

---

### Phase 4 — Mermaid Diagram View (`mermaid-js/mermaid`)
**Goal:** Render ` ```mermaid ` code blocks inline as crisp interactive SVG diagrams with Source/Preview toggle matching `Screenshot_20261226-020829.jpg` & `020811.jpg`.

- **Files:**
  - `frontend/package.json` (add `mermaid` dependency)
  - New: `frontend/src/components/MermaidBlock.tsx`
  - `frontend/src/components/MarkdownRenderer.tsx`
  - `frontend/src/components/ui/Modal.tsx` (optional fullscreen viewer)
- **Design & Technical Details:**
  - **Lazy-load `mermaid`** (`const mermaid = await import("mermaid")`) so main bundle and cold-start speed stay fast on Android WebView!
  - Header bar matching reference screenshots:
    - Left: Mermaid glyph + `"Mermaid"` label (+ diagram type badge if detected, e.g. `flowchart`, `sequence`).
    - Right: **Copy** button + segmented pill toggle **`[>_]` Source** vs **`[▷]` Diagram** + **Expand** (fullscreen zoom/pan modal).
  - **Theme Sync:** Initialize Mermaid with `securityLevel: "strict"` and dynamic DZ Ember theme variables matching current light/dark mode (`#FAF7F2` / `#FFFFFF` / `#E96824` / `#29251F` in light mode; matching dark tokens in dark mode).
  - **Streaming Safety:** While a `mermaid` block is actively streaming (unclosed fence), keep showing clean source code with subtle `"Streaming diagram..."` indicator and only invoke `mermaid.render()` once the closing fence completes (or debounced 400ms after idle) to avoid flickering syntax errors.
  - **Error Fallback:** Invalid Mermaid syntax shows a calm inline caution card with exact parser error line + one-tap switch back to Source code (never throws uncaught errors).
  - **Touch-Safe Container:** Horizontal/vertical pan + pinch/zoom buttons in fullscreen mode with `overscroll-behavior: contain` so chat scrolling never jams.

---

### Phase 5 — Generative / Intelligent UI (DIL / OpenUI-Style Streaming Runtime)
**Goal:** Allow AI responses to mix prose with interactive DZ Ember native components (sliders, forms, radio cards, tables, charts, maps/coords, folder trees, architecture flow nodes) matching `Screenshot_20261226-022302`, `022249`, `022143`, `022117`.

- **Security Architecture (CRITICAL):**
  - Unlike executing arbitrary compiled JS in a sandboxed iframe, FREE-CODE will use a **zero-`eval` declarative AST parser + safe React component registry** rendered directly inside the app's DZ Ember design system (fast, offline-safe, zero XSS risk, zero native stock UI!).
- **Files:**
  - New: `frontend/src/generative/dilParser.ts` (tolerant streaming parser with auto-closing tags for ` ```freecode-ui ` / ` ```dil ` / ` ```openui ` fences)
  - New: `frontend/src/generative/GenerativeUIBlock.tsx` (stateful React reconciler preserving form/slider/radio state across streaming chunks!)
  - New: `frontend/src/generative/components/` (DZ Ember custom widgets — **zero native stock inputs**)
  - `frontend/src/components/MarkdownRenderer.tsx` (route UI fences → `GenerativeUIBlock`)
  - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt` (`FREECODE_ENV.md` short widget spec so models emit valid blocks cleanly)
- **Supported Component Registry:**
  - Layout & Display: `Stack`, `Row`, `Grid`, `Card`/`Box`, `Heading`, `Text`, `Badge`, `Callout`, `Divider`, `Tabs`
  - Interactive Controls (stateful, custom DZ Ember styled): `RadioCards`, `CheckboxGroup`, `Slider` (custom track/thumb), `Toggle` (`CustomSwitch`), `Input`, `Textarea`, `Select` (custom popover), `Form`, `Button`
  - Data & Structure: `Table` (sortable/scrollable), `BarChart` / `LineChart` (pure SVG, crisp on DPI screens), `Progress`, `FolderTree` (expand/collapse), `ArchFlow` (node cards + connectors), `GeoCard`/`MapView` (clean SVG coordinate/pin preview card without leaking API keys)
- **Two-Way Chat Loop:**
  - Action buttons (e.g., `Finalize Configuration →`) serialize the current stateful form/slider/radio values into a clean structured user message and submit it straight into the active chat session!
  - Top bar on each UI block includes **Copy source** + **Source / Interactive** toggle so users can always inspect raw markup.
  - Progressive auto-closing parser ensures partial streaming tags render gracefully without crashing or jumping state.

---

### Phase 6 — Full MCP, Skills & Plugins Marketplace Library
**Goal:** Build a live, searchable, categorized marketplace UI matching `Screenshot_20261226-030713`, `030706`, `030639` covering ALL requested registries with **honest architecture & safety checks**.

> **Honest Engineering Note on "10,000+ links":**
> Hardcoding 10,000 static URLs into the APK would bloat the binary by megabytes and rot into dead/404 links within weeks. Instead, FREE-CODE will integrate a **live, cached, paginated backend aggregator** querying real upstream APIs & indexes dynamically (giving access to thousands of live MCP servers, skills, and plugins with up-to-date metadata, search, versions, and install commands) plus curated directory portals for sites without open JSON APIs.

- **Backend Aggregator (`opencode-runtime/src/freecode-marketplace.ts`, mounted in `freecode-extensions.ts`):**
  - `GET /api/experimental/marketplace/catalog?kind=all|mcp|skill|plugin&q=<query>&cursor=<c>&limit=30`
    - **Live API Source (MCP):** Official MCP Registry `GET https://registry.modelcontextprotocol.io/v0/servers?limit=50&search=<q>&version=latest` (verified live shape `{ servers: [...], metadata: { totalCount, limit, offset } }`).
    - **GitHub Live Indexer (cached TTL 30m in `~/.cache/freecode/marketplace/`):**
      - MCP lists: `punkpeye/awesome-mcp-servers`, `modelcontextprotocol/servers`
      - Skills: `anthropics/skills`, `openai/skills`, `vercel-labs/agent-skills`, `VoltAgent/awesome-agent-skills`, `obra/superpowers`
      - Plugins: `awesome-opencode/awesome-opencode`, `anthropics/claude-plugins-official`, `anthropics/claude-plugins-community`, `github/awesome-copilot`
    - **Curated External Directories (clearly labeled with Browse action & API status):**
      - MCP: Glama (`glama.ai/mcp/servers`), PulseMCP (`pulsemcp.com/servers`), `mcp.so`, `mcpservers.org`, Smithery (`smithery.ai` — explicitly badged **"Directory only (hosted proxy ended Oct 31, 2026)"**).
      - Skills: `skills.sh`, `skillsmp.com`.
      - Plugins: `opencode.ai/docs/ecosystem#plugins`, `opencode.cafe`, Claude Marketplace (`claude.com/marketplace/plugins`).
    - **Compatibility Badges (honest & accurate):**
      - `FREE-CODE Native` (MCP stdio/remote, opencode plugins, `SKILL.md` skills)
      - `Skill/MCP Reusable Only` (for Claude Code / Copilot plugins that don't load directly as native opencode plugins)
  - `POST /api/experimental/marketplace/inspect` — fetches README/package manifest/repo scripts summary BEFORE installing (never runs blind code!).
  - `POST /api/experimental/marketplace/install` — installs approved MCP config / `npx skills add owner/repo` (with absolute `$PREFIX/bin/node` shebang patch!) / plugin entry, then triggers live config reload & emits SSE sync event.
  - `POST /api/experimental/marketplace/uninstall` — removes cleanly and reloads backend.
- **Frontend UI (`frontend/src/components/MarketplaceView.tsx` inside Hub / full-screen Slide-Over Drawer):**
  - Filter tabs: **`All` | `Connectors (MCP)` | `Skills` | `Plugins`** + search bar + compatibility filter chip.
  - Grouped sections matching reference screenshots:
    - **Needs attention** (amber dot, e.g., `needs_auth` → `Reconnect` / `Finish setup`)
    - **Active** (green dot, installed & live with Configure/Disable/Remove)
    - **Discover** (paginated live results from registries with verified/source badge + `Install` / `Inspect` / `Browse Directory`)
  - **Mandatory Security Review Modal** before installing any third-party MCP/skill/plugin: shows source repo/registry URL, exact command/script, requested env vars/API keys, compatibility note, and explicit `Cancel` vs `Install & Trust` buttons.
  - Auto-syncs installed status directly with `WorkspaceHubModal` MCP/Skills/Plugins tabs (100% bidirectional sync).

---

### Phase 7 — Token-Efficiency Defaults & Lean Global `AGENTS.md`
**Goal:** Maximize context headroom and minimize token waste on Android free-tier models — while preserving Code Mode (`execute`) and every existing user config setting.

- **Verified OpenCode Schema Keys:**
  - `compaction.auto` (`boolean`) — `opencode/packages/schema/src/config/compaction.ts:17`
  - `compaction.background` (`boolean`) — `compaction.ts:18`
  - `compaction.keep.tokens` (`NonNegativeInt`) — `compaction.ts:6-8`
  - `compaction.buffer` (`Percent | NonNegativeInt`, e.g. `"20%"`) — `compaction.ts:23`
  - `agents.<name>.steps` (`PositiveInt`) — `opencode/packages/schema/src/config/agent.ts:24`
- **Backend (`OpencodeAgentService.kt` + `opencode-runtime/src/freecode-extensions.ts`):**
  - Non-destructively merge safe defaults into `~/.config/opencode/opencode.json` (ONLY when keys are missing — NEVER overwrite user edits!):
    ```json
    {
      "compaction": {
        "auto": true,
        "background": true,
        "keep": { "tokens": 8000 }
      }
    }
    ```
    Plus default `steps: 30` cap on built-in coding agents (preserving user-customized `steps` values) and optional `agents.compaction.model` field for assigning a cheap/fast summarization model!
  - Explicitly verify Code Mode (`execute`) stays **enabled** (never disabled by defaults).
  - Auto-create a lean (`< 30` lines) global `~/.config/opencode/AGENTS.md` ONLY if not yet created by the user, encoding:
    - Grep/glob before reading; read targeted line ranges, never full-file dumps.
    - Delegate broad multi-file exploration to subagents (summary enters main context).
    - Keep replies crisp & outcome-focused; avoid repeating prior findings.
    - Prefer editing existing files; never dump large logs back into chat.
    - Keep MCP surface lean; suggest starting a fresh session per distinct task.
  - New API endpoints in `freecode-extensions.ts`:
    - `GET/PUT /api/experimental/efficiency` — read/update `compaction` (`auto`, `background`, `keep.tokens`, `buffer`), per-agent `steps`, and `compactionModel` with live config reload.
- **Frontend UI (`SystemInstructionsModal.tsx` & `SettingsScreen.tsx`):**
  - Add a **Token Efficiency** card (100% synced with backend `GET/PUT /api/experimental/efficiency`):
    - Switches for `Auto compaction` & `Background summary`
    - Slider/numeric input for `Keep recent tokens` (default `8000`) & `Max steps per agent` (default `30`)
    - Custom Picker for `Compaction model` (optional cheap/fast model from live catalog)
    - One-tap **"Reset to frugal defaults"** button
  - Add **Global `AGENTS.md` Editor** tab right inside `SystemInstructionsModal.tsx` with live line-count badge (warns gently if `> 30` lines to protect prompt budget!).

---

### Phase 8 — Next-Gen Composer, Live Queue Tray & Meta-Pills (`ai_studio_code (9).html`)
**Goal:** Rebuild the bottom input-box area following `/storage/emulated/0/Download/ai_studio_code (9).html` — restyled to **DZ Ember — Bold Orange Light** tokens (`#FAF7F2` / `#FFFFFF` / `#E96824` / `#29251F` / `#EAE2D9`) and wired **100% bidirectionally** to real FREE-CODE backend APIs (zero demo bar, zero fake arrays!).

- **Files:**
  - `frontend/src/components/ChatThread.tsx` (composer shell integration)
  - New: `frontend/src/components/composer/QueueTray.tsx` (tucked tray + SVG clock timeout icons + running shell rows)
  - New: `frontend/src/components/composer/ComposerCard.tsx` (card + auto-grow textarea + `@`/`$`/`/` autocomplete + `+`/Model/Effort/Stop/Send toolbar)
  - New: `frontend/src/components/composer/ComposerMetaBar.tsx` (Environment / Permission Mode / Git Branch / Radial indicator pills)
  - New: `frontend/src/components/composer/ClockTimeoutIcon.tsx` (draining SVG arc + rotating hand)
  - `frontend/src/App.tsx` (state wiring: running shells/toasts, permission mode, git branch, `!command` execution)
  - `opencode-runtime/src/freecode-extensions.ts` (real backend endpoints for git branch read/switch, `!command` shell exec/kill bridge, and persisted permission mode sync)
- **Exact Features & Bidirectional Wiring:**
  1. **Attached Top Queue Tray (`.queue-tray` tucked behind composer card):**
     - Smooth collapse (`.is-empty`) when no running shells exist; inner list scrolls after 3 items (`max-height: 51px`, hidden scrollbar, `overscroll-behavior: contain`).
     - **Toasts on top** with live **animated SVG clock countdown icon** (`toast-clock` track + draining `stroke-dashoffset` arc + rotating hand), persisted across visibility/tab changes (`localStorage` remaining ms). Regular floating toast remains visible even when the tray is collapsed!
     - **Running shell / bash tool rows below** with green spinner (`.shell-spinner`) driven directly from real live `bash`/`shell` tool calls and `!command` PTY jobs (NO fake `sampleCommands`).
  2. **Main Composer Card (`.composer-card`, DZ Ember styled):**
     - Auto-grow `<textarea>` (keep `font-size: 16px` on Android WebView to prevent zoom-on-focus; compact `11.5–12px` placeholder!).
     - **Inline live autocomplete popover** anchored directly above the card:
       - **`@`** → real workspace files (via backend file listing endpoint)
       - **`$`** → real installed Skills (from backend Skills registry)
       - **`/`** → real dynamic `/commands` (from backend slash-command list)
     - **`!` direct shell command shortcut:** typing `!git status` dispatches directly to the real backend shell/PTY runner (respecting active Permission Mode: `Full` runs immediately, `Ask` opens custom confirmation modal, `Read Only` blocks mutating commands!). Appears live in the Queue Tray and posts result cleanly.
     - **Tight single-row toolbar:**
       - Left: **`+` Attach/Context popover** (`Add file / folder` → `AttachmentSheet`, `Use skill ($)`, `Run shell (!)`), inline **Model selector** (`ModelPickerSheet`), inline **Reasoning Effort selector** (real model variants ONLY — Phase 2 fix!).
       - Right: **Stop square button** (visible when agent turn or shell jobs are active — aborts turn & kills running `!command`s), **Send arrow button** with live **active count badge** (`.queue-badge` showing running shells/queued prompts).
     - Preserves all existing FREE-CODE controls cleanly: attached file/folder chips preview strip, Phase 2 catalog-checked `:online` toggle chip, active agent badge, and live `tok/s` / context HUD!
  3. **Bottom Meta-Pills Bar (`.bottom-bar`):**
     - **Environment pill** (`Local` default; `Remote Sync` / `SSH` if configured — synced live with `RemoteSyncModal`/backend status).
     - **Permission Mode pill** (`Full` amber / `Ask` blue / `Read Only` charcoal) — **REAL backend policy** persisted per session/globally (`PUT /api/experimental/permission-mode`), controlling whether tool calls auto-approve, prompt our custom `PermissionDialog`, or run read-only!
     - **Git Branch pill** (`main` / active branch, pushed right via `margin-left: auto`) — **live from backend** (`GET /api/experimental/git/branches`, `POST /api/experimental/git/checkout` with dirty-tree guard and custom confirmation!).
     - **Radial activity indicator button** (`.radial-btn`) — gently rotates while agent/shells are running; tapping opens quick active-jobs summary / Terminal drawer.
  4. **Zero-Stock-UI & Mobile Safety:**
     - Every popover is a custom React popover (viewport-clamped on small 360px phones, Escape/outside-tap close, full ARIA roles).
     - Remove `.demo-bar` test buttons completely from production UI.
     - Respect `prefers-reduced-motion` on `.shell-spinner`, `.radial-btn.is-running`, and clock hand animation.

---

## 2. Verification & Acceptance Criteria (Must Pass Before Tagging Releases)

- [x] **Phase 1:** Tapping `Restart FREE-CODE engine` transitions smoothly `RESTARTING` → `RUNNING`/`IDLE` with zero app close/crash, zero orphaned processes, zero `EADDRINUSE`/`SQLITE_BUSY`. Terminal runs `clear`, `ls`, `echo $TERMINFO`, `pwd`, arrow keys, Ctrl+C with zero `Permission denied` on `bash.bashrc`, zero `no job control`, and zero staircase wrapping. *(Code + tests complete; verifying CI/APK.)*
- [ ] **Phase 2:** `:online` toggle never sends an unregistered `:online` model ID (`Model unavailable` gone). Reasoning variant selector shows only real model variants (`Variant unavailable: max` gone) and clears on model switch. NaraRouter setup discovers real live models (no broken `auto/bynara` fallback). NaraRouter MCP authenticates cleanly with zero plaintext key written to `opencode.json`. `session.retry.scheduled` shows exact error reason, attempt counter, live countdown timer, **Stop retrying**, and **Switch model**. AI identifies as `FREE-CODE` (system prompt override verified) and error text sanitizes `"OpenCode Go/Console"`.
- [ ] **Phase 3:** Warm launch renders exact `LaunchSplash` prototype (`ai_studio_code (5).html` ribbon SVG, spinning aura, glide loops, blinking eyes, gradient title, real startup status) and dismisses instantaneously on `sseConnected`; 4-step `BootstrapSplash` appears **only** on first-run/re-bootstrap/error. `CustomClipboardBar` stays strictly inside screen bounds on 360px/390px phones. `SessionDrawer` shows a single `FREE-CODE` logo. `ModelPickerSheet` pills render unclipped with `"FREE-CODE"` display label.
- [ ] **Phase 4:** ` ```mermaid ` fences stream safely, toggle cleanly between Source & Rendered SVG with DZ Ember theme, copy source, open fullscreen pan/zoom modal, and recover gracefully from syntax errors.
- [ ] **Phase 5:** ` ```freecode-ui ` / ` ```dil ` blocks render interactive custom DZ Ember widgets (sliders, radios, forms, tables, charts, folder trees, arch nodes) with zero `eval()`, preserve state during streaming, and submit selections back to chat.
- [ ] **Phase 6:** Marketplace drawer searches live Official MCP Registry API + GitHub indexes with `All | Connectors (MCP) | Skills | Plugins` tabs, `Needs attention` / `Active` / `Discover` sections, Smithery directory-only note, compatibility badges, and mandatory Security Review modal before any install.
- [ ] **Phase 7:** `opencode.json` gets non-destructive `compaction` (`auto: true`, `background: true`, `keep: { tokens: 8000 }`) + `steps: 30` defaults + lean `<30`-line `AGENTS.md`, both editable live from Settings/Instructions UI with full bidirectional sync.
- [ ] **Phase 8:** New composer matches `ai_studio_code (9).html` layout & behaviors restyled in DZ Ember: tucked Queue Tray shows persisted clock-countdown toasts + live spinning running shells (scrolling after 3 items, hidden scrollbar); `@files`/`$skills`/`/commands` autocomplete loads real backend items; `!cmd` runs real shell commands honoring `Full`/`Ask`/`Read Only` Permission Mode pill; Git Branch pill reads/switches live repo branches; Stop button + Send queue badge + Radial spinner reflect live running state; zero `.demo-bar` buttons, zero native stock chrome, `font-size: 16px` input zoom guard intact.
- [ ] **Quality Gates (every release):**
  - `node node_modules/vitest/vitest.mjs run` — all tests green (including zero native stock chrome & `noValidate` DOM audit).
  - `node node_modules/vite/bin/vite.js build` — clean build.
  - Zero plaintext API keys in `opencode.json` or logs.
  - GitHub Actions workflow **4/4 jobs GREEN** + complete `## What's Changed` changelog attached to GitHub Release.
