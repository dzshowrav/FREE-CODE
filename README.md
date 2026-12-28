<div align="center">

<br />

<img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" width="96" height="96" alt="FREE-CODE Logo" />

# FREE-CODE

### **Experience liftoff — right from your Android device.**

An autonomous, local-first AI coding IDE for Android combining a **VS Code-style double-layer interface**, a **dual-mode Linux execution engine**, and a **unified GitHub & AI agent runtime** — zero cloud lock-in, zero stock browser chrome, zero terminal friction.

<br />

<p>
  <a href="https://github.com/dzshowrav/FREE-CODE/releases/latest">
    <img src="https://img.shields.io/github/v/release/dzshowrav/FREE-CODE?style=for-the-badge&color=E86A2C&labelColor=111113&logo=android&logoColor=white&label=RELEASE" alt="Latest Release" />
  </a>
  <a href="https://github.com/dzshowrav/FREE-CODE/actions/workflows/build-apk.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/dzshowrav/FREE-CODE/build-apk.yml?style=for-the-badge&color=22C55E&labelColor=111113&logo=githubactions&logoColor=white&label=CI" alt="CI Status" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/LICENSE-GPLv3-3B82F6?style=for-the-badge&labelColor=111113&logo=gnu&logoColor=white" alt="License GPLv3" />
  </a>
  <a href="https://github.com/dzshowrav/FREE-CODE/stargazers">
    <img src="https://img.shields.io/github/stars/dzshowrav/FREE-CODE?style=for-the-badge&color=F59E0B&labelColor=111113&logo=github&logoColor=white" alt="GitHub Stars" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Android-8.0%2B%20(API%2026--36)-18181B?style=flat-square&logo=android&logoColor=3DDC84" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/Arch-arm64--v8a%20%7C%20x86__64-18181B?style=flat-square&logo=arm&logoColor=0091BD" alt="Architectures" />
  <img src="https://img.shields.io/badge/UI-React%2019%20%2B%20Tailwind%20v4-18181B?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/Runtime-Node.js%20%2B%20Bun-18181B?style=flat-square&logo=bun&logoColor=FBF0DF" alt="Node and Bun" />
  <img src="https://img.shields.io/badge/Typecheck-tsc%200%20errors-18181B?style=flat-square&logo=typescript&logoColor=3178C6" alt="TypeScript Clean" />
  <img src="https://img.shields.io/badge/Tests-74%20Vitest%20%7C%2012%20Bun-18181B?style=flat-square&logo=vitest&logoColor=6E9F18" alt="Tests Passing" />
</p>

<br />

<p>
  <a href="#features"><strong>Features</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="#unified-github--source-control"><strong>GitHub System</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="#architecture"><strong>Architecture</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="#permission-matrix"><strong>Permissions</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="#tech-stack"><strong>Stack</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="#local-build--test"><strong>Build</strong></a>
  &nbsp;&nbsp;&bull;&nbsp;&nbsp;
  <a href="https://github.com/dzshowrav/FREE-CODE/releases/latest"><strong>Download APK</strong></a>
</p>

</div>

---

<br />

## Designed for gravity-defying mobile engineering

Most mobile editors give you a cramped terminal or a thin cloud wrapper. **FREE-CODE** runs the entire agent loop, shell sandbox, SQLite session store, Git engine, and GitHub integration **directly on your device** — orchestrated through a calm, tactile, zero-noise interface crafted for both phones and tablets.

<br />

<table width="100%">
  <tr>
    <td width="33%" valign="top">
      <h3>&#10024;&nbsp; Autonomous Agent Core</h3>
      <p>Powered by <strong>OpenCode</strong> running natively under Node.js inside <code>$PREFIX</code>. Real-time SSE streaming, reasoning blocks, inline tool cards, diff previews, slash commands, subagents, and a compact <code>ComposerActionDock</code> for approvals and forms.</p>
    </td>
    <td width="33%" valign="top">
      <h3>&#9703;&nbsp; Double-Layer Sidebar</h3>
      <p>A crisp <strong>VS Code-inspired Activity Rail</strong> (<code>44px</code> phone / <code>48px</code> tablet) paired with an instant contextual panel — zero rolling bottom shutter. Live dots for running chats, pending prompts, uncommitted Git changes, failing CI, and app updates.</p>
    </td>
    <td width="33%" valign="top">
      <h3>&#9889;&nbsp; Dual Linux Runtime</h3>
      <p>Switch live between <strong><code>native-fast</code></strong> (direct relocated execution with hardened PHP/APT/shebang shims) and <strong><code>virtual-termux</code></strong> (isolated <code>proot</code> namespace mapping <code>/data/data/com.termux/files/usr</code> with zero conflict with Termux).</p>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>&#128279;&nbsp; Unified GitHub System</h3>
      <p><strong>One login</strong> powers the Sidebar UI, 27 AI tools, <code>git push/pull</code>, and terminal <code>gh</code> CLI. Supports <strong>OAuth Device Flow</strong>, fine-grained PATs, multi-account switching, and live reverse sync from <code>~/.config/gh/hosts.yml</code>.</p>
    </td>
    <td width="33%" valign="top">
      <h3>&#129504;&nbsp; Zero-Token Memory</h3>
      <p>Persistent cross-session SQLite memory with proposals, undo history, daily backups, and local review — plus on-demand deferred <code>tool_search</code> and <code>ui_guide</code> loading so coding turns stay fast and token-lean.</p>
    </td>
    <td width="33%" valign="top">
      <h3>&#128260;&nbsp; In-App Self-Updater</h3>
      <p>Checks GitHub Releases (stable &amp; pre-release) on launch, streams APKs with live speed/ETA, verifies <strong>SHA-256 digests</strong>, checks Android install permission, and renders Markdown release notes right inside the app.</p>
    </td>
  </tr>
</table>

<br />

---

## Features

| Pillar | What's Built In |
| :--- | :--- |
| **Activity Rail Navigation** | `Chats` &bull; `Files` &bull; `GitHub` &bull; `Hub` &bull; `Terminal` &bull; `Studio` &bull; `Security / Rules` &bull; `Settings` — every workspace surface is 1 tap away |
| **100% Custom UI Primitives** | Zero native `<select>`, `<dialog>`, `<datalist>`, `<input type="checkbox">`, or browser `alert()`/`confirm()` — enforced by automated DOM audit tests |
| **Tactile Haptic Feedback** | Native Android haptics with `Off / Light / Medium / Strong` intensity control, live-synced over SSE |
| **Capabilities Hub** | Unified manager for Tools, MCP Servers (with Secrets Vault & auto `Repair`/`Repair All`), Skills, Plugins, Agents, and Live Marketplace |
| **Studio & Artifacts** | Output cards via `present_files`, syntax-tinted diff previews, Mermaid diagrams, and generative UI cards (`freecode-ui`) |
| **Workspace-Aware Everything** | Switching workspace roots dynamically re-scopes sessions, diffs, Git branch/status, `owner/repo` detection, and remote GitHub APIs |
| **Built-In Terminal Drawer** | `xterm.js` terminal with Powerline/Classic prompt styles, Nerd Font icons, clean `ls`/`la`/`ll`, and zero-conflict `proot` / native launcher switching |
| **Multi-Provider AI Support** | Works with Anthropic, OpenAI, Google/Gemini, OpenRouter, DeepSeek, Groq, xAI, Mistral, NaraRouter, and custom OpenAI-compatible endpoints |

<br />

---

## Unified GitHub & Source Control

Everything lives in one swipe-safe **`GitHub`** panel with **6 integrated tabs** and **100% bidirectional live sync** (`freecode.github.updated` SSE):

<div align="center">

| Tab | Capabilities | 1-Tap AI Bridge |
| :---: | :--- | :---: |
| **Changes** | Stage / unstage / discard (`ConfirmActionModal`), inline diff preview, branch create / checkout / delete, stash save / pop / drop, Pull & Push (ahead/behind badges), non-git repo `Initialize` CTA | **`AI Write`** commit msg |
| **History** | Recent commit log with short hash, subject, author, and relative timestamp | Context-aware |
| **PRs** | Open/closed filter, create PR, expandable changed files, inline comments, squash merge & close guards | **`Ask AI to review`** |
| **Issues** | Search & filter open/closed, create issue, label pills, close / reopen | **`Ask AI to solve`** |
| **CI** | Live GitHub Actions workflow runs, pass/fail/running indicators, expandable jobs, sanitized log tail viewer, `Re-run` & `Cancel` | **`Ask AI to fix failure`** |
| **Repos** | Search your repos, create private/public repo (`CustomSwitch`), 1-tap `Clone` with live progress | Workspace ready |

</div>

> **Zero `client_secret` in APK:** Primary **"Continue with GitHub"** login uses **OAuth Device Flow** (only a public `GITHUB_OAUTH_CLIENT_ID`). Even without a configured Client ID, **`Import from terminal gh`**, **`Use PAT`**, and custom **`OAuth ID`** work immediately out of the box.

> **Smart Quota & Battery Safety:** Every GitHub REST call (`X-GitHub-Api-Version: 2022-11-28`) uses a per-account in-memory **ETag / `If-None-Match` LRU cache** — `304 Not Modified` responses cost **0 quota**. Token expiry (`401`) immediately switches to `needs_reauth`, clears cached entries, and shows a 1-tap **Reconnect GitHub** banner.

<br />

---

## Architecture

```mermaid
flowchart TD
  subgraph Android["Android Host · Kotlin · minSdk 26 / targetSdk 28 / compileSdk 36"]
    MA["MainActivity\nWebView + WebViewAssetLoader"]
    UI["React 19 + Vite + Tailwind v4 SPA\nDouble-Layer Sidebar · GitHubPanel · ChatThread"]
    BR["FreeCodeBridge (@JavascriptInterface)\nHaptics · AppUpdate · Clipboard · Vault Meta"]
    KV["ApiKeyVault\nAndroid Keystore + EncryptedSharedPreferences"]
    BM["BootstrapManager\nlibtermux-bootstrap.so · freecode-git-cred · freecode-vterm"]
    SVC["OpencodeAgentService\nForeground Service + WakeLock · Loopback :4096"]
    MA --> UI
    UI <--> BR
    BR <--> KV
    BM --> SVC
  end

  subgraph Runtime["Local Runtime · Node.js + opencode-server.mjs"]
    GW["freecode-extensions.ts\nLoopback HTTP + Unbuffered SSE Gateway"]
    AUTH["freecode-github-auth.ts\n0600 Vault · Device Flow · gh hosts.yml Watcher"]
    GIT["freecode-git.ts\nSafe execFile('git', [...]) Engine"]
    GH["freecode-github.ts\nREST 2022-11-28 · ETag 304 · CI/PR/Issue/Release"]
    MCP["freecode-core MCP\n27 Gated Git/GitHub AI Tools · Memory · tool_search"]
    CRED["$PREFIX/bin/freecode-git-cred\nLoopback-only Git Credential Helper"]

    GW --> AUTH
    GW --> GIT
    GW --> GH
    GW --> MCP
    AUTH --> CRED
    GIT --> MCP
    GH --> MCP
  end

  UI <-->|"Loopback HTTP + Basic Auth + SSE (freecode.github.updated)"| GW
  CRED <-->|"127.0.0.1 only"| GW
  SVC --> GW
```

<br />

---

## Permission Matrix

Strict enforcement across **Frontend Manual UI**, **Backend Gateway**, and **all 27 built-in AI Git/GitHub tools**:

| Mode | Read Tools *(11)* | Write Tools *(11)* | Destructive Tools *(5)* |
| :--- | :---: | :---: | :---: |
| **`Read Only`** | &#9989; Allowed | &#10060; Blocked | &#10060; Blocked |
| **`Ask`** *(default)* | &#9989; Allowed | &#9888;&#65039; Routed via approval dock | &#9888;&#65039; Blocked without `confirm: true` |
| **`Full`** | &#9989; Allowed | &#9989; Allowed | &#9888;&#65039; Requires explicit `confirm: true` |

<details>
<summary><strong>View all 27 built-in AI Git &amp; GitHub tools</strong></summary>

- **Read (11):** `github_auth_status`, `git_status`, `git_diff`, `git_log`, `github_repos`, `github_pr_list`, `github_pr_get`, `github_issue_list`, `github_ci_runs`, `github_ci_logs`, `github_releases`
- **Write (11):** `git_stage`, `git_commit`, `git_push`, `git_pull`, `git_branch`, `github_pr_create`, `github_pr_comment`, `github_issue_create`, `github_issue_comment`, `github_ci_rerun`, `github_release_create`
- **Destructive (5):** `git_discard`, `git_force_push`, `git_branch_delete`, `github_pr_merge`, `github_pr_close`

</details>

<br />

---

## Security & Sandbox Guarantees

- **Zero raw token leaks** — GitHub tokens live strictly in `~/.config/opencode/github-auth.json` (atomic `0600` temp-write + rename); never stored in `localStorage`, `.git/config`, chat prompts, crash logs, or API responses.
- **Redaction everywhere** — `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, and `github_pat_` patterns are stripped in both TypeScript runtime and Android `ApiKeyVault.redactSecrets()`.
- **Loopback-only IPC** — `network_security_config` restricts cleartext traffic strictly to `127.0.0.1` / `localhost`, guarded by a Keystore-generated Basic Auth password.
- **Zero shell injection** — Every local Git operation runs via `execFile("git", [...])` with strict branch-name validation, `owner/repo` traversal guards, and repo-root path sanitization.
- **Verified APK updates** — In-app updater accepts only `https://` GitHub Release hosts and validates SHA-256 checksums before invoking Android's package installer.
- **Side-by-side isolation** — Package ID `dev.freecode.app` never collides with real Termux (`com.termux`).

<br />

---

## Tech Stack

<div align="center">

**Android & Native**
<br />
<img src="https://img.shields.io/badge/Kotlin-7F52FF?style=for-the-badge&logo=kotlin&logoColor=white" alt="Kotlin" />
<img src="https://img.shields.io/badge/Android_SDK_36-3DDC84?style=for-the-badge&logo=android&logoColor=black" alt="Android SDK 36" />
<img src="https://img.shields.io/badge/Gradle_9-02303A?style=for-the-badge&logo=gradle&logoColor=white" alt="Gradle" />
<img src="https://img.shields.io/badge/NDK_r29-18181B?style=for-the-badge&logo=cplusplus&logoColor=00599C" alt="NDK" />
<img src="https://img.shields.io/badge/PRoot-222222?style=for-the-badge&logo=linux&logoColor=FCC624" alt="PRoot" />

<br />

**Frontend & Design System**
<br />
<img src="https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" />
<img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
<img src="https://img.shields.io/badge/Vite_6-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 6" />
<img src="https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
<img src="https://img.shields.io/badge/Alpine.js-8BC0D0?style=for-the-badge&logo=alpinedotjs&logoColor=black" alt="Alpine.js" />
<img src="https://img.shields.io/badge/xterm.js-111113?style=for-the-badge&logo=windowsterminal&logoColor=white" alt="xterm.js" />
<img src="https://img.shields.io/badge/Mermaid-FF3670?style=for-the-badge&logo=mermaid&logoColor=white" alt="Mermaid" />

<br />

**Runtime, Storage & QA**
<br />
<img src="https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js" />
<img src="https://img.shields.io/badge/Bun-14151A?style=for-the-badge&logo=bun&logoColor=FBF0DF" alt="Bun" />
<img src="https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
<img src="https://img.shields.io/badge/GitHub_REST_API-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub API" />
<img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
<img src="https://img.shields.io/badge/Robolectric-3DDC84?style=for-the-badge&logo=android&logoColor=black" alt="Robolectric" />
<img src="https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions" />

</div>

<br />

---

## Local Build & Test

<details>
<summary><strong>Prerequisites &amp; step-by-step commands</strong></summary>

### Prerequisites
- **JDK 17+**
- **Android SDK** (`compileSdk 36`, `minSdk 26`, `targetSdk 28`, NDK `29.0.14206865`)
- **Node.js 22+** and **Bun `1.4.4+`**

### 1. Frontend — Test, Typecheck & Build
```bash
cd frontend
npm ci
npm run typecheck
npm test
npm run build
```

### 2. Local Agent Runtime — Bundle & Test
```bash
git submodule update --init --recursive
bun test opencode-runtime/tests/
./scripts/provision-opencode.sh
```

### 3. Android APK — Unit Tests & Build
```bash
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

Debug APKs are output to `app/build/outputs/apk/debug/`.

### Optional: Enable Out-of-the-Box OAuth Device Flow
1. Create a free **GitHub OAuth App** (*Settings &rarr; Developer settings &rarr; OAuth Apps*).
2. Check **Enable Device Flow**.
3. Add only the public **Client ID** (no `client_secret` needed!) as GitHub Actions secret **`GITHUB_OAUTH_CLIENT_ID`**.

</details>

<br />

---

## CI/CD & Verification Pipeline

Every push to `main` and every `v*` tag runs [`.github/workflows/build-apk.yml`](./.github/workflows/build-apk.yml):

| Stage | What Gets Verified |
| :--- | :--- |
| **1. Test & Audit** | Frontend Vitest + DOM zero-stock-chrome audit (`74` tests), Vite build, strict `tsc --noEmit`, Bun runtime test suites (`12` tests across memory, GitHub auth, local Git, remote REST & MCP tools), `opencode-server.mjs` bundle, and Gradle JVM/Robolectric unit tests |
| **2. Build & Sign** | `assembleDebug` (PRs) and signed `assembleRelease` (`main` / `v*` tags) with signature & side-by-side isolation checks via `scripts/verify-apk.sh` |
| **3. Emulator E2E** | Boots both **Phone (`pixel_6`)** and **Tablet (`pixel_tablet`)** Android emulators running `connectedDebugAndroidTest` (full bootstrap, agent turn, permissions dock, diff panel, Settings sync, WebView DOM audit & secret-leak `logcat` scan) |
| **4. Release** | Automatically attaches signed APK and full bulleted **`## What's Changed`** changelog + compare link to GitHub Releases on every `v*` tag |

<br />

---

## Attribution & License

- **FREE-CODE** is licensed under the **GNU General Public License v3.0 (GPLv3)** — see [LICENSE](./LICENSE).
- Execution core adapted from [termux/termux-app](https://github.com/termux/termux-app) (GPLv3).
- Agent engine powered by [anomalyco/opencode](https://github.com/anomalyco/opencode) (MIT).
- Full third-party attributions and upstream licenses are documented in [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).

---

<br />

<div align="center">

<img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" width="44" height="44" alt="FREE-CODE" />

### **FREE-CODE**
<sub>Autonomous coding, zero gravity. Crafted by <a href="https://github.com/dzshowrav">@dzshowrav</a>.</sub>

<br />

<a href="https://github.com/dzshowrav/FREE-CODE/releases/latest">Releases</a>
&nbsp;&middot;&nbsp;
<a href="https://github.com/dzshowrav/FREE-CODE/issues">Issues</a>
&nbsp;&middot;&nbsp;
<a href="https://github.com/dzshowrav/FREE-CODE/actions">Actions</a>
&nbsp;&middot;&nbsp;
<a href="./THIRD_PARTY_LICENSES.md">Licenses</a>

</div>
