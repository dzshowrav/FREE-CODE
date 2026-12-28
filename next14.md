# FREE-CODE — Next14: MCP Authentication, API Keys, Custom Headers & OAuth (`needs_auth`)

> Status: **COMPLETE (local, unpushed — Phases 1–5 verified locally).**  
> Based on repo inspection after `next13.md` (HEAD `3997514` + local uncommitted `next13.md`).  
> Rule: **Do NOT edit `opencode/` submodule. Do NOT commit/tag/push without explicit user permission.**

---

## 1. Current Gap (Ground Truth)

Backend already supports parts of MCP auth:
- `freecode-marketplace.ts:291,480` extracts `envHints` (e.g. `NARAROUTER_API_KEY`, `GITHUB_TOKEN`, `EXA_API_KEY`).
- Remote HTTP/SSE configs accept `headers: { Authorization: "Bearer {env:VAR_NAME}" }` (`freecode-marketplace.ts:123`).
- Upstream `opencode/packages/core/src/mcp/oauth.ts` implements OAuth + `needs_auth` status, and `opencodeClient.ts:1524-1542` exposes `/api/integration/:id/connect/oauth`.

What is **missing** in UI & wiring:
1. No input fields for **API keys / env vars / Authorization headers** in `Add & Persist MCP Server` (`WorkspaceHubModal.tsx:497`) or in `MarketplaceView.tsx` Security Review modal (`envHints` is read-only text).
2. No **`Keys / Configure`** editor on existing MCP servers to add, rotate, or delete keys/headers.
3. No **`Authenticate` (OAuth)** button on **`needs_auth`** cards (`WorkspaceHubModal.tsx:613` and `MarketplaceView.tsx:161` treat `needs_auth` the same as `failed`).
4. No dedicated `0600` private secrets vault separating raw credentials from readable config files.

---

## 2. Hard Invariants

1. **Zero `opencode/` submodule edits.**
2. **Never return raw secret values from GET endpoints** — API responses always return masked values (`••••••••`) + `hasValue: true` + key names.
3. **Never write raw keys into shared storage (`/storage/emulated/0`)** — store strictly inside app-private `~/.config/opencode/mcp-secrets.json` with POSIX mode **`0600`** via atomic `tmp + rename`.
4. **Never log raw API keys, Bearer tokens, or header values** in stdout/stderr/toasts.
5. **100% bidirectional live sync:** updating/deleting keys or completing OAuth triggers upstream reload, emits `"freecode.mcp.updated"`, and refreshes `WorkspaceHubModal`, `MarketplaceView`, and `App` with zero manual reload.
6. **Zero native dialogs/selects/checkboxes** — custom DZ Ember modals & password fields with Show/Hide eye toggle only.
7. **Distinguish `needs_auth` (amber/accent + `Authenticate`) from `failed` (red + `Repair` / `Connect`).**

---

## 3. Architecture Overview

```text
MarketplaceView Security Review (envHints inputs)
WorkspaceHubModal (Add MCP + Keys Modal + Bearer quick-fill)
                        │
                        ▼
     GET/PUT/DELETE /api/experimental/mcp/:server/secrets
                        │
                        ▼
  opencode-runtime/src/freecode-mcp-secrets.ts (new)
   ├── Stores atomically in ~/.config/opencode/mcp-secrets.json (chmod 0600)
   ├── Masks values on GET ("••••••••")
   ├── Injects `env` into local stdio configs (`process.env` + `cfg.environment`/`cfg.env`)
   └── Injects `headers` (e.g. `Authorization: Bearer ...`) into remote HTTP/SSE configs
                        │
                        ├──► triggerUpstreamReload(opts)
                        └──► emitCustomSseEvent("freecode.mcp.updated", ...)

needs_auth (OAuth) MCP card ──► "Authenticate" button
                        │
                        ▼
   POST /api/integration/:id/connect/oauth (existing upstream API)
                        ├──► opens returned auth URL via nativeBridge / xdg-open
                        └──► polls status until loopback callback finishes ──► "connected"
```

---

## 4. Implementation Phases (5 Phases)

### Phase 1 — Private `0600` MCP Secrets Vault (`freecode-mcp-secrets.ts`)
- **Files:**
  - **New:** `opencode-runtime/src/freecode-mcp-secrets.ts`
- **Build:**
  - Schema at `~/.config/opencode/mcp-secrets.json` (mode `0600`, atomic `.tmp` + `renameSync`):
    ```json
    {
      "version": 1,
      "servers": {
        "github": {
          "env": { "GITHUB_TOKEN": "..." },
          "headers": {}
        },
        "nararouter": {
          "env": { "NARAROUTER_API_KEY": "..." },
          "headers": { "Authorization": "Bearer ..." }
        }
      },
      "updatedAt": 0
    }
    ```
  - Export helpers:
    - `getMcpSecretsFilePath()`
    - `listMaskedMcpSecrets(serverName?)` — returns key names + `{ masked: "••••••••", configured: true }`, **never** raw values.
    - `setMcpServerSecrets(serverName, { env?, headers? })` — merges non-empty values; empty string skips overwrite; `null` deletes a key; enforces `chmod 0600`.
    - `deleteMcpServerSecrets(serverName, keys?)` — removes specific keys or entire server entry.
    - `applyMcpSecretsToConfig(serverName, cfg)` — returns config copy with vault `env` injected into local stdio servers (`environment` / `env`, matching upstream OpenCode shape) and vault `headers` merged into remote HTTP/SSE servers; also populates `process.env[k]` for `{env:VAR}` template references without overwriting unrelated system vars (`PATH`, `HOME`, `PREFIX`, `LD_LIBRARY_PATH` blocked by denylist!).
    - `maskSecretValue(val)` — always returns `"••••••••"`.
    - `diagnoseAuthError(errText)` — detects `401`, `403`, `unauthorized`, `invalid api key`, `missing token`, `needs_auth` and returns clean UI hint (`"Missing or invalid API key — tap Keys to configure"` or `"Sign in required — tap Authenticate"`).
- **Done when:** Bun smoke test confirms `0600` file mode, atomic write, masked GET output, denylist blocking `PATH`/`LD_LIBRARY_PATH`, local `env` + remote `headers` injection, and deletion.

### Phase 2 — Backend Secrets API, Auto-Injection & OAuth Bridge (`freecode-extensions.ts`)
- **Files:**
  - `opencode-runtime/src/freecode-extensions.ts`
- **Build:**
  - Add auth-protected endpoints:
    - **`GET /api/experimental/mcp/:server/secrets`** → returns masked `{ server, env: [{ key, masked, configured }], headers: [{ key, masked, configured }] }`
    - **`PUT /api/experimental/mcp/:server/secrets`** → saves `env` / `headers` in `0600` vault, re-applies to global config (`mcp.servers[server]` or flat `mcp[server]`), triggers upstream reload, emits `"freecode.mcp.updated"`
    - **`DELETE /api/experimental/mcp/:server/secrets`** → deletes one key or all secrets for `:server`, removes matching injected fields from config, triggers reload, emits `"freecode.mcp.updated"`
  - Wire **`applyMcpSecretsToConfig(...)`** into:
    - `POST /api/experimental/marketplace/install` (`kind === "mcp"`): accepts optional `body.secrets: { env?, headers? }`, stores in vault before saving config!
    - `PUT /api/experimental/mcp/:server`: accepts optional `secrets` (or extracts inline `env`/`headers` safely into the vault) before forwarding upstream.
    - `POST /api/experimental/mcp/repair`: preserves & re-injects vault secrets during `next13.md` direct-Node rewrite!
  - On `DELETE /api/experimental/mcp/:server` (server removed): clean up its vault entry automatically.
  - Export clean OAuth check/start helper route **`POST /api/experimental/mcp/:server/auth/start`** (if needed to normalize upstream `/api/integration/:id/connect/oauth` response into `{ url, attemptId, mode }`) so frontend handles `needs_auth` uniformly with zero `opencode/` edits.
- **Done when:** Saving a key via API updates `mcp-secrets.json` (`0600`), injects into config, emits `"freecode.mcp.updated"`, and never leaks raw key in any `GET` response.

### Phase 3 — Security Review Key Inputs (`MarketplaceView.tsx`)
- **Files:**
  - `frontend/src/api/opencodeClient.ts`
  - `frontend/src/components/MarketplaceView.tsx`
- **Build:**
  - Add client helpers in `opencodeClient.ts`:
    - `getMcpSecrets(server)`
    - `setMcpSecrets(server, patch)`
    - `deleteMcpSecrets(server, payload?)`
    - `startMcpOAuth(server)` (reuses existing `startIntegrationOAuth` / `/api/experimental/mcp/:server/auth/start`)
  - Inside `MarketplaceView` Security Review modal:
    - Whenever `reviewEnvHints.length > 0`, render a clean custom DZ Ember **Credentials (optional now, saved privately)** section with one password input per hinted variable (e.g. `NARAROUTER_API_KEY`, `GITHUB_TOKEN`, `EXA_API_KEY`), each with a Show/Hide eye toggle!
    - Clear hint note: `"Stored privately on device (0600). Masked after saving."`
    - Pass entered non-empty values in `secrets.env` (and auto-map `Authorization: Bearer ...` when server is remote HTTP/SSE expecting Bearer auth!) during install.
    - Clear React state immediately after install so keys never linger in memory.
- **Done when:** Installing a Marketplace MCP server with `envHints` lets the user enter API keys right inside Security Review and saves them privately on first click.

### Phase 4 — `Add MCP` Auth Form, `Keys` Modal & `needs_auth` `Authenticate` Button
- **Files:**
  - **New:** `frontend/src/components/McpSecretsModal.tsx` (custom DZ Ember modal — zero native chrome)
  - `frontend/src/components/WorkspaceHubModal.tsx`
  - `frontend/src/components/MarketplaceView.tsx`
  - `frontend/src/utils/mcpDiagnostics.ts`
- **Build:**
  - Extend `diagnoseMcpUiError(...)` with `isAuthError` (`401`/`403`/`unauthorized`/`invalid api key`/`missing token`) and `isNeedsAuth` (`needs_auth`).
  - Inside **`WorkspaceHubModal.tsx` → `Add & Persist MCP Server`**:
    - Add collapsible **Auth / API Key / Env Vars** drawer:
      - Local stdio: key/value `Env Vars` rows (`+ Add Env Var`, password input with eye toggle).
      - Remote HTTP/SSE: quick **`Bearer Token`** input (auto-generates `Authorization: Bearer <token>`) + custom `Headers` rows.
  - On **every** MCP server card in `WorkspaceHubModal.tsx`:
    - Add custom **`Keys`** (`KeyRound`) button opening `McpSecretsModal` (shows masked existing keys, lets user add/rotate/delete env vars & headers, triggers live reconnect + reload).
    - Visually differentiate **`needs_auth`** (amber/accent pill) from `failed` (danger pill).
    - On **`needs_auth`** cards (in **both** `WorkspaceHubModal.tsx` and `MarketplaceView.tsx`): show **`Authenticate`** button that launches the OAuth URL via `nativeBridge.openExternalUrl(url)` (fallback `window.open`), polls status every 2s (up to 2 min with Cancel button), and refreshes to **`connected`** automatically!
    - On `401` / `isAuthError` cards: show clean hint + **`Keys`** button right beside `Connect`.
- **Done when:** Users can configure API keys/headers on add, rotate/delete them anytime via **`Keys`**, and sign into OAuth MCP servers via **`Authenticate`** with zero manual shell/JSON editing.

### Phase 5 — Verification & End-to-End Tests
- **Automated (local):**
  1. `bun` smoke test for `freecode-mcp-secrets.ts`: `0600` perms, atomic write, masked list (never contains raw key), denylist blocks `PATH`/`LD_LIBRARY_PATH`, local `env` injection, remote `headers` injection, delete cleanup, `diagnoseAuthError` (`401`/`needs_auth`).
  2. Vitest (`ui.test.tsx`):
     - `MarketplaceView` Security Review renders password inputs for `envHints` and passes `secrets` on install.
     - `WorkspaceHubModal` renders collapsible Auth/Bearer form, opens `McpSecretsModal` on `Keys`, masks saved keys, updates/deletes cleanly.
     - `needs_auth` card shows **`Authenticate`** button (distinct from `Repair` / `failed`), zero native chrome audit passes.
  3. Full Vitest suite + Vite production build.
  4. `opencode/` submodule untouched check.
- **CI / On-Device (only after explicit `push` approval):**
  - GitHub Actions CI (`testDebugUnitTest`, `tsc --noEmit`, signed APKs, Phone + Tablet emulator tests).
  - Real phone check:
    - Add/install a key-based MCP (e.g. `NaraRouter MCP` with `NARAROUTER_API_KEY` or `GitHub MCP` with `GITHUB_TOKEN`) → verify `connected` and secret masked in UI (`••••••••`).
    - Verify `ls -la ~/.config/opencode/mcp-secrets.json` shows `-rw-------` (`0600`).
    - Trigger `needs_auth` on an OAuth MCP server → verify **`Authenticate`** opens browser login and completes cleanly.

---

## 5. Honest Notes & Out of Scope
- Android Keystore / `EncryptedSharedPreferences` hardware-backed wrapping can be layered later if desired; POSIX `0600` inside app-private `dev.freecode.app/files/home/.config/opencode/` already isolates secrets from other Android apps and shared storage.
- Exact OAuth client registration metadata (`https://opencode.ai/oauth/opencode/client.json`) is handled by upstream `opencode` — some third-party OAuth providers may still reject unknown redirect URIs if they require manual app registration; for those, static API Key / Bearer Token mode remains available.
- Never commit/tag/push without explicit user permission.
