# FREE-CODE `next25.md` — `v1.0.69` Bulletproof Plan
## Softaculous-Style 1-Click App Installer (WordPress · Laravel · CodeIgniter 4 · Symfony · Drupal · PHP Starter · DB UIs)

> **Status:** Planned (`v1.0.69` — starts after `next26.md` / `v1.0.68` ships & passes live verification)
> **Prerequisite:** `next24.md` (`v1.0.67`) + `next26.md` (`v1.0.68`): single flagship All-in-One APK (`FREE-CODE-vX.Y.Z.apk`) with `Apache2 + Nginx + Lighttpd + latest PHP/FPM 8.5.14 + MariaDB`, auto-start MariaDB polling, native Android browser launch, full Host Edit / Change Root, and on-demand `trycloudflare.com` tunnel.
> **Standing Rules (HARD):**
> - **Zero APK bloat:** Never bundle WordPress/Laravel/Symfony/Drupal archives inside the APK. Download on-demand from **official HTTPS sources only**, cache locally in `$PREFIX/var/cache/freecode-apps/` with SHA-256 verification.
> - **Zero hardcoded secrets:** Always generate cryptographic random DB passwords (`crypto.randomBytes`), Laravel `APP_KEY`, and WordPress security salts. Never default to empty `root` password.
> - **Zero shell interpolation:** Strict `execFile`/`spawn` argv arrays everywhere.
> - **Strict path & archive containment:** Install strictly inside user-selected workspace root; validate slugs, DB names, and extract archives with symlink stripping + path traversal rejection.
> - **Bidirectional 100% Full-Sync:** Sidebar `Apps` tab, full-screen modal, AI MCP tools, Terminal `dds app` CLI, and disk registry (`~/.config/freecode/devserver-apps.json`, `0600`) stay dynamically synced via `freecode.devserver.updated` SSE.
> - **Cold entry `< 500 kB`** & **zero native stock HTML chrome**.

---

## 1. Architecture Overview

```text
User (Sidebar Apps Tab)  /  AI (MCP devserver_app_*)  /  Terminal (dds app ...)
                          │
                          ▼
   opencode-runtime/src/freecode-devserver-apps.ts
      ├── Official HTTPS Catalog (allowlisted hosts + local cache)
      ├── Installer Pipeline (streamed SSE progress: 0% -> 100%)
      │     1. Validate slug, install dir, engine, MariaDB availability
      │     2. Fetch from official source (or hit verified local cache)
      │     3. Safe extract (zip/tar.gz, strip symlinks, traversal guard)
      │     4. Create dedicated MariaDB DB + least-privilege user + random PW
      │     5. Generate app config (.env + APP_KEY / wp-config.php + WP salts)
      │     6. Register Virtual Host on chosen engine (Apache2/Nginx/Lighttpd)
      │     7. Auto-allocate free port + optional SSL + reload ONLY target engine
      │     8. Smoke-check HTTP 200/302 on live activePort -> record in registry
      └── Lifecycle Manager (List, Open, Admin URL, Switch Engine, Backup DB, Clone, Uninstall)
```

---

## 2. Official App Catalog (Zero Sketchy Mirrors)

| App ID | Name | Source Method | Default Engine | Auto DB? | Notes |
|---|---|---|---|---|---|
| `php-starter` | Plain PHP / API Starter | **Built-in offline template (0 MB)** | `nginx` | Optional | Instant install, zero internet |
| `wordpress` | WordPress | Official `https://wordpress.org/latest.zip` + `https://api.wordpress.org/secret-key/1.1/salt/` (local crypto fallback) | **`apache`** (native `.htaccess`) | Yes | Auto `wp-config.php` + fresh salts + rewrite-safe |
| `laravel` | Laravel | `composer create-project laravel/laravel` | **`nginx`** (`try_files` built in) | Yes (or SQLite option!) | Auto `.env`, `php artisan key:generate`, optional `migrate` |
| `codeigniter4` | CodeIgniter 4 | `composer create-project codeigniter4/appstarter` | `nginx` | Yes | Auto `.env` (`app.baseURL`, `database.default.*`), `public/` docroot |
| `symfony` | Symfony Skeleton | `composer create-project symfony/skeleton` | `nginx` | Optional | Auto `.env.local` + `public/` docroot |
| `drupal` | Drupal | `composer create-project drupal/recommended-project` | **`apache`** | Yes | `web/` docroot auto-detection added to `resolveEffectiveDocRoot()`! |
| `adminer` | Adminer DB UI | Existing official GitHub release installer (reused!) | active engine | No | Unified inside `Apps` tab alongside `/adminer` |
| `phpmyadmin` | phpMyAdmin DB UI | Existing official `version.json` installer (reused!) | active engine | No | Unified inside `Apps` tab alongside `/phpmyadmin` |

### Strict Host Allowlist (`assertSafeAppUrl`)
HTTPS only, no private IP / loopback redirects, strict hostname allowlist:
- `wordpress.org`, `downloads.wordpress.org`, `api.wordpress.org`
- `repo.packagist.org`, `packagist.org`, `api.github.com`, `codeload.github.com`, `github.com`, `release-assets.githubusercontent.com`
- `www.phpmyadmin.net`, `files.phpmyadmin.net`

---

## 3. Data Models & Persistence (`0600`)

### Registry File: `~/.config/freecode/devserver-apps.json` (`0600`)
```ts
export type DevServerAppId =
  | "php-starter"
  | "wordpress"
  | "laravel"
  | "codeigniter4"
  | "symfony"
  | "drupal"
  | "adminer"
  | "phpmyadmin"

export interface InstalledDevServerApp {
  instanceId: string            // e.g. "app_myblog_1767000000"
  appId: DevServerAppId
  name: string                  // display title
  slug: string                  // host slug, strict ^[a-z0-9][a-z0-9_-]{0,31}$
  installDir: string            // validated absolute path inside user workspace
  docRoot: string               // effective docroot (public/, web/, or root)
  hostName: string              // linked Virtual Host slug
  engine: "apache" | "nginx" | "lighttpd" | "lite"
  port: number                  // preferred port (live activePort read from devserver status)
  ssl: boolean
  dbName: string | null
  dbUser: string | null
  hasDbPassword: boolean        // NEVER expose raw password in public API responses!
  adminPath: string             // e.g. "/wp-admin/" or "/"
  version: string               // detected installed version
  installedAt: number
  updatedAt: number
  lastBackupAt: number | null
}
```
*(Passwords for app DB users live ONLY inside the app's own `.env` / `wp-config.php` (`0600`) and are never returned in public REST JSON or logged to stdout/stderr/SSE!)*

### Local Download Cache: `$PREFIX/var/cache/freecode-apps/`
- Stores downloaded archives (`wordpress-<ver>.zip`, etc.) + sidecar `.meta.json` (`url`, `sha256`, `version`, `downloadedAt`).
- Supports `useCache: true` (default) for instant offline re-installs + `forceRefresh: true` + `Clear App Cache` button showing total cache MB.

---

## 4. Security & Reliability Guardrails (Bulletproof Checklist)

1. **Dedicated Least-Privilege MariaDB User (per app):**
   - Instead of writing `'root'` into every `wp-config.php` or `.env`:
     ```sql
     CREATE DATABASE IF NOT EXISTS `<dbName>` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
     CREATE USER IF NOT EXISTS '<dbUser>'@'localhost' IDENTIFIED BY '<random24ByteHex>';
     GRANT ALL PRIVILEGES ON `<dbName>`.* TO '<dbUser>'@'localhost';
     FLUSH PRIVILEGES;
     ```
   - Escape safely via strict regex validation (`validateDatabaseName` / `validateDbUser`) — zero raw user input in SQL!
   - If MariaDB is not running or missing, gracefully offer **SQLite** (for Laravel/Symfony/CI4/PHP Starter) OR prompt 1-tap `Start / Install MariaDB` for WordPress/Drupal!
2. **Rollback-on-Failure Transaction:**
   - Track every step created during install (`createdDir`, `createdDb`, `createdDbUser`, `createdHost`).
   - If step 5 or 6 fails mid-way, automatically roll back the partial dir/DB/host (unless user keeps logs for debugging), emit clear `install.app.failed` error, and NEVER leave broken orphan hosts or corrupt `.env` files!
3. **Safe Archive Extraction:**
   - Validate every zip/tar entry path (`!isAbsolute`, no `..`, no backslashes, no NUL bytes).
   - Strip all symlinks recursively before moving into `installDir`.
   - Prefer `$PREFIX/bin/unzip` / `$PREFIX/bin/tar` via `execFile`/`spawn` (never shell strings).
   - Set restrictive file permissions: `0600` on `.env` and `wp-config.php`.
4. **Drupal / Framework `docRoot` Auto-Detection:**
   - Extend `resolveEffectiveDocRoot()` in `freecode-devserver.ts` to detect:
     - Laravel / CI4 / Symfony: `<root>/public`
     - Drupal: `<root>/web` (when `composer.json` + `web/index.php` exist)
     - WordPress / Plain PHP: `<root>`
5. **Android Non-Root Composer Tuning:**
   - Pass `COMPOSER_HOME=$PREFIX/var/cache/composer`, `COMPOSER_MEMORY_LIMIT=-1` (bounded safely by `--no-dev` option), `--no-interaction`, `--prefer-dist`.
   - Stream line-by-line stdout/stderr into SSE `freecode.devserver.updated` (`action: "app.install.progress"`).
   - Respect 10-minute timeout guard with clean `SIGTERM`/`SIGKILL` cancel support (`POST /apps/install/cancel`).
6. **PHP 8.5 Compatibility Warning (Honest UX):**
   - Termux ships latest PHP (`8.5.14`). Show a non-blocking caution badge on older CMS templates (e.g., WordPress/Drupal plugin notice) when applicable.

---

## 5. Implementation Phases

### Phase 1 — Core Engine (`opencode-runtime/src/freecode-devserver-apps.ts`)
- Define `APP_CATALOG` (8 apps with metadata, default engine, DB requirement, cache key, estimated size).
- Implement `listAppCatalog()`, `listInstalledApps()`, `getAppCacheInfo()`, `clearAppCache()`.
- Implement `installDevServerApp(input)` with streaming SSE progress, cancel token, rollback-on-failure, MariaDB user/DB auto-provision, `.env` / `wp-config.php` writers, virtual host registration, and live HTTP smoke-check.
- Implement `backupDevServerApp(instanceId)` (`mariadb-dump` via Unix socket → `$HOME/workspace/.freecode-backups/<slug>-<ts>.sql.gz`, `0600`!).
- Implement `switchDevServerAppEngine(instanceId, targetEngine)` (migrates host engine, regenerates & reloads old + new engines seamlessly with zero downtime to sibling apps!).
- Implement `cloneDevServerApp(instanceId, newSlug)` (copies files + dumps/imports DB into new DB + new credentials + new host!).
- Implement `uninstallDevServerApp(instanceId, options: { removeFiles, dropDatabase })` (strict containment check before `rmSync`, protected system DB guard before `DROP DATABASE` / `DROP USER`).
- Unit tests: `opencode-runtime/tests/devserver-apps.test.ts` (slug/path validation, rollback on failure, config generators without secret leak, symlink stripping, catalog allowlist check, backup/uninstall containment).

### Phase 2 — REST API & `dds app` CLI
- Auth-guarded routes in `opencode-runtime/src/freecode-extensions.ts`:
  - `GET /api/experimental/devserver/apps/catalog`
  - `GET /api/experimental/devserver/apps`
  - `POST /api/experimental/devserver/apps/install`
  - `POST /api/experimental/devserver/apps/install/cancel`
  - `POST /api/experimental/devserver/apps/:id/engine`
  - `POST /api/experimental/devserver/apps/:id/backup`
  - `POST /api/experimental/devserver/apps/:id/clone`
  - `DELETE /api/experimental/devserver/apps/:id`
  - `DELETE /api/experimental/devserver/apps/cache`
- Extend `$PREFIX/bin/dds`:
  - `dds app catalog`
  - `dds app list`
  - `dds app install <appId> <slug> [--engine nginx|apache|lighttpd] [--db mysql|sqlite|none] [--ssl]`
  - `dds app engine <instanceId|slug> <apache|nginx|lighttpd|lite>`
  - `dds app backup <instanceId|slug>`
  - `dds app uninstall <instanceId|slug> [--drop-db] [--remove-files]`

### Phase 3 — Permission-Gated AI MCP Tools (`freecode-devserver-mcp.ts`)
Register 7 new `devserver_app_*` tools (same `readonly` / `ask` / `full` security matrix!):
- **Read (2):** `devserver_app_catalog`, `devserver_app_list`
- **Write (4):** `devserver_app_install`, `devserver_app_switch_engine`, `devserver_app_backup`, `devserver_app_clone`
- **Destructive (1):** `devserver_app_uninstall` (ALWAYS requires explicit `confirm: true`, even in `Full` mode!)

Update `opencode-runtime/tests/devserver-mcp-tools.test.ts` to assert all 7 tools enforce permissions & emit `freecode.devserver.updated`.

### Phase 4 — Sidebar `Apps` Tab UI (`DevServerAppsTab.tsx`)
- Insert **`Apps`** into the `DevServerSidebarPanel` sub-tab bar: **`Status | Hosts | DB | Apps | Logs`** (and matching section in full-screen `DevServerPanel`).
- **Top toggle:** `Installed (N)` | `Catalog` (plus subtle cache size chip + `Clear` action).
- **Catalog card:** App icon/name, download size / `Offline`, default engine badge (`Apache` for WP, `Nginx` for Laravel), **`1-Click Install`** button → compact inline/modal wizard (`slug`, `install folder`, `engine`, `DB: MariaDB / SQLite / None`, `SSL toggle`) + **`Cancel`** button + live progress bar & monospace output box (`--fc-bg-tool`).
- **Installed card:** Live dot + app name + `engine :activePort ↗` pill + **`Open Site`**, **`Admin`**, **`Engine Switch`**, **`Backup SQL`**, **`Clone`**, **`Ask AI`** (e.g., debug/customize installed app), and **`Uninstall`** (`ConfirmActionModal` with explicit checkboxes for *Remove files* and *Drop database*).
- Zero native stock HTML chrome, zero undefined `--fc-*` tokens, `React.lazy` loaded (keep cold entry `< 500 kB`).

### Phase 5 — Verification & `v1.0.69` Release
- [ ] `bun test opencode-runtime/tests/` (including `devserver-apps.test.ts` + updated MCP tests).
- [ ] Real-device smoke install of **`php-starter`** (offline), plus verified download/extract/DB-provision flow for **`wordpress`** and **`laravel`**.
- [ ] Verify backup `.sql.gz` restore sanity & rollback-on-failure leaves zero orphaned host/DB/dir.
- [ ] Frontend `tsc --noEmit` + `vitest` + `vite build` (`index-*.js < 500 kB`).
- [ ] Full CI GREEN + single flagship APK release `FREE-CODE-v1.0.69.apk` with complete `## What's Changed` changelog.
