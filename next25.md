# FREE-CODE Modular On-Demand Offline Component Pack Plan (`next25.md`)

> **Goal:** Stop extracting 400–550 MB of unused servers & databases during bootstrap!
> - **Bootstrap & APK upgrade:** Sync **ONLY** `devserver-pack.json` (`~5 KB`) → **`0 MB` extra `$PREFIX` storage wasted!**
> - **Per-Component Offline `Extract`:** User (or AI!) clicks **`Extract · X MB`** on ONLY the component they need (`Apache`, `Nginx`, `Lighttpd`, `Caddy`, `PHP`, `MariaDB`, `PostgreSQL`, `SQLite`, `Redis`, `Valkey`, `Memcached`, `Adminer`, `phpMyAdmin`, `pgweb`, `phpRedisAdmin`, `Playwright JS`) → extracts in `~0.5–2s` with **0 MB internet**!
> - **Safe `Remove / Free Space`:** Deletes ONLY that component's owned binaries/files (never touches `shared-libs` needed by other components, **NEVER** touches `var/lib/*` databases or user projects!).
> - **Full Fallback:** `Lite` edition shows **`Download`** on the exact same buttons; schema v2/v1 packs remain backward-compatible.

---

## Schema v3 Architecture (`devserver-pack.json`)

```json
{
  "schemaVersion": 3,
  "edition": "full",
  "abi": "arm64-v8a",
  "format": "tar.zst",
  "components": [
    {
      "id": "shared-libs",
      "label": "Shared Runtime Libraries",
      "category": "core",
      "archive": "components/shared-libs.tar.zst",
      "sha256": "<64-hex>",
      "compressedBytes": 0,
      "uncompressedBytes": 0,
      "dependsOn": [],
      "requiredBinaries": [],
      "hidden": true
    },
    {
      "id": "nginx",
      "label": "Nginx",
      "category": "webserver",
      "archive": "components/nginx.tar.zst",
      "sha256": "<64-hex>",
      "compressedBytes": 0,
      "uncompressedBytes": 0,
      "dependsOn": ["shared-libs"],
      "requiredBinaries": ["bin/nginx"],
      "hidden": false
    }
  ]
}
```

### Component Ownership & Exact Safe Removal
- On extract, Kotlin writes `$PREFIX/var/lib/freecode/components/<id>.json`:
  ```json
  { "id": "nginx", "sha256": "...", "uncompressedBytes": 1400000, "files": ["bin/nginx", "etc/nginx/..."] }
  ```
- On `removeOfflineComponent(id)`:
  1. Rejects unsafe paths (`..`, `\`, absolute paths) and refuses removing `shared-libs` while any dependent component is still installed.
  2. Refuses touching `var/lib/mysql`, `var/lib/postgresql`, `var/lib/redis`, `var/lib/valkey`, `var/lib/mongodb`, `var/lib/surreal`, or any user workspace path!
  3. Deletes ONLY listed files from `<id>.json`, then removes empty parent dirs inside owned subtrees + deletes `<id>.json`.
  4. If zero non-core components remain, optionally offers removing `shared-libs`.

---

## Component Catalog (`assets/devserver/components/`)

| Category | Component ID | Contents | Edition |
|---|---|---|---|
| Core (auto-dep) | `shared-libs` | Shared `.so` libs used by 2+ components | Hybrid, Full |
| Web Server | `apache2` | `apache2` + modules | Hybrid, Full |
| Web Server | `nginx` | `nginx` | Hybrid, Full |
| Web Server | `lighttpd` | `lighttpd` | Full |
| Web Server | `caddy` | `caddy` | Full |
| PHP Core | `php-core` | `php 8.5` + `php-fpm` + `php-gd` + `composer` + `openssl-tool` | Hybrid, Full |
| Database | `mariadb` | `mariadb` | Full |
| Database | `postgresql` | `postgresql` + `php-pgsql` | Full |
| Database | `sqlite` | `sqlite` | Hybrid, Full |
| Database | `redis` | `redis` + `php-redis` | Full |
| Database | `valkey` | `valkey` | Full |
| Database | `memcached` | `memcached` | Full |
| DB UI | `adminer` | `adminer/index.php` | Hybrid, Full |
| DB UI | `phpmyadmin` | `phpmyadmin/` | Full |
| DB UI | `phpredisadmin` | `phpredisadmin/` | Full |
| DB UI | `pgweb` | `bin/pgweb` (`arm64-v8a` only) | Full |
| Browser JS | `playwright-js` | `playwright` JS only (**Chromium stays download-only!**) | Full |

*(Every component `.tar.zst` strips `share/doc`, `share/man`, `share/info`, `include`, `lib/pkgconfig`, `lib/cmake`, `.a`/`.la`, `mysql-test`, and non-`en` locales!)*

---

## Edition Comparison

| Edition | APK Size | Extracted at Bootstrap | First Action UX |
|---|---|---|---|
| **Lite** | `~44 MB` | **`0 MB`** | `Download` per component (internet) |
| **Hybrid** | `~95–110 MB` | **`0 MB`** | `Extract · X MB` per component (offline) |
| **Full** | `~160–205 MB` | **`0 MB`** | `Extract · X MB` per component (offline) |

---

## 5-Phase Execution Plan

### Phase 1 — Modular Pack Builder v3 (`scripts/fetch-devserver-pack.sh` + CI)
- Build each component's dependency set separately, compute **shared files/packages** referenced by `>= 2` components into `shared-libs.tar.zst` (zero duplicate bytes across APK!).
- Strip runtime bloat per component, compress each with `zstd -T0 -19` (fallback `xz -T0 -9e`).
- Emit `devserver-pack.json` schema v3 with exact `sha256`, `compressedBytes`, `uncompressedBytes`, `dependsOn`, and `requiredBinaries`.
- Update `.github/workflows/build-apk.yml` `FULL_PACK_SMOKE_OK` to verify every v3 component archive inside APK, SHA-256 match, and zero Chromium leak.

### Phase 2 — Kotlin Modular Extractor & Safe Remover (`BootstrapManager.kt` + Unit Tests)
- **Disable auto-extraction on bootstrap/upgrade:** `syncBundledRuntimeIfChanged()` and `runBootstrap()` sync **ONLY** `devserver-pack.json` (`~5 KB`) when `schemaVersion >= 3`.
- Add thread-safe (`devServerPackLock`):
  - `listOfflineComponents(): JSONArray`
  - `extractOfflineComponent(componentId: String): JSONObject` (auto-extracts missing `dependsOn`, verifies SHA-256, records exact owned file list in `<id>.json`, runs `patchShebangsInPrefix()`, checks `requiredBinaries`).
  - `removeOfflineComponent(componentId: String): JSONObject` (blocks removing active `shared-libs`, protects `var/lib/*` DB data, deletes only owned files).
- Add Kotlin unit tests in `BootstrapManagerUnitTest.kt`: dependency resolution, ownership containment, protected data paths, `shared-libs` refcount block.

### Phase 3 — Native Bridge & AI Loopback Integration
- Expose `listOfflineComponents()`, `extractOfflineComponent(id)`, and `removeOfflineComponent(id)` on `FreeCodeBridge.kt` + typed wrappers in `frontend/src/bridge/nativeBridge.ts`.
- Mount matching loopback endpoints on `OpencodeAgentService.kt`'s existing `ensureAndroidBridgeServer()` (`GET /devserver/components`, `POST /devserver/components/extract`, `POST /devserver/components/remove`) so **AI tools can also extract offline components with 0 MB internet!**
- Emit `freecode.devserver.updated` SSE refresh after extract/remove for 100% live sync.

### Phase 4 — Per-Component UI (`DevServerSidebarPanel.tsx` + `DevServerPanel.tsx`)
- Header pill showing **`Disk: X MB`** (`0 MB` on fresh install!).
- Every Web Server, PHP Core, Database, DB Controller, and Playwright JS row shows:
  - Installed → green dot + **`Remove`** button (custom `ConfirmActionModal`: *"Frees X MB. DB data & projects stay safe."*)
  - Not installed + bundled in APK → **`Extract · X MB`** (instant offline button w/ spinner & progress bar!)
  - Not installed + not bundled (`Lite`) → **`Download`** (existing streaming installer!)
- Convenience shortcut inside `Status` tab: **`Extract Recommended (PHP + MariaDB)`** (1-tap classic LAMP!).
- Cold-boot entry `index-*.js` MUST stay `< 500 kB`.

### Phase 5 — End-to-End Verification
- Real-device modular `zstd` extract + ownership JSON + safe remove test (confirming DB data & shared libs stay untouched!).
- `KDOC_AUDIT_OK`, CI YAML/Python AST checks, `bun test`, `tsc --noEmit`, `vitest`, `vite build < 500 kB`.
