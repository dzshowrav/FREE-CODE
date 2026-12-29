# FREE-CODE Integrated Dev Server (`DDS`) & 3-Edition Packaging Plan (`next21.md`)

> **Goal:** Integrate the architecture of [`DZDEV-SERVER-dds`](https://github.com/dzshowrav/DZDEV-SERVER-dds) (Apache httpd + PHP-FPM + MariaDB + Composer + Adminer/phpMyAdmin + Virtual Hosts + SSL) directly into **FREE-CODE** with **full AI MCP access**, **100% bidirectional live UI sync**, **dynamic latest versions**, **hardened Android security**, **DZ Ember UI/UX**, and **3 seamless same-`applicationId` APK editions** (`FREE-CODE-LITE-vX.Y.Z.apk`, `FREE-CODE-HYBRID-vX.Y.Z.apk`, `FREE-CODE-vX.Y.Z.apk`) plus an **in-app Edition Switcher & Edition-Aware Auto-Updater**.
>
> **Hard Rules:**
> - Zero `opencode/` submodule edits.
> - Zero hardcoded `/data/data/com.termux/files/usr` paths anywhere (always `$PREFIX`).
> - Zero `chalk`/`ora`/`inquirer`/`node_modules` vendoring from `dds-ui` (React UI + `opencode-runtime` replaces it cleanly).
> - Same `applicationId` (`dev.freecode.app`) and same signing key across all 3 editions → switching Lite ↔ Hybrid ↔ Full preserves 100% of chats, workspaces, API keys, and settings.
> - Never put `/*` inside Kotlin KDoc (`/** ... */`).
> - 100% Bidirectional Full-Sync: every AI action, UI tap, or Terminal `dds` command emits `freecode.devserver.updated` SSE so every status dot updates live with zero manual reload.

---

## 1. The 3 APK Editions (Same `applicationId`: `dev.freecode.app`)

| Edition | `productFlavor` | Release APK Asset Name | Est. Size (`arm64-v8a`) | Pre-Bundled (0 MB User Download) | On-Demand (1-Tap in UI / AI) |
|---|---|---|---|---|---|
| **Lite** | `lite` | `FREE-CODE-LITE-vX.Y.Z.apk` | `~90–100 MB` | Core AI IDE + Node + Python + Git | Full Dev Server stack |
| **Hybrid** | `hybrid` | `FREE-CODE-HYBRID-vX.Y.Z.apk` | `~115–140 MB` | Core + **Apache2, PHP-FPM, php-gd, Composer, OpenSSL, Adminer** | MariaDB + phpMyAdmin |
| **Full (Flagship)** | `full` | `FREE-CODE-vX.Y.Z.apk` | `~155–185 MB` | Core + **Apache2, PHP-FPM, php-gd, MariaDB, Composer, OpenSSL, Adminer, phpMyAdmin** *(100% offline LAMP!)* | None *(optional `Update Stack`)* |

> **Why `FREE-CODE-vX.Y.Z.apk` for Full?** It signals the flagship, zero-download complete FREE-CODE experience, while `FREE-CODE-HYBRID-vX.Y.Z.apk` and `FREE-CODE-LITE-vX.Y.Z.apk` clearly indicate lighter tiers. All 3 match the GitHub release tag (`vX.Y.Z`) 1:1.
>
> **Safety on Downgrade / Switch:** Switching `Full` → `Lite` (or `Hybrid`) **never deletes** already-extracted `$PREFIX` packages (MariaDB/Apache/data stay intact on disk unless the user explicitly runs `Uninstall Stack`).

---

## 2. Real Bugs & Traps Audited in `DZDEV-SERVER-dds` (Must Fix in Our Engine)

| # | Bug / Trap Found in `DZDEV-SERVER-dds` | Fix in FREE-CODE |
|---|---|---|
| 1 | 40+ hardcoded `/data/data/com.termux/files/usr` paths (`httpd.conf`, `httpd-ssl.conf`, `dds`, `setup`, `commands.js`, `logo.js`, `vhost.js`) | Generate all configs dynamically from `process.env.PREFIX` (`/data/data/dev.freecode.app/files/usr`). |
| 2 | `httpd.conf` omits `Include conf.d/dds-vhosts.conf` (even though `hasVhostInclude()` checks for it) | Always emit `IncludeOptional etc/apache2/conf.d/*.conf` and regenerate `dds-vhosts.conf` atomically. |
| 3 | `setup:142` sets `disable_functions = exec,passthru,shell_exec,system,proc_open,popen` + `allow_url_fopen = Off` (breaks Composer, Laravel Artisan & HTTP clients!) | Provide explicit `phpProfile: "laravel-dev" \| "hardened"` (default `"laravel-dev"` keeps `proc_open` + `allow_url_fopen = On` + `opcache.lockfile_path=$PREFIX/tmp`). |
| 4 | `Listen 8080` binds `0.0.0.0` + `AllowNoPassword = true` + empty MariaDB root password + hardcoded `blowfish_secret` (`fbd91d09...`) | Default bind **`127.0.0.1`** (explicit opt-in `LAN Share` toggle for `0.0.0.0`), random 32-byte per-device `blowfish_secret` (`0600`), keep MariaDB `skip-networking` Unix socket only. |
| 5 | `commands.js:doStop()` forgets to stop `php-fpm`; line `147` inverts `mysqlRunning` check | Track and stop all 3 services (`apache`, `php-fpm`, `mariadb`) gracefully with SIGTERM → bounded poll → SIGKILL fallback. |
| 6 | `commands.js:437` `{name}` filter always evaluates to `""` | Build default host docroot cleanly in backend using validated slug. |
| 7 | `commands.js:345` & `442` call `.trim()` without reassigning | Normalize & validate all paths with strict canonical checks before creating directories or writing Apache config. |
| 8 | `dds root` CLI prints success without persisting `hosts.json` or reloading Apache | `$PREFIX/bin/dds` delegates to loopback gateway API so config, Apache, and UI always stay synced. |
| 9 | Relies on `termux-open-url` (absent inside FREE-CODE) | Open previews via FREE-CODE native browser/Intent bridge (`nativeBridge.openExternalUrl`) or built-in preview panel. |
| 10 | `dds-ui/node_modules/` committed to git (2,844 objects) | Zero npm CLI dependencies — native React DZ Ember UI + `opencode-runtime` gateway replaces `dds-ui`. |
| 11 | `hosts.json` committed with personal entry (`rehuq`) | Store per-device state exclusively in `~/.config/freecode/devserver.json` (`0600`). |
| 12 | Android `/storage` is `noexec`, sockets fail on FAT/FUSE | Keep MariaDB datadir, PID files, and Unix sockets strictly under `$PREFIX/var/` (internal ext4/f2fs); document roots may safely point to `/storage/emulated/0/...` or workspace paths. |

---

## 3. Architecture Overview

```mermaid
flowchart LR
  UI["DevServerPanel.tsx (Lazy DZ Ember)"] <-->|"REST + SSE (freecode.devserver.updated)"| GW["freecode-extensions.ts Gateway"]
  AI["freecode-core MCP Tools (18 Tools)"] <-->|"Direct Handler + SSE"| GW
  CLI["$PREFIX/bin/dds Wrapper"] <-->|"Loopback Auth HTTP"| GW
  GW <--> ENG["freecode-devserver.ts Engine"]
  ENG --> CFG["~/.config/freecode/devserver.json (0600)"]
  ENG --> AP["Apache2 httpd + mod_proxy_fcgi + mod_ssl"]
  ENG --> FPM["PHP-FPM (Unix socket) / Lite php -S"]
  ENG --> MDB["MariaDB (skip-networking Unix socket)"]
  ENG --> DBUI["Adminer (PHP 8.5 safe) + Optional phpMyAdmin"]
  UPD["AppUpdateManager.kt (Edition-Aware + Switcher)"] -->|"BuildConfig.APP_EDITION"| GH["GitHub Releases (3 APKs)"]
```

---

## Phase 1 — Gradle 3-Edition Flavors, ABI Filtering & Pack Manifest

### Exact Changes
1. **`app/build.gradle`:**
   - Avoid Gradle's `ndk.abiFilters` + `splits.abi` conflict by driving `ndk.abiFilters` from an optional env var `FREECODE_TARGET_ABIS`:
     ```groovy
     def targetAbis = (System.getenv("FREECODE_TARGET_ABIS") ?: "arm64-v8a,x86_64,armeabi-v7a,x86")
         .split(",")
         .collect { it.trim() }
         .findAll { !it.isEmpty() }
     ndk {
         abiFilters(*targetAbis)
     }
     ```
   - Add `flavorDimensions "edition"` and 3 `productFlavors` (all keeping `applicationId 'dev.freecode.app'`):
     ```groovy
     flavorDimensions "edition"
     productFlavors {
         lite {
             dimension "edition"
             buildConfigField "String", "APP_EDITION", '"lite"'
             buildConfigField "String", "EXPECTED_APK_PREFIX", '"FREE-CODE-LITE-"'
         }
         hybrid {
             dimension "edition"
             buildConfigField "String", "APP_EDITION", '"hybrid"'
             buildConfigField "String", "EXPECTED_APK_PREFIX", '"FREE-CODE-HYBRID-"'
         }
         full {
             dimension "edition"
             buildConfigField "String", "APP_EDITION", '"full"'
             buildConfigField "String", "EXPECTED_APK_PREFIX", '"FREE-CODE-"'
         }
     }
     ```
   - Note: Default debug emulator builds stay fast via `assembleLiteDebug` (with `FREECODE_TARGET_ABIS=x86_64`).
2. **Per-Flavor Pack Manifest (`devserver-pack.json`):**
   - `app/src/lite/assets/devserver/devserver-pack.json`: `{ "edition": "lite", "bundled": [], "dbUi": [] }`
   - `app/src/hybrid/assets/devserver/devserver-pack.json`: `{ "edition": "hybrid", "bundled": ["apache2", "php-fpm", "php-gd", "composer", "openssl-tool", "adminer"], "dbUi": ["adminer"] }`
   - `app/src/full/assets/devserver/devserver-pack.json`: `{ "edition": "full", "bundled": ["apache2", "php-fpm", "php-gd", "mariadb", "composer", "openssl-tool", "adminer", "phpmyadmin"], "dbUi": ["adminer", "phpmyadmin"] }`
3. **CI Pre-Bundling Script (`scripts/fetch-devserver-pack.sh`):**
   - Runs ONLY during GitHub Actions build for `hybrid` and `full` flavors (`arm64-v8a` by default).
   - Resolves **latest** Termux package versions & transitive dependencies from `packages.termux.dev` `Packages` index (zero hardcoded stale `.deb` URLs!).
   - Relocates `com.termux` prefix paths cleanly to `dev.freecode.app` (reusing FREE-CODE's relocation pattern), bundles single-file latest **Adminer** (`adminer.php`, PHP 8.5 compatible!) and optional **phpMyAdmin** tarball (`full` only), writes SHA-256 manifest, and caches downloads via `actions/cache`.
   - Places output into `app/src/{hybrid,full}/assets/devserver/` (gitignored so the repo stays tiny!).
4. **`BootstrapManager.kt` Offline Pack Extractor:**
   - Reads `assets/devserver/devserver-pack.json` on startup (idempotent — compares SHA-256 stamp in `$PREFIX/var/lib/freecode/devserver-pack.sha256`).
   - Extracts pre-bundled packages directly into `$PREFIX` with zero internet required (skips instantly on `lite` or when already extracted).
   - Never deletes existing `$PREFIX` packages when switching `full` → `lite`.

---

## Phase 2 — Bonus: Edition-Aware `AppUpdateManager.kt` & In-App Edition Switcher

### Exact Changes
1. **`app/src/main/java/dev/freecode/app/core/AppUpdateManager.kt`:**
   - Add helper `expectedAssetName(edition: String, tag: String): String`:
     - `"lite"` → `"FREE-CODE-LITE-$tag.apk"`
     - `"hybrid"` → `"FREE-CODE-HYBRID-$tag.apk"`
     - `"full"` → `"FREE-CODE-$tag.apk"`
   - Update REST asset selector (line `1041–1048`) to match `expectedAssetName(BuildConfig.APP_EDITION, tag)` first, with legacy fallback to `app-release.apk` (for older tags `<= v1.0.55`), then first non-debug `.apk`.
   - Update zero-quota **Atom fallback URL** (line `1131`) to use `expectedAssetName(BuildConfig.APP_EDITION, tag)` instead of hardcoded `app-release.apk`.
   - **Bonus — Edition Switch API (`switchEdition(targetEdition: String)`):**
     - Validates `targetEdition in setOf("lite", "hybrid", "full")`.
     - Looks up the latest release's matching APK asset (`FREE-CODE-LITE-$tag.apk` / `FREE-CODE-HYBRID-$tag.apk` / `FREE-CODE-$tag.apk`) with exact SHA-256 verification and size preview.
     - Reuses existing `downloadAppUpdate()` + `installAppUpdate()` pipeline (same `applicationId`, same signing cert → seamless in-place upgrade/switch with zero data loss!).
     - Exposes `getEditionInfo()` (current `BuildConfig.APP_EDITION`, bundled pack list, available editions + sizes from latest release) to WebView bridge (`FreeCodeBridge.kt`).
2. **Frontend `SettingsScreen.tsx` + `AppUpdateModal.tsx`:**
   - Inside **App Updates** card, display current edition pill (`Lite` / `Hybrid` / `Full`) + clean **`Switch Edition`** selector (shows exact MB size & what's pre-bundled per edition, warning note: *"Your chats, workspaces, API keys & installed packages stay intact."*).
   - Sync edition metadata via `nativeBridge.ts` + mock-safe fallbacks for Vitest.

---

## Phase 3 — Core Dev Server Engine (`opencode-runtime/src/freecode-devserver.ts`)

### Single Source of Truth
- State file: `~/.config/freecode/devserver.json` (`0600`):
  ```json
  {
    "mode": "lamp",
    "bindMode": "localhost",
    "phpProfile": "laravel-dev",
    "defaultPort": 8080,
    "defaultSslPort": 8443,
    "defaultRoot": "/data/data/dev.freecode.app/files/home/workspace/htdocs",
    "blowfishSecret": "<random-32-bytes-hex>",
    "sslAutoRenew": true,
    "hosts": [
      { "name": "default", "port": 8080, "sslPort": 8443, "root": "...", "ssl": false, "framework": "auto" }
    ]
  }
  ```
- **Dynamic Config Generators (zero hardcoded Termux paths):**
  - `generateHttpdConf(prefix, state)` → `ServerRoot "$PREFIX"`, `Listen 127.0.0.1:<port>` (or `0.0.0.0:<port>` when `bindMode === "lan"`), `mod_proxy_fcgi` Unix socket `$PREFIX/var/run/php-fpm.sock`, `mod_rewrite` enabled for Laravel `.htaccess`, `IncludeOptional etc/apache2/conf.d/*.conf`.
  - `generateHttpdSslConf(prefix, state)` → TLS 1.2/1.3 only, `$PREFIX/etc/apache2/server.{crt,key}`.
  - `generateVhostsConf(prefix, state)` → strict host slug validation (`/^[a-z0-9][a-z0-9_-]*$/i`), port dedupe (`1024..65535`), auto-detects Laravel `public/index.php` if `framework === "auto"`, per-host error/access logs in `$PREFIX/var/log/apache2/`.
  - `generatePhpIni(prefix, state)` → `opcache.lockfile_path=$PREFIX/tmp`, `laravel-dev` profile (enables `proc_open`, `allow_url_fopen`, `memory_limit=256M`, `upload_max_filesize=64M`, `display_errors=On`) vs `hardened` profile (disables dangerous functions, `display_errors=Off`).
  - `generateMariaDbCnf(prefix)` → `skip-networking`, `socket=$PREFIX/var/run/mysqld.sock`, `pid-file=$PREFIX/var/run/mariadb.pid`, internal `datadir=$PREFIX/var/lib/mysql`.
  - `generatePhpMyAdminConfig(prefix, state)` → random `blowfish_secret`, cookie auth, socket connection (`localhost`).
- **Dual Execution Modes:**
  - **`lamp` (Full Mode):** Apache2 + PHP-FPM + MariaDB (supports `.htaccess`, SSL, vhosts, MariaDB).
  - **`lite` (RAM-Saver Mode):** Single `php -S 127.0.0.1:<port> -t <root>` process (perfect for low-RAM devices when MariaDB/Apache aren't needed!).
- **Strict Lifecycle Control:**
  - Clean `start` / `start-ssl` / `stop` / `restart` / `reload` for `all | apache | php-fpm | mariadb | lite`.
  - Stops **all 3** processes cleanly (`SIGTERM` → bounded wait → `SIGKILL` fallback).
  - Auto-cleans stale PID files and checks SSL cert expiry (`openssl x509 -checkend 86400`), auto-renewing if expired.
  - Detects **live versions** dynamically (`php -v`, `httpd -v`, `mariadbd --version`, `composer --version`).
- **Live Package Installer / Updater:**
  - Reads `devserver-pack.json` to know what's pre-bundled vs missing.
  - Installs/updates missing packages using active runtime mode (`freecode-pkg` in `native-fast` or `pkg`/`apt` in `virtual-termux`), streaming live progress lines over SSE (`freecode.devserver.updated`).

---

## Phase 4 — Authenticated REST Gateway & SSE Fan-Out (`freecode-extensions.ts`)

Add `"freecode.devserver.updated"` to `CORE_SSE_EVENTS` in `opencode-runtime/src/freecode-core-mcp.ts`.

All routes strictly guarded by `isAuthorized(req, opts.password)`:

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/experimental/devserver/status` | Live services (PID/running/port/version), mode, bindMode, phpProfile, SSL expiry, edition pack info, hosts, DB UI status |
| `POST` | `/api/experimental/devserver/install` | Install/update missing stack packages (`apache2`, `php-fpm`, `mariadb`, `composer`, `adminer`, `phpmyadmin`) with live SSE progress |
| `POST` | `/api/experimental/devserver/service` | `{ action: "start" \| "start-ssl" \| "stop" \| "restart" \| "reload", target?: "all" \| "apache" \| "php-fpm" \| "mariadb" \| "lite" }` |
| `GET` / `POST` | `/api/experimental/devserver/hosts` | List / create virtual host (validates slug, port collision, canonical path, auto-Laravel `/public`, graceful reload) |
| `PATCH` / `DELETE` | `/api/experimental/devserver/hosts/:name` | Update port/root/ssl / delete host (protects `default`) |
| `PUT` | `/api/experimental/devserver/settings` | Update `mode` (`lamp`/`lite`), `bindMode` (`localhost`/`lan`), `phpProfile`, `defaultRoot`, `sslAutoRenew`, rotate `blowfishSecret`, renew SSL |
| `GET` | `/api/experimental/devserver/logs` | `?service=apache\|php-fpm\|mariadb\|host&host=<name>&lines=120` (strict path allowlist — zero traversal!) |
| `GET` / `POST` / `DELETE` | `/api/experimental/devserver/db` | List DBs, create DB, run safe SQL query, drop DB (`confirm: true`), set/change MariaDB root password |

---

## Phase 5 — Full AI Access (`opencode-runtime/src/freecode-devserver-mcp.ts`)

Registered directly inside built-in **`freecode-core`** MCP server (permission-gated identically to `freecode-github-mcp.ts`!):

- **Read Tools (allowed in `Read Only` & `Ask`):**
  - `devserver_status`
  - `devserver_list_hosts`
  - `devserver_read_logs`
  - `devserver_list_databases`
- **Control / Write Tools (`Ask` prompts approval, `Full` auto):**
  - `devserver_install_stack`
  - `devserver_start`
  - `devserver_stop`
  - `devserver_restart`
  - `devserver_create_host`
  - `devserver_update_host`
  - `devserver_set_root`
  - `devserver_set_settings` (`mode`, `bindMode`, `phpProfile`)
  - `devserver_generate_ssl`
  - `devserver_create_database`
  - `devserver_sql_query`
- **Destructive Tools (ALWAYS require `confirm: true`, even in `Full` mode!):**
  - `devserver_delete_host`
  - `devserver_drop_database`
  - `devserver_uninstall`

> **End-to-End AI Magic Flow:** User says *"Ei Laravel project-ta MySQL database soho live koro"* → AI runs `devserver_status` → `devserver_create_database` → `devserver_create_host` (auto-detecting `<project>/public`) → `devserver_start` → emits `freecode.devserver.updated` → UI dots instantly turn green + clickable `http://127.0.0.1:8081/` preview card appears with zero manual reload!

---

## Phase 6 — Thin `$PREFIX/bin/dds` Terminal CLI Bridge

Replace the old heavy bash/inquirer `dds` CLI with a tiny (~45 lines) curl/Node loopback wrapper installed into `$PREFIX/bin/dds`:
- Reads gateway port + auth token from runtime env (`FREECODE_GATEWAY_PORT` / local auth).
- Supports: `dds status`, `dds start`, `dds start-ssl`, `dds stop`, `dds restart`, `dds hosts`, `dds root <path>`, `dds logs [apache|php-fpm|mariadb]`.
- Calls the **exact same gateway endpoints** → typing `dds start` in `TerminalDrawer` updates the React UI dots **instantly via SSE**!

---

## Phase 7 — Native DZ Ember `DevServerPanel.tsx` UI/UX (Lazy Chunk!)

Follow `next20.md` Phase 3 code-splitting (`React.lazy()` + `Suspense` + `ErrorBoundary` — **0 kB added to cold boot!**). Add a `Dev Server` entry in `ActivityRail` / `WorkspaceHubModal`.

### Layout & Components
1. **Hero Control Card** *(uses existing `.fc-work-ring` glow while starting/installing!)*:
   - 3 crisp status dots: **`Apache`**, **`PHP-FPM`**, **`MariaDB`** (+ live versions pill, PID tooltip).
   - Mode toggle: **`Full LAMP`** | **`Lite (php -S)`**.
   - Safety badge: **`Localhost Only`** (default emerald) vs **`LAN Share`** (amber warning banner!).
   - Quick buttons: `Start`, `SSL`, `Restart`, `Stop`.
2. **Edition & Stack Health Card:**
   - Shows current edition (`Lite` / `Hybrid` / `Full`), installed vs missing checklist, 1-tap `Install` / `Update Stack`, `PHP Profile` (`Laravel Dev` | `Hardened`), SSL expiry + `Renew SSL`.
   - Direct link to `Switch Edition` (opens Settings → App Updates switcher).
3. **Virtual Hosts Section:**
   - Clean 2-row cards (`name · :8081 · SSL`, basename root path, auto-Laravel tag, `Preview` / `Edit` / `Delete`).
   - `+ New Host` modal with directory browser picker + automatic `public/` detection!
4. **Databases Card:**
   - Live MariaDB status, 1-tap **`Open Adminer`** (always PHP 8.5 safe!) + **`Open phpMyAdmin`** (if installed).
   - DB list, `+ Create DB`, quick SQL runner modal, MariaDB password toggle (with warning if `LAN Share` is enabled without password!).
5. **Live Log Viewer Drawer:**
   - Tabs: `Apache` | `PHP-FPM` | `MariaDB` | per-host.
   - Monospace tail, Copy, Clear, and **`Send to AI to Debug`** 1-tap button (prefills chat composer with trimmed error tail!).

*(Reuse `CustomSwitch`, `Modal`, `SegmentedControl`, `ErrorBoundary`, and existing `--fc-*` tokens only — zero native `<select>`/`alert()`/`confirm()` stock chrome!)*

---

## Phase 8 — CI/CD Matrix, Release Automation & Tests

1. **GitHub Actions (`.github/workflows/build-apk.yml`):**
   - Cache downloaded Termux `.deb`s with `actions/cache` (keyed by arch + package list hash).
   - On version tag push (`v*`), run parallel matrix for **`[lite, hybrid, full]`** (`FREECODE_TARGET_ABIS=arm64-v8a`):
     - `lite` → rename to `FREE-CODE-LITE-${TAG}.apk`
     - `hybrid` → fetch pack + rename to `FREE-CODE-HYBRID-${TAG}.apk`
     - `full` → fetch pack + rename to `FREE-CODE-${TAG}.apk`
   - Verify all 3 APKs share the **exact same signing cert & `applicationId`** (`scripts/verify-apk.sh`).
   - Publish all 3 APK assets to the GitHub Release with a **clear comparison table + complete bulleted `## What's Changed` changelog**.
   - Keep emulator CI verification fast using `liteDebug` (`x86_64`) + add a packaging smoke check asserting `full` contains `apache2`, `php-fpm`, `mariadb`, `adminer`, and `devserver-pack.json`!
2. **Test Suites:**
   - `opencode-runtime/tests/devserver.test.ts`: dynamic `$PREFIX` config generation (assert zero `com.termux` strings!), `IncludeOptional` check, `laravel-dev` vs `hardened` PHP profiles, `localhost` vs `lan` bind, slug/port validation, traversal guard on logs, random `blowfish_secret`, permission-gated MCP tools (`Read Only` blocks writes, destructive requires `confirm: true`).
   - `frontend/src/test/ui.test.tsx`: `DevServerPanel` live dots, SSE event sync, edition badge & switcher UI, zero stock chrome, CSS token integrity guard stays GREEN.
   - Kotlin unit test (Robolectric / JVM): `AppUpdateManager.expectedAssetName()` for `lite`, `hybrid`, `full`, and legacy `app-release.apk` fallback + Atom URL matching.

---

## Expected Files to Create / Modify

| Area | Files |
|---|---|
| **Android / Gradle** | `app/build.gradle`, `app/src/{lite,hybrid,full}/assets/devserver/devserver-pack.json`, `app/src/main/java/dev/freecode/app/core/AppUpdateManager.kt`, `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`, `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt` |
| **CI / Packaging** | `scripts/fetch-devserver-pack.sh`, `.github/workflows/build-apk.yml`, `.gitignore` (ignore fetched `.deb`/pack binaries) |
| **Backend Runtime** | `opencode-runtime/src/freecode-devserver.ts`, `opencode-runtime/src/freecode-devserver-mcp.ts`, `opencode-runtime/src/freecode-core-mcp.ts`, `opencode-runtime/src/freecode-extensions.ts`, `opencode-runtime/tests/devserver.test.ts` |
| **Frontend UI** | `frontend/src/components/devserver/DevServerPanel.tsx`, `frontend/src/components/SettingsScreen.tsx`, `frontend/src/components/AppUpdateModal.tsx`, `frontend/src/api/opencodeClient.ts`, `frontend/src/bridge/nativeBridge.ts`, `frontend/src/App.tsx`, `frontend/src/test/ui.test.tsx` |

*(Zero modifications to `opencode/` submodule.)*
