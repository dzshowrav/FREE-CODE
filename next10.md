# FREE-CODE — Next10: Live Memory MCP Adapter & CI/Typecheck Hardening

> Status: **COMPLETE (local, unpushed)** — Phases 1–4 all implemented & locally verified. CI gates run live on next push (`v1.0.44`). Follow-up to `next9.md`.
> Based on exact repo state on 2026-12-27 (`HEAD 38b281a` + uncommitted `next7.md`–`next9.md` local work).

## Scope & Hard Rules
- Do **NOT** edit the `opencode/` submodule.
- Local `events` storage stays verbatim (**no secret removal** — user override); secret redaction applies **ONLY** to outbound remote MCP payloads.
- Bidirectional 100% full-sync: any backend MCP status/retry/error state reflects live in `MemoryManagerPanel.tsx` via `freecode.memory.updated` SSE with zero manual reload.
- Custom UI only (no native `<select>`, `<dialog>`, checkboxes, or `alert/confirm/prompt`).
- Do **NOT** push until the user approves.

---

## Phase 1 — Export & Reuse Existing MCP Transport (`freecode-tool-search.ts`)

**Why:** `opencode-runtime/src/freecode-tool-search.ts` already implements `invokeMcpServerRpc(cfg, method, params)` (line ~499) for `call_deferred_tool`. Reusing it avoids duplicate HTTP/stdio MCP transport code.

### Tasks
1. Inspect and export `invokeMcpServerRpc` from `opencode-runtime/src/freecode-tool-search.ts` (verify both HTTP/Streamable and stdio handling, timeout safety).
2. Add `resolveMcpServerConfig(serverName: string)` reading from `~/.config/opencode/opencode.json` checking both:
   - `mcp[serverName]` (active MCP servers)
   - `x_freecode_deferred_mcp[serverName]` (deferred MCP servers)
3. Return structured `{ found, cfg, isRemote, error }` so callers can distinguish missing server vs offline server cleanly.

### Done When
- Calling `resolveMcpServerConfig("demo")` returns exact config from `opencode.json` (and detects `isRemote` accurately from URL hostname — non-loopback = `true`).
- `invokeMcpServerRpc` is exported cleanly with zero behavior change to `tool_search` / `call_deferred_tool`.

---

## Phase 2 — Live Memory MCP Adapter Map & Retry Guard (`freecode-memory-db.ts`)

**Why:** Different MCP memory servers expose different tool names; auto-detecting via `tools/list` with a short timeout lets one small adapter cover them all without extra model calls.

### Tasks
1. Add `detectMemoryMcpAdapter(cfg, invokeRpc)` (cached briefly, short timeout):
   - Probe `tools/list` and match known save/search tool signatures:
     - Save tool priority: `create_entities`, `add_memory`, `save_memory`, `remember`, `store_memory`.
     - Search tool priority: `search_nodes`, `search_memory`, `recall_memory`.
   - Build exact payload shape per matched tool (e.g. `create_entities` wraps `{ entities: [{ name, entityType, observations: [sanitizedContent] }] }`; generic tools pass `{ content, scope, scopeKey, title, tags }`).
2. Upgrade `flushMcpOutbox()` in `opencode-runtime/src/freecode-memory-db.ts`:
   - Accept optional `maxAttempts` (default `5`) so dead servers do not retry infinitely on every poll while still keeping rows safely in `mcp_outbox`.
   - Return `{ ok, sent, failed, deadLetter, remaining, serverStatus: "connected" | "missing" | "offline" | "unsupported" }`.
   - Keep local entry winning on all conflicts; treat MCP results strictly as reference data (never auto-written to `USER.md` or hard rules).
3. Add `probeMemoryMcpServer(serverName)` returning live `{ status, saveTool, searchTool, isRemote, error }` for the UI status chip.

### Done When
- Adapter maps at least `create_entities` (reference memory MCP) and generic `add_memory` / `save_memory` payloads cleanly.
- Items failing `>= 5` times remain in DB safely (never dropped) and are surfaced clearly as retry-capped (`deadLetter`).

---

## Phase 3 — Wire Live `sender` into Gateway & UI Sync (`freecode-extensions.ts`, `opencodeClient.ts`, `MemoryManagerPanel.tsx`)

**Why:** Right now `POST /api/experimental/memory/mcp/flush` runs without a real `sender`, so clicking **Flush Outbox** only increments `attempts`.

### Tasks
1. In `opencode-runtime/src/freecode-extensions.ts`:
   - Add `GET /api/experimental/memory/mcp/status` → calls `probeMemoryMcpServer(cfg.server)` using `resolveMcpServerConfig`.
   - In `POST /api/experimental/memory/mcp/flush` → pass real `sender` built with `invokeMcpServerRpc` + `detectMemoryMcpAdapter`:
     - Always sends `sanitizedContent` (remote redacts API keys/tokens; local `events` stays verbatim).
     - Emits `freecode.memory.updated` SSE event (`action: "mcp_outbox_flushed"`, `{ sent, failed, remaining, serverStatus }`).
2. In `frontend/src/api/opencodeClient.ts`:
   - Add `getMemoryMcpStatus()`.
   - Update `flushMcpOutbox()` return type with `deadLetter` & `serverStatus`.
3. In `frontend/src/components/MemoryManagerPanel.tsx`:
   - Show live MCP status chip inside **MCP Sync** panel: `connected` (green) / `offline` (amber) / `missing` (muted) / `unsupported` (caution) + detected save tool name.
   - Show `sent / failed / remaining` feedback immediately on **Flush Outbox** click and auto-refresh via `freecode.memory.updated` SSE.

### Done When
- Local mock HTTP JSON-RPC MCP server end-to-end test proves:
  1. `remember` while server is down → queued in `mcp_outbox`.
  2. Server comes online → `POST /api/experimental/memory/mcp/flush` delivers payload to mock server.
  3. Remote payload has secrets redacted (`[REDACTED]`), local `memory.db` raw event stays verbatim.
  4. Outbox drains to `remaining === 0` and UI chip updates dynamically with zero manual reload.

---

## Phase 4 — CI Verification: `zero-token-memory.test.ts`, `opencode-server.mjs` Plugin Proof & `tsc`

**Why:** Local Termux lacks `typescript` and Gradle APK builds; CI (`.github/workflows/build-apk.yml`) is where `opencode-server.mjs`, Kotlin/Gradle, and emulator tests run.

### Tasks
1. **TypeScript typecheck (`tsc --noEmit`):**
   - **Option A (Recommended):** Add `typescript` to `frontend/package.json` `devDependencies` + `"typecheck": "tsc --noEmit"` script; fix any latent strict TS errors discovered; run in both local and CI.
   - **Option B (Lightweight):** Run `npx -p typescript tsc --noEmit` in `.github/workflows/build-apk.yml` only (smaller local `node_modules`).
2. **Add Zero-Call test to CI `test` job (`.github/workflows/build-apk.yml`):**
   - Right after `Install and test frontend` (line ~54), add:
     `bun test opencode-runtime/tests/zero-token-memory.test.ts`
3. **Add `opencode-server.mjs` plugin live-load smoke test in CI `test` job:**
   - Right after `Build vendored opencode headless server runtime` (line ~61):
     - Boot the built `opencode-server.mjs` on a temporary loopback port with isolated temp `HOME` + `freecode-memory-plugin.mjs` registered in `opencode.json` `plugins`.
     - Verify server responds healthy, plugin module loads without error, and `POST /api/experimental/memory/prompt-context` returns hard rules.
     - Kill server cleanly and fail CI immediately if plugin loading throws or silently fails.
4. **Kotlin/Gradle + Emulator gate (already present in `build-apk.yml`):**
   - Confirm `BootstrapManagerUnitTest` (`resolveExternalStorageDocId`, `ensureRuntimeEnvironmentGuide`, `ensureZeroTokenMemoryPlugin` if added) passes in CI `test` job.
   - Confirm `build` job produces verified signed Debug + Release APKs and `verify-emulator` passes.

### Done When
- Local: `bun test` (zero-call + live mock MCP outbox), `vitest`, `vite build`, and (if Option A) `npm run typecheck` all pass.
- CI (`build-apk.yml`): **4/4 jobs GREEN** including real `opencode-server.mjs` plugin smoke test, Kotlin unit tests, APK signature/isolation check, and emulator run.

---

## Execution Order & Release Strategy
| Phase | Est. Size | Goal |
|---|---|---|
| Phase 1 | Small | Export `invokeMcpServerRpc` + `resolveMcpServerConfig` |
| Phase 2 | Medium | Adapter map (`tools/list`), `maxAttempts`, `probeMemoryMcpServer` |
| Phase 3 | Small | Wire live `sender` in `/mcp/flush` + UI status chip + mock MCP E2E test |
| Phase 4 | Small | Upgrade `build-apk.yml` (zero-call test, plugin smoke test, `tsc --noEmit`) |

- Complete Phases 1–4 locally, verify all tests green, then wait for user `push` approval before tagging **`v1.0.44`** (with complete bulleted `## What's Changed` changelog + compare link).
