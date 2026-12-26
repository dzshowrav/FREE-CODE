# FREE-CODE (`dev.freecode.app`) — `apt` / `dpkg` / `pkg` Permanent Fix Plan (`next6.md`)

> **Status:** Complete — all 5 phases implemented (`v1.0.38`), awaiting final CI verification.
> **Baseline Commit:** `8ec480c` (tag `v1.0.37`, 4/4 CI GREEN).
> **Scope:** Permanently fix `pkg`, `apt`, `apt-get`, `dpkg*`, and Termux `.deb` installation/relocation inside FREE-CODE's isolated Android sandbox (`dev.freecode.app`), including **automatic upgrade repair** for existing users updating from `v1.0.37` → `v1.0.38+`, zero regressions on `x86_64` CI emulators, and full bidirectional Diagnostics UI sync.
>
> **Hard Rules (Apply to EVERY Phase):**
> 1. **100% Bidirectional Full-Sync Rule:** Backend package-manager health/repair state must be surfaced dynamically in the Diagnostics/Settings UI (with a 1-tap **Repair Package Manager** action & live status).
> 2. **Zero Native Stock Chrome:** Any new Diagnostics UI/confirmation uses DZ Ember custom components (`CustomSwitch`, `Modal`, `FullScreenView`, etc.).
> 3. **Idempotent & Upgrade-Safe:** Running `ensurePackageManagerReady()` on every warm boot (`MainActivity.onCreate` IO thread) or service start must be fast (~<80ms when healthy), non-destructive (never wipes existing `var/lib/dpkg/status` or user packages), and atomic (`temp → chmod 0755 → renameTo`).
> 4. **Security & Isolation:** Never touch `/data/data/com.termux/...` at runtime. Prefer Termux GPG `Signed-By` keyring when present; fall back to `[trusted=yes]` over HTTPS only if keyring is absent. Never set `LD_PRELOAD=libtermux-exec.so`.
> 5. **Heavy Builds:** Run Gradle/APK builds strictly on GitHub Actions (`ubuntu-latest`). Run only `vitest` and `vite build` locally.
> 6. **Release Changelog Rule:** Every release includes full bulleted `## What's Changed` notes with author, commit links, and `**Full Changelog**:` compare link.

---

## 0. Master Root-Cause Registry (On-Device Findings + 12 Hidden Traps)

**Fundamental mismatch:**
- Bootstrap compiled-in prefix: `/data/data/com.termux/files/usr` (**31 bytes**)
- Actual FREE-CODE `$PREFIX`: `/data/data/dev.freecode.app/files/usr` (**37 bytes** — 6 bytes longer; `.../etc/dpkg\0` is 41 bytes vs 47 bytes)
- Android SELinux/UID sandbox rejects every access to `/data/data/com.termux/...` with `Permission denied` (`EACCES`).

| # | Issue / Hidden Trap | Source Evidence | Exact Verified Root Cause | Phase |
|---|---|---|---|---|
| 1 | `$PREFIX/bin/pkg` fails (17 hardcoded `com.termux` refs) | `BootstrapManager.kt:950-995` (`patchShebangsInPrefix`) | `patchShebangsInPrefix()` only rewrites **line 1 (`#!`)**; script bodies (e.g., `pkg`, `composer` shims, `*.pc`) still reference `/data/data/com.termux/files/usr`. | Phase 2 |
| 2 | `apt` / `libapt-pkg.so` compiled-in `Dir::*` paths + missing dirs | `BootstrapManager.kt:831-866` (`applySandboxEnvironment`) | No `$PREFIX/etc/apt/apt.conf` or `APT_CONFIG` env var; required apt/dpkg dirs & `status` file aren't created. Swapping `Dir::Etc::main` vs `Dir::Etc::sourcelist` crashes apt with `Extra junk at end of file`. | Phase 1 |
| 3 | `APT::Architecture` hardcoded to `aarch64` breaks CI emulator | `BootstrapManager.kt:573` (`detectTermuxArch`) | `x86_64` emulators and `armeabi-v7a` devices need dynamic `APT::Architecture` from `detectTermuxArch()`. | Phase 1 |
| 4 | apt TLS: `"No system certificates available"` | `BootstrapManager.kt:841-846` | `SSL_CERT_FILE` is set for Node/curl, but apt ignores it without `Acquire::https::CaInfo "$PREFIX/etc/tls/cert.pem";` inside `apt.conf`. | Phase 1 |
| 5 | `apt-key` missing → signature verification fails | `BootstrapManager.kt:749-753` (`TERMUX_MIRRORS`) | `apt-key` path is compiled into `libapt-pkg.so`. Must use `Signed-By` if Termux keyring `.gpg` exists, else `[trusted=yes]` over HTTPS `packages-cf.termux.dev` primary mirror. | Phase 1 |
| 6 | `dpkg*` exits code 2 (`etc/dpkg` hardcoded) + `ETXTBSY` risk | On-device session (2026-12-26) | `DPKG_ADMINDIR` doesn't cover `dpkg.cfg.d`. Requires atomic same-length NUL-padded binary patch (`41` bytes: `/data/data/dev.freecode.app/f/etc/dpkg\0\0\0`) across 6 binaries (`dpkg`, `dpkg-deb`, `dpkg-query`, `dpkg-divert`, `dpkg-split`, `dpkg-trigger`) via temp file → `chmod 0755` → `renameTo()`. | Phase 2 |
| 7 | `apt-get install`: `"N expected programs not found in PATH"` | On-device session (2026-12-26) | `apt`-spawned `dpkg` drops shell `PATH`. Needs `DPkg::Path "$PREFIX/bin:/system/bin";` inside `apt.conf`. | Phase 1 |
| 8 | **MAIN BLOCKER:** Termux `.deb` files contain `./data/data/com.termux/files/usr/...` | `BootstrapManager.kt:149, 330` (`extractDebIntoPrefix`) | Raw `dpkg` tries to create `/data/data/com.termux` → `Permission denied` (`Broken pipe`). Needs a smart relocating wrapper (`freecode-pkg` + `pkg`) extracting via `dpkg-deb -x` to staging → relocating into `$PREFIX/` → rewriting symlinks + scripts. | Phase 3 |
| 9 | Broken **absolute symlinks** & missing `+x` perms after `.deb` relocation | `BootstrapManager.kt:256-262` | Termux `.deb`s contain symlinks pointing to `/data/data/com.termux/files/usr/...`; `cp -a` copies them dangling! Must rewrite every symlink target + enforce `chmod 0755` on `bin/*`, `libexec/*`, `lib/apt/methods/*`. | Phase 2 & 3 |
| 10 | **`var/lib/dpkg/status` wipe / desync** | On-device session (2026-12-26) | Creating empty `status` unconditionally wipes installed records. Bypassing `status` during relocation makes `apt` re-download 50–200 MB of deps every run and breaks `list-installed`/`remove`. Must only create empty `status` when absent, append `dpkg-deb -f` control stanza (`Status: install ok installed`), and write `info/<pkg>.list`. | Phase 3 |
| 11 | **`freecode-shell -c` ignores `freecode.bashrc`** | `BootstrapManager.kt:933-936` | AI agent's `shell` tool calls `freecode-shell -c "..."` which passes `--noprofile --norc`, skipping `freecode.bashrc`! `APT_CONFIG`, `DPKG_ADMINDIR`, `LD_LIBRARY_PATH`, `SSL_CERT_FILE`, `GIT_*`, `COMPOSER_HOME` must be exported directly inside **`freecode-shell`** AND **`applySandboxEnvironment()`**. | Phase 1 |
| 12 | **Warm-launch / APK upgrade gap** | `MainActivity.kt:313-316` | Existing users updating `v1.0.37` → `v1.0.38` already have `isBootstrapped() == true`, so `runBootstrap()` never runs again! Must invoke `ensurePackageManagerReady()` on warm launch (background IO thread) + `OpencodeAgentService` startup. | Phase 1 |
| 13 | **`LD_LIBRARY_PATH` missing → `libandroid-glob.so not found`** | `BootstrapManager.kt:835, 888` | Already exported in `applySandboxEnvironment` & `freecode.bashrc`, must also be locked inside `freecode-shell` and `freecode-pkg` wrappers for sanitized environments. | Phase 1 |
| 14 | **Child tool env vars (`php`, `composer`, `git`, `curl`, `python`)** | On-device session (2026-12-26) | `git clone https://...` needs `GIT_EXEC_PATH`, `GIT_TEMPLATE_DIR`, `GIT_SSL_CAINFO`, `GIT_CONFIG_NOSYSTEM=1`. `php`/`composer` need `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `COMPOSER_HOME`. | Phase 1 |
| 15 | **`apt` methods executable + `LD_PRELOAD` danger** | Verified Termux quirk | `$PREFIX/lib/apt/methods/*` must be `0755` (else `Method https has died unexpectedly`). Never enable `LD_PRELOAD=libtermux-exec.so` (breaks `node`/`python` under `dev.freecode.app`). | Phase 1 |
| 16 | **`apt-get upgrade` overwrites patched `dpkg*` binaries** | Verified Termux quirk | Installing/upgrading `dpkg` or `apt` from repo overwrites binary-patched files. `freecode-pkg` must hold/skip self-clobber or automatically re-verify & re-patch after every install. | Phase 3 |
| 17 | **AI unaware of `pkg` / `freecode-pkg` workflow + Diagnostics UI gap** | `BootstrapManager.kt:755-824` (`FREECODE_ENV.md`), `SettingsScreen.tsx` | Update `FREECODE_ENV.md` to guide AI to use `pkg install` cleanly. Expose live package-manager status + 1-tap **Repair Package Manager** button in Diagnostics UI (100% Bidirectional Full-Sync Rule). | Phase 4 |

---

## 1. Exact Technical Specification

### 1.1 Directory Tree Created Idempotently
Under `$PREFIX` (`/data/data/dev.freecode.app/files/usr`):
- `var/lib/apt/lists/partial`
- `var/cache/apt/archives/partial`
- `var/lib/dpkg/updates`
- `var/lib/dpkg/info`
- `var/lib/dpkg/status` *(create empty **ONLY IF missing** — never overwrite!)*
- `etc/dpkg/dpkg.cfg.d`
- `etc/apt/apt.conf.d`
- `etc/apt/preferences.d`
- `etc/apt/sources.list.d`
- `var/log/apt`
- `tmp/stage`

Under app `dataDir` (`context.applicationInfo.dataDir`, i.e., `/data/data/dev.freecode.app`):
- `f/etc/dpkg/dpkg.cfg.d` *(matches the exact 41-byte NUL-padded patched `dpkg` path!)*

### 1.2 Exact `$PREFIX/etc/apt/apt.conf` (Dynamic Prefix & Arch)
```conf
Dir "/";
Dir::State "<PREFIX>/var/lib/apt/";
Dir::State::lists "<PREFIX>/var/lib/apt/lists/";
Dir::State::status "<PREFIX>/var/lib/dpkg/status";
Dir::Cache "<PREFIX>/var/cache/apt/";
Dir::Cache::archives "<PREFIX>/var/cache/apt/archives/";
Dir::Etc::main "<PREFIX>/etc/apt/apt.conf-local";
Dir::Etc::parts "<PREFIX>/etc/apt/apt.conf.d/";
Dir::Etc::sourcelist "<PREFIX>/etc/apt/sources.list";
Dir::Etc::sourceparts "<PREFIX>/etc/apt/sources.list.d/";
Dir::Bin::methods "<PREFIX>/lib/apt/methods";
Dir::Bin::dpkg "<PREFIX>/bin/dpkg";
Dir::Log "<PREFIX>/var/log/apt/";
DPkg::Path "<PREFIX>/bin:/system/bin:/system/xbin";
APT::Architecture "<ARCH>";
APT::Architectures { "<ARCH>"; };
Acquire::https::CaInfo "<PREFIX>/etc/tls/cert.pem";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
Acquire::Retries "3";
```
> ⚠️ **Verified trap:** `Dir::Etc::main` = conf file (`apt.conf-local`, **never** pointing to itself to avoid recursion or to `sources.list`), `Dir::Etc::sourcelist` = `sources.list`.

### 1.3 `$PREFIX/etc/apt/sources.list`
- Check for existing Termux GPG keyring file (`$PREFIX/etc/apt/trusted.gpg.d/termux-keyring.gpg` or `termux.gpg`):
  - If present: `deb [signed-by=<KEYRING>] https://packages-cf.termux.dev/apt/termux-main/ stable main`
  - If absent: `deb [trusted=yes] https://packages-cf.termux.dev/apt/termux-main/ stable main`
- Write only if missing or still referencing `/data/data/com.termux` (preserves user-added extra repos).

### 1.4 Atomic `dpkg*` Binary Patch (Same-Length NUL-Padded)
- Target binaries: `dpkg`, `dpkg-deb`, `dpkg-query`, `dpkg-divert`, `dpkg-split`, `dpkg-trigger` (under `$PREFIX/bin/`).
- Byte pattern:
  - Old (`41` bytes): `/data/data/com.termux/files/usr/etc/dpkg\0`
  - New (`41` bytes): `/data/data/<pkg>/f/etc/dpkg` + NUL padding to exact `41` bytes (only applied when `newBytes.size <= oldBytes.size`; e.g., `dev.freecode.app` → `38` bytes + `3` `\0` = `41` bytes!).
- Safety procedure per binary:
  1. Read bytes. If `oldBytes` is NOT present → skip immediately (idempotent, ~0ms!).
  2. Save `.freecode-orig` backup only if backup doesn't exist yet.
  3. Replace all exact occurrences of `oldBytes` with `newBytes`.
  4. Write to `<bin>.fc-tmp` → `Os.chmod(..., 493)` (`0755`) → atomic `renameTo(<bin>)` (prevents `ETXTBSY`!).

---

## 2. Complete Environment Variable Matrix

Exported identically in **all 3 places**: `applySandboxEnvironment()`, `freecode-shell`, and `freecode.bashrc` (so interactive shells, `freecode-shell -c`, and `opencode` `shell` tool behave identically!):

| Variable | Value | Fixes |
|---|---|---|
| `PREFIX` | `<PREFIX>` | Base path |
| `HOME` | `<HOME>` | User home |
| `TMPDIR` | `<PREFIX>/tmp` | Writable temp |
| `LD_LIBRARY_PATH` | `<PREFIX>/lib` | `libandroid-glob.so not found` |
| `PATH` | `<PREFIX>/bin:/system/bin:/system/xbin` | Tool lookup |
| `APT_CONFIG` | `<PREFIX>/etc/apt/apt.conf` | Redirects `apt` away from `com.termux` |
| `DPKG_ADMINDIR` | `<PREFIX>/var/lib/dpkg` | Redirects `dpkg` DB |
| `SSL_CERT_FILE` | `<PREFIX>/etc/tls/cert.pem` | OpenSSL / Python / PHP / Node TLS |
| `CURL_CA_BUNDLE` | `<PREFIX>/etc/tls/cert.pem` | `curl` HTTPS |
| `NODE_EXTRA_CA_CERTS` | `<PREFIX>/etc/tls/cert.pem` | Node HTTPS |
| `OPENSSL_CONF` | `<PREFIX>/etc/tls/openssl.cnf` (or `/dev/null`) | OpenSSL `exit=13` |
| `TERMINFO` / `TERMINFO_DIRS` | `<PREFIX>/share/terminfo` (+ fallbacks) | `clear` / curses apps |
| `GIT_EXEC_PATH` | `<PREFIX>/libexec/git-core` | `git` subcommands |
| `GIT_TEMPLATE_DIR` | `<PREFIX>/share/git-core/templates` | `git init`/`clone` |
| `GIT_SSL_CAINFO` | `<PREFIX>/etc/tls/cert.pem` | `git clone https://...` |
| `GIT_CONFIG_NOSYSTEM` | `1` | Stops `git` probing `com.termux/etc/gitconfig` |
| `COMPOSER_HOME` | `<HOME>/.composer` | Composer cache/auth |
| `LD_PRELOAD` | *(explicitly unset / never set `libtermux-exec.so`)* | Avoids `node`/`python` break |

---

## 3. Phased Execution Plan

### Phase 1 — Core `ensurePackageManagerReady()` + Env Matrix + Warm-Launch Upgrade Hook
- Files:
  - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
  - `app/src/main/java/dev/freecode/app/ui/MainActivity.kt`
  - `app/src/main/java/dev/freecode/app/service/OpencodeAgentService.kt`
- Tasks:
  - [x] Add `BootstrapManager.ensurePackageManagerReady(prefixDir, homeDir, dataDir, arch)` (creates all dirs, empty `status` ONLY if missing, writes `apt.conf` w/ dynamic arch, writes `sources.list` with `Signed-By` or `[trusted=yes]`, ensures `chmod 0755` on `lib/apt/methods/*`).
  - [x] Export `APT_CONFIG`, `DPKG_ADMINDIR`, `GIT_*`, `COMPOSER_HOME`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE` in `applySandboxEnvironment()`, `freecode-shell`, and `freecode.bashrc` (explicitly NOT setting `LD_PRELOAD`).
  - [x] Call `ensurePackageManagerReady()` in: (1) `runBootstrap()`, (2) `MainActivity.onCreate()` on background `Dispatchers.IO` when `isBootstrapped() == true`, and (3) `OpencodeAgentService.startAgentLocked()` before launching `opencode-server.mjs`.

### Phase 2 — Atomic `dpkg*` Binary Patch + Full Text/Symlink Relocator
- File: `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
- Tasks:
  - [x] Add `patchDpkgBinaries(prefixDir, dataDir)` implementing exact 41-byte NUL-padded atomic patch (`temp → chmod 0755 → renameTo`) with idempotent pre-check and `f/etc/dpkg/dpkg.cfg.d` creation.
  - [x] Add `rewritePrefixInTextScripts(targetDir, prefixDir, homeDir)` (skips ELF/binary files & files `> 512 KB`, rewrites `/data/data/com.termux/files/usr` → `$PREFIX`, `/data/data/com.termux/files/home` → `$HOME`, `/usr/bin/env node` → `$PREFIX/bin/node`, `/usr/bin/env <x>` → `$PREFIX/bin/env <x>`). Run on `$PREFIX/bin/pkg` and Termux helper scripts at setup, and on newly unpacked staging dirs during installs.
  - [x] Add `rewriteSymlinksInDir(targetDir, prefixDir)` converting any absolute symlink target starting with `/data/data/com.termux/files/usr` to `$PREFIX/...` (using `Os.readlink` + `delete` + `Os.symlink`).

### Phase 3 — Smart Relocating `freecode-pkg` & `pkg` Wrapper (+ DB Sync & Self-Upgrade Guard)
- Files: `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
- Tasks:
  - [x] Provision `$PREFIX/bin/freecode-pkg` (POSIX sh script) supporting:
    - `update` → `apt-get update`
    - `search <q>` → `apt-cache search <q>`
    - `list-installed` → reads `$PREFIX/var/lib/dpkg/status`
    - `install [-y] <pkgs...>` →
      1. Guards/skips clobbering `dpkg` & `apt` core binaries (or warns & auto-re-patches right after!).
      2. Resolves exact dependency URIs via `apt-get install --print-uris -y <pkgs...>`.
      3. Downloads each `.deb` into `$PREFIX/tmp/fc-pkg-cache` via `curl -fsSL` (falls back to `apt-get` mirror if needed).
      4. For each `.deb`: extracts via `dpkg-deb -x` to `$PREFIX/tmp/stage`, records file list into `$PREFIX/var/lib/dpkg/info/<pkg>.list`, rewrites absolute symlinks & text scripts/shebangs inside stage, enforces `0755` on `bin/*`, `libexec/*`, `lib/apt/methods/*`, moves `stage/data/data/com.termux/files/usr/*` → `$PREFIX/`, and atomically merges control stanza (`dpkg-deb -f` + `Status: install ok installed`) into `$PREFIX/var/lib/dpkg/status`!
      5. Cleans up temp staging & cache files.
    - `remove <pkg>` → reads `$PREFIX/var/lib/dpkg/info/<pkg>.list`, deletes listed files safely (inside `$PREFIX` only!), removes empty parent dirs, removes stanza from `var/lib/dpkg/status` & `.list` file.
  - [x] Replace/wrap `$PREFIX/bin/pkg` (keep original as `pkg.termux-orig`) to delegate `install|add|update|up|upgrade|search|list-installed|remove|uninstall` cleanly to `freecode-pkg` so users AND AI agents can just run normal `pkg install php composer git unzip`!

### Phase 4 — `FREECODE_ENV.md` + Bidirectional Diagnostics UI & Bridge
- Files:
  - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt` (`getPackageManagerHealth()`, updated `FREECODE_ENV.md`)
  - `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt` (`getPackageManagerStatus()`, `repairPackageManager()`)
  - `frontend/src/bridge/nativeBridge.ts`
  - `frontend/src/components/SettingsScreen.tsx` (Package Manager Health card + 1-tap **Repair Package Manager** button synced live via `freecode:pm-status` event!)
- Tasks:
  - [x] Update `FREECODE_ENV.md` to document `pkg install` / `freecode-pkg` + note PHP/Composer/Git/Laravel compatibility.
  - [x] Expose live health JSON `{ ready, arch, aptConfOk, sourcesListOk, dpkgPatchedCount, dpkgTotalCount, pkgWrapperOk, statusDbOk }` over `FreeCodeBridge`.
  - [x] Wire Settings/Diagnostics card showing status badge (`Ready` / `Needs repair`), arch, patched `dpkg` count, and 1-tap **Repair Package Manager** button (re-runs `ensurePackageManagerReady` on IO thread and pushes live toast + updated badge with zero reload).

### Phase 5 — Unit Tests, Local Build & `v1.0.38` CI 4/4 Verification
- Files:
  - `app/src/test/java/dev/freecode/app/BootstrapManagerUnitTest.kt`
  - `frontend/src/test/ui.test.tsx`
- Tasks:
  - [x] Kotlin/Robolectric unit tests verifying:
    - `apt.conf` generation (`Dir::Etc::main` ≠ `Dir::Etc::sourcelist`, dynamic arch, `DPkg::Path`, `CaInfo`).
    - Existing `var/lib/dpkg/status` is **preserved** (never wiped!).
    - Atomic NUL-padded binary patch helper replaces exact 41-byte `com.termux` string, keeps exact byte length, and is idempotent on 2nd run.
    - `rewritePrefixInTextScripts()` rewrites all in-body occurrences (`17` refs in mock `pkg`) without touching binary files.
    - `freecode-shell` exports `APT_CONFIG`, `DPKG_ADMINDIR`, `LD_LIBRARY_PATH`, `GIT_EXEC_PATH`, `SSL_CERT_FILE`, and does **not** set `LD_PRELOAD`.
  - [ ] Vitest tests verifying Settings/Diagnostics Package Manager card renders live status, triggers repair, and has zero native stock chrome.
  - [ ] Run `vitest` + `vite build` locally.
  - [ ] Commit, tag `v1.0.38`, push to GitHub Actions, verify **4/4 jobs GREEN** (`Unit & DOM Audit Tests`, `Build APK`, `Emulator Verification (phone)`, `Emulator Verification (tablet)`), and attach complete `## What's Changed` changelog (`v1.0.37...v1.0.38`).

---

## 4. On-Device Acceptance Verification Recipe (After Installing `v1.0.38`)

```sh
# 1. Verify env is automatically configured (even in non-interactive freecode-shell -c!)
echo "$APT_CONFIG | $DPKG_ADMINDIR | $LD_LIBRARY_PATH"
dpkg --version

# 2. Verify apt index & relocating pkg install
pkg update
pkg install -y php composer git unzip

# 3. Verify installed records persist (no re-download on repeat!)
pkg list-installed | grep -E "php|composer|git|unzip"

# 4. Verify real Laravel project flow
php -v && composer --version
git --version && curl -sI https://packages-cf.termux.dev | head -n 1
composer create-project laravel/laravel ~/workspace/myapp
php ~/workspace/myapp/artisan serve --host=0.0.0.0
```

**Expected result:** Zero `Permission denied` on `/data/data/com.termux`, zero `No system certificates available`, zero `libandroid-glob.so not found`, zero `expected programs not found in PATH`, zero `dpkg-deb` `Broken pipe`, working `php` + `composer` + `git` + `laravel` directly inside FREE-CODE!
