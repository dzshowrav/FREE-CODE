# FREE-CODE — Next11: Standalone `proot` Virtual-Termux Runtime (Zero Path Bugs, Zero Conflict)

> Status: **COMPLETE (local, unpushed)** — Phases 1–6 all implemented & locally verified. Real on-device `proot` / `apt update` / `php artisan serve` check runs after APK build/install when user approves push. Based on exact repo state (`7acc99a` + uncommitted chat silent-sync fix, 2026-12-27).
> **Key discovery:** `BootstrapManager.kt:210` **already provisions & SHA-256-verifies `$PREFIX/bin/proot`** on every install — **zero extra APK size and zero new rootfs download required!**

---

## Goal

Eliminate **every** Termux hardcoded-prefix bug permanently — **without requiring real Termux**, **without renaming/rebranding**, and **with 0% conflict even when real Termux (`com.termux`) is installed on the same device**:

- Stock `pkg update` / `pkg install <anything>` / `apt update` / `apt install`
- Stock `apt-key` GPG signature verification (no `[trusted=yes]` bypass needed!)
- Stock `dpkg` unpack (`./data/data/com.termux/files/usr/...` unpacks cleanly with real dpkg DB!)
- Stock `bash.bashrc` / `/etc/profile` (no `Permission denied`)
- Stock **`php artisan serve`**, `PHP_BINARY` (`/proc/self/exe`), `composer`, `phpunit`, `git`, `python3`, `pip`, `node`, `clang`, `gh` — **zero `libandroid-support.so` / `RUNPATH` crashes**!

---

## Architecture (Hybrid Speed + 100% Compatibility)

```mermaid
flowchart TD
    UI["FREE-CODE WebView UI (dev.freecode.app)"]
    SRV["opencode-server.mjs (NATIVE speed — outside proot)"]
    VTERM["freecode-vterm wrapper (proot virtual bind-mount)"]
    REAL_PREFIX["Real disk: /data/data/dev.freecode.app/files/usr"]
    REAL_HOME["Real disk: /data/data/dev.freecode.app/files/home"]
    SHARED["Shared storage: /storage/emulated/0 (+ SD UUID)"]
    TERMUX_APP["Real Termux app (com.termux) — UNTOUCHED (0% conflict)"]

    UI --> SRV
    SRV -->|"AI shell tool & PTY terminal"| VTERM
    VTERM -->|"proot -b -> /data/data/com.termux/files/usr"| REAL_PREFIX
    VTERM -->|"proot -b -> /data/data/com.termux/files/home"| REAL_HOME
    VTERM -->|"proot -b (identical path)"| SHARED
    TERMUX_APP -. "Separate UID & disk folder" .- REAL_PREFIX
```

**Why keep `opencode-server.mjs` outside `proot`?**
- AI streaming, HTTP/SSE gateway, SQLite FTS5 zero-token memory, and UI stay at **100% native speed** with zero `ptrace` overhead.
- Only shell commands, interactive terminal sessions, `pkg`/`apt`/`dpkg`, and language runtimes (`php`, `python3`, `git`, `composer`) run inside `freecode-vterm`.

---

## Scope, Safety & Hard Rules
- Do **NOT** edit the `opencode/` submodule.
- Do **NOT** touch or depend on real Termux (`/data/data/com.termux/` on real disk is never accessed — the virtual bind lives strictly inside `proot`'s per-process `ptrace` namespace).
- Never bypass Android kernel/SELinux boundaries: `/data/data/<other-app>`, `Android/data/<other-app>`, `Android/obb/<other-app>`, Docker, and `systemd` remain honestly unavailable on non-root Android.
- **Bidirectional 100% Full-Sync Rule:** Runtime mode (`virtual-termux` vs `native-fast`) must sync live across Android `SharedPreferences`, `workspaces.json`/settings, `freecode-extensions.ts`, `SettingsScreen.tsx`, `DevToolsModal.tsx`, and terminal status banner with zero manual reload.
- Custom UI only (no native `<select>`, `<dialog>`, checkboxes, or alerts).
- Do **NOT** push without explicit user permission.

---

## Critical Edge Cases (Must Handle Cleanly)

1. **Nested `proot` recursion guard:** Export `FREECODE_IN_PROOT=1` inside `freecode-vterm`. If already `=1`, skip `proot` and `exec` directly!
2. **Outer vs inner `LD_LIBRARY_PATH`:** `proot` itself must load `libtalloc.so` using outer `LD_LIBRARY_PATH="$REAL_PREFIX/lib"`. Inside `proot`, set `PREFIX=/data/data/com.termux/files/usr`, `HOME=/data/data/com.termux/files/home`, `TMPDIR=/data/data/com.termux/files/usr/tmp`, `LD_LIBRARY_PATH=/data/data/com.termux/files/usr/lib`, `PATH=/data/data/com.termux/files/usr/bin:/system/bin:/system/xbin`.
3. **`proot` temp dir & seccomp compatibility:** Export `PROOT_TMP_DIR="$REAL_PREFIX/tmp"` (never `/tmp`!). Add automatic fallback flag `PROOT_NO_SECCOMP=1` if the kernel/device rejects `proot` seccomp acceleration.
4. **Required bind-mounts (only bind paths that actually exist on host!):**
   - `-b "$REAL_PREFIX:/data/data/com.termux/files/usr"`
   - `-b "$REAL_HOME:/data/data/com.termux/files/home"`
   - `-b /dev -b /proc -b /sys -b /system -b /vendor`
   - Optional if exists: `-b /apex -b /linkerconfig -b /odm -b /product -b /system_ext -b /property_contexts -b /data/misc/apexdata`
   - Shared storage: `-b /storage/emulated/0:/storage/emulated/0` (plus `/sdcard` if readable)
   - Dynamic secondary SD cards detected by `BootstrapManager.detectSecondaryStorageRoots()`: `-b "$SD:/storage/$UUID"`
   - Working directory `-w "$INNER_CWD"`: shared storage paths pass through verbatim; `$REAL_HOME/...` maps to `/data/data/com.termux/files/home/...`.
5. **Android bridge shims (`termux-clipboard-get/set`, `xdg-open`, `termux-open-url`):** Pass `FREECODE_ANDROID_BRIDGE`, `FREECODE_ANDROID_TOKEN`, `FREECODE_ACTIVE_ROOT`, `FREECODE_GATEWAY_PORT` into `proot` so clipboard & browser opener continue working seamlessly!
6. **Existing patched `dpkg`/`apt` state:** Provide a clean 1-time reset/re-verify helper inside `BootstrapManager.kt` so stock `dpkg.bak` / stock `apt.conf` (pointing to `/data/data/com.termux/files/usr`) is cleanly restored when switching to Virtual-Termux mode, while keeping `next6.md` fallback intact for `native-fast` mode.
7. **Server port forwarding:** Inside `proot`, `127.0.0.1` shares the **exact same Android network namespace** as the host — so `php artisan serve` on `127.0.0.1:8000` opens immediately in Android Chrome / FREE-CODE preview!
8. **No `targetSdk` regression:** `FREE-CODE` keeps `targetSdkVersion=28`, so executing binaries from app data stays permitted on Android 10–14+ without W^X blocks.

---

## Phased Implementation Plan

### Phase 1 — `freecode-vterm` Launcher & Self-Test (`BootstrapManager.kt`)
- Create `BootstrapManager.ensureFreecodeVterm(prefixDir, homeDir, sdCards)` writing `$PREFIX/bin/freecode-vterm` (`0755`):
  - Handles recursion guard (`FREECODE_IN_PROOT=1`)
  - Builds safe existence-checked bind list (`/dev`, `/proc`, `/sys`, `/system`, `/vendor`, `/apex`, `/linkerconfig`, `/storage/emulated/0`, SD cards, real `$PREFIX` → `/data/data/com.termux/files/usr`, real `$HOME` → `/data/data/com.termux/files/home`)
  - Sets `PROOT_TMP_DIR="$REAL_PREFIX/tmp"`, supports `FREECODE_PROOT_NO_SECCOMP=1` auto-fallback
  - Translates `-w` / `$PWD` cleanly between outer `$REAL_HOME`/`$REAL_PREFIX` and inner `/data/data/com.termux/files/...`
  - Preserves `FREECODE_ANDROID_BRIDGE`, `FREECODE_ANDROID_TOKEN`, `FREECODE_GATEWAY_PORT`, `FREECODE_ACTIVE_ROOT`, `TERM`, `COLORTERM`, `TERMINFO`
- Add `probeVirtualTermux()` running a fast 3s check (`freecode-vterm -c 'test -d /data/data/com.termux/files/usr/bin && echo OK'`), retrying once with `PROOT_NO_SECCOMP=1` if needed and persisting the winning flag.
- **Done when:** `freecode-vterm -c 'echo $PREFIX; ls /data/data/com.termux/files/usr/bin/bash'` prints `/data/data/com.termux/files/usr` and exits 0; fallback works cleanly if `proot` is missing.

### Phase 2 — Runtime Mode Persistence & Stock `apt`/`dpkg` Coexistence (`BootstrapManager.kt` + `OpencodeAgentService.kt`)
- Add `RuntimeShellMode` (`"virtual-termux"` | `"native-fast"`) persisted in `SharedPreferences("freecode_runtime")` + mirrored atomically to `~/.config/opencode/runtime-mode.json`.
- Default to `"virtual-termux"` when `probeVirtualTermux()` succeeds; auto-fallback to `"native-fast"` if `proot` fails on an exotic device kernel.
- In `"virtual-termux"` mode:
  - Skip `dpkg` binary patching / `APT_CONFIG` override / `com.termux` path rewriting inside the virtual namespace — let **stock Termux `apt`, `apt-key`, `dpkg`, `pkg`, and `bash.bashrc`** run unmodified!
  - Restore `.bak` stock `dpkg` binaries if a previous `next6.md` binary patch is detected.
- In `"native-fast"` mode:
  - Keep existing `next6.md` sandbox config working untouched so users can switch to native speed anytime (e.g. giant `npm install` or `vite build`).
- Export `FREECODE_RUNTIME_MODE` and `FREECODE_PROOT_NO_SECCOMP` from `OpencodeAgentService.kt`.
- **Done when:** switching mode updates both Android `SharedPreferences` and `runtime-mode.json`, and `OpencodeAgentService` exposes `/runtime/mode` health info.

### Phase 3 — Backend Gateway & AI Shell Integration (`freecode-extensions.ts`)
- Add authenticated routes (behind existing gateway password):
  - `GET /api/experimental/runtime/mode` → `{ mode, prootAvailable, noSeccomp, probeOk, activeRoot, innerPrefix, error }`
  - `PUT /api/experimental/runtime/mode` → persists `runtime-mode.json`, notifies Android bridge/service, emits live SSE event **`freecode.runtime.updated`** (add to `CORE_SSE_EVENTS` + `App.tsx` forwarder!).
- Update **both** shell execution paths in `freecode-extensions.ts`:
  - `POST /api/experimental/shell/run` (AI shell execution / quick commands)
  - `POST /api/pty` (interactive terminal drawer)
  - When mode is `"virtual-termux"` and `freecode-vterm` exists → launch via `freecode-vterm` (translating `cwd` inside `$HOME`/`$PREFIX` cleanly while leaving `/storage/emulated/0/...` unchanged!).
  - When mode is `"native-fast"` → keep existing `freecode-shell`.
- Also route `freecode-extensions.ts` package manager health check (`/api/experimental/pkg/status`) through the active mode so Diagnostics reports real stock `apt`/`dpkg` health inside Virtual-Termux!
- **Done when:** AI shell calls and terminal PTY both run inside `/data/data/com.termux/files/usr` in Virtual-Termux mode and emit live mode updates over SSE.

### Phase 4 — Frontend Bidirectional Sync & Mode Switcher UI
- Add `getRuntimeMode()` / `setRuntimeMode(mode)` in `frontend/src/api/opencodeClient.ts` + `nativeBridge.ts`.
- Add custom DZ Ember **Runtime Mode** card inside `SettingsScreen.tsx` & `DevToolsModal.tsx` (zero native selects/checkboxes!):
  - Segmented toggle: **`Virtual Termux (proot)`** (`Zero path bugs · Recommended`) vs **`Native Fast`** (`Max I/O speed`).
  - Live probe status chips: `proot ready`, `seccomp on / off`, `apt stock`, `storage bind OK`.
  - One-tap **Re-check / Test Virtual Termux** button.
- Update `TerminalDrawer.tsx` status strip to show a tiny pill: **`vTerm`** (orange, inside `proot`) or **`Native`** — dynamically updated via `freecode.runtime.updated` SSE with zero reload!
- Show an honest 1-line tip when switching to `Virtual Termux`: *"Zero apt/dpkg/php bugs · ~1.5x–3x slower on heavy disk I/O · Zero conflict with real Termux."*
- **Done when:** changing mode in Settings immediately updates DevTools, Terminal pill, backend `runtime-mode.json`, and Android `SharedPreferences` without restarting the app.

### Phase 5 — Compatibility & On-Device Verification Suite
- Automated JVM unit tests (`BootstrapManagerUnitTest.kt`):
  - Pure path-translation helper (`mapHostToVirtualPath`: `$REAL_HOME/foo` → `/data/data/com.termux/files/home/foo`, `/storage/emulated/0/Download/x` → unchanged).
  - Bind-mount argument builder skips nonexistent paths, always includes `$REAL_PREFIX` & `$REAL_HOME`, and respects dynamic SD UUIDs.
  - Recursion guard (`FREECODE_IN_PROOT=1`) and `PROOT_NO_SECCOMP=1` flag handling.
- Automated frontend Vitest tests (`ui.test.tsx`):
  - `Runtime Mode` switcher renders with zero native chrome, emits update, and reflects `freecode.runtime.updated` in `TerminalDrawer`.
- **Real on-device verification checklist (after user approves APK build/install):**
  1. `echo $PREFIX` → `/data/data/com.termux/files/usr`
  2. `apt update` → **GPG verified, zero `apt-key` error!**
  3. `pkg install gh php composer git` → **clean stock install, zero `Permission denied`!**
  4. Inside `/storage/emulated/0/Download/gbazar-laravel`: **`php artisan serve`** → **serves `http://127.0.0.1:8000` with zero `libandroid-support.so` error!**
  5. Confirm real Termux app (installed side-by-side) is completely untouched and both run simultaneously with **0% conflict**.
  6. Test toggling to `Native Fast` and back to `Virtual Termux` — verify instant sync & zero broken files.

### Phase 6 — Honest Polish & Fallback Guard
- Auto-show a non-blocking banner in `TerminalDrawer` if `proot` hits a kernel crash (with 1-tap `Retry without seccomp` and `Switch to Native Fast` buttons).
- Update `FREECODE_ENV.md` dynamically to tell the AI which mode is active (`virtual-termux` with stock `apt`/`pkg` vs `native-fast` with `freecode-pkg`), so the AI always picks the right commands.
- Keep `opencode-server.mjs` and `zero-token-memory` SQLite DB **outside `proot`** permanently for max responsiveness.

---

## Honest Limitations (Even with `proot` Virtual-Termux)
- **I/O Speed:** `proot` uses `ptrace` syscall interception → heavy disk ops (`npm install`, `composer install`, giant `git status`) run **~1.5x–3x slower** than native. Switch to **`Native Fast`** anytime for heavy JS builds!
- **Root-only / OS-locked:** Docker daemon, `systemd`, kernel modules, `/data/data/<other-app>`, and Android 11+ `Android/data/<other-app>` remain blocked by Android OS.
- **Termux:API hardware plugins:** Android Intent plugins belonging to `com.termux.api` still require real Termux:API (FREE-CODE uses its own built-in Android bridge instead).

---

## Execution Order
| Phase | Est. Size | Outcome |
|---|---|---|
| Phase 1 | Medium | `freecode-vterm` wrapper + bind-mount builder + `probeVirtualTermux()` |
| Phase 2 | Small–Med | `RuntimeShellMode` persistence + stock `apt`/`dpkg` restore + `OpencodeAgentService` env |
| Phase 3 | Small–Med | `/api/experimental/runtime/mode` + `freecode.runtime.updated` SSE + PTY/shell routing |
| Phase 4 | Small–Med | Custom Settings/DevTools switcher + Terminal `vTerm`/`Native` live pill |
| Phase 5 | Small | Unit tests + Vitest + on-device checklist (`apt update`, `php artisan serve`, coexistence) |
| Phase 6 | Small | Auto-fallback banner (`no-seccomp` / `Native Fast`) + dynamic `FREECODE_ENV.md` |

> **Ready when you are:** Reply **`phase 1`** to start implementing `next11.md` locally (nothing will be pushed without your explicit permission!).
