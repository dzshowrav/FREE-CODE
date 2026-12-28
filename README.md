<div align="center">

<br />

<img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" width="80" height="80" alt="FREE-CODE Logo" />

# FREE-CODE

**Experience liftoff — right from your Android device.**

An autonomous, local-first AI coding IDE for Android with a **VS Code-style double-layer sidebar**, **dual Linux runtime**, and **unified GitHub & AI agent engine**.

<br />

<p>
  <a href="https://github.com/dzshowrav/FREE-CODE/releases/latest">
    <img src="https://img.shields.io/github/v/release/dzshowrav/FREE-CODE?style=flat-square&color=E86A2C&labelColor=111113&logo=android&logoColor=white&label=release" alt="Latest Release" />
  </a>
  <a href="https://github.com/dzshowrav/FREE-CODE/actions/workflows/build-apk.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/dzshowrav/FREE-CODE/build-apk.yml?style=flat-square&color=22C55E&labelColor=111113&logo=githubactions&logoColor=white&label=ci" alt="CI Status" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-GPLv3-3B82F6?style=flat-square&labelColor=111113&logo=gnu&logoColor=white" alt="License GPLv3" />
  </a>
  <a href="https://github.com/dzshowrav/FREE-CODE/stargazers">
    <img src="https://img.shields.io/github/stars/dzshowrav/FREE-CODE?style=flat-square&color=F59E0B&labelColor=111113&logo=github&logoColor=white" alt="GitHub Stars" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Android-8.0%2B-18181B?style=flat-square&logo=android&logoColor=3DDC84" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/React-19-18181B?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-0%20errors-18181B?style=flat-square&logo=typescript&logoColor=3178C6" alt="TypeScript Clean" />
  <img src="https://img.shields.io/badge/Node%20%2B%20Bun-Runtime-18181B?style=flat-square&logo=bun&logoColor=FBF0DF" alt="Node and Bun" />
  <img src="https://img.shields.io/badge/Tests-74%20Vitest%20%7C%2012%20Bun-18181B?style=flat-square&logo=vitest&logoColor=6E9F18" alt="Tests Passing" />
</p>

<p>
  <a href="#highlights">Highlights</a> ·
  <a href="#github-system">GitHub</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#permissions">Permissions</a> ·
  <a href="#tech-stack">Stack</a> ·
  <a href="#build">Build</a> ·
  <a href="https://github.com/dzshowrav/FREE-CODE/releases/latest"><strong>Download APK</strong></a>
</p>

</div>

---

## Highlights

Built to run the entire agent loop, Linux sandbox, Git engine, and GitHub workflow **locally on your phone or tablet** — calm, tactile, and zero-noise.

### &#10024; Autonomous Agent Core
Powered by **OpenCode** under Node.js inside `$PREFIX`. Live SSE streaming, reasoning cards, inline diffs, slash commands, subagents, and a compact `ComposerActionDock` for approvals and questions.

### &#9703; Double-Layer Sidebar
A crisp **VS Code-style Activity Rail** (`44px` phone / `48px` tablet) with instant panel switching — no rolling bottom shutter. Live badges show running chats, pending prompts, Git changes, failing CI, and app updates.

### &#9889; Dual Linux Runtime
Switch live between **`native-fast`** (direct execution with hardened PHP, APT & shebang shims) and **`virtual-termux`** (isolated `proot` Termux namespace — zero conflict with Termux).

### &#128279; Unified GitHub System
**One login** shared by the Sidebar UI, 27 AI tools, `git`, and `gh` CLI. Supports **OAuth Device Flow**, PAT, multi-account switch, and live reverse sync from `~/.config/gh/hosts.yml`.

### &#129504; Zero-Token Memory
Persistent cross-session SQLite memory with proposals, undo history, and daily backups — plus on-demand `tool_search` and `ui_guide` loading to stay fast and token-lean.

### &#128260; In-App Self-Updater
Checks GitHub Releases (stable & pre-release) on launch, streams APKs with live speed/ETA, verifies **SHA-256 digests**, and renders release notes right inside the app.

---

## More Built-In Features

- **1-Tap Rail Navigation** — `Chats`, `Files`, `GitHub`, `Hub`, `Terminal`, `Studio`, `Security`, `Settings`
- **Zero Stock Chrome** — Custom accessible UI primitives (no native `<select>`, `<dialog>`, checkboxes, or browser alerts), enforced by automated DOM audits
- **Native Haptics** — `Off / Light / Medium / Strong` tactile feedback, live-synced via SSE
- **Capabilities Hub** — Manage Tools, MCP Servers (with Secrets Vault & auto `Repair`), Skills, Plugins, Agents & Marketplace
- **Studio & Artifacts** — `present_files` output cards, syntax-tinted diffs, Mermaid diagrams & `freecode-ui` blocks
- **Built-In Terminal** — `xterm.js` with Powerline/Classic prompt, Nerd Font icons & clean `ls`/`la`/`ll`
- **Workspace-Aware** — Root switching dynamically re-scopes chats, diffs, Git branch, `owner/repo`, and remote APIs
- **Multi-Provider AI** — Anthropic, OpenAI, Gemini, OpenRouter, DeepSeek, Groq, xAI, Mistral, NaraRouter & custom endpoints

---

## GitHub System

One swipe-safe **`GitHub`** panel with **6 tabs** and live bidirectional sync (`freecode.github.updated` SSE):

| Tab | What You Can Do |
| :--- | :--- |
| **Changes** | Stage/unstage/discard, diff preview, branches, stash, Pull/Push, non-git `Initialize` & **`AI Write`** commit msg |
| **History** | Recent commits with hash, subject, author & relative time |
| **PRs** | Filter, create, view changed files, comment, merge/close & **`Ask AI to review`** |
| **Issues** | Filter/search, create, labels, close/reopen & **`Ask AI to solve`** |
| **CI** | Live Actions runs, job logs, `Re-run`/`Cancel` & **`Ask AI to fix failure`** |
| **Repos** | Search, create public/private repo & 1-tap `Clone` with progress |

> **Zero `client_secret` in APK:** Primary **"Continue with GitHub"** login uses **OAuth Device Flow** (public `GITHUB_OAUTH_CLIENT_ID` only). **`Import from terminal gh`**, **`Use PAT`**, and custom **`OAuth ID`** work immediately without setup.

> **Quota & Battery Safe:** REST API (`2022-11-28`) uses per-account **ETag / `If-None-Match` LRU caching** (`304` = **0 quota**). Token expiry (`401`) switches straight to `needs_reauth` with a 1-tap **Reconnect** banner.

---

## Architecture

```text
+-------------------------------+
|  React 19 + Tailwind v4 SPA   |
|  ActivityRail · GitHubPanel   |
+---------------+---------------+
                |
    +-----------+-----------+
    |                       |
    v                       v
+---------------+   +---------------+
| FreeCodeBridge|   | HTTP + SSE    |
| ApiKeyVault   |   | Gateway :4096 |
| (Keystore)    |   | (Loopback)    |
+---------------+   +-------+-------+
                            |
        +-------------------+
        |  freecode-extensions.ts
        |
        +-- github-auth.ts
        |   0600 Vault · Device Flow
        |   gh hosts.yml Watcher
        |          |
        |          v
        |   freecode-git-cred
        |   (Loopback Git Helper)
        |
        +-- freecode-git.ts
        |   Safe execFile('git')
        |
        +-- freecode-github.ts
        |   REST 2022-11-28 · ETag 304
        |
        +-- freecode-core MCP
            27 AI Tools · Memory
            tool_search · ui_guide
```

---

## Permissions

Enforced across **UI**, **Gateway**, and all **27 built-in AI tools**:

| Mode | Access |
| :--- | :--- |
| **`Read Only`** | 11 reads allowed · Writes & destructive blocked |
| **`Ask`** *(default)* | Reads allowed · Writes gated via approval dock |
| **`Full`** | Reads & writes allowed · Destructive needs `confirm: true` |

<details>
<summary><strong>See all 27 built-in AI Git &amp; GitHub tools</strong></summary>

**Read (11)**
`github_auth_status` · `git_status` · `git_diff` · `git_log` · `github_repos` · `github_pr_list` · `github_pr_get` · `github_issue_list` · `github_ci_runs` · `github_ci_logs` · `github_releases`

**Write (11)**
`git_stage` · `git_commit` · `git_push` · `git_pull` · `git_branch` · `github_pr_create` · `github_pr_comment` · `github_issue_create` · `github_issue_comment` · `github_ci_rerun` · `github_release_create`

**Destructive (5 · require `confirm: true`)**
`git_discard` · `git_force_push` · `git_branch_delete` · `github_pr_merge` · `github_pr_close`

</details>

---

## Security

- **Zero raw token leaks** — Stored only in `~/.config/opencode/github-auth.json` (`0600` atomic write); never in `localStorage`, `.git/config`, logs, or API responses.
- **Full redaction** — `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, and `github_pat_` tokens stripped in both runtime and `ApiKeyVault.redactSecrets()`.
- **Loopback-only IPC** — Cleartext restricted to `127.0.0.1` / `localhost` with Keystore-generated Basic Auth.
- **Zero shell injection** — All Git calls use `execFile("git", [...])` with strict branch, path, and `owner/repo` guards.
- **Verified updates** — Updater accepts only `https://` GitHub Release hosts and validates SHA-256 digests.
- **Isolated package** — `dev.freecode.app` runs safely side-by-side with Termux (`com.termux`).

---

## Tech Stack

<div align="center">

<sub>**Android & Native**</sub><br />
<img src="https://img.shields.io/badge/Kotlin-7F52FF?style=flat-square&logo=kotlin&logoColor=white" alt="Kotlin" />
<img src="https://img.shields.io/badge/SDK_36-3DDC84?style=flat-square&logo=android&logoColor=black" alt="Android SDK 36" />
<img src="https://img.shields.io/badge/Gradle_9-02303A?style=flat-square&logo=gradle&logoColor=white" alt="Gradle" />
<img src="https://img.shields.io/badge/NDK_r29-18181B?style=flat-square&logo=cplusplus&logoColor=00599C" alt="NDK" />
<img src="https://img.shields.io/badge/PRoot-222222?style=flat-square&logo=linux&logoColor=FCC624" alt="PRoot" />

<sub>**Frontend**</sub><br />
<img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
<img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
<img src="https://img.shields.io/badge/Vite_6-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
<img src="https://img.shields.io/badge/Tailwind_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
<img src="https://img.shields.io/badge/Alpine.js-8BC0D0?style=flat-square&logo=alpinedotjs&logoColor=black" alt="Alpine.js" />
<img src="https://img.shields.io/badge/xterm.js-111113?style=flat-square&logo=windowsterminal&logoColor=white" alt="xterm.js" />
<img src="https://img.shields.io/badge/Mermaid-FF3670?style=flat-square&logo=mermaid&logoColor=white" alt="Mermaid" />

<sub>**Runtime & QA**</sub><br />
<img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
<img src="https://img.shields.io/badge/Bun-14151A?style=flat-square&logo=bun&logoColor=FBF0DF" alt="Bun" />
<img src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
<img src="https://img.shields.io/badge/GitHub_API-181717?style=flat-square&logo=github&logoColor=white" alt="GitHub API" />
<img src="https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest" />
<img src="https://img.shields.io/badge/Robolectric-3DDC84?style=flat-square&logo=android&logoColor=black" alt="Robolectric" />
<img src="https://img.shields.io/badge/Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub Actions" />

</div>

---

## Build

<details>
<summary><strong>Prerequisites &amp; local commands</strong></summary>

**Prerequisites:** JDK 17+ · Android SDK (`compileSdk 36`, `minSdk 26`, `targetSdk 28`, NDK `29.0.14206865`) · Node.js 22+ · Bun `1.4.4+`

```bash
# 1. Frontend — typecheck, test & build
cd frontend
npm ci
npm run typecheck
npm test
npm run build

# 2. Local agent runtime — test & bundle
git submodule update --init --recursive
bun test opencode-runtime/tests/
./scripts/provision-opencode.sh

# 3. Android APK — unit tests & debug build
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

**Optional — OAuth Device Flow:** Create a free GitHub OAuth App (*Enable Device Flow*) and add its public Client ID as Actions secret **`GITHUB_OAUTH_CLIENT_ID`**.

</details>

---

## CI/CD

Every push and `v*` tag runs [`.github/workflows/build-apk.yml`](./.github/workflows/build-apk.yml):

- **Test & Audit** — `tsc --noEmit`, `74` Vitest + zero-stock-chrome DOM audits, Vite build, `12` Bun runtime tests & Gradle Robolectric tests
- **Build & Sign** — `assembleDebug` (PRs) and signed `assembleRelease` (`main` / `v*` tags) with `scripts/verify-apk.sh`
- **Emulator E2E** — Phone (`pixel_6`) + Tablet (`pixel_tablet`) running `connectedDebugAndroidTest` & secret-leak `logcat` scan
- **Auto-Release** — Signed APK + full **`## What's Changed`** changelog attached on every `v*` tag

---

## License & Attribution

- Licensed under **GPLv3** — see [LICENSE](./LICENSE)
- Execution core adapted from [termux/termux-app](https://github.com/termux/termux-app) (GPLv3)
- Agent engine powered by [anomalyco/opencode](https://github.com/anomalyco/opencode) (MIT)
- Full details in [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md)

---

<div align="center">

<img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" width="40" height="40" alt="FREE-CODE" />

**FREE-CODE**<br />
<sub>Autonomous coding, zero gravity · Built by <a href="https://github.com/dzshowrav">@dzshowrav</a></sub>

<p>
  <a href="https://github.com/dzshowrav/FREE-CODE/releases/latest">Releases</a> ·
  <a href="https://github.com/dzshowrav/FREE-CODE/issues">Issues</a> ·
  <a href="https://github.com/dzshowrav/FREE-CODE/actions">Actions</a> ·
  <a href="./THIRD_PARTY_LICENSES.md">Licenses</a>
</p>

</div>
