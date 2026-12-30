# FREE-CODE `next24.md` — `v1.0.66` Bulletproof Foundation Plan
## Multi-Engine Fully Parallel Dev Server (Apache2 + Nginx + Lighttpd + Latest PHP/FPM) · Auto Free-Port · GitHub-Style Inline Sidebar

> **Status:** Ready to Execute (`v1.0.66`)
> **Baseline:** `main` @ `43a2e32510093e8d82ea3d6500faa3f4a260cad4` (tag `v1.0.65`)
> **Follow-up Plan:** `next25.md` (`v1.0.67` — Softaculous-Style 1-Click App Installer)
> **Standing Rules (HARD):**
> - Zero `opencode/` submodule edits.
> - Zero `/*` inside Kotlin KDoc (`/** ... */`).
> - Zero hardcoded `/data/data/com.termux/files/usr` paths in runtime or generated configs (always `$PREFIX`).
> - Zero native stock HTML chrome (`select`, `dialog`, `<form>` without `noValidate`).
> - Cold entry chunk `app/src/main/assets/www/assets/index-*.js` strictly **`< 500 kB`** (use `React.lazy` for sidebar & modal panels).
> - Never run `build-server.mjs` locally on Termux (CI rebuilds `opencode-server.mjs`).
> - Run frontend CLIs via `node ./node_modules/...` on Termux (avoid `/usr/bin/env` shebang failures).
> - Bidirectional 100% Full-Sync: UI sidebar, full-screen modal, AI MCP tools, Terminal `dds` CLI, and disk config stay dynamically synced via `freecode.devserver.updated` SSE with zero manual reload.
> - On release `v1.0.66`, publish complete bulleted `## What's Changed` changelog with exact commit SHAs + `**Full Changelog**:` compare link across all 3 editions (`Lite`, `Hybrid`, `Full`).

---

## 0. Current Baseline — 4 Fixes Already Applied & Verified Locally

These 4 fixes from the `v1.0.65` real-device audit are **already applied in the working tree** and verified locally (keep them intact, do NOT revert):

| # | Bug Fixed | Exact Files | Local Verification |
|---|---|---|---|
| 1 | Upgrade path skipped `extractDevServerPackIfPresent()` when `isBootstrapped() == true`, leaving `FULL` APK offline `.deb`s trapped inside assets | `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt` (`syncBundledRuntimeIfChanged()`, `hasMissingBundledDevServerItem()`, `devServerPackLock`), `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt` (`extractDevServerPack()`), `frontend/src/bridge/nativeBridge.ts` | `KDOC_AUDIT_OK` |
| 2 | Hardcoded nonexistent `mod_mpm_event.so` crashed Termux Apache2 | `opencode-runtime/src/freecode-devserver.ts` (`detectApacheMpmModule()` — prefers `mod_mpm_prefork.so`, falls back `worker` then `event`) | Real-device `httpd -t` PASS |
| 3 | `freecode-ssl.conf` emitted `SSLCertificateFile` before cert existed, breaking plain HTTP startup | `opencode-runtime/src/freecode-devserver.ts` (`generateHttpdSslConf()` only emits SSL directives when `sslPorts.size > 0 && existsSync(certPath) && existsSync(keyPath)`) | Real-device `HTTPD_PLAIN_OK` + `HTTPD_SSL_OK` + `PHP_FPM_OK` |
| 4 | Blocking `Install Stack` swallowed errors with zero live progress | `opencode-runtime/src/freecode-devserver.ts` (`spawn` streaming `install.progress` SSE + `lastInstall` snapshot), `frontend/src/types/opencode.ts`, `frontend/src/api/opencodeClient.ts`, `frontend/src/components/devserver/DevServerPanel.tsx` (`Extract Offline Pack` button, spinner, progress bar, `--fc-bg-tool` log tail, error banner) | `bun test` 51/51, `tsc` PASS, `vitest` CSS token + DevServerPanel PASS, `vite build` cold entry `493.18 kB` |

*(Bonus Q&A already verified from code: `Re-bootstrap` re-downloads Node.js/proot because `resetRuntimeMarker()` at `BootstrapManager.kt:624-628` explicitly deletes `.freecode-runtime-v4`, `bin/node`, and `bin/proot`.)*

---

## 1. Edition & Pre-Bundled Package Matrix (Live-Verified Sizes)

Live Termux `aarch64` repo measurements (`apt-cache show`):

| Package | Live Latest Version | `.deb` Size | Role |
|---|---|---|---|
| `php` | `8.5.14` | `11.43 MB` | CLI + core extensions (`curl`, `sqlite`, `xml`, `zip`, `intl`, etc.) |
| `php-fpm` | `8.5.14` | `3.59 MB` | Shared FastCGI backend (`$PREFIX/var/run/php-fpm.sock`, `pm = ondemand`) |
| `php-gd` | `8.5.14` | `0.03 MB` | Image processing |
| `apache2` | `1:2.4.72-1` | `5.27 MB` | Native `.htaccess`, legacy PHP, WordPress |
| `nginx` | `1.31.11-1` | `0.43 MB` | High-speed Laravel / API / SPA (zero heavy extra deps) |
| `lighttpd` | `1.4.85-1` | `0.25 MB` | Ultra low-RAM web server (only tiny `libandroid-spawn`) |
| `mariadb` | `2:13.1.2-2` | `14.35 MB` | Shared socket-only DB (`skip-networking`) |
| `composer` | `2.11.4` | `0.59 MB` | PHP dependency & scaffold manager |
| `openssl-tool` | latest | tiny | Local self-signed TLS certs |

**Total size added by `nginx` + `lighttpd`: `~0.68 MB` `.deb` (`< 1 MB` APK delta).**
*(Note: `caddy` is `12.08 MB` — intentionally excluded from `v1.0.66` to keep APK lean.)*

### Edition Contents

| Edition | Bundled Offline Packages | DB UI Assets |
|---|---|---|
| **`lite`** | *(none — core AI IDE + Node + Python + Git)* | *(none; on-demand install)* |
| **`hybrid`** | `apache2`, `nginx`, `lighttpd`, `php-fpm` (+ latest `php`), `php-gd`, `composer`, `openssl-tool` | `adminer` |
| **`full`** | `apache2`, `nginx`, `lighttpd`, `php-fpm` (+ latest `php`), `php-gd`, `mariadb`, `composer`, `openssl-tool` | `adminer`, `phpmyadmin` |

---

## 2. Phase 1 — Packaging & Self-Healing Extraction (`HYBRID` & `FULL`)

### Files to Edit
1. **`scripts/fetch-devserver-pack.sh`**
   - Add `"nginx"` and `"lighttpd"` to `ROOT_PACKAGES` for BOTH `hybrid` and `full`.
   - Ensure `php` is always pulled at the matching latest version resolved by `php-fpm` (`php (= X.Y.Z)` dependency guarantees sync automatically).
   - Keep strict `ALLOWED_HOSTS` HTTPS + SHA-256 verification unchanged.
   - Verify generated `devserver-pack.json` includes `"nginx"` and `"lighttpd"` in `"bundled"`.
2. **`app/src/hybrid/assets/devserver/devserver-pack.json`** & **`app/src/full/assets/devserver/devserver-pack.json`**
   - Update fallback `"bundled"` lists to include `"nginx"` and `"lighttpd"`.
3. **`app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`**
   - Extend `hasMissingBundledDevServerItem()` to also verify:
     - `"nginx"` → `File(prefixDir, "bin/nginx").exists()`
     - `"lighttpd"` → `File(prefixDir, "bin/lighttpd").exists()` (or `sbin/lighttpd`)
   - Keep `devServerPackLock` + `patchShebangsInPrefix(prefixDir)` intact.
4. **`.github/workflows/build-apk.yml`**
   - In the `hybrid` and `full` smoke check step (`FULL_PACK_SMOKE_OK`), verify APK zip contains:
     - `hybrid`: `assets/devserver/devserver-pack.json`, `apache2`, `nginx`, `lighttpd`, `php-fpm`, `adminer`
     - `full`: all of `hybrid` + `mariadb`, `phpmyadmin`
   - Print `HYBRID_PACK_SMOKE_OK` / `FULL_PACK_SMOKE_OK`.
   - Also run a real syntax smoke test on Linux/host or Termux where binaries are available; never fail CI if cross-arch arm64 binaries can't execute on x86_64 runner.

---

## 3. Phase 2 — Fully Parallel Multi-Engine Core & Auto Free-Port (`freecode-devserver.ts`)

### 3.1 Strict Isolation — Per-Engine Files (Zero Clobbering)

Every engine owns its own config, PID, error/access log, and temp paths under `$PREFIX`:

| Engine ID | Binary | Config Path | PID File | Log File | Temp Dir |
|---|---|---|---|---|---|
| `apache` | `bin/httpd` | `etc/apache2/httpd.conf` + `conf.d/freecode-ssl.conf` + `conf.d/dds-vhosts.conf` | `var/run/apache2.pid` | `var/log/apache2/error.log` | `tmp/` |
| `nginx` | `bin/nginx` | `etc/nginx/freecode-nginx.conf` | `var/run/nginx.pid` | `var/log/nginx/error.log` | `tmp/nginx/{body,proxy,fastcgi,uwsgi,scgi}` |
| `lighttpd` | `bin/lighttpd` | `etc/lighttpd/freecode-lighttpd.conf` | `var/run/lighttpd.pid` | `var/log/lighttpd/error.log` | `tmp/lighttpd/` |
| `lite` | `bin/php -S` | *(argv flags)* | `var/run/php-lite.pid` | `var/log/php-lite.log` | `tmp/` |
| `php-fpm` | `bin/php-fpm` | `etc/php-fpm.d/freecode.conf` + `etc/php/php.ini` | `var/run/php-fpm.pid` | `var/log/php-fpm.log` | `tmp/` |
| `mariadb` | `bin/mariadbd` | `etc/my.cnf.d/freecode.cnf` | `var/run/mariadb.pid` | `var/log/mariadb.log` | `tmp/` |

### 3.2 Config Schema Upgrade (`~/.config/freecode/devserver.json`, `0600`)

Backward-compatible migration (auto-defaults missing fields on load, never crashes on `v1.0.65` configs!):

```ts
export type DevServerWebEngine = "apache" | "nginx" | "lighttpd" | "lite"
export type DevServerServiceTarget =
  | "all"
  | "apache"
  | "nginx"
  | "lighttpd"
  | "lite"
  | "php-fpm"
  | "mariadb"
export type DevServerLogService =
  | "apache"
  | "nginx"
  | "lighttpd"
  | "lite"
  | "php-fpm"
  | "mariadb"
  | "host"

export interface DevServerEnginePorts {
  apache: { http: number; ssl: number }    // default 8080 / 8443
  nginx: { http: number; ssl: number }     // default 8081 / 8444
  lighttpd: { http: number; ssl: number }  // default 8082 / 8445
  lite: { http: number }                   // default 8083
}

// Added to DevServerConfig (keep mode: "lamp" | "lite" for backward compat!)
defaultEngine: DevServerWebEngine          // default "apache"
autoPort: boolean                          // default true
enginePorts: DevServerEnginePorts

// Added to DevServerHost (auto-defaults to config.defaultEngine)
engine: DevServerWebEngine
```

### 3.3 Android-Safe Multi-Port & Auto Free-Port Engine (Zero Race Condition)

1. **DO NOT use `lsof`, `netstat`, `ss`, or `/proc/net/tcp`** (blocked by SELinux on Android 10+ non-root).
2. **Real `net.createServer()` TCP probe:**
   ```ts
   async function isPortFree(port: number, bindHost: string): Promise<boolean>
   ```
   - Attempts `server.listen({ port, host: bindHost, exclusive: true })`.
   - On `listening` → closes immediately → returns `true`.
   - On `EADDRINUSE` / `EACCES` → returns `false`.
   - Hard timeout guard (`500ms`) so probes never hang.
3. **Serialized async mutex (`portAllocLock`):**
   - Chain promises so concurrent `Start All` or back-to-back AI calls allocate ports strictly one-by-one.
   - `reservedPorts: Set<number>` includes:
     - All ports `< 1024` and `> 65535`
     - FREE-CODE gateway port (`FREECODE_GATEWAY_PORT` / `OPENCODE_PORT` / `4096`)
     - All currently active ports of **other** live running engines
     - Sibling virtual host ports already assigned in this allocation pass
   - **Own-PID exception:** If engine `X` is already running with a live PID and recorded `activePort`, do NOT flag its own port as occupied during `reload` or status checks!
   - When `autoPort === true`: scans `preferredPort .. preferredPort + 50` skipping `reservedPorts`, picks first free port.
   - When `autoPort === false`: probes only `preferredPort`; if busy, returns explicit error `"Port <N> is already in use (enable Auto Port or change port)."`
4. **Live runtime port state persistence (`$PREFIX/var/run/freecode-ports.json`, atomic `0600`):**
   ```ts
   interface ActivePortRecord {
     preferredPort: number
     activePort: number
     preferredSslPort: number | null
     activeSslPort: number | null
     autoFallback: boolean
     reason: string | null // e.g. "8080 busy -> auto-selected 8084"
     updatedAt: number
   }
   ```
   - Cleared when engine stops cleanly; reconciled against live PID on every `getDevServerStatus()`.
   - Every preview URL (`url`, `sslUrl`, `adminerUrl`, `phpmyadminUrl`) ALWAYS uses `activePort` / `activeSslPort` — zero dead links!

### 3.4 Dynamic Config Generators (Zero Hardcoded Termux Paths, Android RAM Caps)

1. **`generateHttpdConf(prefix, state, runtimePorts)`**
   - Keep `detectApacheMpmModule()` (prefers `mod_mpm_prefork.so`, falls back `worker`/`event`).
   - Add lean Android cap for `prefork`: `<IfModule mpm_prefork_module> StartServers 1; MinSpareServers 1; MaxSpareServers 2; MaxRequestWorkers 8 </IfModule>`.
   - Listen ONLY on Apache's own active HTTP port + ports of vhosts where `host.engine === "apache"`.
   - `generateHttpdSslConf()` continues to skip SSL directives when cert/key missing or zero Apache SSL hosts active.
   - `generateVhostsConf()` filters ONLY `h.engine === "apache"`.

2. **`generateNginxConf(prefix, state, runtimePorts)`**
   - **NO `user` directive** (Android non-root).
   - `worker_processes 1;`, `events { worker_connections 256; }`.
   - `pid "<prefix>/var/run/nginx.pid";`
   - `error_log "<prefix>/var/log/nginx/error.log" warn;`
   - `access_log "<prefix>/var/log/nginx/access.log";`
   - ALL temp paths explicitly under `<prefix>/tmp/nginx/`:
     `client_body_temp_path`, `proxy_temp_path`, `fastcgi_temp_path`, `uwsgi_temp_path`, `scgi_temp_path` (all `mkdirSync(..., { recursive: true })` before start!).
   - `include "<prefix>/etc/nginx/mime.types";` (with minimal inline `types {}` fallback if file missing).
   - Default `server {}` block bound to `bindHost:activeNginxPort` + one `server {}` block per vhost where `h.engine === "nginx"`.
   - **Auto-framework rewrite rules** (since Nginx ignores `.htaccess`):
     - Laravel (`artisan` + `public/`): `try_files $uri $uri/ /index.php?$query_string;`
     - Plain PHP / WordPress: `try_files $uri $uri/ /index.php?$args;`
   - FastCGI block: `fastcgi_pass unix:<prefix>/var/run/php-fpm.sock;` + `fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;`.
   - `/adminer` & `/phpmyadmin` alias blocks pointing to `<prefix>/share/freecode-devserver/dbui/{adminer,phpmyadmin}`.
   - SSL `listen <bindHost>:<activeSslPort> ssl;` emitted **ONLY** when `existsSync(server.crt) && existsSync(server.key)` AND SSL enabled!

3. **`generateLighttpdConf(prefix, state, runtimePorts)`**
   - Lean single-process non-root config:
     - `server.document-root`, `server.bind`, `server.port = <activeLighttpdPort>`
     - `server.pid-file = "<prefix>/var/run/lighttpd.pid"`
     - `server.errorlog = "<prefix>/var/log/lighttpd/error.log"`
     - `server.modules = ("mod_access", "mod_alias", "mod_fastcgi", "mod_rewrite", ...)` — append `"mod_openssl"` **ONLY** when cert/key exist AND SSL enabled!
     - `fastcgi.server` targeting Unix socket `<prefix>/var/run/php-fpm.sock` (`bin-path` omitted since PHP-FPM is shared!).
     - `alias.url` for `/adminer` & `/phpmyadmin`.
     - Per-vhost `$SERVER["socket"] == "<bindHost>:<hostPort>"` blocks ONLY for `h.engine === "lighttpd"` (with Laravel/PHP `url.rewrite-if-not-file` rules).
     - `index-file.names = ("index.php", "index.html", "index.htm")`.

4. **Pre-Start Syntax Gate (`testEngineConfig`)**
   - Before starting/reloading an engine, validate:
     - `apache`: `httpd -t -f <httpd.conf>`
     - `nginx`: `nginx -t -c <freecode-nginx.conf> -p <prefix>`
     - `lighttpd`: `lighttpd -tt -f <freecode-lighttpd.conf>`
   - On failure: abort start immediately, keep other running engines untouched, return exact stderr/stdout error!

5. **Smart Shared Backend Lifecycle (`PHP-FPM` & `MariaDB`)**
   - Starting `apache`, `nginx`, or `lighttpd` auto-starts `php-fpm` if not already live.
   - Stopping ONE engine (e.g., `stop nginx`) leaves `php-fpm` alive if ANY other FPM-backed engine (`apache`, `nginx`, `lighttpd`) is still running.
   - `start all`: starts `php-fpm` → `mariadb` (if installed) → default engine (or all installed engines? **Default safe rule:** `start all` starts `php-fpm`, `mariadb`, and the `defaultEngine`; individual engines start in parallel on 1-tap — OR add explicit `target: "stack"` vs `"every"` so low-RAM devices don't accidentally spike RAM unless requested! Keep `"all"` predictable and clearly documented in UI label: `Start Stack` vs per-engine Play buttons).
   - `stop all`: stops `apache`, `nginx`, `lighttpd`, `lite`, `php-fpm`, and `mariadb`.
   - Updating/creating/deleting a host bound to `engine: E` regenerates & gracefully reloads **ONLY** engine `E` (zero downtime on sibling engines!).

6. **Allowlist & `installDevServerPackages()`**
   - Add `"nginx"` and `"lighttpd"` to `DEVSERVER_STACK_PACKAGES` and `pkgAllow` inside `installDevServerPackages()`.
   - Update `getDevServerStatus()` to detect `bin/nginx`, `bin/lighttpd`, their versions, PIDs, `activePort`, `preferredPort`, `autoFallback`, `reason`, and `missingPackages`.
   - Update `readDevServerLogs()` and `clearDevServerLogs()` to support `"nginx"`, `"lighttpd"`, and `"lite"` (with strict `logRoot` traversal check!).

7. **Upgrade `$PREFIX/bin/dds` Thin Loopback CLI**
   - Support:
     - `dds status` (shows all engines, live PIDs, `preferredPort -> activePort`, fallback reason)
     - `dds start|stop|restart|start-ssl|reload [all|apache|nginx|lighttpd|lite|php-fpm|mariadb]`
     - `dds use <apache|nginx|lighttpd|lite>` (updates `defaultEngine`)
     - `dds hosts`
     - `dds root <path>`
     - `dds logs [apache|nginx|lighttpd|lite|php-fpm|mariadb|host <slug>] [lines]`
     - `dds port auto <on|off>`

---

## 4. Phase 3 — REST API & Permission-Gated AI MCP Tools (100% Sync)

### 4.1 REST Routes (`opencode-runtime/src/freecode-extensions.ts`)
All 8 existing auth-guarded routes stay backward-compatible and expand cleanly:
- `GET /api/experimental/devserver/status` → includes `services.{apache,nginx,lighttpd,lite,php-fpm,mariadb}`, per-engine `{ preferredPort, activePort, autoFallback, reason, url, sslUrl }`, `config.defaultEngine`, `config.autoPort`, `config.enginePorts`, `lastInstall`.
- `POST /api/experimental/devserver/service` → accepts `target: "all" | "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb"` and `action: "start" | "start-ssl" | "stop" | "restart" | "reload"`.
- `POST /api/experimental/devserver/hosts` / `PUT /hosts/:name` → accepts optional `engine` (`"apache" | "nginx" | "lighttpd" | "lite"`), defaults to `config.defaultEngine`, auto-assigns free port from `8090+` when port omitted.
- `PUT /api/experimental/devserver/settings` → accepts `defaultEngine`, `autoPort`, `enginePorts`.
- `GET`/`DELETE /api/experimental/devserver/logs` → accepts `service: "apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb" | "host"`.
- `POST /api/experimental/devserver/install` → allowlists `"nginx"`, `"lighttpd"` alongside existing packages, streams `install.progress` SSE.

### 4.2 AI MCP Tools (`opencode-runtime/src/freecode-devserver-mcp.ts`)
Keep all 18 tool names intact (zero breaking changes!) and expand schemas:
- `safeTarget()` accepts `"apache" | "nginx" | "lighttpd" | "lite" | "php-fpm" | "mariadb" | "all"`.
- `devserver_status`, `devserver_start`, `devserver_stop`, `devserver_restart` return exact per-engine `{ preferredPort, activePort, autoFallback, reason, url, sslUrl }` so AI always uses the true live URL.
- `devserver_create_host` & `devserver_update_host` accept `engine: "apache" | "nginx" | "lighttpd" | "lite"`.
- `devserver_set_settings` accepts `defaultEngine`, `autoPort`, and `enginePorts`.
- `devserver_read_logs` accepts `"nginx"`, `"lighttpd"`, `"lite"`.
- `devserver_install_stack` accepts `"nginx"`, `"lighttpd"`.
- Permission matrix unchanged: `readonly` blocks writes/destructives; `ask` requires `confirm: true` on writes/destructives; `full` allows writes directly and ALWAYS requires `confirm: true` on destructives.

---

## 5. Phase 4 — GitHub-Style Inline Dev Server Sidebar + Shared Hook

### 5.1 Shared Controller Hook (`frontend/src/components/devserver/useDevServer.ts`)
Extract state/actions/SSE logic once so **both** the compact sidebar panel and the full-screen modal stay 100% synced with zero duplicate code:
- `status`, `loading`, `busy`, `installing`, `extracting`, `installState`, `installOutput`, `showInstallBox`, `error`
- `databases`, `dbError`, `logService`, `logHost`, `logLines`, `logFileName`
- `refreshStatus`, `runAction`, `handleExtractOfflinePack`, `handleInstallMissing`, `handleSettingsPatch`, `loadDatabases`, `loadLogs`, `openPreview`
- Subscribes to `freecode:devserver-updated` SSE (streams `install.progress` straight from event payload without spamming `/status`).

### 5.2 Activity Rail & Session Drawer Integration
- **`frontend/src/components/sidebar/ActivityRail.tsx`**
  - Extend `SidebarPanelView = "chats" | "files" | "github" | "devserver" | "studio" | "security"`.
  - Change `Server` button from modal launcher to `active={!settingsActive && activeView === "devserver"}` + `onClick={() => onSelectView("devserver")}`.
  - Live dot logic:
    - Any engine running → pulsing emerald/accent dot (`"Dev Server running"`).
    - Stopped + missing offline pack / install error → subtle danger dot (`"Dev Server needs setup"`).
- **`frontend/src/components/SessionDrawer.tsx`**
  - Add `devserver: "Dev Server"` to `VIEW_TITLES`.
  - Render lazy-loaded `<DevServerSidebarPanel />` inside Layer 2 (`activeView === "devserver"`), passing `onExpandFullView`, `onOpenSwitchEdition`, `onAskAiPrompt` (auto-closes mobile drawer just like `GitHubPanel`), `onStatusSummaryChange`, and `onToast`.
- **`frontend/src/App.tsx`**
  - Lazy-import `DevServerSidebarPanel` with `React.lazy(...)` (protects cold entry `< 500 kB`!).
  - Keep full-screen `<DevServerPanel />` mounted lazily when user taps **`Expand Full View` (`Maximize2`)**.

### 5.3 Compact GitHub-Style Sidebar UI (`frontend/src/components/devserver/DevServerSidebarPanel.tsx`)
Matches `GitHubPanel.tsx` pixel-for-pixel in density & tokens (`~264px` desktop / `~296px` mobile):

1. **Compact Header Strip:**
   - Edition pill (`FULL` / `HYBRID` / `LITE`) + Bind lock chip (`Localhost` / `LAN`)
   - Right actions: `RefreshCw` icon + `Maximize2` (**Expand Full View**) icon
2. **Swipe-Safe Horizontal Sub-Tabs (`role="tablist"`, `fc-scroll-x`):**
   - **`Status` | `Hosts` | `DB` | `Logs`**
   - *(Clean slot prepared to insert `Apps` tab in `next25.md` without redesign!)*
3. **`Status` Tab (Default):**
   - **4 Parallel Engine Rows** (`Apache2`, `Nginx`, `Lighttpd`, `Lite php -S`) — horizontal full-width rows (ZERO truncated `"Apach..."` labels!):
     - Status dot (emerald pulse when live, muted when stopped, red when missing)
     - Engine name + version (`v2.4.72` / `v1.31.11` / `v1.4.85` / `v8.5.14`)
     - Clickable live port pill when running (e.g. `:8081 ↗`) + tiny amber tooltip/tag if `autoFallback` (`8080→8084`)
     - Per-engine 1-tap `Play` / `Square` / `RotateCw` icon buttons
   - **2 Shared Backend Rows** (`PHP-FPM v8.5.14`, `MariaDB`) with dot + version + individual toggle
   - **Global Controls:** `Start` (default engine + PHP-FPM + MariaDB) · `SSL` · `Stop All`
   - **Compact Health & Settings:**
     - `Default Engine` selector (`SegmentedControl` — `Apache | Nginx | Lighttpd`)
     - `Auto Free Port` `CustomSwitch` (default ON)
     - `Allow LAN (0.0.0.0)` `CustomSwitch` (default OFF)
     - `PHP Profile` (`Laravel Dev | Hardened`)
     - `Renew SSL` + `Switch Edition`
     - Missing pack strip: **`Extract Offline Pack`** (on `HYBRID`/`FULL` Android) + **`Install Stack (N)`** + live inline progress bar + scrollable `--fc-bg-tool` log tail + exact error banner
4. **`Hosts` Tab:**
   - `+ New Host` button + compact cards showing `name`, **engine badge** (`apache`/`nginx`/`lighttpd`/`lite`), `:activePort`, `Laravel`/`SSL` pills, open/edit/delete icons.
   - Host create/edit modal includes **`Engine`** selector (`SegmentedControl`) + optional port (blank = auto free port!).
5. **`DB` Tab:**
   - 1-tap `Adminer` / `phpMyAdmin` pills (using live active port of running engine!) + compact DB list with SQL / Drop confirm icons + `+ New DB` / `Root PW`.
6. **`Logs` Tab:**
   - Swipe-safe chip selector: `Apache | Nginx | Lighttpd | Lite | PHP-FPM | MariaDB | Host`
   - Compact monospace log box (`bg-[var(--fc-bg-tool)]`) + `Clear` + **`Send to AI to Debug`** (sends error context directly to composer & auto-closes mobile drawer).

*(Also update full-screen `DevServerPanel.tsx` to use the exact same `useDevServer` hook & show all 4 parallel engines + per-host engine badge + `autoPort` switch — 100% feature parity!)*

---

## 6. Verification Checklist (ALL Must Pass Before `v1.0.66` Release)

### 6.1 Local Pre-Commit Gates
- [ ] Kotlin KDoc audit: zero `/*` inside `/** ... */` across `app/src/**/*.kt`
- [ ] Real-device syntax tests (on Termux arm64):
  - `httpd -t` (plain HTTP without cert AND with temp SSL cert)
  - `nginx -t` (install temp or test generated `freecode-nginx.conf` — verifies no `user` directive, `$PREFIX/tmp/nginx/*`, Unix socket PHP-FPM, Laravel `try_files`)
  - `lighttpd -tt` (verifies `mod_fastcgi`, `mod_alias`, conditional `mod_openssl`)
  - `php-fpm -t` (with generated `php.ini` + `freecode.conf`)
- [ ] Real parallel port-probe test in Bun: bind a real `net.createServer()` on `8080`, verify `findFreePort(8080)` auto-selects `8081` (or skips sibling reserved ports) and returns `autoFallback: true` + `reason`, verify concurrent mutex calls never collide!
- [ ] `bun test opencode-runtime/tests/` — all test files pass (update `devserver.test.ts`, `devserver-mcp-tools.test.ts` with nginx/lighttpd/parallel/auto-port/mutex tests).
- [ ] `cd frontend && node ./node_modules/typescript/bin/tsc --noEmit` — 0 errors.
- [ ] `node ./node_modules/vitest/vitest.mjs run` — 100% pass (including CSS token parity, zero native stock chrome, sidebar `DevServerSidebarPanel` + `ActivityRail` active dot + `install.progress` SSE streaming + `Extract Offline Pack` + multi-engine parallel rows).
- [ ] `node ./node_modules/vite/bin/vite.js build` — cold entry `app/src/main/assets/www/assets/index-*.js` strictly **`< 500 kB`**!

### 6.2 GitHub Actions Release Gates (`v1.0.66`)
- [ ] Commit & push `main` → verify `main` CI 4/4 GREEN.
- [ ] Tag `v1.0.66` & push tag → verify ALL release jobs GREEN:
  - `release-editions` (`lite`, `hybrid`, `full`)
  - `HYBRID_PACK_SMOKE_OK` + `FULL_PACK_SMOKE_OK` (confirm `apache2`, `nginx`, `lighttpd`, `php-fpm` inside APK zip!)
  - Identical signing certificate check across all 3 editions
  - `publish-release` with complete bulleted `## What's Changed` changelog + exact commit SHAs + `**Full Changelog**:` compare link
  - `verify-emulator` GREEN
- [ ] Post-release verification: confirm all 3 APK sizes + SHA-256 checksums + release notes body on GitHub Release `v1.0.66`.

---

## 7. Explicit Non-Goals (Deferred to `next25.md` / `v1.0.67`)
- WordPress / Laravel / CodeIgniter / Symfony / Drupal 1-click app installers (covered in `next25.md`).
- Caddy web server (`12.08 MB` `.deb` — skipped to preserve lean APK size).
- External/public internet tunneling (keep default safe `127.0.0.1` loopback; LAN `0.0.0.0` remains explicit opt-in).
