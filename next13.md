# FREE-CODE — Next13: Bulletproof Fix for `npx` / `#!/usr/bin/env node` Exit 127 MCP Servers

> Status: **COMPLETE (local, unpushed — Phases 1–5 verified locally).**  
> Root cause live-reproduced on device (2026-12-28) from `Screenshot_20261227-161218.jpg` & `Screenshot_20261227-161146.jpg`.  
> Rule: **Do NOT edit `opencode/` submodule. Do NOT commit/tag/push without explicit user permission.**

---

## 1. Proven Root Cause (Summary)

Both `filesystem` and `sequential-thinking` failed with:
```text
Connection closed: MCP server process exited with code 127:
npm notice run gitvault-cloud@1.0.0 npx
npm notice run 'mcp-server-filesystem' .
sh: 1: mcp-server-filesystem: not found
```
1. **`npm notice run gitvault-cloud@1.0.0 npx` is a red herring:** `libnpmexec` reads the active workspace's `package.json` (`/storage/emulated/0/Download/gitvault` → `"name": "gitvault-cloud", "version": "1.0.0"`), wraps the command into a fake `scripts.npx`, and logs that name. `gitvault-cloud` itself is **not** executing.
2. **Real culprit — missing `/usr/bin/env` + `LD_PRELOAD` stripped:**
   - Every npm stdio MCP binary starts with `#!/usr/bin/env node`.
   - Android has **no `/usr/bin/env`** (only `/system/bin/env` and `$PREFIX/bin/env`).
   - `BootstrapManager.kt:1922` intentionally runs `env.remove("LD_PRELOAD")`, so Termux's `libtermux-exec.so` shebang translator is **not** active.
   - `opencode-server.mjs` runs natively outside `proot`, and `opencode/packages/core/src/mcp/stdio.ts:105` spawns `npx` directly.
   - When `npx` invokes `sh -c "'mcp-server-sequential-thinking'"`, the kernel returns `ENOENT` for `/usr/bin/env`, and `sh` (dash) reports **`sh: 1: mcp-server-*: not found` (`exit 127`)** — even when the binary exists in `$PREFIX/bin` or `~/.npm/_npx`.
3. **Secondary risks:**
   - `/storage/emulated/0` (`/mnt/installer/0/emulated`) is mounted **`noexec`**, so binaries inside shared-storage `node_modules/.bin` can never execute directly.
   - `opencode-runtime/src/freecode-marketplace.ts:74-106` seeds raw `["npx", "-y", "@modelcontextprotocol/server-..."]`.
   - Existing `npx` wrapper in `BootstrapManager.kt:959` does no shebang rewrite.

---

## 2. Hard Invariants

1. **Zero `opencode/` submodule edits.** Fix in `opencode-runtime/`, `app/src/main/java/dev/freecode/app/`, and `frontend/`.
2. **Works for ALL npm stdio MCP servers:** built-in Marketplace seeds (`filesystem`, `sequential-thinking`, `memory`), live MCP Registry installs, user-added `Add & Persist MCP Server` entries, and `Scan mcp.json` imports.
3. **Existing broken configs auto-heal** without forcing the user to delete and re-add servers manually.
4. **No `npm notice run <workspace>@<ver> npx` pollution** in MCP stderr/UI cards.
5. **100% bidirectional sync:** backend normalizer/repair updates config, triggers upstream reload, emits live SSE event (`freecode.mcp.updated` or existing hub refresh), and UI shows clean status + one-tap **Repair** button when any server fails with `exit 127` / `bad interpreter` / `not found`.
6. **Never touch `LD_PRELOAD`** (keep `libtermux-exec.so` removed to preserve side-by-side safety with real Termux).

---

## 3. Architecture Overview

```text
Marketplace Install / Add MCP / Scan mcp.json / Existing Config Auto-Heal
                                │
                                ▼
             opencode-runtime/src/freecode-mcp-exec.ts (new)
              ├── Detects `["npx", "-y", "<pkg>", ...args]`
              ├── Installs/resolves `<pkg>` inside `$PREFIX/lib/node_modules` (executable internal FS, NEVER `/storage/emulated/0`)
              ├── Resolves `package.json` `bin` entrypoint to absolute JS path (`.js`/`.mjs`/`.cjs`)
              └── Rewrites command to:
                      ["<PREFIX>/bin/node", "<abs-entry.js>", ...args]
                  (fallback: ["<PREFIX>/bin/freecode-mcp-exec", "<pkg>", ...args] for non-JS bins)
                                │
                                ▼
      $PREFIX/bin/freecode-mcp-exec + smart $PREFIX/bin/npx wrapper (BootstrapManager.kt)
              ├── Rewrites `#!/usr/bin/env <cmd>` → `#!<PREFIX>/bin/<cmd>` inside `$PREFIX/bin` & `~/.npm/_npx`
              └── Launches `node <abs-entry.js>` directly (0ms npx overhead, 0 `npm notice` spam, 0 exit 127!)
```

---

## 4. Implementation Phases (5 Phases)

### Phase 1 — Direct-Node MCP Launcher Helper (`freecode-mcp-exec.ts`)
- **Files:**
  - **New:** `opencode-runtime/src/freecode-mcp-exec.ts`
  - **New (test):** `opencode-runtime/src/test/freecode-mcp-exec.test.ts` (or bun script check)
- **Build:**
  - `parseNpxCommand(cmd: string[])`: parses `["npx", "-y" | "--yes" | "-p <pkg>", "<pkg>", ...args]` safely (ignores non-npx commands like `node`, `python3`, remote URLs).
  - `resolveInstalledNpmBin(pkgSpec: string, prefix: string, home: string)`:
    1. Checks `$PREFIX/lib/node_modules/<pkg>/package.json` `bin` map (and `~/.npm/_npx/*/node_modules/<pkg>/package.json`).
    2. Returns `{ nodeBin, entryPath, resolvedFrom }` when found on executable internal storage (never returns `/storage/emulated/0` paths).
    3. Rewrites `#!/usr/bin/env node` → `#!<PREFIX>/bin/node` only if launching via shell; prefers direct `[nodeBin, entryPath, ...args]` which doesn't even read the shebang!
  - `ensureNpmMcpPackage(pkgSpec: string, prefix: string, home: string)`:
    - If not already resolved, runs `npm install --global --prefix <prefix> --no-fund --no-audit --loglevel=error <pkgSpec>` inside `$HOME` (NOT the workspace dir, so `gitvault-cloud@1.0.0` is never read and `noexec` `/storage/emulated/0` is never touched).
    - Calls `resolveInstalledNpmBin(...)` afterwards.
  - `normalizeMcpServerConfig(cfg, prefix, home, options)`: converts `npx -y <pkg> ...args` → `{ ...cfg, command: [nodeBin, entryPath, ...args] }` (preserving `env`, `enabled`, etc.). Also upgrades `["npx", ..., "@modelcontextprotocol/server-filesystem", "."]` to pass an explicit workspace root when provided (`activeRoot`), so it never binds to the wrong cwd.
  - `diagnoseMcpError(errText: string)`: detects `exit code 127`, `bad interpreter`, `/usr/bin/env`, `not found`, and returns a clean human-readable hint (`"Missing /usr/bin/env on Android — tap Repair to switch to direct Node launch"`) stripping noisy `npm notice run ...` lines.
- **Done when:** Unit smoke test converts `npx -y @modelcontextprotocol/server-sequential-thinking` and `npx -y @modelcontextprotocol/server-filesystem .` to direct `[nodeBin, absEntry, ...]` with zero `/usr/bin/env` dependency.

### Phase 2 — Wire Marketplace Seeds, Install Route & Auto-Repair Endpoint
- **Files:**
  - `opencode-runtime/src/freecode-marketplace.ts`
  - `opencode-runtime/src/freecode-extensions.ts`
- **Build:**
  - Update `POST /api/experimental/marketplace/install` (`freecode-extensions.ts:2290`) to run `normalizeMcpServerConfig(...)` (installing package if needed) before writing `mcp.servers[key]`, returning `{ ok: true, ..., command, resolvedDirectNode: true }`.
  - Add **`POST /api/experimental/mcp/repair`** (auth-protected):
    - Accepts `{ name?: string }` (repair one server, or all broken/npx stdio servers when omitted).
    - Rewrites broken `npx` entries in global config to direct `[nodeBin, entryPath, ...args]`, triggers `triggerUpstreamReload(opts)`, emits live SSE event (`"freecode.mcp.updated"` or existing refresh event — add to `CORE_SSE_EVENTS` + `App.tsx` allowlist if new!).
    - Returns per-server repair report `{ repaired, skipped, failed }`.
  - Also run a lightweight non-blocking normalization pass on `POST /api/experimental/mcp/scan` (`Scan mcp.json`) and whenever adding a local stdio MCP server through our extension route, so newly added `npx -y ...` servers work immediately.
  - Keep `freecode-marketplace.ts` seed `installCommand` readable for UI display while normalizing at install time (plus include `env: { npm_config_loglevel: "error" }` fallback if direct resolution ever falls back offline).
- **Done when:** Installing `filesystem` or `sequential-thinking` from Marketplace or calling `POST /api/experimental/mcp/repair` rewrites config to direct `node <abs-entry.js>` and connects cleanly.

### Phase 3 — Android `npx` Wrapper & Shebang Auto-Fixer Safety Net
- **Files:**
  - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
  - `app/src/test/java/dev/freecode/app/BootstrapManagerUnitTest.kt`
- **Build:**
  - Reuse the existing shebang rewrite logic near `BootstrapManager.kt:2998` to expose `fixEnvShebangsInDir(dir: File, prefixDir: File): Int` (safe on text scripts starting with `#!/usr/bin/env <tool>`, skips ELF binaries, skips symlinks outside `$PREFIX`/`$HOME`).
  - Upgrade `ensureNpmCliInstalled()` (`BootstrapManager.kt:919`):
    - Make `$PREFIX/bin/npx` a smart wrapper script (or Node shim):
      - Sets `npm_config_loglevel=error` (unless user overrides) to suppress `npm notice run <workspace>@<ver> npx` noise.
      - Before/after executing `npx-cli.js`, fixes `#!/usr/bin/env node` → `#!$PREFIX/bin/node` inside `$PREFIX/bin` and `$HOME/.npm/_npx` (fast incremental scan).
      - Also honors `FREECODE_MCP_NO_WORKSPACE_PKG` / avoids polluting workspace `package.json`.
    - Run `fixEnvShebangsInDir(File(prefixDir, "bin"), prefixDir)` once during bootstrap / repair when needed.
  - Never add `LD_PRELOAD=libtermux-exec.so`.
- **Done when:** Even a manual user-run `npx -y <any-npm-pkg>` inside `dev.freecode.app` (with `LD_PRELOAD` unset) executes cleanly with zero `/usr/bin/env: bad interpreter` or `exit 127`.

### Phase 4 — Frontend Clean Diagnostics & One-Tap **Repair** UI (`WorkspaceHubModal.tsx`)
- **Files:**
  - `frontend/src/api/opencodeClient.ts`
  - `frontend/src/components/WorkspaceHubModal.tsx`
  - `frontend/src/App.tsx` (listen for SSE refresh if added)
- **Build:**
  - Add `repairMcpServers(name?: string)` to `opencodeClient.ts` calling `POST /api/experimental/mcp/repair`.
  - In **MCP tab** AND **Marketplace `NEEDS ATTENTION` cards** (`WorkspaceHubModal.tsx`):
    - Strip noisy `npm notice run ...` lines from displayed error text and show a crisp reason when `exit 127` / `bad interpreter` / `not found` is detected (`"Android missing /usr/bin/env — switch to direct Node launcher"`).
    - Add a custom DZ Ember **`Repair`** button (per-server next to `Connect` / `Remove`, plus a **`Repair All`** button when 2+ servers fail with `127`/shebang errors). Zero native dialogs/selects.
    - On click: call `repairMcpServers(name)` → show spinner → toast result → auto-refresh MCP status list live.
  - Update `Add & Persist MCP Server` placeholder/helper note: `"npx -y ... auto-converts to direct node on Android"`.
- **Done when:** Both screenshots' `filesystem` and `sequential-thinking` error cards display a clean human hint + working **`Repair`** button that fixes them live with zero manual config editing.

### Phase 5 — Verification & End-to-End Tests
- **Automated (local):**
  1. `bun` smoke test for `freecode-mcp-exec.ts`:
     - `parseNpxCommand` covers `-y`, `--yes`, scoped `@modelcontextprotocol/server-filesystem .`, extra args, and non-npx commands.
     - `resolveInstalledNpmBin` resolves real fixture `package.json` `bin` (string & object forms) and **rejects `/storage/emulated/0` paths**.
     - `diagnoseMcpError` turns exact screenshot error (`npm notice run gitvault-cloud@1.0.0 npx ... sh: 1: mcp-server-filesystem: not found`) into clean Android hint.
     - Direct `node <entry.js>` spawn works even with `LD_PRELOAD=""` and `/usr/bin/env` absent!
  2. Kotlin unit test in `BootstrapManagerUnitTest.kt`:
     - `fixEnvShebangsInDir` rewrites `#!/usr/bin/env node` → `#!<prefix>/bin/node` and ignores binary ELF files.
     - `ensureNpmCliInstalled` / smart `npx` wrapper contains shebang fix + `npm_config_loglevel`.
  3. Vitest (`ui.test.tsx`):
     - `WorkspaceHubModal` renders clean stripped diagnostic + **`Repair`** button on `exit 127` MCP failure, triggers `repairMcpServers(...)`, and passes zero-native-chrome audit.
  4. Full Vitest suite + Vite production build.
- **CI / On-Device (only after explicit `push` approval):**
  - GitHub Actions CI (`testDebugUnitTest`, `tsc --noEmit`, signed APKs, Phone + Tablet emulator tests).
  - Real phone check inside `/storage/emulated/0/Download/gitvault`: tap **Repair** on `filesystem` & `sequential-thinking` → both turn green **`connected`** with zero `gitvault-cloud@1.0.0 npx` or `exit 127` errors!

---

## 5. Honest Notes & Out of Scope
- `proot` Virtual-Termux (`next11.md`) alone does **not** fix MCP stdio servers because `opencode-server.mjs` runs natively outside `proot` for maximum speed — so Phase 1–3 fixes MCP servers properly without slowing down the agent server.
- First-time `npm install --global` of a brand-new MCP package still requires internet; offline already-installed packages resolve instantly.
- Local `/storage/emulated/0/.../node_modules/.bin` executables remain blocked by Android FUSE `noexec` — always invoke JS scripts via `node <script.js>`.
