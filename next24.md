# FREE-CODE Universal Multi-Stack Dev Server, Multi-DB Controllers, 5x PHP & Termux Playwright MCP Blueprint (`next24.md`)

> **Mission:** Upgrade FREE-CODE's Dev Server from a single LAMP modal into a **production-grade, GitHub-sidebar-integrated, universal multi-language local development platform** with:
> 1. **Solid Ultra-Compressed Offline Pack (Chromium-only on-demand):** Strip runtime bloat (`share/doc`, `share/man`, `include`, `.a`, `mysql-test`) and pack all bundled servers/DBs/UI tools into **one single solid `devserver-pack.tar.zst`** (`noCompress` + 1-pass streaming extract — zero 48x temp `.deb` bloat, ~45–65% smaller APK!).
> 2. **4 Pluggable Web Servers + Universal Multi-Language Proxy:** `Apache2`, `Nginx`, `Lighttpd`, `Caddy` (plus optional `HAProxy`) driving **PHP/Laravel**, **Static builds**, and **ANY local runtime proxy** (Node, Bun, Deno, Python, Go, Rust, Ruby, Java, .NET) with optional managed process runner.
> 3. **5x Side-by-Side PHP Versions (`8.5`, `8.4`, `8.3`, `8.2`, `8.1`):** Isolated `$PREFIX/opt/php/<ver>/` static aarch64 runtimes with **per-site version pinning** so both user and AI switch PHP versions instantly with zero Termux `.so` library conflicts.
> 4. **All Databases + Dedicated 2-Tier DB Controllers:** `MariaDB`, `PostgreSQL`, `SQLite`, `Redis`, `Valkey`, `Memcached`, plus `tur-repo` `MongoDB` & `SurrealDB` — each paired with its best **lightweight web UI** (`phpMyAdmin`, `Adminer`, `pgweb`, `phpRedisAdmin`, `mongo-express`) + **built-in mobile-friendly DB Explorer**.
> 5. **Built-in Termux-Native Playwright MCP:** `x11-repo` native `playwright` (`1.66.1`) + `chromium` (`159.0.8154.112-1`) on-demand download wrapper (zero glibc crash, idle auto-shutdown OOM protection, inline screenshots, permission-gated AI tools).
> 6. **GitHub-Style Inline Sidebar UI:** Lives directly inside `SessionDrawer` Layer 2 (`ActivityRail` `Server` icon → `Status | Sites | DB | Logs` + `Maximize2` full-screen expand button) matching `GitHubPanel.tsx` pixel-for-pixel.
> 7. **100% Bidirectional Full-Sync:** UI ↔ REST API ↔ SSE ↔ AI MCP Tools ↔ Terminal `dds` CLI ↔ Disk stay dynamically synced with **zero manual reload**.

---

## Live-Verified Package & Asset Facts (Checked 2026-12-30, arm64)

> **Zero-Guesswork Rule:** Every package name, version, size, and upstream asset below was queried live against Termux repositories and upstream APIs before writing this plan.

### A. `termux-main` (`https://packages-cf.termux.dev/apt/termux-main/dists/stable/main/binary-aarch64/Packages.gz`)

| Category | Package | Live Version | Raw `.deb` Size | Notes / Depends |
|---|---|---|---|---|
| Web Server | `apache2` | `1:2.4.72-1` | `5.27 MB` | Ships `mod_mpm_prefork.so` & `mod_mpm_worker.so` (**NO `mod_mpm_event.so`!**) |
| Web Server | `nginx` | `1.31.11-1` | `0.43 MB` | Ultra-light reverse proxy & FastCGI |
| Web Server | `lighttpd` | `1.4.85-1` | `0.25 MB` | Lowest RAM HTTP server |
| Web Server | `caddy` | `2.11.9` | `12.08 MB` | Zero deps, clean reverse proxy & auto-HTTPS |
| Load Balancer | `haproxy` | `3.5.2` | `1.74 MB` | Optional TCP/HTTP proxy |
| PHP Native | `php` | `8.5.14` | `11.43 MB` | Only 1 PHP minor in `termux-main` |
| PHP Native | `php-fpm` | `8.5.14` | `3.59 MB` | Binary at `$PREFIX/bin/php-fpm` (**NO `sbin/php-fpm`**) |
| PHP Exts | `php-gd`, `php-pgsql`, `php-apcu`, `php-redis`, `php-sodium`, `php-imagick`, `php-ldap` | `8.5.14` / `5.2.0` | `0.03–0.06 MB` | `php-pgsql` pulls `postgresql` |
| PHP Tool | `composer` | `2.11.4` | `0.59 MB` | Binary at `$PREFIX/bin/composer` |
| Database | `mariadb` | `2:13.1.2-2` | `14.35 MB` | Drop-in MySQL (`bin/mariadbd`, `bin/mysqld -> mariadbd`) |
| Database | `postgresql` | `18.7-1` | `6.00 MB` | Needs `initdb` + Unix socket + `libandroid-shmem` |
| Database | `sqlite` | `3.55.0` | `0.66 MB` | Zero-daemon embedded DB |
| Database | `redis` | `1:8.12.2-1` | `1.20 MB` | Loopback `127.0.0.1:6379` or Unix socket |
| Database | `valkey` | `9.2.2-1` | `1.25 MB` | Open-source Redis fork (default port `6380` when Redis active) |
| Cache | `memcached` | `1.6.47` | `0.14 MB` | Loopback `127.0.0.1:11211` |
| TLS | `openssl-tool` | `1:4.1.1` | `0.27 MB` | Self-signed SAN cert generation |
| Archive | `zstd` | `1.6.0` | `0.31 MB` | Fast low-RAM decompression |
| Archive | `xz-utils` | `5.8.5` | `0.07 MB` | Fallback decompression |
| Archive | `tar` | `1.35-3` | `0.33 MB` | Stream extractor |

### B. `tur-repo` (`https://tur.kcubeterm.com/dists/tur-packages/tur/binary-aarch64/Packages.gz`)

| Package | Live Version | Notes |
|---|---|---|
| `mongodb` | `6.1.0-3` | On-demand optional install (enable `tur-repo` or fetch verified `.deb`) |
| `surreal` | `2.6.2` | On-demand optional SurrealDB |
| `php7` / `php7-fpm` | `7.4.33-5` | Optional legacy PHP 7.4 (never mixed into default `$PREFIX/bin/php`) |

### C. `x11-repo` (`https://packages-cf.termux.dev/apt/termux-x11/dists/x11/main/binary-aarch64/Packages.gz`)

| Package | Live Version | Raw `.deb` Size | Notes |
|---|---|---|---|
| `playwright` | `1.66.1` | `2.5 MB` | Depends on `chromium`, `nodejs \| nodejs-lts` |
| `chromium` | `159.0.8154.112-1` | `156.9 MB` | **DOWNLOAD-ONLY (NEVER bundled in APK!)** Total w/ X11/GTK3/Mesa/NSS deps ≈ `220–260 MB` |
| `xorg-server-xvfb` | `21.1.26-1` | `0.6 MB` | Optional headless virtual framebuffer |

### D. Isolated Side-by-Side 5x PHP Versions (`https://dl.static-php.dev/static-php-cli/bulk/`)

Static musl aarch64 ELF binaries (run directly on Android arm64 kernel, zero Termux `.so` conflict!):

| Minor | Latest Live FPM Archive | Latest Live CLI Archive | Target Dir |
|---|---|---|---|
| **PHP 8.5** | `php-8.5.8-fpm-linux-aarch64.tar.gz` *(plus Termux native `8.5.14`)* | `php-8.5.8-cli-linux-aarch64.tar.gz` | `$PREFIX/opt/php/8.5/` |
| **PHP 8.4** | `php-8.4.23-fpm-linux-aarch64.tar.gz` | `php-8.4.23-cli-linux-aarch64.tar.gz` | `$PREFIX/opt/php/8.4/` |
| **PHP 8.3** | `php-8.3.32-fpm-linux-aarch64.tar.gz` | `php-8.3.32-cli-linux-aarch64.tar.gz` | `$PREFIX/opt/php/8.3/` |
| **PHP 8.2** | `php-8.2.32-fpm-linux-aarch64.tar.gz` | `php-8.2.32-cli-linux-aarch64.tar.gz` | `$PREFIX/opt/php/8.2/` |
| **PHP 8.1** | `php-8.1.34-fpm-linux-aarch64.tar.gz` | `php-8.1.34-cli-linux-aarch64.tar.gz` | `$PREFIX/opt/php/8.1/` |

> **Important Android Static-Binary Caveat:** Static musl PHP and Go `pgweb` do NOT read Android Bionic DNS (`/etc/resolv.conf` is absent). For Unix sockets and `127.0.0.1` loopback they work 100% natively. For outbound HTTPS inside static PHP (e.g. `composer`/cURL), prefer Termux native `php 8.5.14` OR pass `-d openssl.cafile=$PREFIX/etc/tls/cert.pem` + verified `proot` fallback / `$PREFIX/etc/resolv.conf` check during Phase 3 real-device probe.

### E. Dedicated Lightweight Database Controllers (Verified Upstream Sources)

| Database | Primary Web UI | Exact Verified Source | Secondary / Built-in |
|---|---|---|---|
| **MariaDB** | `phpMyAdmin` | `https://www.phpmyadmin.net/home_page/version.json` → `files.phpmyadmin.net/...` | `Adminer` + Built-in SQL runner |
| **PostgreSQL** | `pgweb` (`v0.17.0`) | `sosedoff/pgweb` → `pgweb_linux_arm64.zip` (single Go binary; set `GODEBUG=netdns=go`) | `Adminer` (PG driver) + Built-in `psql` runner |
| **SQLite** | `Adminer` | `vrana/adminer` latest single-file `adminer-*.php` | Built-in zero-daemon `.sqlite`/`.db` Browser |
| **Redis / Valkey** | `phpRedisAdmin` (`v1.30.0`) | `erikdubbelboer/phpRedisAdmin` release tarball (+ `predis` or `php-redis`) | Built-in Key Explorer (`SCAN`, CRUD, TTL, stats) |
| **Memcached** | Built-in Inspector | Zero external bloat needed | Slabs, hit/miss, get/set/delete/flush via loopback TCP |
| **MongoDB** | `mongo-express` | npm `mongo-express` installed on-demand via `npm` into `$PREFIX/opt/dbui/mongo-express/` | Built-in JSON Collection Explorer (`mongosh` bridge) |
| **SurrealDB** | Built-in SurrealQL Runner | **HONEST CATCH:** `surrealdb/surrealist` GitHub Releases only ship desktop installers (`.AppImage`, `.deb`, `.rpm`, `.dmg`), NOT a web `.tar.gz`! | Link to `https://app.surrealdb.com` (user opt-in) + Built-in SurrealQL Explorer |

### F. Playwright MCP Package
- npm **`@playwright/mcp` `0.0.88`** (depends on `playwright`, `playwright-core`) wrapped with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` and Termux native `chromium`.

### G. Strippable Runtime Bloat (Verified on This Device)
Live sizes currently sitting in `$PREFIX`:
- `share/doc/`: **`69 MB`**
- `share/man/`: **`39 MB`**
- `include/`: **`207 MB`**
Strip these (+ `share/info/`, `lib/**/*.a`, `lib/pkgconfig/`, `mysql-test/`, `sql-bench/`, non-English `share/locale/*`) during CI solid-pack creation → **35–45% raw reduction** with zero runtime feature loss!

---

## Hard Non-Negotiable Rules

1. **Zero `opencode/` submodule edits.** All runtime work stays in `opencode-runtime/`.
2. **Zero hardcoded `/data/data/com.termux/files/usr` paths** in any generated config, wrapper, or runtime module (always `$PREFIX`).
3. **Strict Loopback Default (`127.0.0.1`):** All web servers, databases, DB web GUIs, and Playwright CDP ports bind to `127.0.0.1` (or Unix sockets). `0.0.0.0` LAN exposure requires explicit user opt-in + warning banner.
4. **Zero Shell Interpolation:** Every process invocation uses `execFile(bin, argsArray)` or `spawn(bin, argsArray)`. Strict regex/allowlist validation on slugs, DB names, ports, paths, versions, and package IDs.
5. **Config Test Gate Before Reload/Swap:** NEVER restart/reload a web server until its native validator succeeds (`httpd -t`, `nginx -t`, `lighttpd -tt`, `caddy validate --config ...`) — write candidate to `.tmp`, validate, then atomic rename!
6. **Zero Broken Secrets:** Config `~/.config/freecode/stack.json` (migrated from `devserver.json`) stays `0600` with random per-device `blowfishSecret`, `pgweb` auth token, `mongo-express` secret, and `redis` optional password. Never print secrets in logs/SSE/chat.
7. **Strict Archive & Path Containment:** `resolve()` + `realpathSync()` prefix checks on every extracted file, DB path, SQLite browser path, and log reader. Block `..`, `\`, `\0`, symlinks outside `$PREFIX`, and device nodes.
8. **Strict HTTPS Host Allowlist (SSRF Protection):** Only download from `packages-cf.termux.dev`, `packages.termux.dev`, `tur.kcubeterm.com`, `dl.static-php.dev`, `api.github.com`, `github.com`, `release-assets.githubusercontent.com`, `codeload.github.com`, `www.phpmyadmin.net`, `files.phpmyadmin.net`, `registry.npmjs.org`.
9. **RAM & OOM Safety (Android Critical):** DB GUIs (`pgweb`, `mongo-express`) and `chromium` launch **on-demand only** and auto-stop after configurable idle timeout (default `180s` for Chromium, `600s` for DB GUIs).
10. **Cold-Boot Budget & UI Hygiene:** `app/src/main/assets/www/assets/index-*.js` MUST stay **`< 500 kB` raw**. Every panel/modal stays `React.lazy()`. Zero undefined `var(--fc-*)` tokens, zero stock HTML chrome (`select`, `dialog`, `<form>` without `noValidate`).
11. **Zero `/*` inside Kotlin KDoc (`/** ... */`).**
12. **Permission Gating on ALL AI Tools:** `Read Only` blocks all writes/starts/installs; `Ask` requires explicit confirmation for writes/installs/destructive actions; `Full` allows autonomous non-destructive work while destructive actions (drop DB, flush Redis, delete site, overwrite config) still require `confirm: true`.

---

## Target Architecture Diagram

```mermaid
flowchart TB
  subgraph UI["GitHub-Style Inline Sidebar (SessionDrawer Layer 2)"]
    RAIL["ActivityRail: Server icon\n(orange active bar, green live dot, red error dot)"]
    T_ST["Status\nEngine · PHP · DB toggles · Pack progress"]
    T_SI["Sites\nPHP/Laravel · Proxy (Node/Py/Go/Rust) · Static"]
    T_DB["DB\nMariaDB · PG · SQLite · Redis · Valkey · Memcached · Mongo · Surreal"]
    T_LG["Logs\nEngine/DB/Site logs · Clear · Ask AI"]
    MAX["Maximize2 -> Full-Screen View"]
    RAIL --> T_ST & T_SI & T_DB & T_LG
    RAIL -.-> MAX
  end

  subgraph CORE["opencode-runtime (100% Loopback + Auth + SSE)"]
    CFG["stack.json v2 (0600)\nauto-migrates devserver.json v1"]
    WS["Web Server Adapters\nApache2 · Nginx · Lighttpd · Caddy"]
    PHP["PHP Version Pool\n$PREFIX/opt/php/{8.5,8.4,8.3,8.2,8.1}/"]
    PROC["Managed App Runner\nNode/Bun/Deno/Python/Go/Rust/Ruby/Java/.NET"]
    DBS["Multi-DB Manager (Parallel Run)\nMariaDB · PG · SQLite · Redis · Valkey · Memcached · Mongo · Surreal"]
    DBUI["On-Demand DB Controllers\nphpMyAdmin · Adminer · pgweb · phpRedisAdmin · mongo-express · Built-in Explorer"]
    PW["Termux Playwright MCP\nfreecode-playwright-mcp (on-demand chromium, 180s idle kill)"]
    SSE["freecode.devserver.updated SSE"]
    CFG --> WS & PHP & PROC & DBS & DBUI
    WS & PHP & DBS & DBUI & PW --> SSE
  end

  subgraph APK["APK Packaging (Compressed Solid Pack)"]
    ZST["devserver-pack.tar.zst (noCompress)\nStripped docs/man/include/.a — 1-pass stream extract"]
    DL["On-Demand Cache ($PREFIX/opt/)\nChromium (~230 MB) · PHP 8.1-8.4 · Mongo/Surreal"]
  end

  UI <-->|"REST + SSE (0ms sync)"| CORE
  AI["AI Agent (MCP Tools:\nstack_* · db_* · playwright_*)"] <--> CORE
  CLI["Terminal `dds` CLI v2"] <--> CORE
  APK --> CORE
```

---

## Edition & APK Size Matrix

| Edition | Bundled in `devserver-pack.tar.zst` | On-Demand Download (1-tap, cached permanently) | Est. APK Size |
|---|---|---|---|
| **Lite** | None (empty manifest, full UI & engine ready) | Everything (servers, DBs, PHP 8.1–8.5, DB UIs, Chromium) | `~44 MB` |
| **Hybrid** | `apache2`, `nginx`, `php` (`8.5`), `php-fpm`, `php-gd`, `composer`, `sqlite`, `openssl-tool`, `adminer` | `lighttpd`, `caddy`, `mariadb`, `postgresql`, `redis`, `valkey`, `memcached`, `mongodb`, `surreal`, PHP `8.1–8.4`, `phpmyadmin`, `pgweb`, `phpRedisAdmin`, `mongo-express`, **Chromium** | `~90–105 MB` |
| **Full** | **`apache2`, `nginx`, `lighttpd`, `caddy`, `php` (`8.5`), `php-fpm`, `php-gd`, `php-pgsql`, `php-redis`, `php-sodium`, `php-apcu`, `composer`, `mariadb`, `postgresql`, `sqlite`, `redis`, `valkey`, `memcached`, `openssl-tool`, `adminer`, `phpmyadmin`, `pgweb`, `phpRedisAdmin`, `playwright` (`2.5 MB` JS)** | **Chromium (`~157 MB` + X11 deps)**, PHP `8.1–8.4` (`~20–30 MB` each), `mongodb`, `surreal`, `mongo-express` | `~145–185 MB` |

> **Why this is optimal:** Full APK stays nearly identical in size to a single standard Android IDE APK while packing **4 web servers + 6 databases + 4 DB GUIs + Composer + OpenSSL + Playwright JS** offline! **Zero Chromium bloat inside APK updates**, and every on-demand download caches permanently in `$PREFIX/opt/` with SHA-256 verification.

---

## Phased Execution Plan

### Phase 0 — Baseline Freeze & `v1.0.66` Safeguards (Already Implemented Locally!)
**Status:** Local edits complete & verified (`KDOC_AUDIT_OK`, real-device `httpd -t` plain/SSL, `php-fpm -t`, `bun test` 51/51, `tsc`, `vitest`, `vite build` `493.18 kB`).
- [x] `BootstrapManager.kt`: call `extractDevServerPackIfPresent()` inside `syncBundledRuntimeIfChanged()`, add `devServerPackLock`, verify primary binaries before honoring SHA-256 skip stamp.
- [x] `FreeCodeBridge.kt` + `nativeBridge.ts`: expose `extractDevServerPack()`.
- [x] `freecode-devserver.ts`: `detectApacheMpmModule()` (prefork → worker → event), conditional `freecode-ssl.conf` (never emit missing `SSLCertificateFile`), streaming `spawn` installer + `lastInstall` snapshot + SSE `install.progress`.
- [x] `DevServerPanel.tsx`: `Extract Offline Pack` button, spinner, progress bar, live log tail (`--fc-bg-tool`), persistent error box.
- [x] **Small bonus improvement:** Split `Re-bootstrap` in `BootstrapManager.kt`, `FreeCodeBridge.kt`, `nativeBridge.ts`, `App.tsx`, and `SettingsScreen.tsx` into:
  - **Repair / Sync Runtime** (keeps `bin/node`, `bin/proot`, installed packages, and `$PREFIX/opt/` cache — 0 MB download!).
  - **Full Clean Reset** (uses custom `ConfirmActionModal` explicitly warning it re-downloads Node.js & proot).
- **Exit Gate:** All Phase 0 checks green (push/tag `v1.0.66` held until user requests).

---

### Phase 0.5 — Real Startup Readiness Probes, Zero Silent Failures & Live Running UI
**Goal:** Permanently eliminate *"server start hoy na ba start holeo bujha jay na kisui"* — every single start/stop/restart verifies real TCP/socket readiness and shows unmistakable live status or exact crash stderr!

**Root Bugs Found in Live Code (`freecode-devserver.ts:1039-1120` & `DevServerPanel.tsx:294-300`):**
1. `startMariaDb()` spawns `mariadbd` with `stdio: "ignore"`, never checks `mariadb-install-db` return code, never waits for `mariadb.pid` / `mysqld.sock`, and returns `""` (fake success) instantaneously.
2. `startLite()` (`php -S`) spawns with `stdio: "ignore"`, writes `child.pid` blindly without checking port bind/crash, AND **`services.lite` has zero status row/dot in `DevServerPanel.tsx`** (3 grey dots even when Lite is running!).
3. Zero post-start readiness probe (`TCP connect` / `Unix socket exist` / `PID alive`) for any service.
4. Errors only appear in a fleeting 2–3s toast — no persistent red error card, no exact error log tail, and no `RUNNING · http://127.0.0.1:8080` open/copy strip!

**Files:**
- `opencode-runtime/src/freecode-devserver.ts` (and reused by Phases 2 & 4 adapters!)
- `frontend/src/components/devserver/DevServerPanel.tsx` (+ `DevServerSidebarPanel.tsx` in Phase 8)
- `opencode-runtime/tests/devserver.test.ts`

**Exact Implementation:**
1. **Replace `stdio: "ignore"` with per-service log FD / ring-buffer capture** (`$PREFIX/var/log/apache2/error.log`, `php-fpm.log`, `mariadb.log`, `php-lite.log`, `sites/<slug>.log`, `<db>.log`).
2. **Real `waitForServiceReady()` probe (up to `5_000ms`, polling every `150ms`):**
   - **Web Server / `php -S` Lite:** PID alive **+** TCP connect succeeds on `127.0.0.1:<port>` (or active `bindHost`).
   - **PHP-FPM:** PID alive **+** Unix socket `$PREFIX/var/run/php-fpm[-<ver>].sock` exists & accepts connection.
   - **MariaDB / PostgreSQL / Redis / Valkey:** PID alive **+** Unix socket exists OR TCP port responds.
   - **Early-exit detection:** If `child` exits during probe, fail **immediately** (no 5s stall!) and attach the **last 12 lines** of its error log + exact exit code/signal.
3. **Strict `init` error handling:** Check `mariadb-install-db` / `initdb` exit code and stderr; return real error instead of continuing into a doomed daemon spawn.
4. **Pre-flight Port Conflict Guard:** Probe TCP port via Node `net.createServer()` before starting any HTTP server or TCP DB; surface exact message (e.g., `"Port 8080 is already in use"`).
5. **Typed `lastActionError` + `startedAt` + `ready` in `DevServerStatusSnapshot`:**
   - Every service reports `{ installed, running, ready, pid, startedAt, port, socket, lastError }`.
   - `controlDevServerService()` emits `freecode.devserver.updated` with `{ action, target, ok, message, errorDetail }`.
6. **Unmistakable Live Running & Error UI (`DevServerPanel.tsx` + Sidebar):**
   - **Dedicated `PHP Lite :8080` status row/dot** whenever `mode === "lite"` or `services.lite.running`!
   - **Green Live Strip when any web server/Lite is running:** `RUNNING · http://127.0.0.1:8080` + **`Open`** + **`Copy`** + PID + uptime badge.
   - **Persistent Red Error Card** (never toast-only!) showing exact stderr tail + **`Ask AI to Fix`** + `Dismiss`.
   - **Per-button live spinners:** `Starting...`, `Stopping...`, `Restarting...`.

**Exit Gate:** Unit tests prove `waitForServiceReady()` catches early-exit crashes with stderr tail, reports busy port conflicts cleanly, checks `init` failures, and `vitest` proves `Lite` green dot + `RUNNING` Open/Copy strip + persistent error card render properly!

---

### Phase 1 — Ultra-Compressed Single Solid Pack Engine (`devserver-pack.tar.zst`)
**Goal:** Replace 48+ separate `.deb` assets with **one single stripped solid archive** streamed straight from APK assets into `$PREFIX`.

**Files:**
- `scripts/fetch-devserver-pack.sh` (upgrade to `v2`)
- `app/build.gradle`
- `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
- `app/src/test/java/dev/freecode/app/BootstrapManagerUnitTest.kt`
- `app/src/{lite,hybrid,full}/assets/devserver/devserver-pack.json`

**Exact Implementation:**
1. **`app/build.gradle`:** Add inside `android { ... }`:
   ```groovy
   androidResources {
       noCompress += ["zst", "xz"]
   }
   ```
   (Zero double-compression, faster APK builds, lower extract RAM.)
2. **`scripts/fetch-devserver-pack.sh` v2:**
   - Support `--edition lite|hybrid|full` + `--abi arm64-v8a|x86_64|armeabi-v7a|x86`.
   - Resolve dependency graph from `termux-main` (and `x11-repo` **only** for `playwright` JS package **excluding** `chromium` when building APK packs — wait: since Termux `playwright` declares `Depends: chromium`, fetch the `playwright` `.deb` directly WITHOUT recursing into `chromium` so Chromium stays download-only!).
   - Unpack all `.deb`s into a staging rootfs, relocate `data/data/com.termux/files/usr/*` → archive root (so extraction maps cleanly onto ANY `$PREFIX`!).
   - **Strip runtime bloat:**
     ```
     share/doc/   share/man/   share/info/   share/gtk-doc/
     include/     lib/pkgconfig/   lib/cmake/
     lib/**/*.a   lib/**/*.la
     mysql-test/  sql-bench/
     share/locale/ (keep only en* if present)
     ```
   - Inject DB UI assets directly into `share/freecode-devserver/dbui/{adminer,phpmyadmin,phpredisadmin}/` and `bin/pgweb` (`0755`, verified SHA-256 from `pgweb_linux_arm64.zip`).
   - Compress entire staging rootfs with **`zstd -T0 -19 --long=27`** (or `--ultra -22 --long=27` if CI runner RAM > 4 GB; automatic fallback to `xz -9e -T0` if requested).
     - Record `format: "tar.zst" | "tar.xz"`, `archiveSha256`, `uncompressedBytes`, `compressedBytes`, `bundled[]`, `dbUi[]`, `requiredBinaries[]` inside `devserver-pack.json` (schema v2!).
   - **CI Sanity Gate:** Verify `devserver-pack.tar.zst` contains zero `com.termux` hardcoded wrapper symlinks breaking relocation, zero `chromium` binary, and matches `archiveSha256`.
3. **`BootstrapManager.kt` v2 extractor:**
   - Keep backward compatibility for legacy `schemaVersion: 1` (`.deb` list) AND add fast `schemaVersion: 2` (`archive: "devserver-pack.tar.zst"`).
   - **Stream directly from `context.assets.open(...)` into `zstd -d -c | tar -xf - --no-same-owner --no-same-permissions -C <prefixDir>`** (WAIT: check `bin/zstd` exists first; if `bin/zstd` missing in older bootstrap, use pure-Android fallback or ship `zstd` binary OR use `tar.xz` when `bin/xz` exists!).
   - Safer zero-deadlock approach in Kotlin: extract `zstd` single static/bootstrap check **OR** copy compressed stream to single temp file -> verify SHA-256 -> run `tar --use-compress-program=$PREFIX/bin/zstd -xf <archive> -C <staging>` -> `patchShebangsInPrefix()` -> write stamp.
   - Verify EVERY entry in `manifest.requiredBinaries[]` exists after extraction; fail loudly with exact missing file name if anything is incomplete (never silently stamp a broken pack!).
4. **Unit Tests:**
   - `BootstrapManagerUnitTest.kt`: schema v2 manifest validation, `requiredBinaries[]` check, traversal rejection, SHA-256 mismatch rejection, `noCompress` config check.

**Exit Gate:** CI builds `devserver-pack.tar.zst` for `full` (`arm64-v8a`), prints exact `compressedBytes` vs `uncompressedBytes` ratio, extracts cleanly into a synthetic `$PREFIX`, and verifies `httpd`, `nginx`, `lighttpd`, `caddy`, `php-fpm`, `mariadbd`, `postgres`, `redis-server`, `pgweb` all exist & executable!

---

### Phase 2 — Universal `stack.json` (v2) Schema, 4x Web Servers & Multi-Language Proxy
**Goal:** Break free from Apache/PHP-only design — support **any language, any framework, and 4 web servers** with strict config validation before reload!

**Files:**
- New: `opencode-runtime/src/freecode-stack-config.ts` (schema v2, migration from v1 `devserver.json`, validation)
- New: `opencode-runtime/src/freecode-webserver-adapters.ts` (`apache2`, `nginx`, `lighttpd`, `caddy`, optional `haproxy`)
- New: `opencode-runtime/src/freecode-process-runner.ts` (managed app upstream runner w/ PID files, logs, restart, graceful stop)
- Refactor: `opencode-runtime/src/freecode-devserver.ts` (re-export clean unified API)
- Tests: `opencode-runtime/tests/webserver-adapters.test.ts`

**Schema `stack.json` (v2, `0600`):**
```json
{
  "version": 2,
  "activeWebServer": "nginx",
  "bindMode": "localhost",
  "defaultPhpVersion": "8.5",
  "phpProfile": "laravel-dev",
  "defaultPort": 8080,
  "defaultSslPort": 8443,
  "sslAutoRenew": true,
  "blowfishSecret": "<64-hex-random>",
  "dbUiIdleSeconds": 600,
  "playwrightIdleSeconds": 180,
  "enabledDatabases": ["mariadb", "sqlite"],
  "sites": [
    {
      "name": "default",
      "kind": "php",
      "port": 8080,
      "sslPort": 8443,
      "ssl": false,
      "root": "<workspace>/htdocs",
      "framework": "auto",
      "phpVersion": "8.5",
      "upstreamUrl": "",
      "command": "",
      "cwd": "",
      "envFile": "",
      "autoStartProcess": false
    }
  ]
}
```
**Zero-Loss Migration:** If `stack.json` doesn't exist and `devserver.json` (v1) exists, auto-migrate preserving `hosts`, `blowfishSecret`, `bindMode`, `phpProfile`, and `sslAutoRenew`!

**4 Web Server Adapters (Identical Interface):**
Every adapter implements `{ id, isInstalled, generateConfigs, validateConfig, start, stop, reload }`:
1. **`apache2`:** Dynamic MPM (`prefork` → `worker` → `event`), `proxy_fcgi` to per-site PHP-FPM socket, `proxy_http` + `proxy_wstunnel` for `kind: "proxy"` (WebSockets for Vite/Next.js HMR!), conditional SSL, `Alias /db/...` controllers. Validator: `httpd -t -f <conf>`.
2. **`nginx`:** Dynamic `pid`, `client_body_temp_path`, `proxy_temp_path`, `fastcgi_temp_path` ALL inside `$PREFIX/var/` (zero `/var/lib/nginx` permission crashes!), `fastcgi_pass unix:<php-ver-sock>`, WebSocket `Upgrade`/`Connection` headers for `proxy` sites, conditional `listen ... ssl` only when cert+key exist, `/db/` controller locations. Validator: `nginx -t -c <conf> -p <prefix>`.
3. **`lighttpd`:** Minimal RAM, `mod_fastcgi` + `mod_proxy` + `mod_openssl` (conditional), dynamic `$PREFIX/var/tmp/lighttpd/` upload dirs. Validator: `lighttpd -tt -f <conf>`.
4. **`caddy`:** Clean generated `Caddyfile` with `auto_https off` on loopback (or explicit `tls <cert> <key>` when SSL enabled — **never tries Let's Encrypt on `127.0.0.1`!**), `php_fastcgi unix//<sock>`, `reverse_proxy <upstream>`, `file_server`. Validator: `caddy validate --config <Caddyfile> --adapter caddyfile`.

**Universal Site `kind` Support:**
- `php`: Auto-detects Laravel (`artisan` + `public/`) or plain PHP; routes `.php` to **`php-fpm-<site.phpVersion>.sock`**.
- `proxy`: Proxies ANY localhost backend (`Node`, `Next.js`, `Bun`, `Deno`, `Python FastAPI/Django/Flask`, `Go`, `Rust Axum/Actix`, `Ruby Rails`, `Java Spring`, `.NET Kestrel`) with WebSocket & `X-Forwarded-*` headers.
- `static`: Serves `dist/`, `build/`, `public/`, plain HTML/CSS/JS with SPA fallback option.
- **Managed App Process Runner (`freecode-process-runner.ts`):**
  - Strictly validates executable against project directory or allowlisted runtimes (`node`, `npm`, `pnpm`, `yarn`, `bun`, `deno`, `python3`, `uvicorn`, `gunicorn`, `go`, `cargo`, `ruby`, `java`, `dotnet`, `php`).
  - Writes PID to `$PREFIX/var/run/site-<slug>.pid` and stdout/stderr to `$PREFIX/var/log/sites/<slug>.log`.
  - Graceful `SIGTERM` (2.5s) → `SIGKILL` cleanup on stop/delete.
  - **Smart Auto-Detect Helper:** Scans project folder (`composer.json` → PHP + required version, `package.json` → Node/Vite/Next port, `pyproject.toml`/`requirements.txt` → Python/FastAPI/Django, `go.mod` → Go, `Cargo.toml` → Rust) so UI and AI can create the right site in 1 click!

**Atomic Safe-Swap Rule:**
```
generateConfigs() -> write to .candidate -> validateConfig()
  ├─ PASS: atomic rename -> graceful reload (or start)
  └─ FAIL: delete .candidate -> return exact validator stderr -> KEEP old server running!
```

**Exit Gate:** Real-device validator check passes for ALL installed engines (`httpd -t`, `nginx -t`, `lighttpd -tt`, `caddy validate`) with BOTH plain HTTP and temp self-signed TLS cert, zero `com.termux` paths, plus proxy WebSocket header unit tests!

---

### Phase 3 — Side-by-Side 5x PHP Versions (`8.5`, `8.4`, `8.3`, `8.2`, `8.1`)
**Goal:** Both user and AI can switch global default PHP OR pin a specific PHP version per site (`siteA -> 8.2`, `siteB -> 8.5`) with zero library clashes.

**Files:**
- New: `opencode-runtime/src/freecode-php-versions.ts`
- Update: `opencode-runtime/src/freecode-devserver.ts`, `freecode-webserver-adapters.ts`
- Tests: `opencode-runtime/tests/php-versions.test.ts`

**Exact Design:**
1. **Isolated Pool Layout:**
   - `$PREFIX/opt/php/8.5/` (or Termux native `$PREFIX/bin/php` as `"8.5-native"`)
   - `$PREFIX/opt/php/8.4/`
   - `$PREFIX/opt/php/8.3/`
   - `$PREFIX/opt/php/8.2/`
   - `$PREFIX/opt/php/8.1/`
   - Optional legacy `$PREFIX/opt/php/7.4/` (from `tur-repo` isolated unpack, never overwriting native libs)
   - Dedicated socket & PID per active minor: `$PREFIX/var/run/php-fpm-<ver>.sock`, `$PREFIX/var/run/php-fpm-<ver>.pid`, `$PREFIX/var/log/php-fpm-<ver>.log`, `$PREFIX/etc/php-multi/<ver>/{php.ini,fpm.conf}`.
2. **Verified On-Demand Installer (with live SSE progress):**
   - Queries `https://dl.static-php.dev/static-php-cli/bulk/` (cached JSON metadata + pinned fallback URLs for `8.1.34`, `8.2.32`, `8.3.32`, `8.4.23`, `8.5.8`).
   - Downloads **both** `cli` and `fpm` `linux-aarch64.tar.gz` into `$PREFIX/tmp/php-dl-<ver>/`.
   - Verifies archive integrity, extracts safely (no traversal/symlinks) into `$PREFIX/opt/php/<ver>/bin/{php,php-fpm}` (`0755`).
   - Runs **real smoke probe** right after extract:
     - `php -v` (confirm version matches requested minor!)
     - `php -m` (report available extensions: `pdo_mysql`, `pdo_pgsql`, `pdo_sqlite`, `curl`, `mbstring`, `openssl`, `intl`, `zip`, `gd`, `redis`, `bcmath`)
     - `php-fpm -t -y <conf> -c <ini>`
   - **DNS/TLS Fallback Guard:** If outbound HTTPS inside static musl PHP fails due to missing `/etc/resolv.conf`, logs clear note & routes `composer` through Termux native `php 8.5.14` (or `proot` when explicitly pinned to older PHP).
3. **Zero-Conflict `php-switch` Shim:**
   - Global selector writes wrapper `$PREFIX/bin/fc-php` (never corrupts Termux's `pkg`-managed `$PREFIX/bin/php`!). Optional shell alias `alias php='fc-php'` documented for Terminal users.
   - `php-fpm` pools start **on-demand**: only versions used by at least one enabled site launch FPM workers (keeps RAM super low!).
4. **`composer.json` Auto-Match:**
   - Parses `"require": { "php": "^8.2" }` and recommends/selects matching installed minor automatically (both UI badge & AI tool!).

**Exit Gate:** Unit tests for version validation, `composer.json` semver hint matching, isolated socket/config generation, safe archive extraction, plus real-device `php -v` + `php-fpm -t` smoke test on downloaded `8.x` static binary!

---

### Phase 4 — Universal Multi-Database Engine (Parallel Safe Run!)
**Goal:** Run one or multiple databases simultaneously (`MariaDB` + `PostgreSQL` + `SQLite` + `Redis` + `Valkey` + `Memcached` + optional `MongoDB` + `SurrealDB`) safely on Android!

**Files:**
- New: `opencode-runtime/src/freecode-databases.ts`
- Tests: `opencode-runtime/tests/databases.test.ts`

**Exact Per-Engine Adapter Specs (Zero Port/Socket Collisions!):**

| Engine ID | Package (Source) | Data Dir | Bind / Socket | Safe Android Flags |
|---|---|---|---|---|
| `mariadb` | `mariadb` (`termux-main`) | `$PREFIX/var/lib/mysql` | Unix `$PREFIX/var/run/mysqld.sock` (`skip-networking`) | `innodb_buffer_pool_size = 64M`, `max_connections = 32` |
| `postgresql` | `postgresql` (`termux-main`) | `$PREFIX/var/lib/postgresql` | Unix `$PREFIX/var/run/postgresql` (`listen_addresses = ''` or `127.0.0.1:5432`) | Auto `initdb --encoding=UTF8 --no-locale`, `shared_buffers = 32MB`, `max_connections = 25`, `max_wal_size = 128MB` |
| `sqlite` | `sqlite` (`termux-main`) | Project `.sqlite`/`.db` files | Zero-daemon (direct file) | Strict path containment inside workspace/allowed roots |
| `redis` | `redis` (`termux-main`) | `$PREFIX/var/lib/redis` | `127.0.0.1:6379` + Unix `$PREFIX/var/run/redis.sock` | `protected-mode yes`, `maxmemory 64mb`, `save 900 1` |
| `valkey` | `valkey` (`termux-main`) | `$PREFIX/var/lib/valkey` | `127.0.0.1:6380` + Unix `$PREFIX/var/run/valkey.sock` | Separate port `6380` so Redis & Valkey can coexist! |
| `memcached` | `memcached` (`termux-main`) | In-memory | `127.0.0.1:11211` | `-m 32 -l 127.0.0.1 -p 11211` |
| `mongodb` | `mongodb` (`tur-repo`) | `$PREFIX/var/lib/mongodb` | `127.0.0.1:27017` | `--bind_ip 127.0.0.1 --wiredTigerCacheSizeGB 0.25 --logpath ...` |
| `surreal` | `surreal` (`tur-repo`) | `$PREFIX/var/lib/surreal` | `127.0.0.1:8000` (auto-remap to `8008` if port `8000` busy!) | `surreal start --bind 127.0.0.1:<port> file:$PREFIX/var/lib/surreal/main.db` |

**Crash & Conflict Guardrails:**
- **Pre-flight Port Probe:** Before starting any TCP DB, probe port on `127.0.0.1` via Node `net.createServer()`. If occupied by an unrelated app, report exact conflicting port (or auto-remap Surreal/Valkey cleanly) instead of silent crash!
- **Auto-Init Once:** `mariadb-install-db` / `initdb` only run if marker/data dir uninitialized — never wipe existing user databases!
- **Clean Backup/Restore:** `mysqldump`, `pg_dump`, SQLite `.backup`, Redis `BGSAVE`/copy `dump.rdb`, `mongodump` — all written into `$PREFIX/var/backups/freecode/<engine>/` with timestamps.
- **TUR Repo Helper:** On-demand `mongodb` / `surreal` installer enables `tur-repo` safely (or fetches verified `.deb` from `tur.kcubeterm.com`) with live streaming progress.
- **Graceful PID Cleanup:** Track every PID in `$PREFIX/var/run/<engine>.pid`, check `process.kill(pid, 0)` + stale PID unlink.

**Exit Gate:** Unit tests for every engine config generator, port-conflict detection, zero `com.termux`, system-DB drop protection, + real-device smoke checks (`mariadbd`, `postgres`/`initdb`, `redis-server`, `sqlite3`).

---

### Phase 5 — Dedicated 2-Tier Database Controllers (Every DB Covered!)
**Goal:** Give every single database both its **classic lightweight web GUI** (auto-wired on `/db/<id>/`) AND a **fast native built-in DB Explorer** inside the sidebar `DB` tab!

**Files:**
- New: `opencode-runtime/src/freecode-dbui.ts` (installer, config generator, on-demand launcher, idle-stop watchdog)
- New: `opencode-runtime/src/freecode-db-explorer.ts` (safe unified backend API for MariaDB, PG, SQLite, Redis/Valkey, Memcached, Mongo, Surreal)
- Tests: `opencode-runtime/tests/dbui.test.ts`

**Exact Web Controllers & Unified Loopback Routes:**

| Route | Controller | DB(s) Served | Lifecycle & Auth |
|---|---|---|---|
| `/db/phpmyadmin/` | `phpMyAdmin` | MariaDB | Static PHP via active web server + random `0600` `blowfish_secret` + auto Unix socket |
| `/db/adminer/` | `Adminer` | MariaDB, PostgreSQL, SQLite | Single-file PHP, zero overhead, instant |
| `/db/pgweb/` | `pgweb` (`v0.17.0`) | PostgreSQL | On-demand Go binary on `127.0.0.1:8088` (`GODEBUG=netdns=go`), proxied via `/db/pgweb/`, auto-stops after `600s` idle |
| `/db/redis/` | `phpRedisAdmin` (`v1.30.0`) | Redis / Valkey | Static PHP pointing to `127.0.0.1:6379` & `:6380` |
| `/db/mongo/` | `mongo-express` | MongoDB | On-demand Node process on `127.0.0.1:8089`, random basic auth injected, proxied via `/db/mongo/`, auto-stops after `600s` idle |
| *(Built-in)* | **Memcached Inspector** | Memcached | Pure Node TCP `stats` / `get` / `set` / `delete` / `flush_all` |
| *(Built-in)* | **SQLite File Browser** | SQLite | Auto-discovers `*.sqlite`/`*.sqlite3`/`*.db` in active workspace (e.g., Laravel `database/database.sqlite`) |
| *(Built-in + Link)* | **SurrealQL Explorer** | SurrealDB | Loopback HTTP `/sql` proxy (+ optional external `https://app.surrealdb.com` link — zero fake desktop installer download!) |

**Safety Rules:**
- Every `/db/*` route is **loopback-only** unless user explicitly enables LAN mode (and shows red caution badge!).
- SQLite browser enforces strict `realpathSync()` containment inside active workspace or user-approved folder.
- All destructive actions (`DROP DATABASE`, `TRUNCATE`, `FLUSHDB`, `flush_all`, `dropCollection`) require confirmation modal in UI AND `confirm: true` in AI tools.
- `idle-stop watchdog` checks last request timestamp every `60s` and kills idle `pgweb`/`mongo-express` cleanly.

**Exit Gate:** Verify config generation, idle-stop timer logic, path containment, `Adminer`/`phpMyAdmin`/`pgweb`/`phpRedisAdmin` installers, and unified SQL/Redis/Memcached explorer unit tests!

---

### Phase 6 — Built-in Termux-Native Playwright MCP (`x11-repo` Chromium On-Demand!)
**Goal:** Give FREE-CODE AI real desktop-grade browser automation, screenshots, console/network debugging, and E2E testing natively on Android Termux — **without crashing on glibc Linux Chromium or bloating APK updates!**

**Files:**
- New: `opencode-runtime/src/freecode-playwright-mcp.ts` (wrapper + MCP tool registration + lifecycle manager + idle killer)
- New: `opencode-runtime/src/freecode-playwright-installer.ts` (1-tap streaming installer for `x11-repo` `chromium` + `xorg-server-xvfb` + `playwright`)
- Update: `opencode-runtime/src/freecode-core-mcp.ts` (register permission-gated `playwright_*` tools or built-in MCP entry)
- Tests: `opencode-runtime/tests/playwright-mcp.test.ts`

**Exact Architecture:**
1. **Why Native Fails Without This Wrapper:**
   - Official `npx @playwright/mcp` tries downloading glibc Linux Chromium → crashes on Android Bionic.
   - Android kernel requires `--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu`.
2. **Termux-Native Wrapper (`freecode-playwright-mcp.ts`):**
   - Sets `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.
   - Dynamically detects native Chromium binary (`$PREFIX/bin/chromium-browser`, `$PREFIX/bin/chromium`, `$PREFIX/lib/chromium/chrome`).
   - Resolves native `playwright` (`1.66.1` from `x11-repo`, or `@playwright/mcp 0.0.88` hooked to native executable path).
   - Launches headless browser **lazily on first tool call** with Android-safe args:
     ```json
     ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-software-rasterizer", "--mute-audio"]
     ```
   - **OOM & Zombie Protection (CRITICAL on Android!):**
     - Single shared browser instance (max `3` open tabs!).
     - Idle watchdog auto-closes Chromium after `180s` (`playwrightIdleSeconds`) of inactivity.
     - Explicit `browser.close()` + child PID `SIGKILL` cleanup on FREE-CODE service stop/restart.
     - Tracks RAM/status (`stopped | installing | starting | ready | error`) emitted via SSE!
3. **1-Tap Chromium On-Demand Installer (`freecode-playwright-installer.ts`):**
   - **Chromium (`156.9 MB` + deps ≈ `220–260 MB`) is NEVER bundled inside any APK!**
   - Runs `pkg install -y x11-repo` then streaming `spawn` `pkg install -y chromium playwright xorg-server-xvfb` with live progress bar (`0%–100%`) and full stdout/stderr log tail.
   - Runs real smoke test post-install: `chromium --headless=new --no-sandbox --disable-dev-shm-usage --dump-dom about:blank` → confirms healthy DOM output!
   - Caches permanently in `$PREFIX` — never re-downloads on APK updates!
4. **AI Tools (`playwright_*`, Permission-Gated):**
   - Read-safe (allowed in `Read Only`? **No network side-effects for local snapshot** — `status` always allowed; navigation/click/eval gated: `Read Only` blocks interactive mutations, `Ask` confirms external non-loopback domains, `Full` runs autonomously):
     - `playwright_status`, `playwright_install` *(confirm required in Ask)*
     - `playwright_navigate(url, waitUntil?)`
     - `playwright_snapshot()` (compact accessibility/DOM tree for low-token AI reasoning!)
     - `playwright_screenshot(fullPage?, viewport?)` (saves PNG to `$PREFIX/tmp/fc-pw/` + returns inline artifact path so chat renders it!)
     - `playwright_click(selector)`, `playwright_fill(selector, value)`, `playwright_press(key)`
     - `playwright_console_logs()`, `playwright_network_requests()`
     - `playwright_evaluate(js)` *(gated)*
     - `playwright_close()`
5. **Killer Workflow Synergy:**
   User: *"Start my Laravel app on PHP 8.2 + Nginx + PostgreSQL, open `/login` in Playwright, take a mobile screenshot, and fix any console error."* — ALL works 100% natively on phone!

**Exit Gate:** Unit tests for env/arg generation (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, `--no-sandbox`), dynamic binary detection, idle watchdog shutdown, tab cap (`3`), permission gates, + CI/real-device `chromium --headless=new --dump-dom` smoke check when Chromium installed!

---

### Phase 7 — Unified REST API, SSE Live-Sync, AI MCP Tools & `dds` CLI v2
**Goal:** 100% bidirectional live sync across UI, AI, REST, SSE, and Terminal with zero manual reload!

**Files:**
- Update: `opencode-runtime/src/freecode-extensions.ts` (auth-guarded routes under `/api/experimental/devserver/*` — keep all existing routes working!)
- Update: `opencode-runtime/src/freecode-devserver-mcp.ts` (expand cleanly from 18 tools to full universal stack/db/playwright surface)
- Update: `opencode-runtime/src/freecode-devserver.ts` (`ensureDdsCliWrapper()` v2)
- Update: `frontend/src/api/opencodeClient.ts` + `frontend/src/types/opencode.ts`

**New Auth-Guarded REST Routes (all check `isAuthorized(req, opts.password)`):**
- `GET  /api/experimental/devserver/status` (full v2 snapshot: web server, PHP versions, sites, all 8 DBs, DB UIs, Playwright status, `lastInstall`)
- `POST /api/experimental/devserver/webserver` (`{ engine, action }`)
- `POST /api/experimental/devserver/php/install` (`{ version }`) & `POST /api/experimental/devserver/php/default` (`{ version }`)
- `POST /api/experimental/devserver/sites` / `PATCH /sites/:name` / `DELETE /sites/:name` / `POST /sites/:name/process` (supports `php` | `proxy` | `static` + `phpVersion` + `autoDetect`)
- `POST /api/experimental/devserver/databases/:engine/control` (`start | stop | restart | backup | install`)
- `GET  /api/experimental/devserver/databases/:engine/inspect` + `POST /query` (MariaDB, PG, SQLite, Redis/Valkey, Memcached, Mongo, Surreal)
- `POST /api/experimental/devserver/dbui/:id/control` (`install | open | stop`)
- `GET  /api/experimental/devserver/playwright/status` + `POST /playwright/install` + `POST /playwright/close`
- `DELETE /api/experimental/devserver/logs` & `GET /api/experimental/devserver/logs` (supports web server, PHP-FPM minor, DB engine, and site logs!)

**Live SSE Event (`freecode.devserver.updated`):**
Always includes compact `{ scope: "webserver" | "php" | "site" | "database" | "dbui" | "playwright" | "install" | "logs", action, lastInstall?, ts }` so UI updates **immediately with zero polling spam**!

**Terminal `dds` CLI v2 (thin loopback bridge — zero duplicated logic!):**
- `dds status`
- `dds server <apache2|nginx|lighttpd|caddy> <start|stop|restart|reload>`
- `dds php <list|use|install> [8.1..8.5]`
- `dds site <list|add|start|stop|rm>`
- `dds db <engine> <start|stop|backup|install>`
- `dds playwright <status|install|close>`
- `dds logs <target>`

**Exit Gate:** Full auth `401` guard test on every new route, `bun test` covering all new MCP tool permission matrices (`Read Only` / `Ask` / `Full` + `confirm: true`), SSE payload emission check!

---

### Phase 8 — GitHub-Style Inline Double-Layer Sidebar UI
**Goal:** Fit the entire universal Dev Server beautifully into `SessionDrawer` Layer 2 matching `GitHubPanel.tsx` identically — with optional `Maximize2` full-screen expand!

**Files:**
- New: `frontend/src/hooks/useDevServerController.ts` (shared state + SSE + actions so sidebar & full-screen modal stay 100% synced with zero duplicate logic!)
- New (lazy-loaded): `frontend/src/components/devserver/DevServerSidebarPanel.tsx` (compact `~264–296px` layout!)
- Update: `frontend/src/components/sidebar/ActivityRail.tsx` (`SidebarPanelView = ... | "devserver"`, active orange bar, green running dot, red error/missing dot)
- Update: `frontend/src/components/SessionDrawer.tsx` (render lazy `DevServerSidebarPanel` when `activeView === "devserver"`, exact same wrapper pattern as `GitHubPanel`)
- Update: `frontend/src/components/devserver/DevServerPanel.tsx` (reuse `useDevServerController`, full-screen upgraded multi-server/PHP/DB/Playwright editor)
- Update: `frontend/src/App.tsx` (wire `activeView === "devserver"` + `Maximize2` expand trigger + lazy import)

**Exact Sidebar Visual Anatomy (Matches `GitHubPanel.tsx`!):**
1. **Compact Header Strip:**
   - Left: Edition chip (`FULL`/`HYBRID`/`LITE`) + `Localhost`/`LAN` lock pill
   - Right: `Refresh` icon + `Maximize2` (**Expand Full View**) icon
2. **Swipe-Safe Horizontal Sub-Tabs (`role="tablist"`, `fc-scroll-x`):**
   - **`Status` | `Sites` | `DB` | `Logs`**
3. **Tab Contents (Zero Truncated Columns!):**
   - **`Status`:**
     - Web Server selector row (`Apache2 | Nginx | Lighttpd | Caddy` pill/segmented bar + live dot + Start/Stop/Restart)
     - PHP Version picker (`8.5 | 8.4 | 8.3 | 8.2 | 8.1` — dot shows installed vs download, 1-tap switch or download!)
     - Browser / Playwright mini row (`Chromium` installed badge / `Install` button / active tabs count / `Close` button)
     - Active Pack health strip (`Extract Offline Pack` + `Install Missing` + slim live progress bar + monospace log tail using `--fc-bg-tool`)
     - Compact `Allow LAN (0.0.0.0)` toggle + `PHP Profile` + `Renew SSL` + `Switch Edition`
   - **`Sites`:**
     - `+ New Site` button + **Auto-Detect Project** pill
     - Compact site cards: `name :port`, `PHP 8.2` / `Proxy -> :3000` / `Static` badge, `SSL`, Start/Stop process icon, Open Preview, Edit, Delete
   - **`DB`:**
     - Engine rows (`MariaDB`, `PostgreSQL`, `SQLite`, `Redis`, `Valkey`, `Memcached`, `MongoDB`, `SurrealDB`) — slim horizontal rows with dot, version/port, Install/Play/Stop icons
     - 1-tap Controller pills (`phpMyAdmin`, `Adminer`, `pgweb`, `phpRedisAdmin`, `mongo-express`, `Explorer`)
     - Built-in quick drawer/modal for SQLite files, Redis keys, SQL/SurrealQL queries, Memcached stats, Backups
   - **`Logs`:**
     - Target chip bar (`Web Server | PHP-FPM | DB | Site | Playwright`)
     - Monospace tail (`--fc-bg-tool`) + `Clear` + **`Send to AI to Debug`** (auto-closes mobile drawer & pre-fills composer!)

**UI Rules:**
- Zero undefined `var(--fc-*)` CSS tokens (token parity test MUST stay green!).
- Zero native stock HTML chrome (`select`, `dialog`, `<form>` without `noValidate`).
- Cold entry `index-*.js` MUST stay **`< 500 kB`**!

**Exit Gate:** `tsc --noEmit`, `vitest` (new tests for `DevServerSidebarPanel` + `ActivityRail` dot + SSE `install.progress` + zero stock chrome + CSS token parity), and `vite build` `< 500 kB`.

---

### Phase 9 — End-to-End Verification, CI Matrix & Release Discipline
**Goal:** Zero untested assumptions, zero broken APKs, zero regressions!

**Automated Checks Required:**
1. **Kotlin & Gradle:**
   - Zero `/*` inside `/** ... */` across all `app/src/**/*.kt`
   - `BootstrapManagerUnitTest` passes (schema v2 solid `.tar.zst`, `requiredBinaries[]`, SHA-256 mismatch, traversal)
   - `androidResources { noCompress += ["zst", "xz"] }` verified
2. **Backend (`bun test opencode-runtime/tests/`):**
   - All existing 14 suites (51+ tests) + 5 new suites (`webserver-adapters`, `php-versions`, `databases`, `dbui`, `playwright-mcp`) — **100% pass, 0 fail**
3. **Real-Device / CI Binary Smoke Tests:**
   - `devserver-pack.tar.zst` extracts cleanly into temp `$PREFIX` with `FULL_PACK_SMOKE_OK`
   - `httpd -t` (plain & SSL)
   - `nginx -t` (plain & SSL + WebSocket proxy)
   - `lighttpd -tt`
   - `caddy validate`
   - `php-fpm -t` (Termux native `8.5` + at least one downloaded static `php-8.x`!)
   - `mariadbd --help` / `postgres --version` / `redis-server --version` / `sqlite3 --version`
   - Playwright `chromium --headless=new --no-sandbox --disable-dev-shm-usage --dump-dom about:blank` (in optional CI smoke or on-device check)
4. **Frontend:**
   - `node ./node_modules/typescript/bin/tsc --noEmit`
   - `node ./node_modules/vitest/vitest.mjs run`
   - `node ./node_modules/vite/bin/vite.js build` (`index-*.js < 500 kB` raw!)
5. **CI Release Matrix (`.github/workflows/build-apk.yml`):**
   - `release-editions`: `[lite, hybrid, full]` signed with identical certificate (verify SHA-256 fingerprint match across all 3 APKs!).
   - Print exact pack compression report (`raw MB → .tar.zst MB → APK MB`) in job summary.
   - `publish-release` attaches complete bulleted `## What's Changed` changelog with author, commit SHA links, and `**Full Changelog**:` compare link.
   - `verify-emulator` passes green.

---

## Crash & Failure Prevention Matrix (Top 15 Real Android/Termux Failure Modes)

| # | Real Failure Mode | Permanent Built-In Safeguard |
|---|---|---|
| 1 | Upgrading APK skips offline pack extraction (`isBootstrapped() == true`) | Run `extractDevServerPackIfPresent()` inside `syncBundledRuntimeIfChanged()` + `requiredBinaries[]` existence check + `devServerPackLock` |
| 2 | Apache crashes on missing `mod_mpm_event.so` | `detectApacheMpmModule()` probes `prefork` → `worker` → `event` dynamically |
| 3 | Apache/Nginx/Lighttpd crashes on missing `server.crt` during plain HTTP boot | Emit SSL directives **only** when `sslHosts > 0 && existsSync(cert) && existsSync(key)` |
| 4 | Nginx fails with `Permission denied` on `/var/lib/nginx` | Force all `*_temp_path` & `pid` inside `$PREFIX/var/` |
| 5 | Caddy hangs trying Let's Encrypt on `127.0.0.1` | Always write `auto_https off` or explicit local `tls <cert> <key>` |
| 6 | Bad user config breaks running web server | Write `.candidate`, run native validator (`-t`/`-tt`/`validate`), atomic rename ONLY if exit `0` |
| 7 | Multiple PHP versions break Termux `libssl`/`libicu` | Isolate static musl PHP `8.1–8.5` under `$PREFIX/opt/php/<ver>/`; never overwrite `$PREFIX/bin/php` |
| 8 | Static musl PHP / Go `pgweb` DNS issue on Android | Loopback/Unix sockets native + `GODEBUG=netdns=go` for `pgweb` + Termux native `php 8.5` for Composer HTTPS |
| 9 | Redis & Valkey or SurrealDB collide on port `6379`/`8000` | Separate defaults (`redis: 6379`, `valkey: 6380`, `surreal: 8008` fallback) + pre-flight TCP port probe |
| 10 | `npx @playwright/mcp` downloads glibc Chromium & crashes | `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` + `x11-repo` native `chromium` + `--headless=new --no-sandbox --disable-dev-shm-usage` |
| 11 | Chromium / `pgweb` / `mongo-express` OOM-kills FREE-CODE on 4 GB phone | On-demand launch + max 3 tabs + idle auto-shutdown (`180s` Chromium, `600s` DB GUIs) + `SIGKILL` cleanup on service stop |
| 12 | `Install Stack` / `Re-bootstrap` hangs silently or wipes packages | Streaming `spawn` + live SSE `install.progress` bar + stdout/stderr tail + split `Repair Runtime` vs `Full Clean Reset` |
| 13 | `mariadbd` / `php -S` fake success with `stdio: "ignore"` | Capture log output, check `mariadb-install-db`/`initdb` exit code, run real `waitForServiceReady()` (`PID` + TCP/socket) before reporting success |
| 14 | `Lite (php -S)` running but UI shows 3 grey dots | Dedicated `PHP Lite :port` live dot + `RUNNING · http://127.0.0.1:<port>` Open/Copy strip + uptime badge |
| 15 | Server start failure vanishes inside a 2s toast | Persistent red error card with last 12 lines of service stderr + `Ask AI to Fix` + button spinners |

---

## Execution Order Summary

1. **Phase 0** → `v1.0.66` baseline fix freeze *(done locally; push when ready)*
2. **Phase 0.5** → Real TCP/socket readiness probes, zero `stdio: "ignore"`, `Lite` live dot, `RUNNING` strip & persistent error card
3. **Phase 1** → Solid `devserver-pack.tar.zst` + `noCompress` + 1-pass streaming extractor
4. **Phase 2** → `stack.json` v2 + `Apache2/Nginx/Lighttpd/Caddy` + universal `php/proxy/static` runner
5. **Phase 3** → Isolated 5x PHP (`8.5`, `8.4`, `8.3`, `8.2`, `8.1`) + per-site pinning
6. **Phase 4** → Multi-DB manager (`MariaDB`, `PostgreSQL`, `SQLite`, `Redis`, `Valkey`, `Memcached`, `MongoDB`, `SurrealDB`)
7. **Phase 5** → Dedicated 2-tier DB Controllers (`phpMyAdmin`, `Adminer`, `pgweb`, `phpRedisAdmin`, `mongo-express`, built-in Explorers)
8. **Phase 6** → Built-in Termux-Native Playwright MCP (Chromium download-only, idle OOM guard)
9. **Phase 7** → REST API, SSE live sync, AI MCP tools, `dds` CLI v2
10. **Phase 8** → GitHub-style inline Dev Server sidebar (`Status | Sites | DB | Logs` + `Maximize2`)
11. **Phase 9** → Full real-device + CI verification matrix & 3-edition release!
