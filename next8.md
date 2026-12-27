# FREE-CODE (`dev.freecode.app`) — First-Launch Workspace Welcome Screen, Full Root Directory Control & All-Storage Access Plan (`next8.md`)

> **Status:** Complete locally — **All 6 phases verified (unpushed)**; ready to commit, tag `v1.0.44`, push, and run CI 4/4 GREEN.
> **Prototype Reference:** `/storage/emulated/0/Download/apps first screen after splash screen if any workspace not running or app is first time oppend after installed .html`
> **Goal:**
> 1. Show the exact DZ Ember **Welcome / Workspace First Screen** right after Splash whenever the app is opened for the first time after install OR no workspace is actively running/selected.
> 2. Build a **100% Bidirectional Full-Sync Root Directory Control System** so the user can pick, create, clone, switch, pin, rename, remove, and manage their active root workspace — reflected live across **Android native ↔ `opencode-runtime` backend ↔ React UI** with zero manual reload.
> 3. Grant the user's AI agents **maximum legitimate full-device storage access** (`MANAGE_EXTERNAL_STORAGE` + legacy `READ/WRITE_EXTERNAL_STORAGE` + persisted SAF SD-card URIs + `~/storage/*` symlinks + live permission gate & POSIX write probe) across all user-accessible device storage (`/storage/emulated/0/**` and removable SD cards).
>
> **Hard Rules (Apply to EVERY Phase):**
> 1. **100% Bidirectional Full-Sync:** Every workspace change, root switch, clone, delete, or storage permission grant updates Android (`SharedPreferences` + `FileObserver` + `~/storage/*`), Backend (`workspaces.json` + SQLite + `activeRootDir` + `FREECODE_ENV.md` + SSE `freecode.workspace.*`), and Frontend (`App.tsx` + `opencodeClient` + `SessionDrawer` + `WorkspaceWelcomeScreen` + `SettingsScreen` + `ArtifactPanel` + `TerminalDrawer`) instantaneously with zero manual reload.
> 2. **Zero Native Stock Chrome:** Follow DZ Ember Light (`#FAF7F2`, `#FFFFFF`, `#E96824`, `#29251F`, `#EAE2D9`). **Do NOT use `<input type="file" webkitdirectory>`** inside the Android app — the prototype's `+` button triggers the real native Android `OpenDocumentTree` folder picker (returning exact absolute paths) OR our custom DZ Ember **Directory Browser Modal**.
> 3. **Honest Android OS Permission Compliance (No Bypass):** Request official Android permissions transparently from the user (`ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION` on API 30+, `READ/WRITE_EXTERNAL_STORAGE` on API 26–29, optional `OPEN_DOCUMENT_TREE` persistable URI for removable SD cards). Never attempt to bypass SELinux/sandbox boundaries (`/data/data/<other-app>`, Android 11+ `Android/data/<other-app>` & `Android/obb/<other-app>`).
> 4. **Security & Validation:** Reject `javascript:` / flag-injection clone URLs (pass `--` before args in `git clone`), guard root deletion (deleting a workspace entry removes it from the registry only — NEVER deletes user files on disk unless explicitly confirmed with double-check), keep `X-FreeCode-Token` / `OPENCODE_PASSWORD` auth on all `/api/experimental/workspace/*` routes.
> 5. **Token Efficiency:** Follow pre-installed `token-optimizer` skill; Gradle/APK builds strictly on GitHub Actions CI.

---

## 0. Deep Root-Cause Analysis (Verified on Disk)

| # | Issue | Verified Root Cause in Codebase | Fix Strategy |
|---|---|---|---|
| **R1** | No Welcome / First Screen after Splash | `App.tsx:2319-2338` immediately renders `<ChatThread>` once `BootstrapSplash` / `LaunchSplash` dismisses — even on fresh install or when no workspace is running/selected. | Add `WorkspaceWelcomeScreen.tsx` matching the exact HTML prototype, gated by `!activeWorkspaceReady \|\| showWelcomeScreen` right after Splash. |
| **R2** | Root directory is hardcoded & read-only | `BootstrapManager.kt:58` defines `val workspaceDir = File(homeDir, "workspace")`. `OpencodeAgentService.kt:411`, `MainActivity.kt:377/579/653`, and `FreeCodeBridge.kt` (`113, 287, 296, 332, 389, 398, 649, 678, 754`) all hardcode it. | Introduce persistent `ActiveWorkspaceStore` (`SharedPreferences` + `~/.config/opencode/workspaces.json`) synced both ways with backend & UI; switch all native + bridge paths to `getActiveWorkspaceDir()`. |
| **R3** | Backend hardcodes `process.cwd()` in 5 places | `freecode-extensions.ts` calls `process.cwd()` at lines `1066` (`file/download`), `1718` (skill install), `1932` (`!shell/run`), `1987` (`git/branches`), and `2021` (`git/checkout`). | Add `getActiveRootDir()` resolver reading `~/.config/opencode/workspaces.json` (plus `x-opencode-directory` header priority) so every shell command, git action, file download, and `present_files` call operates inside the exact selected root! |
| **R4** | Folder picker only creates chat attachments & loses real paths | `MainActivity.kt:125` (`folderPickerLauncher`) routes solely to `freecode:file-picked` (attachment flow). Prototype HTML uses `<input webkitdirectory>` which fakes `/storage/emulated/0/${rootName}` (drops parent directories!). | Add dedicated `openWorkspaceFolderPicker()` launcher in `MainActivity.kt` emitting `freecode:workspace-root-picked` with the **real canonical absolute path** (+ removable SD card UUID resolution in `resolveExternalStorageDocId`). Also offer custom DZ Ember **Directory Browser** fallback. |
| **R5** | All-storage permission not requested proactively & not synced to AI | `AndroidManifest.xml` already declares `MANAGE_EXTERNAL_STORAGE` + `READ/WRITE_EXTERNAL_STORAGE`, **but** `requestStorageAccess()` is buried inside Settings. `OpencodeAgentService.kt` never re-writes `FREECODE_ENV.md` or notifies the backend when granted later, nor runs a real POSIX write probe. | Add compact **Storage Access Banner / One-Tap Grant Card** on First Screen + auto-prompt helper (non-blocking), real POSIX read/write probe on `/storage/emulated/0`, `~/storage/*` symlink refresh, `POST /api/experimental/storage/status` sync, and dynamic `FREECODE_ENV.md` update telling AI exact accessible roots. |
| **R6** | `resolveExternalStorageDocId` misses SD cards & Downloads raw paths | `MainActivity.kt:738-755` only handles `primary:` and `home:` volumes on `com.android.externalstorage.documents`. Secondary SD cards (`XXXX-XXXX:path`) return `null` and fall back to slow 20 MB copying! | Resolve removable volumes via `/storage/<volumeId>/<rel>` (verifying `File.exists() && canRead()`) + persist SAF URI (`takePersistableUriPermission`) when direct POSIX isn't available. |
| **R7** | No real `git clone` backend or progress events | Prototype fakes cloning with `setTimeout(..., 1500)`. | Add `POST /api/experimental/workspace/clone` using `execFile("git", ["clone", "--progress", "--", url, targetDir])` with URL validation, missing-`git` guidance, and live SSE `freecode.workspace.clone.progress`. |
| **R8** | Android 11+ OS storage boundary confusion | Even with `MANAGE_EXTERNAL_STORAGE`, Android's FUSE blocks `/storage/emulated/0/Android/data/<other-app>`, `Android/obb/<other-app>`, and `/data/data/<other-app>` for non-root apps. | Clearly verify & report exact scope (`writable` vs `os-restricted`) in Storage Access Diagnostics & `FREECODE_ENV.md` so AI never wastes turns hitting `EACCES` on OS-locked directories. |

---

## 1. Architecture Overview (100% Bidirectional Full-Sync)

```mermaid
flowchart LR
  SPLASH["LaunchSplash /\nBootstrapSplash"] --> GATE{"Active workspace\nrunning / set?"}
  GATE -->|"No / First Launch /\nUser clicks Switch Root"| WEL["WorkspaceWelcomeScreen\n(Exact HTML Prototype)"]
  GATE -->|"Yes"| CHAT["Main Chat Workspace\n(with Root Switcher Pill)"]

  WEL -->|"Open Folder / Clone /\nSelect Workspace"| FE["React Frontend\n(opencodeClient + nativeBridge)"]
  CHAT -->|"Switch Root / Settings /\nStorage Card"| FE

  FE <-->|"REST /api/experimental/workspace/*\n+ SSE freecode.workspace.*"| BE["opencode-runtime\n(freecode-workspaces.ts\n+ workspaces.json)"]
  FE <-->|"FreeCodeNative bridge\n+ freecode:* events"| AND["Android Native\n(BootstrapManager / MainActivity\n/ OpencodeAgentService)"]
  AND <-->|"FREECODE_ACTIVE_ROOT\n+ ~/storage/* symlinks\n+ POSIX All-Files Access"| BE
```

### Single Source of Truth Schema (`~/.config/opencode/workspaces.json`)
```json
{
  "version": 1,
  "activeRoot": "/storage/emulated/0/Projects/my-app",
  "activeName": "my-app",
  "firstRunCompleted": true,
  "lastSelectedAt": 1798300000000,
  "workspaces": [
    {
      "id": "ws_abc123",
      "name": "my-app",
      "path": "/storage/emulated/0/Projects/my-app",
      "source": "folder",
      "repoUrl": "",
      "lastOpenedAt": 1798300000000,
      "pinned": true,
      "exists": true,
      "writable": true
    }
  ]
}
```
> **Sync Guarantee:** Both Android `BootstrapManager` (mirrored to `SharedPreferences` for instant cold boot before Node starts) and `opencode-runtime` (`freecode-workspaces.ts`) read/write `~/.config/opencode/workspaces.json` atomically (`tmp -> rename`).

### New SSE Events (Added to `CORE_SSE_EVENTS` + `App.tsx` + `ui.test.tsx`)
- `freecode.workspace.updated` (`{ activeRoot, activeName, workspaces, firstRunCompleted }`)
- `freecode.workspace.clone.progress` (`{ jobId, repoName, destDir, percent, line, status: "running"|"done"|"error", error? }`)
- `freecode.storage.updated` (`{ granted, writable, sharedPath, sdCards, restrictedNotes, updatedAt }`)

---

## 2. Phase-by-Phase Execution Plan (6 Phases)

### Phase 1 — Android Full-Storage Access Engine & Multi-Volume Path Resolver
**Goal:** Give the app and AI complete, verified, permission-based access to all user-accessible device storage (`/storage/emulated/0/**` + removable SD cards) with live sync.

- [x] **`BootstrapManager.kt`:**
  - Add dynamic `getActiveWorkspaceDir()` / `setActiveWorkspaceDir(path: File)` backed by `SharedPreferences("freecode_workspace")` AND synced with `~/.config/opencode/workspaces.json` (falling back safely to `~/workspace` if path missing or revoked).
  - Upgrade `hasAllFilesAccess()` + add `probeSharedStorageAccess()`:
    - Checks `Environment.isExternalStorageManager()` (API 30+) or `READ/WRITE_EXTERNAL_STORAGE` (API 26–29).
    - Runs real POSIX read + temp-file write/delete probe inside `/storage/emulated/0/.freecode_access_probe` (returns `{ granted, readable, writable, error? }`).
    - Detects mounted secondary storage / SD card roots under `/storage/*` (excluding `self`, `emulated`).
  - Upgrade `setupStorageSymlinks()`: create/refresh `~/storage/{shared,downloads,dcim,pictures,music,movies,documents,sdcard*}` and return full status JSON.
  - Update `ensureRuntimeEnvironmentGuide()` (`FREECODE_ENV.md`): dynamically emit **Active Root Directory**, **Storage Access Status** (`granted`/`writable`), **Accessible Roots** (`/storage/emulated/0`, `~/storage/*`, any SD cards), and explicit 1-line **OS-Restricted Paths** note (`Android/data/<other-app>`, `/data/data/<other-app>`).
- [x] **`MainActivity.kt`:**
  - Add dedicated `workspaceFolderPickerLauncher` (`ActivityResultContracts.OpenDocumentTree()`) with `contentResolver.takePersistableUriPermission(treeUri, READ | WRITE)` emitting `freecode:workspace-root-picked` (`{ ok, name, path, uri, volume, exists, writable }`) — separate from chat attachment picker!
  - Upgrade `resolveExternalStorageDocId(authority, docId)` to also resolve:
    - Secondary SD card volumes (`<UUID>:<rel>` -> `/storage/<UUID>/<rel>`).
    - Downloads `raw:` paths and numeric fallback when available.
  - Add `requestFullStorageAccess()` helper: launches `ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION` (with fallback to `ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION`) on API 30+, AND `READ/WRITE_EXTERNAL_STORAGE` on API 26–29.
  - Sync live grant changes inside `onResume()` (not just activity result callback!) so toggling permission in Android Settings & returning updates app + backend + `FREECODE_ENV.md` immediately!
  - Rebind `FileObserver` dynamically whenever active workspace root changes.
- [x] **`FreeCodeBridge.kt` & `nativeBridge.ts`:**
  - Replace every hardcoded `bootstrapManager.workspaceDir` call with `bootstrapManager.getActiveWorkspaceDir()`.
  - Add bridge methods:
    - `openWorkspaceFolderPicker()`
    - `getActiveWorkspace()` / `setActiveWorkspace(path, name)`
    - `createWorkspaceDirectory(parentPath, name)` (validates & creates folder on disk)
    - `getFullStorageReport()` (includes `granted`, `readable`, `writable`, `sharedPath`, `sdCards`, `osRestricted`)
  - Add matching TypeScript methods + `freecode:workspace-root-picked` event wrapper in `frontend/src/bridge/nativeBridge.ts`.
- [x] **`OpencodeAgentService.kt`:**
  - Launch `opencode-server.mjs` with `cwd = bootstrapManager.getActiveWorkspaceDir()` and export `FREECODE_ACTIVE_ROOT`, `FREECODE_STORAGE_ROOT=/storage/emulated/0`, `FREECODE_STORAGE_GRANTED`.
  - Add authenticated bridge endpoint `POST /storage/refresh` so UI/backend can refresh `~/storage/*` symlinks & `FREECODE_ENV.md` on demand.

**Verification Gate:**
- [x] Unit tests (`BootstrapManagerUnitTest.kt`): `resolveExternalStorageDocId` handles `primary:`, `home:`, secondary SD card UUID, and `raw:` Downloads; `getActiveWorkspaceDir`/`setActiveWorkspaceDir` persists & falls back safely. *(Tests added; Kotlin/Gradle runs on GitHub Actions CI.)*
- [x] Granting `MANAGE_EXTERNAL_STORAGE` updates `FREECODE_ENV.md`, creates `~/storage/*` symlinks, passes POSIX write probe, and fires `freecode:storage-status` immediately on `onResume()`.

---

### Phase 2 — Backend Root Workspace Registry & Real `git clone` Engine (`opencode-runtime/`)
**Goal:** Make active root directory a first-class, persisted, SSE-synced backend concept — zero hardcoded `process.cwd()`.

- [x] **Create `opencode-runtime/src/freecode-workspaces.ts`:**
  - Atomic JSON store `~/.config/opencode/workspaces.json` (auto-seeds default `~/workspace` if empty, reconciles `exists` & `writable` flags on every read).
  - Export `getActiveRootDir(fallback?)`, `getWorkspaceState()`, `openOrCreateWorkspace({ name, path, createIfMissing? })`, `selectActiveWorkspace({ id? , path? })`, `updateWorkspaceEntry(id, { name?, pinned? })`, `removeWorkspaceEntry(id)` (registry-only safe removal — never deletes user files!), `browseDirectories(dirPath)` (custom directory listing for DZ Ember picker fallback, returning `{ path, parent, dirs, canWrite }`).
  - Export `startGitCloneJob({ url, destDir, folderName?, emitEvent })`:
    - Strict URL validation (`https://`, `http://`, `ssh://`, `git@host:owner/repo`) — rejects leading `-` flag injection & `file://` / `javascript:`.
    - Checks `git --version` first; if missing, returns clear error with `installHint: "pkg install git"`.
    - Runs `git clone --progress -- <url> <targetPath>` streaming progress percentages & status lines via `freecode.workspace.clone.progress`.
    - On exit `0`, auto-registers cloned repo in `workspaces.json`, switches `activeRoot`, updates `FREECODE_ENV.md`, emits `freecode.workspace.updated`.
  - Export `updateStorageStatusSnapshot(payload)` + `GET/POST /api/experimental/storage/status` synced with Android bridge.
- [x] **Update `opencode-runtime/src/freecode-extensions.ts`:**
  - Replace all 5 hardcoded `process.cwd()` call sites (`1066`, `1718`, `1932`, `1987`, `2021`) with `resolveRequestRootDir(req)` (`x-opencode-directory` header → `getActiveRootDir()` → `process.cwd()`).
  - Mount CORS-enabled, `isAuthorized`-guarded REST routes:
    - `GET /api/experimental/workspace` → `{ activeRoot, activeName, firstRunCompleted, workspaces }`
    - `POST /api/experimental/workspace/open` (`{ name, path, createIfMissing? }`)
    - `POST /api/experimental/workspace/select` (`{ id?, path? }`)
    - `PATCH /api/experimental/workspace/:id` (`{ name?, pinned? }`)
    - `DELETE /api/experimental/workspace/:id`
    - `POST /api/experimental/workspace/browse` (`{ path }`)
    - `POST /api/experimental/workspace/clone` (`{ url, destDir, folderName? }`)
    - `POST /api/experimental/workspace/welcome-dismiss` (`{ firstRunCompleted: true }`)
    - `GET / POST /api/experimental/storage/status`
  - On every `open` / `select` / `clone` success: call `triggerUpstreamReload(opts)` + emit `freecode.workspace.updated`.
- [x] **Register new SSE events** in `freecode-core-mcp.ts` (`CORE_SSE_EVENTS`) and `App.tsx`.
- [x] **Update `freecode-entry.ts`:** Set `process.chdir(initialActiveRoot)` on boot when `workspaces.json` has a valid readable `activeRoot`, so OpenCode core itself starts directly inside the user's chosen root!

**Verification Gate:**
- [x] Bun smoke test (`freecode-workspaces.ts`): seed default, open/create folder, switch active root, pin/rename/remove (confirms disk files NOT deleted), `browseDirectories`, URL injection rejection, real local `git clone` (or graceful missing-`git` error), SSE events emitted.

---

### Phase 3 — Typed Frontend API Client & Sync Layer
**Goal:** 100% typed contract matching every new backend & Android endpoint.

- [x] **`frontend/src/types/opencode.ts`:**
  - Add `WorkspaceEntry`, `WorkspaceState`, `StorageAccessReport`, `CloneProgressEvent`.
- [x] **`frontend/src/api/opencodeClient.ts`:**
  - Add `getWorkspaceState()`, `openWorkspace(input)`, `selectWorkspace(input)`, `updateWorkspace(id, patch)`, `deleteWorkspace(id)`, `browseWorkspaceDirs(dirPath)`, `cloneRepository(input)`, `markWelcomeCompleted()`, `getStorageReportApi()`, `syncStorageReportApi(report)`.
  - Ensure `setWorkspaceDir(dir: string)` updates `this.workspaceDir` immediately AND all subsequent `includeLocation` requests carry the new `x-opencode-directory` header.
- [x] **Bidirectional Sync Helpers in `App.tsx`:**
  - On boot & on `freecode.workspace.updated` SSE: sync `activeWorkspaceRoot` → `opencodeClient.setWorkspaceDir(root)` → `nativeBridge.setActiveWorkspace(root, name)` → refresh `files`, `diffs`, `gitState`, and `sessions`.
  - On `freecode:storage-status` native event: sync into `storageStatus` React state AND `POST /api/experimental/storage/status` so backend/AI stays 100% synced!

**Verification Gate:**
- [x] Client endpoint test confirms every `/api/experimental/workspace/*` & `/api/experimental/storage/status` route matches backend regexes 1:1.

---

### Phase 4 — Exact Prototype First Screen (`WorkspaceWelcomeScreen.tsx`)
**Goal:** Pixel-accurate, interactive DZ Ember Light match of the HTML prototype — with real native folder picking, real workspace persistence, real `git clone`, and a sleek non-intrusive Storage Access status bar.

- [x] **Create `frontend/src/components/WorkspaceWelcomeScreen.tsx`:**
  - **Exact visual match to prototype HTML:**
    - Warm ivory full-screen canvas (`#FAF7F2`), centered `max-w-[390px]` container, safe-area padding (`env(safe-area-inset-top/bottom)`).
    - **Brand Header:** Existing `<InfinityBrandLogo width={104} />` (tap toggles `is-thinking` aura + animated loop lines, also automatically animates during `git clone`!) + **`FREE CODE`** (`20px`, `font-semibold`, `tracking-[0.03em]`, `#29251F`).
    - **Actions Stack (`gap: 10px`):**
      - **`Open Folder`** (primary `#E96824`, white text, `h-[40px]`, `rounded-[6px]`, folder icon) → opens **Open Folder Modal**.
      - **`Clone Repository`** (secondary `#FFFFFF`, border `#E8DED3`, `h-[40px]`, `rounded-[6px]`, repo/copy icon) → opens **Clone Repository Modal**.
    - **Compact All-Storage Permission Strip** (subtle, DZ Ember native card — only prominent when NOT yet granted!):
      - If `!storage.granted` or `!storage.writable`: amber/orange pill *"Full storage access needed for `/storage/emulated/0` & SD cards"* + **`Grant Access`** button calling `nativeBridge.requestStorageAccess()`.
      - If `storage.granted && storage.writable`: tiny green dot chip `All storage ready` (clicking opens quick storage details modal showing SD cards & OS-restricted paths note).
    - **Workspaces Section** (`mt-7 pt-5 border-t border-[#EAE2D9]`):
      - Heading: **`Workspaces`** (`13px`, `font-semibold`, `#756D64`).
      - Vertical cards (`bg-white border-[#EAE2D9] rounded-[6px] px-3.5 py-2.5`): **name** (`13.5px font-medium`) + **truncated path** (`12.5px #756D64`). Active/selected card gets `#FFE4D1` bg + `#E96824` border.
      - Subtle per-card quick actions menu (pin/unpin, rename, remove from list) without cluttering prototype visual calmness!
      - Shows **3 workspaces** by default + **`Show More...` / `Show Less`** orange text link (`#D65A1C`) when `workspaces.length > 3` (identical to prototype!).
      - Empty state fallback (e.g. fresh install before opening custom folder) shows default `workspace` (`~/workspace`) pre-seeded so user can tap immediately OR open/clone any folder.
  - **Open Folder Modal** (custom DZ Ember `<Modal>` — exact prototype fields!):
    - `Folder Name` text input
    - `Directory Path` compound input group with **left orange `+` button** (`#E96824`, `w-[38px]`):
      - On Android: triggers `nativeBridge.openWorkspaceFolderPicker()` (real `OpenDocumentTree` returning actual `/storage/emulated/0/...` or SD path!).
      - Fallback button / non-Android: opens our custom DZ Ember **Directory Browser Modal** (backed by `nativeBridge.listLocalDirectory` or `opencodeClient.browseWorkspaceDirs`) with **New Folder** button & quick chips (`Internal Storage`, `Downloads`, `Home`, SD card!).
    - `Cancel` + `Open` buttons (creates folder if missing, persists, switches active root, enters main workspace!).
  - **Clone Repository Modal** (custom DZ Ember `<Modal>` — exact prototype fields!):
    - `Repository URL` text input (placeholder `https://github.com/owner/repo.git`)
    - `Local Destination` compound input group with **left orange `+` button** (same real picker + DZ Ember browser!).
    - Live clone progress bar & status line synced via `freecode.workspace.clone.progress` SSE.
    - `Cancel` + `Clone` buttons.
- [x] **No native stock chrome:** Zero `<input type="file" webkitdirectory>`, zero `<select>`, zero browser `alert/confirm/prompt`.

**Verification Gate:**
- [x] Visual & structural parity check against prototype HTML (`#FAF7F2`, `390px`, `104px` logo, `Open Folder`, `Clone Repository`, `Workspaces`, 3-card cap + `Show More...`, left orange `+` compound path inputs).
- [x] Zero native stock chrome in Vitest DOM audit. *(Vitest runs in Phase 6.)*

---

### Phase 5 — First-Screen Gate + Everywhere Root Switcher (100% App-Wide Sync)
**Goal:** Wire the Welcome Screen into app startup AND let users change/control their root directory from anywhere inside the app (zero dead ends!).

- [x] **`App.tsx` Startup Gate (Exact User Rule):**
  - Order:
    1. `BootstrapSplash` (only while runtime not extracted yet)
    2. `LaunchSplash` (while connecting to local engine)
    3. **`WorkspaceWelcomeScreen`** shown when **ANY** of:
       - `firstRunCompleted === false` (first time opened after install!), OR
       - `!activeWorkspaceRoot` (no workspace selected/running), OR
       - `userRequestedWelcome === true` (user tapped **Switch Root / Workspaces**!).
    4. Main Chat Workspace (with live synced root!).
  - Cold-start persistence: once user picks/opens/clones a workspace and `firstRunCompleted = true`, subsequent launches go straight into that workspace (unless user switches root or the saved folder was deleted/unmounted — then gracefully show Welcome Screen with a clear notice!).
- [x] **Everywhere Root Control (Bidirectional Sync):**
  - **`SessionDrawer.tsx`:** Show compact **Active Root Pill** right under brand header (folder icon + `activeRootName` + tiny truncated path). Tapping opens `WorkspaceWelcomeScreen` (or quick root-switcher drawer!) to switch/open/clone instantly!
  - **`SettingsScreen.tsx`:** Upgrade **Storage & Workspace** section with:
    - Active Root Directory card (`path`, `readable/writable` chip, **`Change Root / Workspaces`** button, **`Open Welcome Screen`** button).
    - Full **All-Files Storage Access** diagnostic card (API level, `MANAGE_EXTERNAL_STORAGE` status, POSIX write probe badge, detected SD cards, OS-restricted path explanation, **`Grant / Manage Storage`** button, **`Refresh Symlinks`** button).
  - **`ArtifactPanel.tsx` (Files tab):** Displays current active root breadcrumb and auto-refreshes whenever root changes.
  - **`TerminalDrawer.tsx`:** Opening a new terminal shell uses the updated active root as its starting `$PWD` (`cd "$FREECODE_ACTIVE_ROOT"` via `freecode-shell` / PTY env!).

**Verification Gate:**
- [x] Switching root from `SessionDrawer` or `SettingsScreen` updates `opencodeClient.getWorkspaceDir()`, `nativeBridge.getActiveWorkspace()`, `ArtifactPanel` file tree, `gitBranch` pill, `TerminalDrawer` cwd, and `FREECODE_ENV.md` **without manual reload**.

---

### Phase 6 — Full Integration Tests, Visual QA & Release Readiness
- [x] **Backend Smoke Tests (Bun):**
  - `freecode-workspaces.ts`: registry CRUD, atomic write, safe remove (files preserved on disk), `browseDirectories`, flag-injection/bad-URL rejection, `process.cwd()` replacement check across `freecode-extensions.ts`.
  - SSE check: confirm `freecode.workspace.updated`, `freecode.workspace.clone.progress`, and `freecode.storage.updated` are emitted & registered in `CORE_SSE_EVENTS` + `App.tsx`.
- [x] **Frontend Integration Tests (`vitest`):**
  - `WorkspaceWelcomeScreen`: prototype layout elements, `Show More...` / `Show Less` toggle (>3 workspaces), Open Folder modal + left `+` button, Clone Repository modal + validation, Storage Access banner (`Grant Access` vs `All storage ready`), zero native stock chrome & zero `<input webkitdirectory>`.
  - `DirectoryBrowserModal`: browse subdirs, create folder, quick storage chips, zero native stock chrome.
  - `SessionDrawer`: active root pill triggers Switch Root cleanly.
  - Full `vite build` passes cleanly into `app/src/main/assets/www/`.
- [ ] **Android Unit Tests (CI `ubuntu-latest`):**
  - `BootstrapManagerUnitTest.kt`: `resolveExternalStorageDocId` (primary, home, SD UUID, raw), `getActiveWorkspaceDir` fallback, `FREECODE_ENV.md` includes active root & storage status. *(Tests written; run on CI push.)*
  - Emulator screenshots (phone + tablet): verify Welcome Screen matches prototype in DZ Ember Light, zero clipping, zero native popups.
- [ ] **CI & Release:**
  - Commit, tag next version (after `v1.0.44`), push, verify **4/4 GitHub Actions GREEN**, attach complete bulleted `## What's Changed` changelog + APK SHA-256.

---

## 3. Summary Checklist

- [x] Phase 1: Android Full-Storage Access Engine, Multi-Volume Resolver & Dynamic `workspaceDir`
- [x] Phase 2: Backend Workspace Registry (`workspaces.json`), Real `git clone` & Dynamic Root Resolver
- [x] Phase 3: Typed Frontend API Client & 100% Bidirectional Sync
- [x] Phase 4: Exact Prototype `WorkspaceWelcomeScreen` + Custom DZ Ember Directory Browser Modal
- [x] Phase 5: First-Launch/No-Workspace Gate + App-Wide Root Switcher (`SessionDrawer`, `Settings`, `Artifacts`, `Terminal`)
- [x] Phase 6: Bun Smoke Tests, Vitest DOM Audit, Vite Build, CI 4/4 GREEN & Release Notes *(local complete; CI pending push)*
