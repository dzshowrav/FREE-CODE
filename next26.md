# FREE-CODE `next26.md` — `v1.0.68` Bulletproof Plan
## Full `DZDEV-SERVER-dds` Parity: MariaDB Auto-Start · Native Android Browser Launch · Host Edit & Change Root · On-Demand `trycloudflare.com` Public Tunnel

> **Status:** Planned (`v1.0.68` — awaiting `"koro"` approval)
> **Baseline:** `main` @ `68efae23009c1a60d3a2406810eed77a8be1dee4` (tag `v1.0.67`, both CI runs `success`)
> **Reverse-Engineered From:** `/data/data/com.termux/files/home/dds` (`DZDEV-SERVER-dds`)
> **Standing Rules (HARD):**
> - `cloudflared` (`2026.12.2`, **`~6.5 MB`** `.deb`) is **1-tap on-demand install ONLY** — do NOT pre-bundle inside APK.
> - **Single Flagship APK ONLY (`FREE-CODE-vX.Y.Z.apk`):** Remove the 3-flavor (`lite`/`hybrid`/`full`) matrix; ship one All-in-One APK (`dev.freecode.app`) containing the complete offline stack (`Apache2 + Nginx + Lighttpd + latest PHP/FPM 8.5.14 + MariaDB + Composer + Adminer + phpMyAdmin`).
> - Zero `opencode/` submodule edits; zero `/*` inside Kotlin KDoc (`/** ... */`).
> - Zero hardcoded `/data/data/com.termux/files/usr` paths in runtime or generated configs (always `$PREFIX`).
> - Zero native stock HTML chrome (`select`, `dialog`, `<form>` without `noValidate`).
> - Cold entry chunk `app/src/main/assets/www/assets/index-*.js` strictly **`< 500 kB`**.
> - Never run `build-server.mjs` locally on Termux. Run frontend CLIs via `node ./node_modules/...`.
> - Bidirectional 100% Full-Sync: Sidebar, full-screen modal, AI MCP tools (`21` total), Terminal `dds` CLI, and disk config stay dynamically synced via `freecode.devserver.updated` SSE with zero manual reload.
> - On release `v1.0.68`, publish complete bulleted `## What's Changed` changelog with exact commit SHAs + `**Full Changelog**:` compare link with single flagship asset `FREE-CODE-v1.0.68.apk`.

---

## 0.5. Phase 0 — Single Flagship APK Consolidation (`FREE-CODE-vX.Y.Z.apk`)

1. **`app/build.gradle`:**
   - Remove `flavorDimensions "edition"` and `productFlavors { lite, hybrid, full }`.
   - Keep `buildConfigField "String", "APP_EDITION", '"full"'` and `buildConfigField "String", "EXPECTED_APK_PREFIX", '"FREE-CODE-"'` on `defaultConfig` (100% backward compatible with existing `FreeCodeBridge` / `AppUpdateManager`!).
   - Keep exact `applicationId 'dev.freecode.app'` and release signing keystore so `v1.0.67` users upgrade seamlessly with zero data loss!
2. **`scripts/fetch-devserver-pack.sh`:**
   - Default to bundling the single complete `full` pack (`apache2`, `nginx`, `lighttpd`, `php-fpm`, `php-gd`, `mariadb`, `composer`, `openssl-tool`, `adminer`, `phpmyadmin`) into `app/src/main/assets/devserver/` (single source of truth; remove `app/src/lite/assets/devserver/`, `app/src/hybrid/assets/devserver/`, `app/src/full/assets/devserver/` duplicates!).
   - Keep `cloudflared` excluded (1-tap on-demand `~6.5 MB`).
3. **`.github/workflows/build-apk.yml`:**
   - Replace the 3-edition `release-editions` matrix (`[lite, hybrid, full]`) with **one clean `build-release` job** running `assembleRelease` → rename to `dist-apks/FREE-CODE-${TAG}.apk` → `scripts/verify-apk.sh` → `FULL_PACK_SMOKE_OK` (verifying `apache2`, `nginx`, `lighttpd`, `php-fpm`, `mariadb`, `adminer`, `phpmyadmin` inside the APK!) → SHA-256 → `publish-release`!
   - Cuts release CI time ~3x and removes cross-cert / edition-mismatch complexity completely.
4. **Updater & UI Cleanup (`AppUpdateManager.kt`, `SettingsScreen.tsx`, `DevServerSidebarPanel.tsx`, `DevServerPanel.tsx`):**
   - `AppUpdateManager.kt` always selects `FREE-CODE-vX.Y.Z.apk` (fallback any `FREE-CODE-*.apk` excluding `LITE`/`HYBRID`).
   - Replace `Switch Edition` button / edition picker clutter in `SettingsScreen.tsx`, `DevServerSidebarPanel.tsx`, and `DevServerPanel.tsx` with a clean single **`All-in-One`** badge!

---

## 0. Root-Cause Findings (Reverse-Engineered vs `~/dds`)

| # | User-Reported Issue | Exact Root Cause Verified in Code | Fix Phase |
|---|---|---|---|
| 1 | MariaDB doesn't auto-start on `Start` | `startMariaDb()` in `opencode-runtime/src/freecode-devserver.ts` spawns `mariadbd` with `stdio: "ignore"` and returns `""` at `0ms` (no PID/socket polling like `~/dds/dds:127-130`); ignores `mariadb-install-db` failure; never creates `$PREFIX/tmp/mysqld.sock` symlink (`~/dds/dds:133`); never returns `mariadb.log` tail on early exit. | Phase 1 |
| 2 | Links don't open directly in Android Browser | `MainActivity.kt:516-525` returns `false` for `localhost` / `127.0.0.1` and has no `WebChromeClient.onCreateWindow`; `window.open(url, "_blank")` inside Android WebView is silently dropped/trapped instead of firing `Intent.ACTION_VIEW` (unlike `~/dds/dds:139` `termux-open-url`). | Phase 2 |
| 3 | Host Edit & Change Root missing in sidebar | `DevServerSidebarPanel.tsx` `Hosts` tab only rendered `Open` + `Delete` (omitted `Pencil` **Edit** button + `editingHost` state present in `~/dds/dds-ui/commands.js:378` & `DevServerPanel.tsx`), and had no 1-tap `Change Root` or `DirectoryBrowserModal` folder picker. | Phase 4 |
| 4 | No direct global public URL (`trycloudflare.com`) | `cloudflared` (`2026.12.2`, `6.5 MB` `.deb`) is available in Termux repo with zero account/domain required (`cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>`), but not yet wired into backend, UI, MCP tools, or `dds` CLI. | Phase 3 |

---

## 1. Phase 1 — Bulletproof MariaDB Auto-Start & Diagnostics (`freecode-devserver.ts`)

1. **Config hardening (`generateMariaDbCnf`):**
   - Use `[mariadbd]` section (matches Termux `mariaDB 2:13.1.2-2` & `~/dds/dds:120`) + `[client]` section.
   - Keep `skip-networking` locked (MariaDB stays strictly local Unix-socket only — NEVER exposed on `0.0.0.0` or Cloudflare tunnel!).
   - Guarantee `$PREFIX/var/log`, `$PREFIX/var/run`, `$PREFIX/var/lib/mysql`, `$PREFIX/tmp` exist before spawning.
   - Ensure `log-error = $PREFIX/var/log/mariadb.log` and `pid-file = $PREFIX/var/run/mariadb.pid` and `socket = $PREFIX/var/run/mysqld.sock`.
2. **Checked `mariadb-install-db` bootstrap:**
   - Before starting `mariadbd`, check `existsSync(join(dataDir, "mysql"))`.
   - If missing, run `mariadb-install-db --datadir=<dataDir>` (or `mysql_install_db`) and **capture `ok`/`stderr`/`stdout`**.
   - On failure: abort cleanly and return the real error tail (do NOT silently spawn a broken `mariadbd`!).
3. **Real readiness polling (`waitForMariaDbReady`, max ~12s):**
   - Spawn `mariadbd --defaults-extra-file=<freecode.cnf>` detached with stderr redirected to `$PREFIX/var/log/mariadb.log` (or track early `exit` event via short-lived listener before `unref()`!).
   - Poll every `400ms` (up to `30` tries = `12s`) until:
     - `readLivePid(mariadb.pid) !== null` **AND** `existsSync(var/run/mysqld.sock)` (matches real readiness, not a phantom spawn!).
   - If child exits early OR times out: read last 15 lines of `var/log/mariadb.log`, return clear actionable error message to UI + toast + AI tool!
4. **`$PREFIX/tmp/mysqld.sock` compatibility symlink:**
   - Mirror `~/dds/dds:133`: once `var/run/mysqld.sock` exists, safely ensure symlink `$PREFIX/tmp/mysqld.sock -> $PREFIX/var/run/mysqld.sock` (remove stale file/symlink first via `lstatSync` + `unlinkSync`, wrap in `try/catch`).
   - Also keep `var/run/mysqld.sock` as primary socket across all generated configs & DB helpers.
5. **1-tap `Start` / `Start SSL` guarantee:**
   - Clicking `Start` (`target: "all"`) runs in deterministic order:
     1. Ensure `PHP-FPM` live (poll `php-fpm.pid` + `php-fpm.sock` up to 4s!)
     2. Ensure `defaultEngine` (`Apache2` / `Nginx` / `Lighttpd` / `Lite`) live on auto-picked free port (syntax test first!)
     3. Ensure `MariaDB` live (if installed — poll PID + socket + create `tmp/mysqld.sock` symlink!)
   - Return exact live `url` / `sslUrl` of the started engine in `controlDevServerService()` response so UI/AI/CLI immediately know the real URL to open!

---

## 2. Phase 2 — Native Android Browser Launch (`FreeCodeBridge` + `MainActivity` + `nativeBridge`)

1. **`app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt`:**
   - Add `@JavascriptInterface fun openExternalUrl(url: String): Boolean`:
     - Strictly validate `Uri.parse(url)` scheme is `"http"` or `"https"` ONLY (reject `file://`, `content://`, `javascript:`, `intent://`, blank, or control chars).
     - Fire `Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)` via `context.startActivity(...)`.
     - Return `true` on launch, `false` on error.
2. **`frontend/src/bridge/nativeBridge.ts`:**
   - Declare `openExternalUrl?(url: string): boolean` on `NativeInterface`.
   - Export `nativeBridge.openExternalUrl(url: string): boolean`:
     - On Android host: calls `getNative()?.openExternalUrl?.(url)`.
     - Fallback on desktop browser: `window.open(url, "_blank", "noopener,noreferrer")`.
3. **`frontend/src/types/opencode.ts` & `opencode-runtime/src/freecode-devserver.ts`:**
   - Add `autoOpenBrowser: boolean` to `DevServerConfig` (default **`true`**, matching `~/dds` UX!).
   - Persist in `~/.config/freecode/devserver.json` (`0600`), expose in `PUT /api/experimental/devserver/settings` + `devserver_set_settings` MCP tool + `dds browser auto <on|off>`.
4. **Live `openPreview(url)` in `useDevServer.ts`:**
   - Always route **every** Open button (`Apache :8080`, `Nginx :8081`, `Lighttpd :8082`, `Lite :8083`, `Host Open`, `Adminer`, `phpMyAdmin`, **`trycloudflare.com` Open**) through `nativeBridge.openExternalUrl(url)`.
   - When `Start` or `Start SSL` succeeds (`target === "all"` or individual web engine) AND `status.config.autoOpenBrowser !== false`, automatically call `openPreview(startedUrl)`!

*(Optional polish: keep `MainActivity.kt` `shouldOverrideUrlLoading` unchanged for in-app navigation so WebView stays safe, while every explicit preview link opens straight in Chrome/default browser via `openExternalUrl()`!)*

---

## 3. Phase 3 — On-Demand `cloudflared` (`trycloudflare.com`) Public Tunnel

> **Packaging decision (user confirmed):** **1-tap on-demand install ONLY (`~6.5 MB` `.deb`)** — zero APK size bloat!

### 3.1 Core Backend (`opencode-runtime/src/freecode-devserver.ts`)
1. **Allowlist `cloudflared`:**
   - Add `"cloudflared"` to `DEVSERVER_STACK_PACKAGES` and `pkgAllow` inside `installDevServerPackages()`.
   - Detect `bin/cloudflared` + version (`cloudflared --version`) in `getDevServerStatus()`.
   - Add `cloudflaredInstalled: boolean` and `tunnels: DevServerTunnelInfo[]` to `DevServerStatusSnapshot`.
   - **Important:** Do NOT put `cloudflared` in `pack.missingPackages` (so fresh `FULL`/`HYBRID` users see **0 missing offline packages** and keep a clean green stack badge!). Instead expose a dedicated `cloudflared: { installed: boolean; version: string }` field with its own 1-tap `Install cloudflared (~6.5 MB)` button in the Tunnel section.
2. **Tunnel State & Persistence:**
   ```ts
   export interface DevServerTunnelInfo {
     id: string               // engine slug ("apache"|"nginx"|"lighttpd"|"lite") or host slug
     targetPort: number
     publicUrl: string | null // https://xxx-yyy-zzz.trycloudflare.com
     running: boolean
     pid: number | null
     startedAt: number
     error: string | null
   }
   ```
   - PID file: `$PREFIX/var/run/cloudflared-<slug>.pid`
   - Log file: `$PREFIX/var/log/cloudflared-<slug>.log` (also readable via `logs?service=cloudflared`)
   - Runtime registry: `$PREFIX/var/run/freecode-tunnels.json` (`0600`), reconciled against live PIDs on every `getDevServerStatus()`.
3. **`startDevServerTunnel(opts: { id?: string; port?: number })`:**
   - Validate `id` via `validateHostSlug` (default active `defaultEngine`).
   - Validate `port` (`1024..65535`, strictly binds to `http://127.0.0.1:<activePort>` — never exposes arbitrary external hosts!).
   - Require `cloudflared` installed (else return clear error `"cloudflared is not installed — tap Install cloudflared (~6.5 MB)."`).
   - If a live tunnel for `id` already exists on `targetPort`, return it idempotently.
   - Spawn strictly via argv array (NO shell interpolation!):
     ```ts
     spawn(cloudflaredBin, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${targetPort}`], {
       detached: true,
       stdio: ["ignore", "pipe", "pipe"],
       env: process.env,
     })
     ```
   - Stream stdout/stderr into `$PREFIX/var/log/cloudflared-<slug>.log` AND match regex `/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i` (up to `20s` timeout).
   - Once URL captured: save `freecode-tunnels.json`, emit `freecode.devserver.updated` (`{ action: "tunnel.started", tunnel }`), detach/unref cleanly, return `{ ok: true, tunnel }`.
   - On timeout/early crash: kill process, read last lines of tunnel log, return exact error!
4. **`stopDevServerTunnel(id?: string)` & `stopAllTunnels()`:**
   - Clean `SIGTERM` → wait → `SIGKILL`, remove PID file + registry entry, emit `freecode.devserver.updated`.
   - Automatically call `stopAllTunnels()` inside `controlDevServerService("stop", "all")` so zero zombie public tunnels remain!
5. **Security Guardrails:**
   - Warn in UI & MCP response if `mariadbRootPasswordSet === false` and user tunnels a host serving `/adminer` or `/phpmyadmin`.
   - Persistent amber badge in UI whenever ANY public `trycloudflare.com` link is live.
   - Strict `logRoot` containment for `service: "cloudflared"` log read/clear.

### 3.2 REST Routes (`opencode-runtime/src/freecode-extensions.ts`)
All strictly auth-guarded (`isAuthorized(req, opts.password)`):
- `GET /api/experimental/devserver/tunnel` → `{ data: tunnels, cloudflared: { installed, version } }`
- `POST /api/experimental/devserver/tunnel/start` → body `{ id?, port? }` → starts quick tunnel & returns live `https://*.trycloudflare.com` URL + `status`
- `POST /api/experimental/devserver/tunnel/stop` → body `{ id? }` (`"all"` stops all) → returns updated `status`
- `GET`/`DELETE /api/experimental/devserver/logs?service=cloudflared[&host=<slug>]` → reads/clears tunnel logs
- `PUT /api/experimental/devserver/settings` → accepts `autoOpenBrowser: boolean`

### 3.3 AI MCP Tools (`opencode-runtime/src/freecode-devserver-mcp.ts` — `18 -> 21` tools)
Add 3 new permission-gated tools (matching `readonly` / `ask` / `full` rules!):
- **Read (+1):** `devserver_tunnel_status` (returns installed status + all live public URLs)
- **Write (+2):** `devserver_tunnel_start` (`{ id?, port?, confirm? }`), `devserver_tunnel_stop` (`{ id?, confirm? }`)
- Update `devserver_set_settings` schema to accept `autoOpenBrowser: boolean`.
- Update `devserver_install_stack` description to include `cloudflared`.
- Update `devserver_read_logs` enum to include `"cloudflared"`.

### 3.4 Terminal `$PREFIX/bin/dds` CLI
Add:
- `dds tunnel status`
- `dds tunnel start [apache|nginx|lighttpd|lite|<hostSlug>|<port>]`
- `dds tunnel stop [id|all]`
- `dds browser auto <on|off>`

---

## 4. Phase 4 — Complete Sidebar & Full-Screen UI Parity (`DevServerSidebarPanel.tsx` + `DevServerPanel.tsx`)

1. **`Status` Tab Enhancements:**
   - **`Auto-open browser`** `CustomSwitch` (default ON — matches `~/dds`).
   - **1-tap `Change Root`** row right inside `Status` tab (opens `DirectoryBrowserModal` folder picker OR path input → updates `defaultRoot` + reloads active engines immediately!).
   - **`Public Tunnel (trycloudflare.com)`** compact card:
     - If `cloudflared` not installed: shows **1-tap `Install cloudflared (~6.5 MB)`** button with live streaming progress bar & error box!
     - If installed: shows **`Share Public`** button (picks active running engine port, or per-engine `Globe` share icon button right on each running engine row!).
     - When live: amber caution pill (`Public link active`), monospace `https://xxxx.trycloudflare.com`, **1-tap `Copy`**, **`Open` (real Android browser!)**, and **`Stop Tunnel`**.
     - If `!mariadbRootPasswordSet`, subtle inline warning: *"Set MariaDB root password before sharing DB UI."*
2. **`Hosts` Tab Full `DZDEV-SERVER-dds` Parity:**
   - Add **`Pencil` Edit** button right next to `Open` & `Delete` on every host (including `default` host root/SSL/framework editing!).
   - Shared Create/Edit modal supports:
     - `Host Slug` (locked when editing)
     - `Web Engine` (`Apache | Nginx | Lighttpd | Lite`)
     - `Port` (blank = auto free port)
     - `SSL Port` (optional)
     - `Document Root` + **Folder Browser button** (reuses existing `DirectoryBrowserModal`!)
     - `Framework` (`Auto | Laravel | PHP`)
     - `Enable SSL (HTTPS)` toggle
   - Per-host **`Share` (`Globe`)** icon button when host's engine is running!
3. **`Logs` Tab:**
   - Add **`Tunnel`** (`cloudflared`) chip next to `Apache | Nginx | Lighttpd | Lite | FPM | DB | Host`.
4. **Full-Screen `DevServerPanel.tsx` Parity:**
   - Sync via `useDevServer` hook: add **`Auto-open browser`** switch, **`Public Tunnel (trycloudflare.com)`** card, **`DirectoryBrowserModal`** on Host Edit & Change Root, and **`Tunnel`** log tab!
5. **Cold Boot & Theme Audit:**
   - Zero undefined `--fc-*` tokens (use only tokens from `frontend/src/styles/tokens.css`).
   - Zero native stock HTML chrome (`select`, `dialog`, `<form>` without `noValidate`).
   - Lazy-loaded `DevServerSidebarPanel` + `DevServerPanel` keep `index-*.js` strictly **`< 500 kB`**.

---

## 5. Verification Checklist (ALL Must Pass Before `v1.0.68` Release)

### Local Pre-Commit Gates
- [ ] Kotlin KDoc audit: zero `/*` inside `/** ... */` across `app/src/**/*.kt`
- [ ] Real-device MariaDB live test on Termux: start via `controlDevServerService("start", "mariadb")` → confirm `mariadb.pid` live + `var/run/mysqld.sock` exists + `tmp/mysqld.sock` symlink exists + `listDevServerDatabases()` succeeds → clean stop!
- [ ] Real-device Apache `httpd -t` & `php-fpm -t` PASS
- [ ] `bun test opencode-runtime/tests/` — all tests pass (add unit tests for `generateMariaDbCnf`, tunnel URL regex parser, `cloudflared` allowlist/containment, `autoOpenBrowser`, 21 MCP tools permission matrix, `dds tunnel` & `dds browser auto`)
- [ ] `cd frontend && node ./node_modules/typescript/bin/tsc --noEmit` — 0 errors
- [ ] `node ./node_modules/vitest/vitest.mjs run` — 100% pass (test `Edit Host` in sidebar, `Change Root`, `Auto-open browser`, `Install cloudflared (~6.5 MB)` & active `trycloudflare.com` tunnel card with Copy/Open/Stop, `nativeBridge.openExternalUrl`, CSS tokens, zero stock chrome)
- [ ] `node ./node_modules/vite/bin/vite.js build` — cold entry `index-*.js` strictly **`< 500 kB`**

### GitHub Actions Release Gates (`v1.0.68`)
- [ ] Commit & push `main` → `main` CI 4/4 GREEN
- [ ] Tag `v1.0.68` & push → ALL release jobs GREEN (`build-release` single flagship APK, `FULL_PACK_SMOKE_OK`, `verify-apk.sh`, `publish-release` with complete `## What's Changed` + compare link, `verify-emulator`)
- [ ] Confirm `FREE-CODE-v1.0.68.apk` size + SHA-256 checksum + release notes on GitHub Release `v1.0.68`.
