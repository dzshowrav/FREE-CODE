# FREE-CODE — Next15: Strict Role-Based Global Tool Permissions (`Read Only` / `Ask` / `Full`)

> Status: **COMPLETE (local, unpushed — Phases 1–3 verified locally).**  
> Strictly **3 phases** — fixes `Ask` silently running `shell`/`freecode-pkg install`/tools, incomplete `Read Only`/`Full` rules, saved `Always allow` bypass visibility, and optimistic-UI rollback/SSE sync.  
> Rule: **Do NOT edit `opencode/` submodule. Do NOT commit/tag/push without explicit user permission.**

---

## 1. Proven Root Causes (Ground Truth)

1. **`Ask` mode only flagged 5 destructive shell regexes** (`opencode-runtime/src/freecode-extensions.ts:366-372`):
   `rm *`, `*rm *`, `dd *`, `mkfs*`, `chmod -R*`. Everything else (`freecode-pkg install php`, `npm install`, `curl`, `edit`, `write`, `patch`, `delete`, `webfetch`, `websearch`, `subagent`, `external_directory`, MCP tools) fell through to upstream `build` agent defaults (`allow`) and executed silently without asking!
2. **`Full` mode was incomplete** (`freecode-extensions.ts:350-355`): only allowed `shell`, `edit`, `write` — missing `patch`, `delete`, `remove`, `external_directory`, `webfetch`, `websearch`, `subagent`, `artifact_publish`, and MCP (`*`).
3. **`Read Only` mode was incomplete** (`freecode-extensions.ts:357-364` & `App.tsx:1108`): only denied `shell`, `edit`, `write`, `patch`, `delete` — missing `remove`, `artifact_publish`, `subagent`, `external_directory`, and mutating MCP tools.
4. **Sync & rollback gaps**:
   - `App.tsx:2917-2929` updates `setPermissionMode(mode)` optimistically and does **not** roll back when `PUT /api/experimental/permission-mode` fails (leaving UI showing `Ask` while backend keeps an older mode).
   - No live SSE event (`"freecode.permission.mode.updated"`) or warning when saved `Always allow` rules (`permission.ts:223-232`) override `Ask` prompts.

---

## 2. Exact Role Matrix (Target Contract)

| Action / Tool | **Read Only** | **Ask** | **Full** |
| --- | --- | --- | --- |
| `read`, `glob`, `grep`, `list`, `ls`, `ui_guide`, read-only `memory_*` | `allow` | `allow` | `allow` |
| `shell`, `bash` (AI-initiated) | `deny` | **`ask` (`*`)** | `allow` |
| `edit`, `write`, `patch`, `delete`, `remove` | `deny` | **`ask` (`*`)** | `allow` |
| `external_directory`, `artifact_publish`, `subagent` | `deny` | **`ask` (`*`)** | `allow` |
| `webfetch`, `websearch` | `ask` | **`ask` (`*`)** | `allow` |
| Third-party / mutating MCP tools | `deny` | **`ask` (`*`)** | `allow` |
| Direct `!cmd` (`POST /api/experimental/shell/run`) | `403 Blocked` | Allowed (user typed) | Allowed |

---

## 3. Implementation Plan (3 Phases)

### Phase 1 — Strict Backend Rule Engine & Live SSE Event
- **Files:**
  - `opencode-runtime/src/freecode-core-mcp.ts` (add `"freecode.permission.mode.updated"` to `CORE_SSE_EVENTS` → **13** total)
  - `opencode-runtime/src/freecode-extensions.ts`
- **Build:**
  - Replace `buildPermissionRulesForMode(mode)` (`freecode-extensions.ts:349-373`) with the exact strict **Role Matrix** above:
    - **`full`**: explicit `allow` for `*` (plus explicit `shell`, `bash`, `edit`, `write`, `patch`, `delete`, `remove`, `external_directory`, `webfetch`, `websearch`, `subagent`, `artifact_publish`, `read`, `glob`, `grep`, `list`, `ls`).
    - **`readonly`**: explicit `allow` for read-only inspection actions (`read`, `glob`, `grep`, `list`, `ls`, `ui_guide`), **`ask`** for network (`webfetch`, `websearch`), and **`deny`** for `*` mutation/exec (`shell`, `bash`, `edit`, `write`, `patch`, `delete`, `remove`, `external_directory`, `artifact_publish`, `subagent`, `mcp_*` mutations). Keep `deny` rules **last** so they always win in upstream policy evaluation.
    - **`ask`**: explicit `allow` for safe read-only inspection (`read`, `glob`, `grep`, `list`, `ls`, `ui_guide`) and explicit **`ask`** for `*` actions that run or mutate (`shell`, `bash`, `edit`, `write`, `patch`, `delete`, `remove`, `external_directory`, `webfetch`, `websearch`, `subagent`, `artifact_publish`).
  - Also apply the **same role rules** to `PUT /api/experimental/permission-mode` saving **both** global `permissions: rules` AND per-agent override guard (`freecode.permissionMode`) so upstream `build` agent defaults cannot silently bypass `Ask` or `Read Only`.
  - Optionally accept `{ mode, clearSavedAllows?: boolean }` in `PUT /api/experimental/permission-mode` — when switching to `Ask` with `clearSavedAllows: true`, clears `Always allow` entries so `Ask` really prompts on every shell/tool call!
  - Emit `emitCustomSseEvent("freecode.permission.mode.updated", { mode, rules })` on every update.
  - Also enforce `readonly` check in `POST /api/experimental/shell/run` (already `403`) and include crisp error message on `Ask` if a request originates without user approval.
- **Done when:** Bun smoke test confirms every row of the Role Matrix matches (`Ask` marks `shell *`, `edit *`, `write *`, `subagent *`, `webfetch *`, etc. as `ask`; `Read Only` marks them `deny`; `Full` marks them `allow`), and `CORE_SSE_EVENTS` contains `"freecode.permission.mode.updated"`.

### Phase 2 — Frontend Strict Enforcement, Rollback & Full Sync
- **Files:**
  - `frontend/src/App.tsx`
  - `frontend/src/components/composer/ComposerMetaBar.tsx`
  - `frontend/src/api/opencodeClient.ts`
- **Build:**
  - Add `"freecode.permission.mode.updated"` to the SSE allowlist in `App.tsx` and update `setPermissionMode(data.mode)` live with zero manual reload.
  - Fix **`onChangePermissionMode`** (`App.tsx:2917-2929`): save `const prev = permissionModeRef.current`; on API error **roll back** `setPermissionMode(prev)` + danger toast so UI never lies about the active mode!
  - Tighten **`permission.asked` handler** (`App.tsx:1094-1118`):
    - **`full`**: auto-reply `"once"` (all actions).
    - **`readonly`**: auto-reject **every** mutating/exec/subagent/artifact/external action (not just the old 7-word regex!) — allow only read-only inspect actions.
    - **`ask`**: always queue the real `PermissionDialog` for every `permission.asked` event (never silently auto-approve!).
  - Re-fetch `opencodeClient.getPermissionMode()` on SSE reconnect / boot so UI always reflects backend truth.
  - Update `PERM_META` subtitles in `ComposerMetaBar.tsx` so they match reality honestly:
    - `Full`: `"Auto-approve all tools"`
    - `Ask`: `"Confirm shell, edits & tools"`
    - `Read Only`: `"Inspect only (blocks edits & shell)"`
- **Done when:** Switching modes while offline rolls back cleanly with toast; switching online syncs immediately via SSE; `Read Only` rejects mutating/shell requests; `Ask` shows real `PermissionDialog` for every shell/edit/tool request; `Full` auto-approves all.

### Phase 3 — Verification & Tests (Local + CI Checklist)
- **Automated (local):**
  1. **Bun unit test** over `buildPermissionRulesForMode` for all 3 modes (`readonly`, `ask`, `full`) asserting every single action in the Role Matrix — specifically confirming **`freecode-pkg install php` / `shell *` is `ask` in `Ask` mode, `deny` in `Read Only`, and `allow` in `Full`**.
  2. **Vitest (`ui.test.tsx`):**
     - `onChangePermissionMode` rollback test when API fails (UI reverts to previous mode!).
     - SSE `"freecode.permission.mode.updated"` live sync test.
     - `ComposerMetaBar` shows updated honest subtitles for `Full`, `Ask`, `Read Only`.
     - SSE drift guard passes (`CORE_SSE_EVENTS` count = **13**).
  3. Full Vitest suite + Vite production build + `opencode/` submodule untouched check.
- **On-Device / CI (only after explicit `push` approval):**
  - GitHub Actions CI (`testDebugUnitTest`, `tsc --noEmit`, signed APKs, Phone + Tablet emulator tests).
  - Real phone check inside a project:
    - **`Ask` mode** → ask AI to run `freecode-pkg install php` → **MUST pop `PermissionDialog` before executing!**
    - **`Read Only` mode** → ask AI to edit a file or run `!ls` → **MUST be blocked/rejected!**
    - **`Full` mode** → runs without blocking prompts.

---

## 4. Honest Note
- Upstream `opencode` `Always allow` rules saved in SQLite (`permission.ts:223-232`) take precedence over `ask` rules when a user previously clicked **"Always allow"** for a specific command/action. Use **Saved Rules** in Capabilities Hub (or the optional `clearSavedAllows` flag when switching to `Ask`) to clear any old permanent allows.
- Never commit/tag/push without explicit user permission.
