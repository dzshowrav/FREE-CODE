# FREE-CODE `next19.md` — Double-Layer Sidebar + Unified "Login with GitHub" System

> **Goal:** Replace the rolling bottom shutter in `SessionDrawer` with a crisp **VS Code-style double-layered sidebar** (Activity Rail + Contextual Panel), and ship a **single, unified, zero-leak GitHub system** where **Frontend UI**, **Backend API**, **AI Tools**, **`git`**, and **`gh` CLI** share **one live-synced authentication & state source** with real **"Login with GitHub" (OAuth Device Flow)** plus bidirectional terminal sync.

> **Prerequisite Checkpoint:** Ship the verified `next18.md` (`v1.0.52` In-App Self-Updater) working tree first so `next19.md` starts from a clean `main`.

---

## 1. Architecture Overview

```mermaid
flowchart LR
  subgraph Auth["Single Source of Truth"]
    V["github-auth.json (0600) + Android ApiKeyVault"]
    GH["~/.config/gh/hosts.yml Watcher"]
    GH <-->|"Bidirectional Mirror"| V
  end

  subgraph Entry["Login Paths"]
    DF["Continue with GitHub (OAuth Device Flow)"]
    PAT["Fine-Grained PAT"]
    IMP["Import from terminal gh"]
    DF --> V
    PAT --> V
    IMP --> V
  end

  V --> API["freecode-github.ts + freecode-git.ts"]
  V --> CRED["freecode-git-cred helper (git push/pull/clone)"]
  V --> ENV["GH_TOKEN injection (freecode-shell / freecode-vterm)"]

  API -->|"REST /api/experimental/github/*"| UI["Double-Layer Sidebar: GitHub Panel"]
  API -->|"Same service (zero raw token exposure)"| AI["Permission-Gated AI GitHub Tools"]

  API -->|"SSE: freecode.github.updated"| UI
  API -->|"SSE: freecode.github.updated"| AI
```

---

## 2. Security, Sync & Ergonomics Guarantees

- **Zero `client_secret` in APK:** Primary login uses **GitHub OAuth Device Flow** (`POST https://github.com/login/device/code` + `POST https://github.com/login/oauth/access_token`) with only a public **`client_id`** (`BuildConfig.GITHUB_OAUTH_CLIENT_ID` or optional user-supplied override).
- **Zero Token Leakage:**
  - Tokens live **only** inside `~/.config/opencode/github-auth.json` (`0600` atomic temp-write + rename) mirrored into Android `ApiKeyVault` (`EncryptedSharedPreferences`).
  - Never written to `localStorage`, `.git/config`, chat messages, memory DB, logs, or AI tool outputs.
  - Redacted from all error strings before returning to WebView or AI.
- **True Bidirectional Auth Sync:**
  - **Frontend → Backend/Terminal:** Logging in or signing out from the app updates the vault, `freecode-git-cred`, `git config --global user.name/user.email`, `GH_TOKEN`, and emits `freecode.github.updated`.
  - **Backend/Terminal → Frontend:** Running `gh auth login` / `gh auth logout` inside the terminal is auto-detected by a debounced watcher on `~/.config/gh/hosts.yml` (plus on app focus / refresh) and mirrored into the vault + SSE, updating the Sidebar avatar, username, and repos with **zero manual reload**.
- **Token Expiry / Revocation (`401`):** Immediately sets `status: "needs_reauth"`, emits `freecode.github.updated`, and displays a 1-tap `Reconnect GitHub` banner inside the GitHub panel + informs AI tools.
- **Workspace-Aware Repo Resolution:** Every endpoint honors `x-opencode-directory` and parses `.git/config` / `git remote get-url origin` (`https://`, `git@github.com:`, `ssh://git@github.com/`) to auto-switch `owner/repo` whenever the user switches workspace roots.
- **Rate-Limit & Battery Safe:**
  - GitHub REST API (`X-GitHub-Api-Version: 2022-11-28`) uses in-memory **`ETag` / `If-None-Match`** (`304 Not Modified` costs **0** quota).
  - Polling runs **only** while the GitHub panel or CI tab is visible, or on explicit refresh.
- **Strict Permission Matrix (`next15.md` alignment):**
  - `Read Only`: read status/diff/log/repos/PRs/issues/CI runs/logs/releases only.
  - `Ask` (default): reads are free; writes (`stage`, `commit`, `push`, `pull`, `branch`, `pr_create`, `issue_create`, `ci_rerun`, `release_create`) route through **`ComposerActionDock`**.
  - `Full`: all allowed, with an explicit confirm guard on destructive operations (`force-push`, `discard`, `delete branch`, `merge PR`, `close PR`).

---

## 3. Double-Layer Sidebar UX Spec (VS Code Style)

Replaces `shutterOpen` rolling bottom accordion in `SessionDrawer.tsx` completely.

### Dimensions
- **Phone (`360px` wide):** Drawer `86vw` (`~310px`) → **`44px` Activity Rail** + **`~266px` Contextual Panel**.
- **Tablet / Desktop (`md:`+):** Persistent **`48px` Activity Rail** + **`260px` Contextual Panel** (collapsible to rail-only `48px` or hidden).
- **Touch targets:** Minimum `40×40px` icons, active left `--fc-accent` indicator bar (`3px`), soft `--fc-accent-soft` highlight, `triggerHaptic("tick")` on rail switch.

### Activity Rail Items (Layer 1)
| Slot | Icon / Panel | Live Badge |
|---|---|---|
| Top 1 | **Chats** (Sessions, search, rename, delete, new) | Running dot / pending prompt dot |
| Top 2 | **Files** (Workspace tree, open/preview, active diffs) | — |
| Top 3 | **GitHub** (Source Control + PRs + Issues + CI + Repos) | Uncommitted file count pill + CI fail dot |
| Top 4 | **Hub** (Tools, MCP, Skills, Plugins, Agents, Marketplace) | — |
| Top 5 | **Terminal** (Opens `TerminalDrawer` directly) | Active shell dot |
| Top 6 | **Studio** (Artifacts, Presented Files, Media, Inspector) | — |
| Bottom 1 | **Security / Rules** (Credentials, Permissions, Instructions) | — |
| Bottom 2 | **Settings** (Opens Settings tab) | **`App Update` accent dot (`next18.md`)** |

---

## 4. Implementation Phases (6 Phases)

### Phase 1 — Double-Layer Sidebar Shell (Zero Rolling Shutter)
**Files:**
- New `frontend/src/components/sidebar/ActivityRail.tsx`
- New `frontend/src/components/sidebar/SidebarShell.tsx`
- Refactor `frontend/src/components/SessionDrawer.tsx` (remove `shutterOpen` accordion; keep full session search, rename, nested subagent threads, delete, and workspace switcher inside the `Chats` panel)
- New lightweight placeholder/bridge panels: `Files` (delegates to workspace browser/artifacts) and `GitHub` (shows connect CTA until Phase 2–5 land)
- Update `frontend/src/App.tsx`: persist active rail view in `localStorage("freecode:sidebar-view")`, wire live badges (`appUpdateDot`, `gitChangeCount`, `ciFailed`, `activeShellCount`), preserve mobile drawer swipe/scrim/back-button handling.

**Done when:**
- Rolling bottom shutter is completely gone.
- Every tool previously hidden inside the shutter is 1-tap reachable from the Activity Rail.
- Mobile (`360px`) & tablet/desktop layouts fit cleanly with zero horizontal overflow or clipping.

---

### Phase 2 — Unified GitHub Auth Vault, Device Flow OAuth & Bidirectional `gh` Sync
**Files:**
- New `opencode-runtime/src/freecode-github-auth.ts`:
  - Private `0600` store `~/.config/opencode/github-auth.json` supporting active account + multi-account list (`id`, `login`, `name`, `email`, `avatarUrl`, `scopes`, `source: "device" | "pat" | "gh-cli"`, `status: "connected" | "needs_reauth"`, `updatedAt`; token stored only in vault field, stripped from public API responses!).
  - **OAuth Device Flow endpoints:**
    - `POST /api/experimental/github/auth/device/start` → calls `https://github.com/login/device/code` with scopes `repo workflow read:user user:email read:org`; returns `{ userCode, verificationUri, expiresIn, interval, flowId }`.
    - `GET /api/experimental/github/auth/device/status?flowId=...` → polls token state safely (handles `authorization_pending`, `slow_down`, `expired_token`, `access_denied`).
    - `POST /api/experimental/github/auth/device/cancel`.
  - **PAT & Import endpoints:**
    - `POST /api/experimental/github/auth/pat` (validates against `/user` + reads `X-OAuth-Scopes`).
    - `POST /api/experimental/github/auth/import-gh` (imports from `~/.config/gh/hosts.yml` / `gh auth token`).
    - `GET /api/experimental/github/auth/status` (never exposes raw token!).
    - `POST /api/experimental/github/auth/switch` (multi-account switch).
    - `POST /api/experimental/github/auth/logout` (clears vault, optional `gh auth logout`, emits SSE).
    - `GET /api/experimental/github/auth/cred` (loopback-only `127.0.0.1` + gateway auth token for `freecode-git-cred`).
  - **Reverse watcher:** debounced `fs.watch` on `~/.config/gh/hosts.yml` & `~/.config/opencode/github-auth.json` + startup sync → mirrors terminal `gh auth login` / `gh auth logout` into vault & emits `freecode.github.updated`.
  - **Git auto-setup:** configures `user.name` & `user.email` (prefers GitHub noreply email when private) on login without clobbering explicit repo-local overrides.
- Update `app/src/main/java/dev/freecode/app/core/BootstrapManager.kt`:
  - Provision `$PREFIX/bin/freecode-git-cred` POSIX helper reading credentials from loopback `/api/experimental/github/auth/cred` (zero plaintext token on disk!).
  - Configure `git config --global credential.helper "!$PREFIX/bin/freecode-git-cred"` cleanly.
  - Inject `GH_TOKEN` safely inside `freecode-shell` / `freecode-vterm` when opted in (or rely on synced `hosts.yml` / `freecode-git-cred`).
- Update `app/src/main/java/dev/freecode/app/bridge/FreeCodeBridge.kt` & `app/build.gradle`:
  - Optional `GITHUB_OAUTH_CLIENT_ID` `BuildConfig` field (from env/secret, empty safe fallback to user-configured ID or PAT/gh import).
  - Sync sanitized account metadata + encrypted token mirror with `ApiKeyVault`.
- New `frontend/src/components/github/GitHubAuthCard.tsx`:
  - Primary **`Continue with GitHub`** CTA → crisp 8-char code card (`ABCD-1234`), **`Copy & Open GitHub`**, live polling spinner, `Cancel`.
  - Compact secondary links: **`Import from terminal gh`**, **`Use PAT`** (eye toggle + scope pills), optional **`Custom OAuth Client ID`**.
  - Connected state: avatar, `@username`, scopes pills, account switcher, `Sign out`, `Reconnect` banner on `needs_reauth`.

**Done when:**
- Device Flow login, PAT login, terminal `gh auth login` reverse-sync, and logout from either side all sync across UI, backend, `git`, and `gh` with zero manual reload.
- Raw token never appears in `localStorage`, `.git/config`, logs, or API responses.

---

### Phase 3 — Local Git Backend + Manual `Changes` / `History` / `Branch` UI
**Files:**
- New `opencode-runtime/src/freecode-git.ts` (safe `execFile("git", [...])` — zero shell injection!):
  - `GET /api/experimental/git/status` (branch, ahead/behind, staged, unstaged, untracked, conflicts, `isRepo`, `remoteUrl`, `ownerRepo`)
  - `GET /api/experimental/git/diff?path=...&staged=0|1` (unified diff with bounded max bytes)
  - `POST /api/experimental/git/stage` / `unstage` / `discard`
  - `POST /api/experimental/git/commit` (validates message + `user.name`/`email`)
  - `POST /api/experimental/git/commit-message` (**`✨ AI Write`** — generates concise conventional commit message from staged diff using active model or deterministic fallback)
  - `POST /api/experimental/git/pull` / `push` (handles upstream `-u origin <branch>` automatically; blocks `--force` unless `confirmForce: true`)
  - `GET /api/experimental/git/log?limit=40`
  - `POST /api/experimental/git/branch/create` / `delete` / `merge` (extends existing `/branches` & `/checkout`)
  - `GET /api/experimental/git/stash` / `POST /api/experimental/git/stash/{save,pop,drop}`
  - `POST /api/experimental/git/init` (one-tap init for non-git workspaces!)
  - Emits `freecode.github.updated` after every mutating op.
- New `frontend/src/components/github/SourceControlTab.tsx` & `HistoryTab.tsx`:
  - Staged / Unstaged / Untracked collapsible groups with `+` / `-` / `↩` icons and inline diff preview modal.
  - Commit input box with **`✨ AI Write`** button, `Commit`, `Pull ↓`, `Push ↑` (with ahead/behind badge).
  - Branch picker, create/checkout/delete, stash controls, and commit log list.
  - Non-git folder shows friendly **`Initialize Git Repository`** button (no scary errors).

**Done when:**
- Every local Git workflow works cleanly from the Sidebar on phone & tablet without touching terminal.
- Live file change count shows on the Activity Rail `GitHub` icon.

---

### Phase 4 — Remote GitHub REST Backend + Live SSE (`freecode.github.updated`)
**Files:**
- New `opencode-runtime/src/freecode-github.ts`:
  - Shared GitHub REST client (`2022-11-28`, ETag `304` LRU cache, safe pagination, `401` → `needs_reauth`, `403/429` rate-limit header parsing).
  - **Repos:** `GET /repos`, `POST /repos` (create), `POST /repos/clone` (reuses `startGitCloneJob` progress!).
  - **Pull Requests:** `GET /prs`, `GET /prs/:num`, `GET /prs/:num/files`, `POST /prs`, `POST /prs/:num/comment`, `POST /prs/:num/merge` (`merge|squash|rebase`), `POST /prs/:num/close`.
  - **Issues:** `GET /issues`, `GET /issues/:num`, `POST /issues`, `POST /issues/:num/comment`, `PATCH /issues/:num` (`open|closed`, labels).
  - **Actions (CI/CD):** `GET /ci/runs`, `GET /ci/runs/:id/jobs`, `GET /ci/jobs/:id/logs` (sanitized + truncated tail), `POST /ci/runs/:id/rerun`, `POST /ci/runs/:id/cancel`, `POST /ci/workflows/:id/dispatch`.
  - **Releases:** `GET /releases`, `POST /releases` (auto-generates `## What's Changed` changelog from commits since previous tag!).
- Wire all routes inside `opencode-runtime/src/freecode-extensions.ts`.
- Add `"freecode.github.updated"` to `CORE_SSE_EVENTS` (both `freecode-extensions.ts` & `frontend/src/sync/opencodeEvents.ts`) and add typed methods in `frontend/src/api/opencodeClient.ts`.

**Done when:**
- All remote GitHub endpoints work with workspace `origin` auto-detection, ETag caching, redaction, and live SSE broadcast.

---

### Phase 5 — Manual GitHub UI Tabs + 1-Tap AI Shortcuts
**Files:**
- New `frontend/src/components/github/GitHubPanel.tsx`:
  - Header: `@username` avatar chip + detected `owner/repo` pill + manual refresh + auth popover.
  - Swipe-safe horizontal sub-tabs (`fc-scroll-x`): **`Changes` | `History` | `PRs` | `Issues` | `CI` | `Repos`**.
- New lightweight tab components:
  - `PullRequestsTab.tsx` (list, filter open/closed, view diff/checks/comments, create PR, merge/close, **`Ask AI to review`** 1-tap button)
  - `IssuesTab.tsx` (list/search/filter, create issue, comment, close/reopen, **`Ask AI to solve`** 1-tap button)
  - `ActionsCiTab.tsx` (live workflow runs with pass/fail/running dots, expandable job log viewer, `Re-run`, `Cancel`, **`Ask AI to fix failure`** 1-tap button sending failed log tail into chat composer!)
  - `ReposTab.tsx` (search my repos, clone into workspace, create repo, open in GitHub)
- Update `App.tsx`: listen to `freecode.github.updated` SSE and refresh active sub-tab + Activity Rail badges (`gitChangeCount`, `ciFailed`) instantaneously with zero reload.

**Done when:**
- User can manage local Git, PRs, Issues, CI logs/reruns, and Repos completely inside the double-layer sidebar, and jump to AI with 1 tap on any CI failure / PR / issue.

---

### Phase 6 — Permission-Gated AI GitHub Tools, Full Tests & Verification
**Files:**
- Register clean native AI tools / plugin endpoints backed **directly** by `freecode-git.ts` + `freecode-github.ts`:
  - **Read tools (`Read Only` allowed):** `github_auth_status`, `git_status`, `git_diff`, `git_log`, `github_repos`, `github_pr_list`, `github_pr_get`, `github_issue_list`, `github_ci_runs`, `github_ci_logs`, `github_releases`.
  - **Write tools (`Ask` gated via `ComposerActionDock`):** `git_stage`, `git_commit`, `git_push`, `git_pull`, `git_branch`, `github_pr_create`, `github_pr_comment`, `github_issue_create`, `github_issue_comment`, `github_ci_rerun`, `github_release_create`.
  - **Destructive tools (extra confirm guard):** `git_discard`, `git_force_push`, `git_branch_delete`, `github_pr_merge`, `github_pr_close`.
- Enforce strict redaction & zero raw token leakage in tool responses.
- Update `FREECODE_ENV.md` template (`BootstrapManager.kt`) so AI knows the unified GitHub connection & available tools.
- **Tests:**
  - `opencode-runtime/tests/github-auth-and-git.test.ts` (vault `0600`, token redaction, Device Flow state machine, `hosts.yml` reverse import, `execFile` injection safety, remote `owner/repo` parser, ETag `304` cache).
  - `frontend/src/test/ui.test.tsx` (Double-Layer Sidebar rail switching, zero rolling shutter, `GitHubAuthCard` Device Flow/PAT/gh import states, `SourceControlTab`, `ActionsCiTab`, `PullRequestsTab`, `IssuesTab`, zero native stock chrome).
  - Kotlin test for `freecode-git-cred` provisioning & `ApiKeyVault` sync.
  - Full Vitest + Vite build + Bun tests + GitHub Actions CI verification (phone + tablet emulators).

---

## 5. Open Setup Prerequisite (One-Time)
- Create one free **GitHub OAuth App** (*Settings → Developer settings → OAuth Apps → New OAuth App*):
  - Check **Enable Device Flow**
  - Copy the public **`Client ID`** (no `client_secret` needed!) and add it as GitHub Actions secret / env `GITHUB_OAUTH_CLIENT_ID`.
- Until a `Client ID` is configured, **`Import from terminal gh`** and **`Use PAT`** work immediately out-of-the-box, and the user can also paste a custom `Client ID` inside `GitHubAuthCard`.

---

## 6. Success Criteria
1. Double-layer VS Code-style sidebar replaces the rolling shutter cleanly on both phone and tablet.
2. One GitHub login (via **Continue with GitHub** Device Flow, PAT, or terminal `gh auth login`) works everywhere: Frontend UI, Backend API, AI Tools, `git push/pull/clone`, and `gh` CLI.
3. Zero manual reloads: AI actions reflect live in Sidebar UI, manual UI actions reflect live for AI, and terminal `gh auth login`/`logout` reflects live in UI via `freecode.github.updated`.
4. Zero plaintext tokens in `localStorage`, `.git/config`, chat prompts, or logs.
5. `Read Only` / `Ask` / `Full` permission matrix strictly enforced across every AI Git/GitHub action.
