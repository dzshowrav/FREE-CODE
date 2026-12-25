# FREE-CODE v2 — Ultimate Root-Cause Analysis & Bulletproof Upgrade Plan (`next2.md`)

> **PERMANENT HARD RULE (Bidirectional 100% Full Sync):**
> Frontend MUST be 100% synced & connected with backend, AND backend MUST be 100% synced & connected with frontend.
> - Anything added/updated on **frontend** MUST have matching real controls, persistence, API/endpoint, and live events on **backend**.
> - Anything added/updated on **backend** MUST have matching UI/UX, CRUD controls, live SSE/WS subscription, and visual feedback on **frontend**.
> - Every single dot, status, count, list, rule, agent, provider, model, token, and file change MUST update live with zero manual reload.

> **Evidence Base:** All 31 latest screenshots in `/storage/emulated/0/Pictures/Screenshot/`, prototype `/storage/emulated/0/Download/freecode-ui-prototype.html`, `Screenshot_20261225-151514.jpg`, `Screenshot_20261225-175039.jpg`, `Screenshot_20261225-190328.jpg`, `Screenshot_20261225-145458.jpg`, `Screenshot_20261225-145611.jpg`, `Screenshot_20261225-134158.jpg`, `Screenshot_20261225-112328.jpg`, `Screenshot_20261225-112900.jpg`, `Screenshot_20261225-192333.jpg`, `Screenshot_20261225-193154.jpg`, and direct source inspection of `frontend/`, `opencode/`, `opencode-runtime/`, and `app/`.

---

## 0. Master Root-Cause Registry (Every Issue Verified in Code)

| # | Issue Reported / Screenshot | Verified Root Cause (Exact File & Line) | Severity | Phase |
|---|---|---|---|---|
| 1 | **MCP Add fails with `HTTP 415: Unsupported content-type: text/plain`** (`Screenshot_20261225-145458.jpg`) | `opencodeClient.ts:615-626` `writeFileText()` sends `Content-Type: text/plain; charset=utf-8` to `POST /api/experimental/fs/write`, which declares `HttpApiSchema.asUint8Array()` in `opencode/packages/protocol/src/groups/fs.ts:86` — it requires **`application/octet-stream`** with binary `Uint8Array` body! (`createBlob` should also enforce `application/octet-stream` when server rejects text/plain.) | CRITICAL | P1 |
| 2 | **Terminal prints `/data/data/dev.freecode.app/files/usr/bin/bash: /data/data/com.termux/files/usr/etc/profile: Permission denied`** (`Screenshot_20261225-134158.jpg`) | `opencode/packages/core/src/pty.ts:182` appends `"-l"` (`ShellSelect.login(command)`). The Termux-compiled `bash` binary with `-l` hardcodes `/data/data/com.termux/files/usr/etc/profile`, triggering `EACCES` under `dev.freecode.app` UID. | CRITICAL | P1 |
| 3 | **Model Picker list does NOT scroll** (`Screenshot_20261225-112328.jpg`) | `ModelPickerSheet.tsx:93` wraps `<div role="listbox" className="fc-scroll flex-1 ...">` inside `<div className="space-y-3 pb-1">` (missing `flex flex-col flex-1 min-h-0 overflow-hidden`), nested inside `FullScreenView.tsx:84` which ALSO has `fc-scroll`. Two competing scroll containers without `min-h-0` lock vertical scrolling on Android WebView. | HIGH | P1 |
| 4 | **Delete failed raw `HTTP 404: SessionNotFoundError`** (`Screenshot_20261225-112900.jpg`) | `App.tsx:1256-1261` calls `deleteSession(id)` and shows raw JSON error on 404 instead of pruning stale/already-deleted sessions locally and showing clean friendly feedback. | MEDIUM | P1 |
| 5 | **No Delete button on User messages & AI responses** | `ChatThread.tsx` only renders `Edit/Copy/Undo` (user) and `Copy/Fork/Undo` (assistant). Backend `session.ts` has `session.revert.stage/commit` + `session.delete`, but NO single-message delete endpoint (`DELETE /api/session/:sessionID/message/:messageID`). | HIGH | P2 |
| 6 | **Undo does NOT undo instantly (only stages until next message)** (`Screenshot_20261225-173520.jpg`) | `App.tsx:1455-1462` only calls `stageSessionRevert()` without showing a custom Caution Confirm dialog or calling `commitSessionRevert()`. Note: user likes the top `Redo` banner for staged reverts — keep staged Redo banner clearly supported while offering **Instant Undo** with custom caution confirmation dialog (and optional "Stage with Redo" vs "Undo Now"). | HIGH | P2 |
| 7 | **AI Auto-Scroll broken + missing smart Scroll-to-Bottom `↓` button** (`Screenshot_20261225-190328.jpg`) | `ChatThread.tsx:134-136` runs `scrollIntoView({ behavior: "smooth" })` only on `[messages.length, running]`, ignoring streaming deltas. It never pauses on user touch drag, and has no semi-transparent circular `↓` button that hides while scrolling or at bottom and reappears once scroll stops while away from bottom. | HIGH | P2 |
| 8 | **Token Usage / Performance Indicator not live/realtime** (`Screenshot_20261225-175125.jpg`) | `App.tsx:1722` `useMemo` only recomputes from finalized `messages` / `contextUsage` (not on streaming `session.text.delta`, `session.reasoning.delta`, `session.tool.input.delta`, `session.step.streamed`). Needs live streaming delta estimation + `tok/s` + instant sync on `session.usage.recorded`/`updated`. | HIGH | P2 |
| 9 | **Sidebar shows 10 sticky footer items squishing sessions list** (`Screenshot_20261225-134433.jpg`) | `SessionDrawer.tsx:273-388` renders all 10 nav buttons permanently docked. Prototype (`/storage/emulated/0/Download/freecode-ui-prototype.html:50-57,71-72,138-139`) replaces them with a **single bottom trigger** that rolls up a smooth CSS grid-row `0fr -> 1fr` "shop shutter" menu with compact row gaps (`40px` items, tight vertical spacing) and auto-collapses when sidebar closes. | HIGH | P3 |
| 10 | **Conversation card sticky-track scroll behavior doesn't match prototype** | Prototype (`freecode-ui-prototype.html:20-36,87-116`) uses `.track` + `position: sticky; top: var(--top)` card headers + `.view { overflow: clip; max-height: calc(100svh - var(--top) - 130px) }` + `measure()` / `update()` translating `.body` smoothly via `translateY(-moved px)` as the user scrolls past tall open tool/diff/markdown cards — keeping horizontal code/row swipes 100% unobstructed. | HIGH | P3 |
| 11 | **Heavy modal-centric UX instead of dynamic Slide-Over Drawers** | Secondary pages currently open abruptly as centered `<Modal>` or `<FullScreenView>`. Convert multi-page secondary surfaces into smooth **Slide-Over Drawers** (full-height right slide-in on tablet/desktop & full-width smooth slide-over on phone) and keep compact inline selectors as collapsible dropdowns. | MEDIUM | P3 |
| 12 | **No Add/Edit/Delete/Update for Agents; Agents/MCP/Skills/Tools/Commands/Plugins dynamic sync gaps** (`Screenshot_20261225-145611.jpg`, `115312`, `114819`) | Backend `agent.ts` only exposes read-only `GET /api/agent` & `GET /api/agent/:id`. Custom agents live in `opencode.json` (`agents` map) and `~/.config/opencode/agents/*.md` — **no CRUD API existed**. Same for **Saved Rules**: `permission.saved` only had `GET/PATCH/DELETE`, **no `POST /api/permission/saved` create route**! Also `syncMcpJsonConfigs()` showed `"No new MCP entries found"` because `writeFileText` failed 415 and `~/.config/opencode/opencode.json` vs `mcp.json` discovery missed updates. | CRITICAL | P4 |
| 13 | **NaraRouter (`https://router.bynara.id`) & Custom Provider Gateway missing** (`Screenshot_20261225-190328.jpg`) | Neither backend default catalog nor frontend Settings has first-class **NaraRouter** preset (`https://router.bynara.id/v1`, MCP `https://router.bynara.id/mcp`, `:online` web search toggle, reasoning efforts `none/minimal/low/medium/high/xhigh/max`, Audio `/v1/audio/models`) nor a generic **Custom Provider Gateway** builder (Name, Base URL, API Key, Protocol: OpenAI Chat / OpenAI Responses / Anthropic Messages, Headers, Model IDs + auto-fetch `/models`). | HIGH | P5 |
| 14 | **Theme not DZ Ember — Bold Orange Light (Day Mode default)** (`Screenshot_20261225-151514.jpg`) | Current `tokens.css` defaults to teal/green dark/light theme instead of exact **DZ Ember — Bold Orange Light** (`#FAF7F2`, `#F3EEE6`, `#FFFFFF`, `#E96824`, `#C94F16`, `#FFF0E5`, `#FFE4D1`, `#29251F`, etc.) with **Light / Day Mode as default** and full typography scale (`Inter` + `Roboto Mono` `.ttf` local fonts!). | HIGH | P6 |
| 15 | **Splash screen does NOT auto-dismiss immediately on Connected** (`Screenshot_20261225-144348.jpg`, `144414.jpg`) | App shows amber `Running` -> green `Connected` in header after splash ends or lingers during boot. Add crisp logo-animated splash overlay that **dismisses instantly** the moment connection status becomes `Connected` (with safety fallback only on real error). | MEDIUM | P6 |
| 16 | **Android stock text-selection handles & floating menu appear** (`Screenshot_20261225-175039.jpg`) | Purple Android teardrop handle + floating `Paste / Select all / ⋮` system `ActionMode` menu appears inside WebView input (`<textarea>`/`<input>`)! Also stock focus outlines / tap flash / scrollbars need total suppression. Requires Kotlin `WebView` `onActionModeStarted` override + custom FREE-CODE floating clipboard toolbar (`Cut / Copy / Paste / Select all`) for editable inputs and chrome suppression everywhere else. | HIGH | P6 |
| 17 | **Visible `OpenCode` & `Termux` branding leaks across UI & commands** (`Screenshot_20261225-192333.jpg`, `145458`, `115312`) | 20+ UI strings still say `OpenCode`, `opencode`, `Termux`, `/OpenCode`, `/Report ... open...`. Rebrand every visible label, modal title, toast, subtitle, slash command display/filter, splash step, terminal banner, and settings description to **FREE-CODE**! | MEDIUM | P6 |
| 18 | **Terminal not full-page / truly live interactive like Termux** (`Screenshot_20261225-215957`–`220249`, `134158`) | Current `RuntimeControlModal.tsx` puts PTY inside a cramped card box with a plain `<input>` line sender (no VT100/ANSI emulation, no `ESC/CTRL/ALT/HOME/END/PGUP/PGDN/TAB` extra-keys bar, no full-screen mode, no multi-session `[1][2]` switcher, no custom FREE-CODE Terminal Settings: Log Level, Key Logging, Error/Crash Notifications, Soft Keyboard Enabled, Soft Keyboard Only If No Hardware, Margin Adjustment). | HIGH | P7 |

---

## 1. Phase-by-Phase Execution Plan

### Phase 1 — Critical Bug Fixes & Zero-415 / Zero-EACCES Foundation (COMPLETED)
- [x] **Fix `HTTP 415` on `POST /api/experimental/fs/write`** (`frontend/src/api/opencodeClient.ts:615-626`):
  - Encode string content via `new TextEncoder().encode(content)` and send `Content-Type: application/octet-stream` (matching `HttpApiSchema.asUint8Array()` in `opencode/packages/protocol/src/groups/fs.ts:86`).
  - Also audit `createBlob()` so raw binary uploads default to `application/octet-stream` when MIME is empty or `text/plain`.
  - Add Vitest regression test asserting `writeFileText()` sends `Content-Type: application/octet-stream` and `Uint8Array` body.
- [x] **Fix Terminal `bash: /data/data/com.termux/files/usr/etc/profile: Permission denied`**:
  - In `opencode-runtime/src/freecode-entry.ts` / PTY wrapper (and `opencode/packages/core/src/pty.ts:182` patch or env wrapper `SHELL=$PREFIX/bin/freecode-shell`):
    - Create `$PREFIX/bin/freecode-shell` inside `BootstrapManager.kt` that strips `-l` / `--login` and executes:
      `exec "$PREFIX/bin/bash" --noprofile --rcfile "$PREFIX/etc/freecode.bashrc" "$@"`
    - Generate `$PREFIX/etc/freecode.bashrc` with clean `PS1='freecode:\w \$ '`, `PREFIX`, `HOME`, `PATH`, `TMPDIR`, `OPENSSL_CONF`, zero `com.termux` references, and a clean **"Welcome to FREE-CODE Terminal"** banner (no "Termux" name!).
    - Set `ENV=$PREFIX/etc/freecode.bashrc`, `BASH_ENV=$PREFIX/etc/freecode.bashrc`, and `SHELL=$PREFIX/bin/freecode-shell` in `OpencodeAgentService.kt` + `BootstrapManager.applySandboxEnvironment()`.
- [x] **Fix `ModelPickerSheet` scroll lock** (`ModelPickerSheet.tsx` + `FullScreenView.tsx`):
  - Make `FullScreenView` accept a `scrollable?: boolean` prop (default `true`; `false` when child owns its own pinned header + scroll body!).
  - In `ModelPickerSheet.tsx`, change root container to `flex flex-col h-full min-h-0 overflow-hidden`: keep search input & provider pills `shrink-0`, and make `<div role="listbox" className="fc-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1.5 pr-0.5">` the **single** scroll container with `touch-action: pan-y`.
- [x] **Fix stale session 404 delete toast** (`App.tsx:1256-1275`):
  - When `DELETE /api/session/:id` returns `404` / `SessionNotFoundError`, gracefully remove from local `sessions` state, refresh `listSessions()`, and display `"Removed stale session"` instead of raw JSON.

### Phase 2 — Conversation Thread CRUD, Instant Undo, Smart Auto-Scroll & Live Token HUD
- [ ] **Bidirectional Single-Message Delete (User & AI responses)**:
  - **Backend (`opencode-runtime/src/freecode-entry.ts` / SQLite session store proxy endpoint):** Add `DELETE /api/experimental/session/:sessionID/message/:messageID` (deletes message row + emits `session.message.content.updated` / `session.deleted` or new `session.message.deleted` SSE event so all connected clients stay 100% synced!).
  - **API Client (`opencodeClient.ts`):** Add `deleteSessionMessage(sessionId, messageId)`.
  - **Frontend (`ChatThread.tsx` + `App.tsx`):** Add custom `Delete` icon/button on BOTH user messages and AI responses, opening a custom **Caution Confirm Modal** (`ConfirmDeleteModal`, zero `window.confirm()`). On confirm, delete on backend, update live via SSE + state sync.
- [ ] **Instant Undo with Custom Caution Confirmation (Keep Staged Redo Banner!)**:
  - Clicking **Undo** on any user or AI message opens a custom **Caution Modal**:
    - Primary destructive action: **"Undo now"** → calls `stageSessionRevert(sid, targetId, true)` **AND** immediately `commitSessionRevert(sid)` so the message/turn disappears immediately from backend & frontend!
    - Secondary safe action: **"Undo (keep Redo option)"** → calls `stageSessionRevert(sid, targetId, true)` so the top `Reverted turn staged — send a new message or restore` + `Redo` button (`Screenshot_20261225-173520.jpg`) stays available!
  - Fix backend/frontend sync so session list, context usage, diff panel, and message list all refresh immediately in both modes.
- [ ] **Smart Auto-Scroll to Bottom + Floating Circular `↓` Button** (`ChatThread.tsx`, reference `Screenshot_20261225-190328.jpg`):
  - Track `autoScrollRef` (default `true`), `isAtBottom` (`scrollHeight - scrollTop - clientHeight < 48`), and `isUserScrolling` (debounced `180ms` after scroll stops).
  - While AI streams (`running` or any delta/tool update), auto-scroll smoothly/instantly to bottom **only when `autoScrollRef.current === true`**.
  - On user touch drag (`onTouchStart` / `onWheel` / scroll-up beyond threshold): immediately set `autoScrollRef.current = false`.
  - Floating semi-transparent circular **`↓` Scroll-to-Bottom button**:
    - Positioned bottom-right above the composer (warm translucent DZ Ember glass styling, `44dp` target).
    - **Hidden** when at bottom.
    - **Hidden** while actively dragging/scrolling (`isUserScrolling === true`).
    - **Appears** when scroll stops and `!isAtBottom`.
    - On tap: smoothly scrolls to very bottom, re-enables `autoScrollRef.current = true`, and hides itself!
- [ ] **Real-Time Live Token Usage & Performance Indicator** (`App.tsx` + `ChatThread.tsx`):
  - Track live streaming token estimate (`deltaChars / 4` updated via `requestAnimationFrame` / 100ms throttle) during `session.text.delta`, `session.reasoning.delta`, `session.tool.input.delta`, and `session.step.streamed`, PLUS live generation speed (`tok/s` from first-token timestamp).
  - Reconcile immediately to exact server counts on `session.usage.recorded`, `session.usage.updated`, and `session.step.ended`.
  - Keep bottom-right Token HUD pill live-ticking (`12.4k/128k · 10% · 42 tok/s · $0.012`) with zero stale lag!

### Phase 3 — Prototype Shop-Shutter Sidebar, Sticky-Track Cards & Slide-Over Drawers
- [ ] **Shop-Shutter Collapsible Footer Menu in Sidebar** (`SessionDrawer.tsx`, exact behavior from `/storage/emulated/0/Download/freecode-ui-prototype.html`):
  - Remove the 10 permanent sticky footer rows that crush the session list (`Screenshot_20261225-134433.jpg`).
  - Show **ONE single bottom trigger button** (styled like a sleek user/workspace trigger with avatar/logo mark, label e.g. `FREE-CODE Workspace` + animated chevron `▲`).
  - Clicking toggles `.shutter` CSS grid transition `grid-template-rows: 0fr -> 1fr` (`350ms cubic-bezier(.3,.8,.3,1)`), rolling the compact menu (`height: 40px` items, tight gap) **upward in place** over the bottom of the drawer.
  - Auto-collapses when the sidebar closes; respects `prefers-reduced-motion`; `inert` + `aria-expanded` + `aria-controls` for accessibility.
- [ ] **Dynamic Slide-Over Drawers Across the App**:
  - Build reusable `SlideOverDrawer.tsx` (smooth right-to-left slide-in with backdrop scrim, swipe-to-dismiss gesture on phone, `Escape` / Android Back handler, `100dvh` safe-area aware, DZ Ember surface).
  - Convert separate-page secondary screens (`WorkspaceHubModal`, `ArtifactPanel`, `DevToolsModal`, `SecurityCredentialsModal`, `SessionInspectorModal`, `StudioMediaModal`, `RemoteSyncModal`, `SystemInstructionsModal`, `ModelPickerSheet`, `SettingsScreen`) into **Slide-Over Drawers** where a separate page is needed; use compact **collapsible inline dropdowns** for quick controls (reasoning effort, variant, small filters) inside existing surfaces!
- [ ] **Prototype Sticky-Track Conversation Card Scrolling** (`ChatThread.tsx` + `ToolCallCard.tsx` + `MarkdownRenderer.tsx`, exact mechanics from `freecode-ui-prototype.html:20-36,87-116`):
  - Keep **our DZ Ember design**, adopt the **prototype scroll mechanics**:
    - Every expandable tool call / diff / tall markdown code block wraps in a `.fc-card-track` container.
    - Its inner `.fc-card` is `position: sticky; top: var(--fc-header-height)`.
    - Its `.fc-card-view` uses `overflow: clip; max-height: calc(100svh - var(--fc-header-height) - 130px)`.
    - On thread scroll (`requestAnimationFrame`, passive listener), compute `moved = clamp(0, stickyTop - trackRect.top, distance)` and apply `transform: translateY(${-moved}px)` to `.fc-card-body` so tall expanded cards glide through naturally while their header stays pinned right under the top bar!
    - When collapsing an expanded card whose top scrolled above the header, instantly scroll back to align cleanly (`gap < 0`).
    - Horizontal code/diff/file strips use `overflow-x: auto; overflow-y: hidden` so sideways swipes NEVER fight vertical scrolling!

### Phase 4 — Full Bidirectional CRUD for Agents, Saved Rules & 100% Live Capabilities Sync
- [ ] **Agents Full CRUD (Backend + Frontend 100% Synced)**:
  - **Backend (`opencode-runtime/src/freecode-entry.ts`):** Add REST endpoints syncing with `~/.config/opencode/opencode.json` `agents` map + live reload (`/api/location/reload`) + emitting `agent.updated`:
    - `POST /api/experimental/agent` (create custom agent: `id`, `name`, `description`, `mode: "primary"|"subagent"`, `model`, `prompt`, `permissions`)
    - `PATCH /api/experimental/agent/:agentID` (edit/update agent)
    - `DELETE /api/experimental/agent/:agentID` (delete custom agent; protect built-in system agents from accidental delete or allow override reset)
  - **Frontend (`opencodeClient.ts` + `WorkspaceHubModal.tsx` Agents tab):** Add **+ New Agent**, **Edit**, **Delete**, **Duplicate**, **Set Active**, and live `@mention` — instant updates on `agent.updated` SSE!
- [ ] **Saved Rules Full CRUD (Backend + Frontend 100% Synced)**:
  - **Backend (`opencode-runtime/src/freecode-entry.ts`):** Add `POST /api/permission/saved` (missing today — only `GET/PATCH/DELETE` existed!) writing directly into the permission saved store + emitting `session.permissions` / `config.updated`.
  - **Frontend (`SecurityCredentialsModal.tsx` Saved Rules tab):** Add **+ New Rule** form (action: `shell`/`read`/`write`/`edit`/`external_directory`/`mcp`/custom, resource glob pattern, effect: `allow`/`ask`/`deny`, project scope), inline **Edit** (action + resource), **Delete** with caution confirmation, and instant live refresh!
- [ ] **Audit & Guarantee 100% Dynamic Backend Loading for ALL 6 Registries**:
  - **Agents** (`/api/agent` + `agent.updated`)
  - **MCP Servers & Resources** (`/api/mcp` + `/api/mcp/resource` + `mcp.status.changed`, `mcp.tools.changed`, `mcp.resources.changed`) — fix `HTTP 415` bug so UI add/edit/remove & `mcp.json` / `.mcp.json` scan persist and connect cleanly every time!
  - **Skills** (`/api/skill` + `skill.updated`) — show workspace + global skills with file inspector & `/skill` run trigger.
  - **Tools** (`/api/experimental/session/:id/context/raw?includePrompt=true` **PLUS** backend fallback endpoint `GET /api/experimental/tools` returning full registered built-in + plugin + MCP tool list even before the first message in a brand-new session!) — fixes "tools list empty on new session"!
  - **Slash `/commands`** (`/api/command` + `command.updated`) — live reload, sanitize/rebrand any `OpenCode` labels/descriptions.
  - **Plugins** (`/api/plugin` + `plugin.updated`) — live enable/install/update/check, error state surfacing, zero stale cache.

### Phase 5 — NaraRouter (`router.bynara.id`) & Custom Provider Gateway System
- [ ] **NaraRouter First-Class Provider Preset** (Verified from search + `Screenshot_20261225-190328.jpg`):
  - **Base URL:** `https://router.bynara.id/v1`
  - **API Key format:** `sk-nry-...` (stored securely in Android Keystore `ApiKeyVault` + synced to backend credentials).
  - **Supported Protocols:**
    - OpenAI Chat Completions: `/v1/chat/completions`
    - OpenAI Responses: `/v1/responses`
    - Anthropic Messages: `/v1/messages`
    - Embeddings: `/v1/embeddings`
    - Audio models: `/v1/audio/models`
  - **Optional Built-in MCP Server toggle:** `https://router.bynara.id/mcp` (1-tap connect/disconnect in MCP Hub & Settings!).
  - **Model Capabilities:**
    - Auto routing slug: `auto/bynara` + live `/v1/models` sync (never hardcoded!).
    - Web search toggle: appends `:online` suffix to selected model ID when enabled.
    - Reasoning effort selector (custom collapsible pill dropdown): `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`.
  - **Backend wiring:** Auto-register `nararouter` provider entry in `~/.config/opencode/opencode.json` + `freecode-entry.ts` when key is saved in `ApiKeyVault` (`NARAROUTER_API_KEY`), trigger `/api/location/reload`, emit `provider.updated` & `model.updated`.
- [ ] **Custom Provider Gateway System (Backend + Frontend 100% Synced)**:
  - **Backend:** Add `POST /api/experimental/provider/custom`, `PATCH /api/experimental/provider/custom/:id`, `DELETE /api/experimental/provider/custom/:id`, and `POST /api/experimental/provider/custom/discover` (fetches `{baseUrl}/models` server-side with Bearer key to avoid WebView CORS and returns live model IDs!). Persists cleanly to `~/.config/opencode/opencode.json` (`providers` map) while storing secrets in Android Keystore `ApiKeyVault` (never plain-logged!).
  - **Frontend (`SettingsScreen.tsx` & `SecurityCredentialsModal.tsx`):** Sleek **"Add Custom Provider / Gateway"** Slide-Over form:
    - Provider ID / Display Name
    - Protocol Selector (custom pill control): `OpenAI Chat` | `OpenAI Responses` | `Anthropic Messages`
    - Base URL (e.g. `https://router.bynara.id/v1`, Ollama, LiteLLM, vLLM, Groq, OpenRouter, etc.)
    - API Key (Keystore-backed, masked input with show/hide toggle)
    - Optional Custom Headers (key/value rows)
    - **"Fetch Live Models"** button (auto-populates discovered models + manual model ID add/remove)
    - Full **Edit / Test Connection / Delete** CRUD with live sync into `ModelPickerSheet`!

### Phase 6 — DZ Ember Bold Orange Light Theme, Local Typography, Auto-Dismiss Splash, Complete Custom Input Chrome & FREE-CODE Rebrand
- [ ] **DZ Ember — Bold Orange Light Theme (DEFAULT = Day / Light Mode!)**:
  - Update `frontend/src/styles/tokens.css` so `:root` (default) uses **100% exact DZ Ember tokens**:
    - `--bg-primary: #FAF7F2`, `--bg-secondary: #F5F0E8`, `--bg-sidebar: #F3EEE6`, `--bg-elevated: #FFFFFF`, `--bg-card: #FFFFFF`
    - `--orange-50: #FFF5ED`, `--orange-100: #FFF0E5`, `--orange-200: #FFE4D1`, `--orange-300: #FFB47D`, `--orange-400: #F47B32`, `--orange-500: #E96824`, `--orange-600: #D65A1C`, `--orange-700: #C94F16`, `--orange-800: #B94412`
    - `--text-primary: #29251F`, `--text-secondary: #756D64`, `--text-muted: #A69B90`, `--text-inverse: #FFFFFF`, `--text-link: #D65A1C`
    - `--border: #EAE2D9`, `--border-strong: #DCD0C3`, `--border-focus: #E96824`, `--input-bg: #FFFFFF`, `--input-border: #E8DED3`
    - `--success: #39845B`, `--warning: #D69A32`, `--error: #C94B43`, `--info: #527EAB`
    - Exact shadows (`--shadow-sm/md/lg`) and radii (`8/12/16/22/9999px`), smooth `50-150ms` transitions.
  - Component styling matching `Screenshot_20261225-151514.jpg`: bold `#E96824` primary button with `#FFFFFF` text, pale peach `#FFF0E5` secondary button with `#C94F16` text, white `#FFFFFF` bordered inputs with `#E96824` focus ring, selected nav `#FFF0E5`/`#FFE4D1` with orange icon/text, subtle warm notification toasts.
  - Set **Light / Day Mode** as default in `App.tsx` (sync Android `statusBarColor` = `#FAF7F2`, `navigationBarColor` = `#FAF7F2`, dark system bar icons via `setSystemBarTheme("light")`).
  - Keep optional Dark Mode variant harmoniously adapted to Ember Charcoal (`#1A1612` / `#E96824`).
- [ ] **Complete Typography Fonts & Exact Scale**:
  - Bundle local `.ttf`/`.woff2` fonts in `frontend/public/fonts/` (no external CDN failure offline!):
    - `Inter` (Regular 400, Medium 500, SemiBold 600, Bold 700) for Main UI, Headings, Chat content.
    - `Roboto Mono` (`roboto_mono.ttf` 400, `roboto_mono_medium.ttf` 500, `roboto_mono_semibold.ttf` 600, `roboto_mono_bold.ttf` 700) for Code editor, diffs, inline code, metadata, and Terminal output!
  - Apply exact typography scale tokens:
    - App branding `22px/700`, Screen title `20px/700`, Section heading `17px/600`, Chat message `14px/400`, Body `14px/400`, Navigation `13px/500`, Button `13px/600`, Input `14px/400`, Menu item `13px/500`, Caption `12px/400`, Metadata `11px/400`, Terminal output `13px/400`.
- [ ] **Animated Logo Splash Screen — Instant Dismiss on `Connected`**:
  - Render `InfinityBrandLogo` animation during bootstrap & server connection (`starting` / `running`).
  - **Dismiss immediately** (fast fade `120ms` or instant) the exact moment SSE + `/api/info` status turns **`Connected`** — zero artificial timer delay! (If error occurs, stay visible with Retry & diagnostics.)
- [ ] **Eliminate Android Native Stock Selection Handles / Floating Menu & Tap Flash** (`Screenshot_20261225-175039.jpg`):
  - **Android Host (`MainActivity.kt` / custom `FreeCodeWebView`):**
    - Override `startActionMode()` on custom `WebView` subclass to suppress the stock Android floating `Paste / Select all / ⋮` popup bar (return empty/noop `ActionMode` for editable WebView chrome unless explicitly opted in).
    - Inject CSS `caret-color: #E96824`, `::selection { background: #FFE4D1; color: #29251F }`, `-webkit-tap-highlight-color: transparent`, custom `touch-callout: none` on UI chrome.
    - Provide custom **FREE-CODE Clipboard Pill Toolbar** (`Cut / Copy / Paste / Select all`) positioned cleanly above the focused composer/input on long-press using `nativeBridge.readClipboard()` / `writeClipboard()` (Android `ClipboardManager`).
    - Zero stock `<select>`, `<dialog>`, `<datalist>`, checkboxes, radios, range sliders, date/color pickers, native scrollbars, blue tap flashes, or HTML5 validation bubbles (`noValidate` on every `<form>`!).
- [ ] **Complete Rebrand: Remove Visible `OpenCode` & `Termux` Names Everywhere**:
  - Replace all visible occurrences in `frontend/src/` (`BootstrapSplash.tsx`, `SettingsScreen.tsx`, `WorkspaceHubModal.tsx`, `ModelPickerSheet.tsx`, `AttachmentSheet.tsx`, `ContextUsageModal.tsx`, `DevToolsModal.tsx`, `SystemInstructionsModal.tsx`, `SecurityCredentialsModal.tsx`, `SlashCommandSheet.tsx`, `CommandPalette.tsx`, `ChatThread.tsx`) with **FREE-CODE** / **Local Engine** / **Device Storage** / **FREE-CODE Terminal**.
  - Filter/remap backend slash command names/descriptions (like `/OpenCode`, `/Report ... opencode` seen in `Screenshot_20261225-192333.jpg`) to clean FREE-CODE wording in the command picker.
  - Keep internal license attribution strictly in `LICENSE` & `THIRD_PARTY_LICENSES.md` (GPLv3 compliance) and internal package/API paths untouched.

### Phase 7 — Full-Screen Interactive FREE-CODE Terminal (Termux-Class Engine, 100% Custom UI)
- [ ] **Full-Page VT100/ANSI Interactive Terminal** (`TerminalDrawer.tsx` replacing cramped card inside `RuntimeControlModal.tsx`, reference `Screenshot_20261225-215957`–`220249`):
  - Add **`@xterm/xterm` + `@xterm/addon-fit` + `@xterm/addon-web-links`** (bundled cleanly in `frontend/package.json`) connected directly to `/api/pty/:ptyID` WebSocket (and persistent session terminals `/api/experimental/persistent-pty/:ptyID`).
  - Full-viewport height (`100dvh`, IME keyboard-aware dynamic resize calling `fitAddon.fit()` + PTY resize WS frame `cols x rows`).
  - **Custom Extra-Keys Row** (DZ Ember themed, customizable, `44dp` tap height, zero stock chrome): `ESC`, `/`, `-`, `HOME`, `↑`, `END`, `PGUP`, `TAB`, `CTRL` (sticky toggle), `ALT` (sticky toggle), `←`, `↓`, `→`, `PGDN`.
  - **Multi-Session Terminal Switcher Slide-Over:** `[1]`, `[2]`, rename session (custom modal, NOT Android AlertDialog!), `+ New Session`, close/kill session, toggle Soft Keyboard button.
  - **Custom FREE-CODE Terminal Settings** (replaces stock Termux Settings shown in `Screenshot_20261225-220136`–`220249`, zero Android stock switches/radio dialogs!):
    - **Log Level** (custom pill sheet: `Off` / `Normal` / `Debug` / `Verbose`)
    - **Terminal Key Logging** (`CustomSwitch`)
    - **Plugin Error Notifications** (`CustomSwitch`)
    - **Crash Report Notifications** (`CustomSwitch`)
    - **Soft Keyboard Enabled** (`CustomSwitch`)
    - **Soft Keyboard Only If No Hardware** (`CustomSwitch`)
    - **Terminal Margin Adjustment** (`CustomSwitch`)
    - All persisted BOTH in frontend `localStorage` AND synced to Android host `SharedPreferences` via `FreeCodeBridge.saveTerminalPreferences()` / `getTerminalPreferences()` (**Hard Sync Rule!**).

---

## 2. Permanent Verification & Acceptance Criteria (Before Marking Done)
- [ ] **HTTP 415 Regression Test:** Adding a local stdio MCP server (`npx -y @modelcontextprotocol/server-sequential-thinking`) succeeds with `200/204`, persists to `opencode.json`, and connects live without `415`.
- [ ] **Terminal Profile Test:** Opening FREE-CODE Terminal drops cleanly to `freecode:~ $` with zero `com.termux/files/usr/etc/profile: Permission denied`.
- [ ] **Model Picker Scroll Test:** With 300+ models, vertical touch scroll moves smoothly inside `ModelPickerSheet` while search + provider pills stay pinned.
- [ ] **Message Delete & Instant Undo Test:** User & AI messages both show `Delete` (with custom caution modal); `Undo` offers instant committed revert AND optional staged revert preserving the `Redo` banner.
- [ ] **Smart Auto-Scroll & Floating `↓` Test:** Streaming auto-scrolls; touching up pauses auto-scroll; `↓` hides while dragging or at bottom, appears when stopped mid-thread, and snaps back + resumes auto-scroll on tap.
- [ ] **Live Token HUD Test:** Token count + `tok/s` tick live during streaming and reconcile accurately at step end.
- [ ] **Prototype UI Test:** Sidebar shop-shutter rolls up cleanly on 1 trigger; tall tool/diff cards follow prototype sticky-track scrolling; secondary screens open as smooth Slide-Over Drawers.
- [ ] **Full CRUD Sync Test:** Agents, Saved Rules, NaraRouter (`router.bynara.id`), and Custom Provider Gateways all support live Add/Edit/Delete/Test synced 100% between backend & frontend.
- [ ] **Zero Stock Chrome & Branding Audit:** Automated grep + Vitest + Android instrumented DOM check confirm `0` `<select>`, `<dialog>`, `<datalist>`, stock checkboxes/radios/date/color/range, `alert/confirm/prompt`, Android native `ActionMode` bar on inputs, and zero accidental `OpenCode` / `Termux` labels in user-facing UI.
- [ ] **Color & Typography Audit:** Default theme is **DZ Ember — Bold Orange Light** (`#FAF7F2` / `#E96824` / `#29251F`), local `Inter` + `Roboto Mono` fonts loaded with zero broken CDN requests, splash logo dismisses instantly on `Connected`.
- [ ] **CI Release Gate:** Local Vitest + `vite build` pass, followed by **ALL 4 GitHub Actions jobs GREEN** (`Unit & DOM Audit Tests`, `Build APK`, `Emulator Verification (phone)`, `Emulator Verification (tablet)`) and signed `app-release.apk` published.
