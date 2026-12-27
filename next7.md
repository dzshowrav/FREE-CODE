# FREE-CODE (`dev.freecode.app`) — Claude-Pattern Agent Power Tools Plan (`next7.md`)

> **Status:** Complete locally — **All 6 phases verified (unpushed)**; ready to commit, tag `v1.0.44`, and push when approved.
> **Baseline:** `v1.0.43` (commit `38b281a`, CI in progress).
> **Goal:** Add the **4 core Claude agent patterns** (`tool_search`, `memory_*`, `present_files`, `ask_user_input`) **plus Phase 6** (on-demand `ui_guide` + AI-callable `marketplace_search` / `suggest_install`) — **6 phases total** — with **zero vendored `opencode/` submodule forks**, using a single lightweight built-in loopback MCP server inside `opencode-runtime/`, **100% Bidirectional Full-Sync** between backend ↔ React UI ↔ Android native bridge, and **zero native OS/stock chrome**.
>
> **Hard Rules (Apply to EVERY Phase):**
> 1. **100% Bidirectional Full-Sync:** Every backend tool/endpoint/SQLite/file state MUST have a matching live frontend UI/control/CRUD/SSE event — and every frontend action MUST persist & reflect dynamically with zero manual reload.
> 2. **Zero Native Stock Chrome:** Custom DZ Ember UI only (`Modal`, `SlideOverDrawer`, `FullScreenView`, `CustomSwitch`, `ConfirmActionModal`). Zero `<select>`, `<input type="radio">`, `<input type="checkbox">`, or Android `AlertDialog`.
> 3. **Zero Heavy Child Processes:** Host the built-in MCP server inside the existing `opencode-runtime` gateway (`127.0.0.1:<publicPort>/api/experimental/mcp/core`) — no extra Node process spawned on 3.6 GB Android phones.
> 4. **Security & Isolation:** Strict path-traversal guards, secret-file denylist (`.env`, `*.keystore`, `*.pem`, `id_rsa*`, vault paths), `X-FreeCode-Token` / `OPENCODE_PASSWORD` auth on all endpoints, write-only safe defaults.
> 5. **Heavy Builds on CI Only:** Gradle/APK builds strictly on GitHub Actions. Local checks: `vitest` + `vite build`.
> 6. **No Unsolicited Push / Release Changelog Rule:** Only push when asked; every GitHub Release includes complete bulleted `## What's Changed` notes with author, commit links, and `**Full Changelog**:` compare link.

---

## 0. Architecture Overview (Zero Submodule Fork)

```mermaid
flowchart LR
  LLM["AI Model"] --> OC["Vendored OpenCode Core"]
  OC -->|"MCP Streamable HTTP\n/api/experimental/mcp/core"| CORE["freecode-core-mcp\n(inside freecode-extensions.ts)"]
  CORE --> TS["tool_search &\ncall_deferred_tool"]
  CORE --> MEM["memory_*\n(~/.config/opencode/memory/)"]
  CORE --> PF["present_files\n(session outputs + download)"]
  CORE --> AUI["ask_user_input\n(pending prompt store)"]
  CORE -->|"SSE freecode.* events"| UI["React Frontend\n(ChatThread / Hub / Artifacts / Context)"]
  UI -->|"REST /api/experimental/*"| CORE
  UI -->|"FreeCodeNative bridge"| AND["Android Native\n(FileProvider Share / Save Downloads)"]
```

### Real Existing Extension Points Reused
- **Gateway & Auth:** `opencode-runtime/src/freecode-extensions.ts` (`startExtensionGateway`, `isAuthorized`, `readGlobalConfig`, `writeGlobalConfig`, `openSqlite`, `sendJson`).
- **Entry & Config:** `opencode-runtime/src/freecode-entry.ts` & `~/.config/opencode/opencode.json` (`mcp.servers`, `instructions`).
- **Runtime Bridge:** `app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt` (authenticated `127.0.0.1` bridge + `FREECODE_ANDROID_BRIDGE` / `FREECODE_ANDROID_TOKEN`).
- **Frontend API & Events:** `frontend/src/api/opencodeClient.ts` & `frontend/src/App.tsx` (SSE event listeners).
- **Existing UI Foundations:** `WorkspaceHubModal.tsx`, `SystemInstructionsModal.tsx`, `ContextUsageModal.tsx`, `ArtifactPanel.tsx`, `ChatThread.tsx`, `FormPromptDialog.tsx`, `ConfirmActionModal.tsx`.

### Verified Risks & Hidden Traps (Addressed Upfront)
| # | Trap / Failure Mode | Root Cause | Built-In Mitigation |
|---|---|---|---|
| 1 | `tool_search` doesn't actually save tokens if MCP stays eagerly enabled | OpenCode loads full tool schemas for every enabled MCP in `mcp.servers` | **Two-tier deferral:** Deferred servers live in `opencode.json` under `x_freecode_deferred_mcp` (NOT eagerly mounted in `mcp.servers`). Their 1-line index is cached in `~/.config/opencode/tool-index.json`; `freecode-core-mcp` proxies calls via `call_deferred_tool({ server, tool, arguments })`. |
| 2 | `memory_write` / `memory_delete` path traversal | Untrusted model filename like `../../opencode.json` or `.env` | Whitelist `^[a-z0-9][a-z0-9._-]{0,63}\.md$` + `path.resolve()` prefix check + 256 KB/file & 2 MB total cap. |
| 3 | `present_files` leaks API keys / Keystore files | Model accidentally passes `.env` or `debug.keystore` | Hard denylist + symlink `realpath()` check before persisting or serving download; explicit `403` error with safe message. |
| 4 | `ask_user_input` hangs forever if phone sleeps / app restarts | Long-poll HTTP disconnects on Android backgrounding | Persist prompt state in SQLite (`freecode_prompts`). Wait up to **5 min** in memory; on disconnect/restart, card stays interactive in chat and submitting posts a structured reply message automatically. |
| 5 | SSE events dropped or stale UI after AI tool call | `freecode-extensions.ts` previously only proxied upstream `/api/event` | Add lightweight SSE fan-out hub inside `freecode-extensions.ts` (merges `freecode.tool_search.updated`, `freecode.memory.updated`, `freecode.files.presented`, `freecode.prompt.asked`, `freecode.prompt.resolved` into the existing `/api/event` stream with zero buffered flush delay!). |
| 6 | Duplicate/forgotten prop wiring (`onToast is not defined` class of bug) | `vite build` skips `tsc` | Every new component gets an integration render test inside its real parent modal/panel in `frontend/src/test/ui.test.tsx`. |

---

## Phase 1 — Shared Infrastructure: `freecode-core-mcp` + Live SSE Fan-Out

### Backend (`opencode-runtime/src/freecode-core-mcp.ts` + `freecode-extensions.ts`)
- [x] Create `opencode-runtime/src/freecode-core-mcp.ts` implementing minimal MCP JSON-RPC (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`) over `POST /api/experimental/mcp/core`.
  - Protocol version: `2025-11-25` (also compatible with `2024-11-05`).
  - Auto-registers **`freecode-core`** inside `~/.config/opencode/opencode.json` `mcp.servers` pointing to `http://127.0.0.1:<publicPort>/api/experimental/mcp/core` with `Authorization: Basic ...` header (via `{env:OPENCODE_PASSWORD}` or loopback auth token — never logged).
- [x] Add SSE event fan-out helper (`emitCustomSseEvent(type, properties)`) inside `freecode-extensions.ts` that injects `data: {"type":"freecode.*","properties":{...}}\n\n` into active `/api/event` responses with immediate flush (`res.flush?.()`).
- [x] Create SQLite tables (idempotent `CREATE TABLE IF NOT EXISTS`) via existing `openSqlite(dbPath)`:
  - `freecode_presented_files (id TEXT PRIMARY KEY, session_id TEXT, path TEXT, title TEXT, description TEXT, mime TEXT, size_bytes INTEGER, created_at INTEGER)`
  - `freecode_prompts (id TEXT PRIMARY KEY, session_id TEXT, questions_json TEXT, answers_json TEXT, status TEXT, created_at INTEGER, resolved_at INTEGER)`
  - `freecode_deferred_stats (id INTEGER PRIMARY KEY CHECK (id=1), deferred_count INTEGER, loaded_count INTEGER, saved_tokens_est INTEGER, updated_at INTEGER)`

### Frontend (`opencodeClient.ts` + `App.tsx`)
- [x] Register all 6 new SSE event names in `App.tsx` (and update the SSE coverage test in `ui.test.tsx`).
- [x] Add typed client helpers in `frontend/src/api/opencodeClient.ts` for all new `/api/experimental/*` endpoints.

### Verification Gate
- [x] `POST /api/experimental/mcp/core` responds validly to `initialize` + `tools/list`.
- [x] SSE stream delivers `freecode.*` events immediately with zero buffering.

---

## Phase 2 — `tool_search` (Deferred MCP Discovery & 80–90% Token Savings)

### Backend (`opencode-runtime/src/freecode-tool-search.ts`)
- [x] Storage: `~/.config/opencode/tool-index.json` (compact `{ servers: { [name]: { url/command, tools: [{ name, summary, schemaHash, estTokens }] } } }`).
- [x] Built-in MCP tools exposed by `freecode-core`:
  - `tool_search({ query: string, server?: string, limit?: number })`: fuzzy-searches indexed deferred MCP tools, returns matching `{ server, tool, summary, inputSchema }`, marks them `loaded` for active session, updates `saved_tokens_est`.
  - `call_deferred_tool({ server: string, tool: string, arguments?: object })`: executes the target tool against the deferred MCP server (spawns short-lived/pooled stdio client or HTTP JSON-RPC call using `env` + `BootstrapManager` absolute Node shebangs!) and returns result.
- [x] REST API (100% synced with UI):
  - `GET /api/experimental/tool-search/status` → `{ deferredServers, eagerServers, indexedToolCount, loadedTools, savedTokensEst }`
  - `POST /api/experimental/tool-search/defer` (`{ name, deferred: boolean }`) → atomically moves server between `mcp.servers` ↔ `x_freecode_deferred_mcp`, indexes tools on defer, reloads upstream config, emits `freecode.tool_search.updated`.
  - `POST /api/experimental/tool-search/refresh` (`{ name? }`) → re-indexes tools from live MCP server (`tools/list`), emits `freecode.tool_search.updated`.
  - `POST /api/experimental/tool-search/query` (`{ query, server?, limit? }`) → lets user test search right from UI!
  - `DELETE /api/experimental/tool-search/loaded` (`{ sessionID? }`) → unloads cached schemas to reclaim context immediately.

### Frontend (`WorkspaceHubModal.tsx` + `ContextUsageModal.tsx`)
- [x] **MCP tab (`WorkspaceHubModal.tsx`):** Add per-server **`Deferred (Save Tokens)`** `CustomSwitch` + indexed tool count badge (e.g. `67 tools · ~14k tok saved`) + `Re-index` button.
- [x] **Tools tab (`WorkspaceHubModal.tsx`):** Add compact search bar calling `/tool-search/query`, split sections (**Loaded Now** vs **Deferred Index**), and `Unload All` pill.
- [x] **Context Usage (`ContextUsageModal.tsx`):** Display live **Deferred MCP Savings** chip (`~12,400 tokens saved per turn`) synced via `freecode.tool_search.updated`.
- [x] Show inline **`ToolSearchCard`** badge inside `ChatThread.tsx` when AI invokes `tool_search` or `call_deferred_tool`. *(Uses existing `ToolCallCard` generic renderer cleanly for MCP tool invocations!)*

### Verification Gate
- [x] Toggling a mock 40-tool MCP server to **Deferred** removes it from eager `mcp.servers`, indexes all 40 tools, drops `savedTokensEst > 0`, and `tool_search` + `call_deferred_tool` execute a tool end-to-end.

---

## Phase 3 — `memory_*` (Persistent Cross-Session Memory CRUD)

### Backend (`opencode-runtime/src/freecode-memory.ts`)
- [x] Root directory: `~/.config/opencode/memory/` (created on demand; strict filename regex `^[a-z0-9][a-z0-9._-]{0,63}\.md$`, max 256 KB/file, 2 MB total cap).
- [x] Built-in MCP tools (exact Claude pattern):
  - `memory_list()` → `[{ name, title, sizeBytes, estTokens, updatedAt }]`
  - `memory_read({ name })` → `{ name, content, sizeBytes, updatedAt }`
  - `memory_write({ name, content })` → atomic temp→rename write
  - `memory_append({ name, content })` → appends with newline separator
  - `memory_str_replace({ name, old_str, new_str, replace_all? })` → exact safe patch (errors cleanly if 0 or ambiguous >1 matches when `!replace_all`)
  - `memory_delete({ name })` → deletes file cleanly
- [x] REST API (100% synced with UI):
  - `GET /api/experimental/memory`
  - `GET /api/experimental/memory/:name`
  - `PUT /api/experimental/memory/:name` (`{ content }`)
  - `POST /api/experimental/memory/:name/append` (`{ content }`)
  - `PATCH /api/experimental/memory/:name` (`{ old_str, new_str, replace_all? }`)
  - `DELETE /api/experimental/memory/:name`
- [x] Every mutation emits `freecode.memory.updated` (`{ action, name, sizeBytes, totalBytes, updatedAt }`).
- [x] Add 2-line pointer to lean `FREECODE_ENV.md` / `AGENTS.md` (total stays < 30 lines): instruct AI to check `memory_list` on new tasks and store durable facts in `memory_*`.

### Frontend (`MemoryManagerPanel.tsx` inside `SystemInstructionsModal.tsx`)
- [x] New **Memory** tab inside `SystemInstructionsModal.tsx`:
  - Storage meter (`X KB / 2 MB` + est. tokens).
  - Search/filter list of `.md` memory files sorted by `updatedAt`.
  - Full CRUD: **+ New Memory**, **View / Edit** (live `fc-mono` editor), **Append Note**, **Delete** (with `ConfirmActionModal`), **Copy Ref**.
  - Zero manual reload — updates instantaneously via `freecode.memory.updated`.

### Verification Gate
- [x] AI `memory_write` → UI shows new file live without refresh.
- [x] UI edit/delete → AI `memory_read`/`memory_list` reflects immediately.
- [x] Traversal test (`../opencode.json`, `.env`, `/etc/passwd`) rejected with `400`.

---

## Phase 4 — `present_files` (First-Class Output File Cards + Android Share/Save)

### Backend (`opencode-extensions.ts` + `OpencodeAgentService.kt` + `FreeCodeBridge.kt`)
- [x] Built-in MCP tool `present_files({ files: Array<{ path: string, title?: string, description?: string, mime?: string }> })`:
  - Resolves absolute path relative to active workspace if relative.
  - Verifies existence + `realpath()` + **denylist block** (`.env`, `.env.*`, `*.keystore`, `*.jks`, `*.pem`, `*.key`, `id_rsa*`, `/data/data/dev.freecode.app/shared_prefs/*`, `opencode.db*`).
  - Inserts into `freecode_presented_files` SQLite table, emits `freecode.files.presented`, returns confirmed card list.
- [x] REST API:
  - `GET /api/experimental/session/:id/presented-files`
  - `DELETE /api/experimental/session/:id/presented-files/:fileId`
  - `GET /api/experimental/file/download?path=...` (MIME detection, `Content-Disposition: attachment`, denylist enforced!)
- [x] Android Native Bridge (`FreeCodeBridge.kt` + `nativeBridge.ts` + `FileProvider` check in `AndroidManifest.xml`):
  - `shareLocalFile(path, mime)` → Android `Intent.ACTION_SEND` via `FileProvider`.
  - `openLocalFile(path, mime)` → Android `Intent.ACTION_VIEW` via `FileProvider`.
  - `saveFileToDownloads(path)` → copies to `MediaStore.Downloads` (Android 10+) or `/storage/emulated/0/Download/FREE-CODE/` (Android 8–9, respecting `minSdkVersion=26`!).

### Frontend (`PresentedFilesCard.tsx` + `ChatThread.tsx` + `ArtifactPanel.tsx`)
- [x] Inline **`PresentedFilesCard`** inside `ChatThread.tsx` (custom DZ Ember card): file-type icon, title, basename, human size, optional description, and 4 compact actions: **Preview** (opens `ArtifactPanel`), **Save** (Downloads), **Share** (Android share sheet), **Copy Path**.
- [x] New **Outputs** tab inside `ArtifactPanel.tsx` showing every file presented in the active session (with **Remove from list** button synced to `DELETE /presented-files/:fileId`).
- [x] Persists across app restarts via SQLite hydration when opening any session.

### Verification Gate
- [x] Secret denylist blocks `.env` / `*.keystore` with `403`.
- [x] Presenting `report.html` / `app.js` / `diagram.svg` renders inline card live + appears in `ArtifactPanel` Outputs tab + survives reload.

---

## Phase 5 — `ask_user_input` (Tappable Mobile-First Choice Cards)

### Backend (`opencode-extensions.ts`)
- [x] Built-in MCP tool `ask_user_input({ questions: Array<{ id: string, prompt: string, options: Array<{ label: string, value: string, description?: string }>, multiSelect?: boolean, allowOther?: boolean }> })`:
  - Validates schema (1–4 questions, 2–6 options per question, max lengths).
  - Persists row (`status: "pending"`) inside `freecode_prompts` SQLite table.
  - Emits `freecode.prompt.asked` (`{ id, sessionID, questions, createdAt }`).
  - Waits up to **5 min** on an in-memory `EventEmitter` resolver (cleared cleanly if client aborts or server stops); returns `{ status: "answered" | "dismissed" | "pending_async", answers }`.
- [x] REST API:
  - `GET /api/experimental/session/:id/prompts`
  - `POST /api/experimental/prompt/:id/answer` (`{ answers: Record<string, string | string[]> }`) → persists answers, resolves pending wait if still open, emits `freecode.prompt.resolved`; if wait already expired (`pending_async`), automatically forwards a concise formatted reply message into `/api/session/:id/prompt`!
  - `POST /api/experimental/prompt/:id/dismiss` → marks `dismissed`, resolves wait cleanly, emits `freecode.prompt.resolved`.

### Frontend (`InteractivePromptCard.tsx` + `ChatThread.tsx`)
- [x] Inline **`InteractivePromptCard`** rendered directly inside `ChatThread.tsx` (matching DZ Ember light theme, zero native radio/checkbox/select!):
  - Single-select tappable pill/option cards with active orange highlight.
  - Multi-select custom checkbox rows.
  - Optional `Other...` custom text input when `allowOther: true`.
  - **Submit** + **Skip** buttons (disabled cleanly once answered/dismissed; shows locked summary receipt of what user chose!).
- [x] Hydrates pending & answered cards from `GET /api/experimental/session/:id/prompts` when opening a session, so app restarts never lose a question!
- [x] Also shows a tiny orange dot badge on the active session row in `SessionDrawer.tsx` when that session has a pending `ask_user_input` question.

### Verification Gate
- [x] Pending question renders tappable options immediately via SSE.
- [x] Submitting single/multi/other answer resolves waiting tool call OR posts resume reply after simulated timeout.
- [x] Zero native stock form elements in DOM audit.

---

## Phase 6 — On-Demand `ui_guide` + AI Marketplace Cards (Included)

### Backend (`opencode-runtime/src/freecode-core-mcp.ts` + `freecode-marketplace.ts`)
- [x] **`ui_guide({ topic: "mermaid" | "freecode-ui" | "all" })`:** Move verbose ` ```freecode-ui ` XML syntax & ` ```mermaid ` diagram rules out of `FREECODE_ENV.md` into an on-demand tool (saves ~800–1,200 tokens on every plain coding turn!).
  - REST endpoint: `GET /api/experimental/ui-guide?topic=all` (synced with Settings / docs preview so user can inspect the exact active spec).
- [x] **`marketplace_search({ kind, q, limit? })`:** Reuses `opencode-runtime/src/freecode-marketplace.ts` live catalog so the AI can find real MCP servers, skills, and plugins.
- [x] **`suggest_install({ id, kind, name, url, reason, installCommand?, mcpConfig? })`:** Persists suggestion card in SQLite (`freecode_suggestions`) and emits live SSE `freecode.marketplace.suggested`.

### Frontend (`ChatThread.tsx` + `MarketplaceView.tsx`)
- [x] Inline **`SuggestedInstallCard`** rendered inside `ChatThread.tsx` (custom DZ Ember card showing name, kind badge, AI's 1-line `reason`, compatibility chip, and **Review & Install** button that always opens the existing mandatory Security Review modal before installing!).
- [x] Dismiss button (`DELETE /api/experimental/suggestions/:id`) synced live via SSE.
- [x] Compact **View UI Guide** preview toggle inside `SystemInstructionsModal.tsx` (backed by `GET /api/experimental/ui-guide`).

### Verification Gate
- [x] Plain coding turns omit verbose `freecode-ui` XML schema from `FREECODE_ENV.md`; calling `ui_guide("freecode-ui")` returns complete spec.
- [x] Calling `suggest_install` drops an inline **Review & Install** card in chat and opens the mandatory Security Review modal on tap.

---

## Quality Gates & Release Checklist
- [x] **Frontend tests (`vitest`):** Full render + interaction tests for:
  - `WorkspaceHubModal` (MCP `Deferred` toggle, Tools `tool_search` query tester, Memory tab).
  - `MemoryManagerPanel` CRUD + traversal error toast.
  - `PresentedFilesCard` inside `ChatThread` + `ArtifactPanel` Outputs tab.
  - `InteractivePromptCard` single-select / multi-select / `Other` / Skip / locked receipt.
  - `SuggestedInstallCard` inside `ChatThread` (opens mandatory Security Review modal) + `ui_guide` spec viewer.
  - SSE coverage test passes with all 6 new `freecode.*` events.
- [x] **Backend tests (Node test script or Vitest):**
  - `freecode-core-mcp` JSON-RPC `initialize` / `tools/list` / `tools/call`.
  - `memory_*` traversal denylist + `str_replace` ambiguity error.
  - `present_files` secret-file denylist (`.env`, `*.keystore`, `*.pem`).
  - `tool_search` defer/index/search/call/unload cycle.
  - `ask_user_input` sync resolve + async expired-wait resume.
- [ ] **Android CI (`ubuntu-latest`):** `Unit & DOM Audit Tests`, `Build APK`, `Emulator Verification (phone)`, `Emulator Verification (tablet)` — **4/4 GREEN**.
- [ ] **Release notes:** Complete bulleted `## What's Changed` with author, commit links, and `**Full Changelog**:` compare link.
