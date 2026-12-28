# FREE-CODE — Next12: Screenshot-3 Bash Terminal UI/UX & Clean `ls` (`Name → Size → Date`)

> Status: **COMPLETE (local, unpushed — Phases 1–6 verified locally).**  
> Based on repo inspection at HEAD `7acc99a` (+ local uncommitted `next11.md` Virtual-Termux & `ChatThread` popover work).  
> Rule: **Do NOT edit `opencode/` submodule. Do NOT commit/tag/push without explicit user permission.**

---

## 1. Visual Target (Exact Specification)

### Prompt — Screenshot 3 style (`bash` only, zero zsh / oh-my-zsh / powerlevel10k)
```text
┌─  ~/Termux-zsh                                     ✓
├─   master ! ?
└─> █
```
- **Line 1 left pill:** Folder icon + smart shortened path (e.g. `~/Termux-zsh`, or `/storage/emulated/0/D/gbazar-laravel`).
- **Line 1 right pill:** Green `✓` when last command exit code is `0`, red `✗` when non-zero.
- **Line 2 left pill (Git repo only):** Git icon + branch name (`master` / `main`) + `!` (staged/modified) + `?` (untracked). Hidden outside Git repos.
- **Last line:** Thin connector `└─` + green `>` cursor.
- **Explicitly excluded:** NO battery (`59%`), NO greeting (`hi, :)`), NO clock (`12:44:15 PM`).

### `ls` / `la` / `ll` Output — Exact `Name → Size → Date` Order
```text
  .cache/                  3.4 KB   Sep 13 22:55
  .config/                 3.4 KB   Sep 13 22:58
  .bash_history            138 B    Sep 13 22:55
  .zshrc                   1.5 KB   Sep 13 23:22
```
- **Hidden:** BOTH permission strings (`drwx------`, `drwxr-xr-x`, `.rw-------`) **AND** owner/group (`u0_a2886 u0_a2886`).
- **Kept:** File/folder Nerd Font icon, color, trailing `/` on folders, exact filename, human-readable size (`138 B`, `3.4 KB`, `12.5 MB`), and date/time (`Sep 13 22:55`).
- **Column order:** Strictly **Name (with icon) → Size → Date**.

---

## 2. Repo Ground Truth & Hard Invariants

- Current prompt in BOTH modes is plain `export PS1='freecode:\w \$ '`:
  - `native-fast`: `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt:1991`
  - `virtual-termux`: `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt:2204` (`freecode-vterm.bashrc`)
- Current terminal font is `Roboto Mono` only:
  - `frontend/src/styles/tokens.css:12-13` (`roboto_mono.ttf`)
  - `frontend/src/components/TerminalDrawer.tsx:511` (`fontFamily: '"Roboto Mono", ui-monospace, monospace'`)
  - **Existing test guard:** `frontend/src/test/ui.test.tsx:1312` asserts `tokensCss` contains `font-family: "Roboto Mono"`. **Keep `Roboto Mono` intact; add Nerd Font alongside it.**
- Existing bidirectional preference/runtime pattern to reuse:
  - `TerminalPreferences` in `frontend/src/components/TerminalDrawer.tsx:36`
  - `nativeBridge.saveTerminalPreferences` in `frontend/src/bridge/nativeBridge.ts:179` → `FreeCodeBridge.kt:615`
  - Runtime mode state pattern in `opencode-runtime/src/freecode-runtime-mode.ts` + routes in `opencode-runtime/src/freecode-extensions.ts` + client methods in `frontend/src/api/opencodeClient.ts`
- **Hard invariants:**
  1. Shell stays **`bash`**.
  2. Interactive-only aliases/wrappers (`case $- in *i*)`); pipes (`la | grep ...`), scripts, `command ls`, and AI non-interactive subshells stay **100% raw**.
  3. Zero silent filename truncation on narrow phone widths (`~50–61 cols`).
  4. **Bidirectional 100% full-sync:** Changing style/font/clean-ls from `TerminalDrawer`, `SettingsScreen`, or backend API persists to `~/.config/opencode/terminal-style.json` + Android `SharedPreferences`, emits live SSE event `"freecode.terminal.style.updated"`, updates the UI with zero reload, and is live-read by `freecode-prompt.sh` / `freecode-ls` on the next command in already-open shells.
  5. Keep `opencode/` submodule untouched; keep ASCII fallback when Nerd Font or `NO_COLOR` is active.

---

## 3. Architecture Overview

```text
TerminalDrawer / SettingsScreen
        │  (custom DZ Ember controls, zero native dialogs)
        ├──► nativeBridge.saveTerminalPreferences() ──► FreeCodeBridge.kt (SharedPreferences)
        └──► PUT /api/experimental/terminal/style   ──► freecode-extensions.ts
                                                            │
                                                            ├─► writes ~/.config/opencode/terminal-style.json (atomic tmp+rename)
                                                            └─► emits SSE "freecode.terminal.style.updated"
                                                                        │
Existing bash PTYs (native-fast & virtual-termux) ◄─────────────────────┘ (live-reads JSON/env file on next Enter!)
        ├── source $PREFIX/etc/freecode-prompt.sh
        │       ├── Smart path truncation + Git (!, ?) + right-aligned ✓/✗
        │       └── Safe \[ ... \] ANSI escapes + Powerline/ASCII fallback
        └── interactive aliases (ls / la / ll) ──► $PREFIX/bin/freecode-ls
                ├── if `lsd` installed: `lsd --blocks name,size,date --icon=always --color=always`
                └── else zero-dep `awk` renderer over `ls -lhA --time-style='+%b %d %H:%M'`
```

---

## 4. Implementation Phases (6 Phases)

### Phase 1 — Shared Screenshot-3 Bash Prompt (`freecode-prompt.sh`)
- **Files:** `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
- **Build:**
  - Add `ensureFreecodePrompt(prefixDir, homeDir)` generating `$PREFIX/etc/freecode-prompt.sh` (single source of truth).
  - Source `$PREFIX/etc/freecode-prompt.sh` in **both** `freecode.bashrc` (`native-fast`) and `freecode-vterm.bashrc` (`virtual-termux`) — replacing the plain `PS1='freecode:\w \$ '`.
  - Keep startup banner minimal/clean so Screenshot-3 prompt shines immediately.
  - Inside `PROMPT_COMMAND`:
    - Capture `local _fc_rc=$?` **first** before any helper runs.
    - Read live toggles from `$HOME/.config/opencode/terminal-style.json` (lightweight pure-bash grep/match, ~0.5ms, fallback to env vars) so **already-open shells update on next Enter without restart**.
    - If `promptStyle == "classic"`: emit classic `freecode:\w \$ `.
    - If `promptStyle == "powerline"`:
      - Smart-shorten `$PWD`: replace `$HOME` with `~`, abbreviate middle segments when length > `COLUMNS - 14` (e.g. `/storage/emulated/0/D/gbazar-laravel`).
      - Fast Git check: `git --no-optional-locks status --porcelain -b 2>/dev/null` only when inside a git work tree (skip cleanly outside repos). Show branch + `!` (modified/staged/deleted) + `?` (untracked).
      - Compute visible left width (without ANSI escapes) vs `${COLUMNS:-60}` and pad exact spaces so green `✓` (`rc=0`) or red `✗` (`rc!=0`) aligns flush right on Line 1.
      - Use Nerd Font glyphs (`\ue0b0`, `\ue0b2`, `\uf07b`, `\uf09b`/`\ue0a0`) when `nerdFontIcons=true`, or clean ASCII (`>`, `[D]`, `git:`) when `nerdFontIcons=false`.
      - Wrap every non-printing ANSI escape in `\[ ... \]` so `↑` history, `Ctrl+R`, and line wrap never glitch.
      - Respect `NO_COLOR`.
  - Also map `/data/data/com.termux/files/home` cleanly in `virtual-termux` so `~` works identically in both modes.
- **Done when:** Both `native-fast` and `virtual-termux` render exact Screenshot-3 layout in bash with accurate exit status, smart path truncation, and Git `!`/`?` indicators.

### Phase 2 — Clean `ls` / `la` / `ll` (`freecode-ls`, `Name → Size → Date`)
- **Files:** `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`
- **Build:**
  - Generate executable `$PREFIX/bin/freecode-ls` (`0755`).
  - **Only bind aliases/functions inside `case "$-" in *i*)`** in `freecode-prompt.sh`:
    - `la` → `freecode-ls --all`
    - `ll` → `freecode-ls`
    - `ls` → icon+color grid (or `freecode-ls --grid`), falling back to `command ls --color=auto` when stdout is **not** a TTY (`[ ! -t 1 ]`) or `hidePermsAndOwner=false`.
  - `freecode-ls` logic:
    1. If stdout is not a TTY (`[ ! -t 1 ]`) OR `hidePermsAndOwner=false`, `exec command ls "$@"`.
    2. If `lsd` is installed → `exec lsd --blocks name,size,date --group-dirs=first --icon="$_icon" --color=always "$@"`.
    3. **Default zero-dependency renderer** (`ls -lhA --group-directories-first --time-style='+%b %d %H:%M'` piped to `awk`):
       - Drops permissions (`drwx------`, `drwxr-xr-x`, `.rw-------`), link count, and owner/group (`u0_a2886 u0_a2886`).
       - Parses filename **safely with spaces** and handles symlinks (`name -> target`) cleanly.
       - Formats human size cleanly (`138` → `138 B`, `3.4K` → `3.4 KB`, `12M` → `12 MB`, `1.2G` → `1.2 GB`).
       - Applies extension/type Nerd Font icon (folder, config/json/yml, js/ts/tsx, php, py, kt/java, md, lock/env, archive, image, executable, symlink, generic file) when `nerdFontIcons=true`.
       - Colors: directories blue + `/`, executables green, symlinks cyan, archives/images distinct, normal files crisp light foreground.
       - **Mobile width safety (`COLUMNS`):** `nameWidth = max(18, COLUMNS - 24)`. Short names sit on one aligned line (`<icon> <name>   <size>   <date>`); long names print in full on line 1 (never silently truncated!) with indented right-aligned `<size>   <date>` on line 2.
       - Grid mode (`--grid` for plain `ls`): colorful multi-column icon + filename (`/` on dirs), zero `drwx`/owner.
- **Done when:** Running `la` prints exact `Name → Size → Date` with zero `drwx` and zero `u0_a2886`; running `la | head` or `command ls -la` emits raw standard `ls`.

### Phase 3 — Compact Nerd Font Bundle & xterm Wiring
- **Files:**
  - `frontend/src/assets/fonts/freecode_nerd_mono.ttf` (or `.woff2` — **DECIDED: Full single-weight Regular Nerd Font** (~1.5–2.5 MB, all 10k+ icons including Powerline, Devicons, Octicons, Codicons, FA so future `lsd`/`eza`/`nvim`/`starship`/`lazygit` never show `□` boxes); document exact license & source URL/SHA-256)
  - `frontend/src/styles/tokens.css`
  - `frontend/src/components/TerminalDrawer.tsx`
- **Build:**
  - Keep existing `Roboto Mono` `@font-face` untouched (preserves `ui.test.tsx:1312` guard).
  - Add `@font-face { font-family: "FreeCodeNerdMono"; src: url(...) format(...); font-display: swap; }`.
  - In `TerminalDrawer.tsx`:
    - Choose `fontFamily` dynamically from `prefs.nerdFontIcons`:
      - `true`: `'"FreeCodeNerdMono", "Roboto Mono", ui-monospace, monospace'`
      - `false`: `'"Roboto Mono", ui-monospace, monospace'`
    - Trigger `document.fonts?.load(...)` before initial `fitAddon.fit()` and whenever `nerdFontIcons` toggles, so glyph metrics stay crisp and no tofu `□` boxes flash.
- **Done when:** Powerline arrows, folder/file/git icons, and `✓`/`✗` render crisply in xterm.js on WebView with no broken box glyphs and existing `Roboto Mono` guard stays green.

### Phase 4 — Bidirectional 100% Live Sync (Config + Bridge + Runtime API + SSE)
- **Files:**
  - **New:** `opencode-runtime/src/freecode-terminal-style.ts` (mirrors `freecode-runtime-mode.ts` pattern)
  - `opencode-runtime/src/freecode-core-mcp.ts` (add `"freecode.terminal.style.updated"` to `CORE_SSE_EVENTS`)
  - `opencode-runtime/src/freecode-extensions.ts` (add `GET` & `PUT /api/experimental/terminal/style`)
  - `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt` (read/write `~/.config/opencode/terminal-style.json` + export `FREECODE_PROMPT_STYLE`, `FREECODE_NERD_ICONS`, `FREECODE_LS_CLEAN` in `OpencodeAgentService.kt` env)
  - `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt` (sync `promptStyle`, `nerdFontIcons`, `cleanLs` fields in `saveTerminalPreferences` to `~/.config/opencode/terminal-style.json`)
  - `frontend/src/api/opencodeClient.ts` (add `getTerminalStyle()` / `setTerminalStyle()`)
  - `frontend/src/App.tsx` (listen for `"freecode.terminal.style.updated"` SSE event → dispatch `"freecode:terminal-prefs-changed"` + update shared state)
- **Schema (`~/.config/opencode/terminal-style.json`):**
  ```json
  {
    "version": 1,
    "promptStyle": "powerline",
    "nerdFontIcons": true,
    "cleanLs": true,
    "lsColumnOrder": "name-size-date",
    "updatedAt": 0
  }
  ```
- **Atomic writes:** `tmp` file + rename on both Kotlin and Node sides so bash never reads a half-written JSON.
- **Done when:** Updating via API, Android bridge, `TerminalDrawer`, or `SettingsScreen` dynamically updates all other surfaces + live SSE + next bash prompt with zero manual reload.

### Phase 5 — Custom DZ Ember Controls (`TerminalDrawer.tsx` & `SettingsScreen.tsx`)
- **Files:**
  - `frontend/src/components/TerminalDrawer.tsx`
  - `frontend/src/components/SettingsScreen.tsx`
- **Build:**
  - Extend `TerminalPreferences` with:
    - `promptStyle: "powerline" | "classic"` (default `"powerline"`)
    - `nerdFontIcons: boolean` (default `true`)
    - `cleanLs: boolean` (default `true`)
  - Inside `TerminalDrawer` Settings sheet: add a clean custom **Prompt & Listing** section (zero native `<select>` or dialogs):
    - Pill switcher: **`Powerline` / `Classic`**
    - Toggle: **`Nerd Font Icons`**
    - Toggle: **`Clean ls (hide drwx & owner)`**
    - Subtle preview line showing live mini example (e.g. `.cache/   3.4 KB   Sep 13 22:55` vs raw).
  - Inside `SettingsScreen.tsx`: mirror the same controls via `getTerminalStyle()` / `setTerminalStyle()` so both entry points stay 100% synced.
  - On toggle: call `nativeBridge.saveTerminalPreferences(...)` **AND** `opencodeClient.setTerminalStyle(...)` (optimistic + rollback toast on failure).
- **Done when:** Toggling from either screen instantly switches xterm font, updates the opposite screen via SSE, and changes the next bash prompt & `la` output immediately.

### Phase 6 — Tests, Verification & On-Device Checklist
- **Files:**
  - `app/src/test/java/dev/freecode/app/BootstrapManagerUnitTest.kt`
  - `frontend/src/test/ui.test.tsx`
- **Automated Checks (local):**
  1. **Kotlin unit tests (add to `BootstrapManagerUnitTest.kt`):**
     - `ensureFreecodePrompt` creates `$PREFIX/etc/freecode-prompt.sh` containing `\[ ... \]`, smart path shortening, `git --no-optional-locks`, `✓`/`✗`, and is sourced by **both** `freecode.bashrc` and `freecode-vterm.bashrc`.
     - `ensureFreecodeLs` creates executable `freecode-ls` supporting `lsd --blocks name,size,date` and `awk` fallback hiding `drwx` & owner while keeping `Name → Size → Date`.
     - `terminal-style.json` atomic read/write preserves valid defaults.
  2. **Direct bash/awk smoke test (run locally via `bash`):**
     - Non-git folder vs git clean / dirty (`!`) / untracked (`?`).
     - Exit code `0` (`✓`) vs exit code `1` (`✗`).
     - `la` on fixture directory containing: folder, hidden file, space-named file, very long filename, executable, symlink → assert **zero `drwx`**, **zero owner/UID**, **exact `Name → Size → Date` order**, **full long filename preserved**.
     - Non-TTY pipe test (`freecode-ls | cat`) → assert raw standard `ls` pass-through.
     - Narrow `COLUMNS=50` test → assert aligned output with zero truncation.
  3. **Vitest (`ui.test.tsx`):**
     - Existing `Roboto Mono` CSS guard stays green.
     - `FreeCodeNerdMono` `@font-face` present + `TerminalDrawer` toggles font family when `nerdFontIcons` changes.
     - `Powerline`/`Classic`, `Nerd Font Icons`, and `Clean ls` controls sync across `TerminalDrawer`, `SettingsScreen`, and `freecode.terminal.style.updated` SSE event.
     - Full `node node_modules/vitest/vitest.mjs run` passes.
  4. **Vite build:** `node node_modules/vite/bin/vite.js build` passes.
  5. **Submodule check:** `git status` confirms `opencode/` untouched.
- **On-Device / CI Checks (only after user explicitly approves `push`):**
  - GitHub Actions CI: `testDebugUnitTest`, `tsc --noEmit`, signed APK build, Phone + Tablet emulator tests.
  - Real phone check (both `Virtual Termux` & `Native Fast`):
    - Screenshot-3 prompt renders cleanly with crisp icons (zero `□` boxes).
    - `la` shows `.cache/                  3.4 KB   Sep 13 22:55` (zero `drwx`, zero `u0_a2886`).
    - Keyboard open / rotate / narrow width keeps `✓`/`✗` and size/date aligned.
    - `↑` history & `Ctrl+R` cursor movement stay perfectly accurate.
    - Toggling `Classic` ↔ `Powerline`, `Nerd Font Icons`, and `Clean ls` takes effect on next Enter with zero restart.

---

## 5. Out of Scope / Honest Notes
- Switching shell to `zsh` / `oh-my-zsh` / `powerlevel10k` is intentionally excluded (user wants pure `bash`).
- Battery percentage (`59%`), greeting (`hi, :)`), and clock (`12:44:15 PM`) are intentionally excluded (Screenshot 3 design only).
- **Font decision locked:** Full single-weight Regular Nerd Font (~1.5–2.5 MB). Document exact license & source URL/SHA-256 in Phase 3.
- Do not assume `lsd` is pre-installed — built-in `awk` renderer guarantees identical `Name → Size → Date` UX offline from first boot.
