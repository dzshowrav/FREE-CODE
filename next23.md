# FREE-CODE Ultimate Bulletproof Unified `Library` Hub + `INSTALL BY AI` Blueprint (`next23.md`)

> **Mission:** Transform FREE-CODE into a **100% self-extending, multi-source, zero-mixing AI development hub** with:
> 1. **Clean Navigation Split:** Top 5 tabs = **Installed / Active ONLY** (`Tools`, `MCP`, `Skills`, `Plugins`, `Agents`); 6th tab renamed `MCP Library` → **`Library`** containing **5 completely separate, independently lazy-loaded sub-libraries**.
> 2. **Massive Live-Verified Multi-Source Discovery + Incremental Auto-Indexer:** Instant 0ms local search over **10,000+ indexed entries**, multi-topic `per_page=100` GitHub search with real `page=1..N` pagination, full Official MCP Registry cursor walk, and incremental `pushed:>` background auto-sync.
> 3. **Global Zero-`npx`, Android/Termux-Safe Installers:** Pure Node.js `HEAD` tarball + `npm` `dist.tarball` streaming extractor (zero `/usr/bin/env`, zero `git`/`tar` binary, zero interactive TTY, zero `api.github.com` 403 rate-limit!).
> 4. **Universal `INSTALL BY AI` Button + Permission-Gated Direct AI Library Access:** Every card in all 5 sub-libraries has both **`Review & Install`** (1-tap manual) AND **`INSTALL BY AI`** (closes Hub → opens **fresh new chat session** → pre-fills structured install prompt → focuses composer → user taps **`Send`**). Plus **26 dedicated `freecode-core` AI tools** across all 5 ecosystems with strict `Read Only` / `Ask` / `Full` gating.
> 5. **100% Bidirectional Live Sync:** UI ↔ REST API ↔ SSE ↔ AI Tools ↔ Termux/Disk stay dynamically synced with **zero manual reload**.

---

## Hard Non-Negotiable Rules
1. **Zero `opencode/` submodule edits** (all patches live in `opencode-runtime/` or `build-server.mjs`).
2. **Zero mixing / zero gojamil:** Each of the 5 sub-libraries (`MCP`, `Skills`, `Plugins`, `Agents`, `Tools`) has its own backend module, REST prefix, SSE event, lazy React component, AI tool namespace, and unit test suite.
3. **Zero `npx` / `/usr/bin/env` dependency** for installing skills, skill packs, agents, or agent templates on Android/Termux.
4. **Every REST route MUST check `isAuthorized(req, opts.password)`** (returns `401 Unauthorized` if missing/invalid).
5. **Never execute shell strings** — use `execFile(bin, argsArray)` strictly with allowlists/regex validation; zero shell interpolation.
6. **Strict containment on every file write/delete:** `resolve()` + `realpathSync()` prefix check (`targetDir.startsWith(baseDir + sep)`); ignore symlinks, hardlinks, device nodes, `..`, `\`, and `\0` inside archives.
7. **Strict SSRF protection on remote downloads:** Only allow trusted upstream hosts (`raw.githubusercontent.com`, `codeload.github.com`, `registry.npmjs.org`, `registry.modelcontextprotocol.io`). Never fetch user-supplied internal IPs / `file://` / arbitrary hosts.
8. **Mandatory Security Review Modal** before every manual third-party install; **mandatory permission gating** before every AI-initiated install/uninstall (`Read Only` blocked, `Ask` requires explicit confirmation, `Full` autonomous).
9. **Secrets ONLY in `0600` vault (`freecode-mcp-secrets.ts`)** — never echo tokens/keys into chat, logs, URLs, or `opencode.json` plaintext.
10. **Cold-boot performance budget:** `app/src/main/assets/www/assets/index-*.js` MUST stay **`< 500 kB` raw** (`~115 kB` gzip). Every sub-library & modal stays `React.lazy()`.
11. **CSS Token Integrity:** Zero undefined `var(--fc-*)` tokens; 100% light/dark parity in `tokens.css`; zero stock HTML chrome (`select`, `dialog`, `datalist`, native checkboxes/radios).
12. **Zero `/*` inside Kotlin KDoc (`/** ... */`).** Zero heavy `filter: blur()` / `mask-composite: exclude` rotating gradients on active cards (use lightweight GPU-safe borders/radial gradients!).
13. **CI Safety:** Never push heavy `build-server.mjs` run on Termux; verify locally with `bun test`, `tsc --noEmit`, `vitest`, and frontend `vite build`.

---

## Target Architecture & Visual Layout

```mermaid
flowchart TB
  subgraph HUB["WorkspaceHubModal (Installed vs Library — Zero Duplicate)"]
    direction LR
    T1["Tools (Active)"]
    T2["MCP (Installed)"]
    T3["Skills (Installed)"]
    T4["Plugins (Installed)"]
    T5["Agents (Active)"]
    LIB["Library (All 5 Ecosystems)"]
  end

  subgraph LIBHUB["LibraryHubView.tsx (5 Separate Lazy Sub-Libraries + Index Status Bar)"]
    direction LR
    L1["MCP Library\n(MarketplaceView.tsx)"]
    L2["Skills Library\n(SkillsLibraryView.tsx)"]
    L3["Plugins Library\n(PluginsLibraryView.tsx)"]
    L4["Agents Library\n(AgentsLibraryView.tsx)"]
    L5["Tools Library\n(ToolsLibraryView.tsx)"]
  end

  subgraph AI["INSTALL BY AI + Direct AI Access"]
    BTN["INSTALL BY AI Button\n(Every Card Across All 5)"]
    PROMPT["buildInstallByAiPrompt(entry)\n(Shared Helper)"]
    CHAT["New Chat Session\nPre-filled Composer\n(User Taps Send)"]
    CORE["freecode-core MCP\n(26 Permission-Gated Tools)"]
  end

  subgraph IDX["Persistent Auto-Indexer (freecode-library-index.ts)"]
    I1["Multi-README 6h Cache"]
    I2["MCP Registry Full Cursor Walk (24h)"]
    I3["GitHub pushed:> Incremental Sync"]
    I4["0ms Local Search (10,000+ Items)"]
  end

  subgraph SYNC["Dedicated Live SSE Events (Zero Reload)"]
    S1["freecode.mcp.updated"]
    S2["freecode.skills.updated"]
    S3["freecode.plugins.updated"]
    S4["freecode.agents.updated"]
    S5["freecode.tools.updated"]
    S6["freecode.library.index.updated"]
  end

  LIB --> L1 & L2 & L3 & L4 & L5
  L1 & L2 & L3 & L4 & L5 --> IDX
  L1 & L2 & L3 & L4 & L5 --> BTN --> PROMPT --> CHAT --> CORE
  CORE --> S1 & S2 & S3 & S4 & S5
  IDX --> S6
  S1 & S2 & S3 & S4 & S5 & S6 --> HUB
```

### Mobile & Desktop UI Wireframe
```text
┌──────────────────────────────────────────────────────────┐
│ ←  Capabilities Hub                      [Sync] [Close]  │
├──────────────────────────────────────────────────────────┤
│ [Tools 18] [MCP 4] [Skills 20] [Plugins 2] [Agents 6]    │
│                                              [Library ★] │
├──────────────────────────────────────────────────────────┤
│  ● Index: 12,480 items · Synced 12m ago      [Sync Now]  │
│  ┌────────┬─────────┬──────────┬──────────┬──────────┐   │
│  │  MCP   │ Skills  │ Plugins  │  Agents  │  Tools   │   │
│  └────────┴─────────┴──────────┴──────────┴──────────┘   │
│  ┌────────────────────────────────────────────────────┐  │
│  │ 🔍 Search MCP servers, skills, plugins, agents...  │  │
│  └────────────────────────────────────────────────────┘  │
│  [All] [Official] [Remote] [Local] [Android] [Native]    │
│  ● Registry 2.1k · GitHub 420 · Awesome 6.8k · npm 95   │
│  ┌────────────────────────────────────────────────────┐  │
│  │ Postgres MCP              [Official] [Local · node]│  │
│  │ Full PostgreSQL schema, query & migration MCP.     │  │
│  │ ★ 4.2k · Databases · Registry, GitHub, awesome-mcp │  │
│  │ [Review & Install]  [✦ INSTALL BY AI]  [Source ↗]  │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

---

## Live-Verified Multi-Source Matrix *(Every URL Tested `HTTP 200` on 2026-12-29)*

| Ecosystem | Active Live Sources (`HTTP 200` Verified) | Skipped / External-Only | Install Mechanism |
|---|---|---|---|
| **1. MCP Library** | 1. `https://registry.modelcontextprotocol.io/v0.1/servers` (full cursor walk)<br>2. `punkpeye/awesome-mcp-servers` `main/README.md` (5,051+)<br>3. `TensorBlock/awesome-mcp-servers` `main/README.md` *(new)*<br>4. `wong2/awesome-mcp-servers` `main/README.md` *(new)*<br>5. `appcypher/awesome-mcp-servers` `main/README.md` *(new)*<br>6. GitHub Multi-Query (`topic:mcp-server`, `topic:model-context-protocol`, `topic:mcp`, `per_page=100`, `page=1..N`, `pushed:>`)<br>7. npm Registry (`registry.npmjs.org/-/v1/search`) | `api.pulsemcp.com/v0beta/servers` (`410 Gone`), `glama.ai/api/mcp/v1/servers` (`401 Auth Required`), `smithery.ai` (proxy retired Oct 2026) — Directory links only! | `mcp.servers.<key>` write + direct Node normalization (`freecode-mcp-exec.ts`) + `0600` secrets vault + upstream reload |
| **2. Skills Library** | 1. Official Repos (`anthropics/skills`, `vercel-labs/agent-skills`, `openai/skills`, `obra/superpowers`)<br>2. `VoltAgent/awesome-agent-skills` `HEAD/README.md` (868+)<br>3. `ComposioHQ/awesome-claude-skills` `HEAD/README.md` *(new)*<br>4. GitHub Multi-Query (`topic:agent-skills`, `topic:claude-skills`, `per_page=100`, `page=1..N`)<br>5. npm Registry (`agent skills`, `claude skill`, `SKILL.md`) | `skills.sh`, `SkillsMP` — Directory links only. | **Global zero-`npx`:** raw `SKILL.md` (`HEAD`→`main`→`master`) OR `codeload.github.com/<slug>/tar.gz/HEAD` / `registry.npmjs.org` `dist.tarball` → pure-JS streaming `.tar.gz` extractor → `~/.config/opencode/skills/<slug>/SKILL.md` |
| **3. Plugins Library** | 1. `awesome-opencode/awesome-opencode` `HEAD/README.md` (93+ native)<br>2. GitHub Multi-Query (`topic:opencode-plugin`, `topic:opencode-plugins`, `opencode plugin`, `per_page=100`, `page=1..N`)<br>3. npm Registry (`opencode-plugin`, `@opencode-ai/`, `opencode-`)<br>4. Reusable-Only Indexes (`claude-plugins-official`, `claude-plugins-community`, `awesome-copilot`) | `opencode.cafe` — Directory link only. | Strict `isValidPluginSpec()` → duplicate-free `opencode.json` `plugins[]` + `{ restartRequired: true }` |
| **4. Agents Library** *(new)* | 1. `VoltAgent/awesome-claude-code-subagents` `HEAD/README.md`<br>2. `msitarzewski/agency-agents` `HEAD/README.md`<br>3. Official `agentsmd/agents.md` standard + curated presets (`collabnix/awesome-ai-coding-agents`, `NoLmuna/skillforge`, security/architect/QA/Laravel/React roles)<br>4. GitHub Multi-Query (`topic:agents-md`, `topic:subagents`, `"AGENTS.md" template`, `per_page=100`, `page=1..N`) | Non-GitHub prompt sites — Directory links only. | Raw `.md` download (`HEAD`→`main`→`master`, SSRF-safe, max `256 KB`) → `~/.config/opencode/agents/<slug>.md` (zero `npx`, symlink containment!) |
| **5. Tools Library** *(new)* | 1. `ibraheemdev/modern-unix` `HEAD/README.md` (`rg`, `fd`, `bat`, `eza`, `zoxide`, `delta`, `dust`, `xh`, `fzf`)<br>2. `thegdsks/awesome-modern-cli` `HEAD/README.md`<br>3. Built-in `freecode-core` tools registry (live)<br>4. Deferred MCP `tool_search` index (live)<br>5. Local Termux `$PREFIX/bin` + `PATH` installed detector | `agarrharr/awesome-cli-apps/HEAD/README.md` (`404` — skip until branch confirmed). | Strict Termux allowlist (`execFile("pkg", ["install", "-y", pkgName])`, zero shell string!) + post-install `$PREFIX/bin` re-scan |

---

## Complete `INSTALL BY AI` + Direct AI Tool Specification

### 1. Shared Prompt Builder (`frontend/src/utils/installByAiPrompt.ts`)
Pure function `buildInstallByAiPrompt(entry: InstallByAiEntry): string` used by **ALL 5 sub-libraries**:

```ts
export interface InstallByAiEntry {
  kind: "mcp" | "skill" | "plugin" | "agent" | "tool";
  id: string;
  name: string;
  url: string;
  source?: string;
  repoSlug?: string;
  skillPath?: string;
  format?: "single" | "pack";
  packageName?: string;
  installSpec?: string;
  mcpConfig?: Record<string, unknown>;
  envHints?: string[];
  requiredBins?: string[];
  compatibility?: "native" | "reusable-only" | "directory-only";
  compatNote?: string;
}
```

Generated prompt structure (clean, crisp, deterministic, zero bloat):
```markdown
Install and verify this {KIND_LABEL} globally in FREE-CODE:
- Name: {name}
- Kind: {kind}
- Source URL: {url}
- Repo / Package: {repoSlug || packageName || installSpec}
- Format / Path: {format} {skillPath}
- Detected Env Keys: {envHints.join(", ")} (ask me privately if required — never hardcode secrets)
- Referenced Binaries: {requiredBins.join(", ")}

Instructions:
1. First inspect upstream using `{kind}_inspect` (if available) and verify compatibility.
2. Install globally using `{kind}_install` (if available) and handle safe prerequisites automatically.
3. Verify it appears in `{kind}_list_installed` and report exact status, installed path/version, and whether any restart or API key is needed.
```

### 2. Exact Frontend Flow (`INSTALL BY AI` Button)
1. User taps **`INSTALL BY AI`** button on any card (MCP, Skill, Plugin, Agent, or Tool).
2. Calls `onInstallByAi(entry)` passed cleanly from `App.tsx` → `WorkspaceHubModal.tsx` → `LibraryHubView.tsx` → each sub-library view.
3. Inside `App.tsx`:
   - Closes `WorkspaceHubModal` (`setHubOpen(false)`).
   - Creates a **fresh new chat session** (`await createNewSession()`, preserving previous chats untouched!).
   - Sets composer draft text (`setComposerDraft(buildInstallByAiPrompt(entry))` — **does NOT auto-send!**).
   - Focuses the composer `<textarea>` (with subtle toast: `"Install prompt ready — tap Send to start."`).
   - Switches to chat tab (`setActiveTab("chat")`).
4. User reviews/edits (optional) and taps **`Send`** → AI takes over end-to-end!

### 3. Complete 26 `freecode-core` AI Tools Matrix

| Ecosystem | Tool Name | Mode: `Read Only` | Mode: `Ask` | Mode: `Full` | SSE Emitted |
|---|---|---|---|---|---|
| **MCP** | `mcp_search` *(+ keep `marketplace_search` alias)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **MCP** | `mcp_inspect` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **MCP** | `mcp_list_installed` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **MCP** | `mcp_install` | 🛑 Blocked → suggest card | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.mcp.updated` |
| **MCP** | `mcp_uninstall` | 🛑 Blocked | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.mcp.updated` |
| **Skills** | `skills_search` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Skills** | `skills_inspect` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Skills** | `skills_suggest_install` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | `freecode.marketplace.suggested` |
| **Skills** | `skills_list_installed` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Skills** | `skills_install` | 🛑 Blocked → suggest card | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.skills.updated` |
| **Skills** | `skills_uninstall` | 🛑 Blocked | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.skills.updated` |
| **Plugins** | `plugins_search` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Plugins** | `plugins_inspect` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Plugins** | `plugins_suggest_install` *(built ✅)* | ✅ Allowed | ✅ Allowed | ✅ Allowed | `freecode.marketplace.suggested` |
| **Plugins** | `plugins_list_installed` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Plugins** | `plugins_install` | 🛑 Blocked → suggest card | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.plugins.updated` |
| **Plugins** | `plugins_uninstall` | 🛑 Blocked | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.plugins.updated` |
| **Agents** | `agents_search` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Agents** | `agents_inspect` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Agents** | `agents_suggest_install` | ✅ Allowed | ✅ Allowed | ✅ Allowed | `freecode.marketplace.suggested` |
| **Agents** | `agents_list_installed` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Agents** | `agents_install` | 🛑 Blocked → suggest card | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.agents.updated` |
| **Agents** | `agents_uninstall` | 🛑 Blocked | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.agents.updated` |
| **Tools** | `tools_library_search` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Tools** | `tools_list_installed` | ✅ Allowed | ✅ Allowed | ✅ Allowed | — |
| **Tools** | `tools_install` *(strict `pkg` allowlist only!)* | 🛑 Blocked | ⚠️ Requires `confirm: true` | ✅ Direct | `freecode.tools.updated` |

> **Important Permission-Gating Rule:** Reuse the exact `getPermissionMode()` helper already wired for GitHub MCP tools (`freecode-extensions.ts:279`)! Extract a tiny `checkLibraryWritePermission(mode, confirm, actionLabel)` guard in `freecode-library-mcp.ts` so every install/uninstall tool enforces identical rules with zero duplication. Note: `reusable-only` plugin indexes and un-allowlisted Termux packages are **ALWAYS** blocked in ALL modes (even `Full`).

---

## Security Threat Model & Defenses

| Threat | Defense Built Into Plan |
|---|---|
| **Command / Shell Injection** | Zero `exec`/`sh -c` strings anywhere. Strictly `execFile("pkg", ["install", "-y", allowlistedPkg])`, strict `isValidPluginSpec()`, strict `isSafeGithubSlug()`, strict `sanitizeSkillSlug()`. |
| **Zip-Slip / Symlink Escape** | Pure-JS `.tar.gz` parser accepts regular files (`'0'` / `'\0'`) + GNU LongName (`'L'`) ONLY; drops symlinks/hardlinks/devices/`..`/`\`; verifies `resolve(target)` & `realpathSync(target)` start with `baseDir + sep`. |
| **SSRF / Internal IP Access** | Server derives raw/tarball URLs from validated `owner/repo` slugs or verifies `https://registry.npmjs.org/` / `https://raw.githubusercontent.com/` / `https://codeload.github.com/` prefix strictly before fetching. |
| **Oversized / Chunked DoS** | Streaming `readResponseBytesWithLimit()` keeps `AbortController` timer active through the entire body read; cancels immediately over `50 MB` (`256 KB` for agents, `512 KB` per `SKILL.md`, `160 MB` max unzipped). |
| **Secret Leakage** | Zero tokens printed or stored in prompts/logs/configs; API keys enter only via `McpSecretsModal` (`0600` vault). |
| **Silent Malicious AI Install** | `Read Only` blocks all installs; `Ask` requires explicit confirmation (`confirm: true` + user prompt); manual installs always show Security Review Modal first. |
| **Unauthorized Local REST Call** | All `/api/experimental/*-library/*` and `/api/experimental/library/*` routes require `isAuthorized(req, opts.password)`. |
| **GitHub API Rate-Limit / Crash** | Multi-source README indexes + local persistent index (`0ms` offline search) + `codeload.github.com/.../tar.gz/HEAD` (zero `api.github.com` hit!) + auto-attached GitHub auth token when signed in. |

---

## Detailed Phase-by-Phase Execution Plan (Phases 0–9)

### Phase 0 — Ship Already-Verified Global Skill-Pack Installer Fix (`v1.0.61`)
**Goal:** Lock in the verified working tree (`freecode-skills-catalog.ts`, `freecode-extensions.ts`, `SkillsLibraryView.tsx`, `skills-catalog.test.ts` — `bun test 27/27`, `tsc 0 errors`, `vitest 82/82`) before starting `next23.md` edits so every milestone stays small, reversible, and releasable.
- Commit, tag `v1.0.61`, push (with user permission), confirm 4/4 CI GREEN + full `## What's Changed` release notes.

---

### Phase 1 — Unified `Library` Shell + Installed/Discover Split
**Goal:** Rename `MCP Library` → **`Library`**, move all Discover UIs inside `Library`, leave top 5 tabs strictly Installed/Active.

**Exact Changes:**
1. Create `frontend/src/components/LibraryHubView.tsx` (lazy-loaded!):
   - Top compact **Index Status Strip** (placeholder ready for Phase 2 live counts + `Sync Now` button).
   - **5-item sub-library switcher** (`MCP` | `Skills` | `Plugins` | `Agents` | `Tools`), custom styled buttons (zero native `<select>`), horizontally scrollable `fc-scroll-x` on narrow phones.
   - Independently lazy-loads each sub-library inside `<ErrorBoundary>` + `<Suspense>`.
   - Accepts `initialSubTab?: "mcp" | "skills" | "plugins" | "agents" | "tools"` and `onInstallByAi`.
2. Update `frontend/src/components/SkillsLibraryView.tsx` & `frontend/src/components/PluginsLibraryView.tsx`:
   - Add optional `mode?: "full" | "installed-only" | "discover-only"` (default `"full"` so existing tests keep working with zero regression!).
   - Top `Skills` tab → `mode="installed-only"`.
   - `Library → Skills` → `mode="discover-only"`.
   - Top `Plugins` tab → `mode="installed-only"`.
   - `Library → Plugins` → `mode="discover-only"`.
3. Update `frontend/src/components/WorkspaceHubModal.tsx`:
   - Rename 6th tab label `"MCP Library"` → **`"Library"`**.
   - Render `<LibraryHubView />` on `tab === "marketplace"`.
   - Forward `onInstallByAi` prop + optional `initialLibraryTab` deep-link.
4. Update `frontend/src/test/ui.test.tsx` (assert `"Library"` label, 5 sub-library buttons, `installed-only` vs `discover-only` zero-duplicate isolation).

---

### Phase 2 — Persistent Incremental Auto-Indexer (`freecode-library-index.ts`)
**Goal:** Eliminate single-page `per_page: 50` blindness and unauthenticated rate-limit failures across ALL 5 ecosystems.

**Exact Changes:**
1. Create `opencode-runtime/src/freecode-library-index.ts`:
   - Stores atomic JSON snapshots under `~/.cache/freecode/library-index/<ecosystem>.json` (versioned schema `{ schemaVersion: 1, ecosystem, lastFullSyncAt, lastIncrementalSyncAt, lastPushedCursor?, sourceCounts, items[] }`).
   - `getIndexStatus()`: returns per-ecosystem `{ count, lastSyncAt, syncing, sourceCounts }`.
   - `searchLocalIndex<T>(ecosystem, q, filterFn)`: instant in-memory substring/token match across **10,000+ entries** (`<5ms`!).
   - `scheduleBackgroundSync(ecosystem, runner)`: debounced non-blocking background refresh respecting TTL (`6h` READMEs, `24h` MCP Registry full cursor walk, `30m` incremental `pushed:>` GitHub delta when unrate-limited!).
   - Emits `freecode.library.index.updated` SSE event on every sync completion.
2. Add `"freecode.library.index.updated"`, `"freecode.agents.updated"`, and `"freecode.tools.updated"` to `CORE_SSE_EVENTS` in `opencode-runtime/src/freecode-core-mcp.ts` and handle in `frontend/src/App.tsx`.
3. Add auth-protected REST endpoints in `opencode-runtime/src/freecode-extensions.ts`:
   - `GET /api/experimental/library/index-status`
   - `POST /api/experimental/library/sync` (`{ ecosystem?: "all" | "mcp" | "skills" | "plugins" | "agents" | "tools" }`)
4. Wire live Index Status Strip in `LibraryHubView.tsx` (subscribes to `freecode:library-index-updated` `CustomEvent`!).
5. Add unit test `opencode-runtime/tests/library-index.test.ts` (atomic write/read, corrupt cache recovery, `pushed:>` delta merge, instant search latency).

---

### Phase 3 — Huge MCP Multi-Source Upgrade (`freecode-marketplace.ts`)
**Goal:** Jump from 1 awesome list + 50 GitHub results to **10,000+ indexed, searchable, paginated MCP servers**.

**Exact Changes:**
1. Add **3 live-verified `HTTP 200` awesome-list parsers/feeds** (all deduped by `normalizeGithubRepoKey`!):
   - `TensorBlock/awesome-mcp-servers`
   - `wong2/awesome-mcp-servers`
   - `appcypher/awesome-mcp-servers`
2. Upgrade `fetchGithubMcpSearch()`:
   - Raise `per_page` from `50` → **`100`**.
   - Add real `page` parameter (`nextGithubPage` returned to client!).
   - Fan out default empty query across **`topic:mcp-server`**, **`topic:model-context-protocol`**, and **`topic:mcp`** (deduped cleanly!).
3. Add **Official MCP Registry full cursor walk** inside `freecode-library-index.ts` (24h background job, polite delay + 429 backoff, capped safely at e.g. 50 pages / 5,000 servers per walk).
4. Merge local index search + live GitHub page + live Registry page in `queryMarketplaceCatalog()`.
5. Update `MarketplaceView.tsx` source status strip (`Registry` · `GitHub` · `4x Awesome` · `npm` + exact total indexed count) and `Load more` pagination.
6. Update `opencode-runtime/tests/marketplace.test.ts` (new awesome parsers + multi-topic dedupe + `page` cursor).

---

### Phase 4 — Skills & Plugins Multi-Source Expansion
**Exact Changes:**
1. **`opencode-runtime/src/freecode-skills-catalog.ts`:**
   - Add **`ComposioHQ/awesome-claude-skills`** (`HEAD/README.md`, 6h cache, parsed & deduped with `VoltAgent` + Official!).
   - Upgrade GitHub search to `per_page=100` + real `page` pagination across `topic:agent-skills` and `topic:claude-skills`.
   - Connect to `freecode-library-index.ts` for instant search across all indexed skills.
   - Keep the **global zero-`npx` `HEAD` tarball + `npm` `dist.tarball` installer** untouched & rock-solid.
2. **`opencode-runtime/src/freecode-plugins-catalog.ts`:**
   - Upgrade GitHub search to `per_page=100` + real `page` pagination across `topic:opencode-plugin` and `topic:opencode-plugins`.
   - Expand npm queries (`opencode-plugin`, `@opencode-ai/`, `opencode-`).
   - Connect to `freecode-library-index.ts`.
   - Preserve strict `reusable-only` tagging guard and `isValidPluginSpec()`.
3. Add parser/dedupe tests in `skills-catalog.test.ts` & `plugins-catalog.test.ts`.

---

### Phase 5 — Dedicated Agents Library (`freecode-agents-catalog.ts` + `AgentsLibraryView.tsx`)
**Goal:** Full live discovery, inspection, direct raw `.md` install, and safe uninstall for `AGENTS.md` templates, specialized subagents, and coding personas.

**Exact Changes:**
1. Create `opencode-runtime/src/freecode-agents-catalog.ts`:
   - 4 parallel live sources:
     1. `VoltAgent/awesome-claude-code-subagents` (`HEAD/README.md`, 6h cache)
     2. `msitarzewski/agency-agents` (`HEAD/README.md`, 6h cache)
     3. Curated Official presets (`agentsmd/agents.md`, `collabnix/awesome-ai-coding-agents`, `NoLmuna/skillforge`, Security Reviewer, React/TS Architect, Laravel/PHP Specialist, QA Auditor, DevOps Engineer)
     4. GitHub live search (`topic:agents-md`, `topic:subagents`, `"AGENTS.md" template`, `per_page=100`, `page=1..N`)
   - `inspectAgentUpstream(url, filePath?)`: fetches real markdown (`HEAD`→`main`→`master`, max `256 KB`), estimates tokens (`Math.ceil(len/4)`), parses role/model/tools hints, returns security notice.
   - `installAgentDirect(opts)`: writes strictly into `~/.config/opencode/agents/<safe-slug>.md` (SSRF-safe, zero `npx`).
   - `uninstallAgent(id)`: strict `resolve` + `realpathSync` containment guard (blocks traversal/symlinks).
2. Wire 4 auth-protected REST endpoints in `freecode-extensions.ts`:
   - `GET /api/experimental/agents-library/catalog`
   - `POST /api/experimental/agents-library/inspect`
   - `POST /api/experimental/agents-library/install` (emits `freecode.agents.updated` + reload)
   - `POST /api/experimental/agents-library/uninstall` (emits `freecode.agents.updated` + reload)
3. Add typed client methods in `frontend/src/api/opencodeClient.ts`.
4. Create lazy `frontend/src/components/AgentsLibraryView.tsx`:
   - Filter chips: `All Agents` | `Official` | `Subagents` | `Personas` | `AGENTS.md` | `Installed`.
   - Card badges: category, `★ stars`, `~tok` estimate, source badges, `Installed` pill.
   - Mandatory Security Review Modal showing full markdown preview + token estimate before install.
   - Both **`Review & Install`** AND **`INSTALL BY AI`** buttons!
   - Dynamic zero-reload sync on `freecode:agents-updated`.
5. Add unit test `opencode-runtime/tests/agents-catalog.test.ts` (parsers, dedupe, token estimate, traversal/symlink uninstall guard).

---

### Phase 6 — Dedicated Tools Library (`freecode-tools-catalog.ts` + `ToolsLibraryView.tsx`)
**Goal:** Unified discovery & safe management for modern CLI dev tools, built-in `freecode-core` tools, and deferred MCP `tool_search` tools.

**Exact Changes:**
1. Create `opencode-runtime/src/freecode-tools-catalog.ts`:
   - Sources:
     1. `ibraheemdev/modern-unix` (`HEAD/README.md`, 6h cache)
     2. `thegdsks/awesome-modern-cli` (`HEAD/README.md`, 6h cache)
     3. Built-in `freecode-core` tools list (live from `listCoreMcpTools()`)
     4. Deferred MCP `tool_search` index (live from `getDeferredStatus()`)
     5. Live Termux `$PREFIX/bin` / `PATH` binary check (`existsSync`, zero shell!)
   - Strict **Termux Package Allowlist Map** (`ALLOWLISTED_TERMUX_PACKAGES`): e.g. `ripgrep`, `fd`, `bat`, `eza`, `fzf`, `jq`, `gh`, `git`, `git-delta`, `zoxide`, `dust`, `xh`, `php`, `composer`, `python`, `node-lts`, `bun`, `ffmpeg`, `sqlite`, `curl`, `wget`, `tree`, `htop`, `btop`, `tmux`, `neovim`, `yq`, `just`, `hyperfine`.
   - `installAllowlistedTermuxTool(binOrPkg)`: rejects anything NOT in `ALLOWLISTED_TERMUX_PACKAGES` (`400`), runs `execFile("pkg", ["install", "-y", pkgName], { timeout: 120_000 })`, re-checks binary existence, emits `freecode.tools.updated`.
2. Wire 2 auth-protected REST endpoints in `freecode-extensions.ts`:
   - `GET /api/experimental/tools-library/catalog`
   - `POST /api/experimental/tools-library/install`
3. Add typed client methods in `frontend/src/api/opencodeClient.ts`.
4. Create lazy `frontend/src/components/ToolsLibraryView.tsx`:
   - Filter chips: `All Tools` | `Modern CLI` | `Built-in AI` | `Deferred MCP` | `Installed` | `Not Installed`.
   - Shows `replaces` pill (e.g. `grep → ripgrep`, `cat → bat`, `ls → eza`), `Installed` green badge, `Review & Install` (allowlisted `pkg` only), **`INSTALL BY AI`**, and `Source ↗`.
   - Dynamic zero-reload sync on `freecode:tools-updated`.
5. Add unit test `opencode-runtime/tests/tools-catalog.test.ts` (parsers, allowlist rejection of arbitrary/injection package names, installed check).

---

### Phase 7 — `INSTALL BY AI` Button Across ALL 5 Sub-Libraries + New Chat Composer Flow
**Goal:** One tap on **`INSTALL BY AI`** on ANY card closes Hub, opens a fresh chat session, pre-fills the exact structured prompt, focuses the composer, and waits for the user to tap **`Send`**.

**Exact Changes:**
1. Create `frontend/src/utils/installByAiPrompt.ts` (`buildInstallByAiPrompt(entry)`).
2. Wire `onInstallByAi` handler in `frontend/src/App.tsx`:
   - Closes `WorkspaceHubModal`.
   - Creates a fresh session (`createNewSession`).
   - Switches to `chat` tab.
   - Pre-fills composer draft (`composerPrefill` prop or `draftRef` in `ChatThread.tsx`) & focuses `<textarea aria-label="Message prompt">`.
   - Shows subtle toast: `"Install prompt ready — tap Send to start."` (never auto-sends!).
3. Add **`INSTALL BY AI`** button (clean DZ Ember outline pill with `Sparkles` icon, crisp on 360px phones without wrapping uglily!) on every card in:
   - `MarketplaceView.tsx` (MCP)
   - `SkillsLibraryView.tsx` (Skills)
   - `PluginsLibraryView.tsx` (Plugins)
   - `AgentsLibraryView.tsx` (Agents)
   - `ToolsLibraryView.tsx` (Tools)

---

### Phase 8 — Direct AI Library Access (Dedicated `opencode-runtime/src/freecode-library-mcp.ts`)
**Goal:** Keep `freecode-extras.ts` clean by registering all new direct install/uninstall/list/agents/tools AI tools in a focused `freecode-library-mcp.ts` module!

**Exact Changes:**
1. Create `opencode-runtime/src/freecode-library-mcp.ts`:
   - Shared `checkLibraryWritePermission(getPermissionMode, confirm, action)` helper (`Read Only` → throw clear block + suggest card hint; `Ask` → require `confirm: true`; `Full` → proceed!).
   - Registers all missing tools from the **26-tool matrix** (`mcp_install`, `mcp_uninstall`, `mcp_list_installed`, `mcp_inspect`, `skills_install`, `skills_uninstall`, `skills_list_installed`, `plugins_install`, `plugins_uninstall`, `plugins_list_installed`, `agents_search`, `agents_inspect`, `agents_suggest_install`, `agents_list_installed`, `agents_install`, `agents_uninstall`, `tools_library_search`, `tools_list_installed`, `tools_install`).
   - Every mutating tool emits its matching SSE event (`freecode.mcp.updated` / `freecode.skills.updated` / `freecode.plugins.updated` / `freecode.agents.updated` / `freecode.tools.updated`) and triggers `triggerUpstreamReload()` when needed!
2. Register `registerLibraryMcpTools(...)` inside `opencode-runtime/src/freecode-extensions.ts`.
3. Update `frontend/src/components/SuggestedInstallCard.tsx` to smart-route all **5 kinds** (`mcp`, `skill`, `plugin`, `agent`, `tool`) to their dedicated inspector + installer (+ add `Open in Library` shortcut!).
4. Add `opencode-runtime/tests/library-mcp-tools.test.ts` verifying:
   - All 26 tools register cleanly.
   - `Read Only` blocks all writes while allowing all reads.
   - `Ask` mode requires `confirm: true` on every install/uninstall.
   - `reusable-only` plugins and un-allowlisted Termux packages are blocked even in `Full` mode!
   - Every successful write emits the exact matching SSE event.

---

### Phase 9 — Full Verification Matrix & Release Gate
1. **Backend Tests:** `bun test opencode-runtime/tests/` — all 8 existing suites + 4 new suites (`library-index`, `agents-catalog`, `tools-catalog`, `library-mcp-tools`) → **100% pass, 0 fail**.
2. **TypeScript Check:** `cd frontend && node node_modules/typescript/bin/tsc --noEmit` → **0 errors**.
3. **DOM, CSS Token & Contract Audit:** `cd frontend && node node_modules/vitest/vitest.mjs run --testTimeout=15000` → all existing **82** + new `LibraryHubView`, `AgentsLibraryView`, `ToolsLibraryView`, `INSTALL BY AI` composer prefill, and `SuggestedInstallCard` 5-kind tests → **100% pass** (zero undefined `--fc-*` tokens, zero stock chrome!).
4. **Bundle Split Check:** `cd frontend && node node_modules/vite/bin/vite.js build`:
   - Confirm `MarketplaceView`, `SkillsLibraryView`, `PluginsLibraryView`, `AgentsLibraryView`, `ToolsLibraryView`, and `LibraryHubView` are **6 separate lazy chunks** with zero `modulepreload` in `app/src/main/assets/www/index.html`.
   - Confirm cold-boot `index-*.js < 500 kB`.
5. **Live Multi-Source Smoke Check:**
   - Verify all 5 catalogs return live `HTTP 200` data + local index counts populate cleanly (`MCP` 5,000+, `Skills` 1,000+, `Plugins` 150+, `Agents` 100+, `Tools` 50+).
6. **GitHub Actions CI Gate (after user push permission):**
   - `Unit & DOM Audit Tests` ✅ · `Build APK` ✅ · `Emulator Verification (phone)` ✅ · `Emulator Verification (tablet)` ✅ (`timeout-minutes: 20` + `disable-animations: true`!).
   - GitHub Release MUST include complete bulleted `## What's Changed` changelog with author, commit links, and `**Full Changelog**:` compare link!

---

## Error Recovery & Edge-Case Matrix

| Edge Case | Expected Bulletproof Behavior |
|---|---|
| User is offline / GitHub returns `403` rate-limit | Local persistent index (`freecode-library-index.ts`) serves cached entries in `<5ms` + shows amber `"Showing cached index (GitHub rate-limited)"` pill + link to Sign In with GitHub for `5,000 req/hr`. |
| Pack repo has custom default branch (`dev`, `trunk`, `canary`) | `codeload.github.com/<slug>/tar.gz/HEAD` fetches default branch directly with zero `api.github.com` hit. |
| Pack repo is `> 50 MB` or stalls mid-stream | `readResponseBytesWithLimit()` cancels immediately and fails cleanly in `<= 35s` without retrying `main`/`master`. |
| Pack repo has zero `SKILL.md` files | Clear error: `"No SKILL.md files found inside owner/repo. This repository may not be an Agent Skills pack."` |
| `INSTALL BY AI` tapped while previous session is streaming | Creates a **new** isolated session safely; previous streaming session continues uninterrupted in background! |
| AI tries to install `reusable-only` plugin or arbitrary `pkg` | Hard server guard rejects even in `Full` mode with clear explanation and suggests manual inspection. |
| Corrupt cache JSON file | `readCatalogCache` / `freecode-library-index.ts` catches parse error, ignores corrupt file, and rebuilds cleanly on next sync. |
| Duplicate `onRefreshHub()` on SSE | Only `App.tsx` calls `loadCapabilities()`; individual sub-library views only call their own `loadCatalog()`. |

---

## Expected File Map

| Phase | Files |
|---|---|
| **Phase 0 (`v1.0.61`)** | Already modified & verified: `freecode-skills-catalog.ts`, `freecode-extensions.ts`, `SkillsLibraryView.tsx`, `skills-catalog.test.ts` |
| **Phase 1 (`Library` Shell)** | `LibraryHubView.tsx` *(new)*, `WorkspaceHubModal.tsx`, `SkillsLibraryView.tsx`, `PluginsLibraryView.tsx`, `ui.test.tsx` |
| **Phase 2 (Auto-Indexer)** | `freecode-library-index.ts` *(new)*, `freecode-core-mcp.ts`, `freecode-extensions.ts`, `App.tsx`, `library-index.test.ts` *(new)* |
| **Phase 3 (MCP Huge)** | `freecode-marketplace.ts`, `MarketplaceView.tsx`, `marketplace.test.ts` |
| **Phase 4 (Skills + Plugins)** | `freecode-skills-catalog.ts`, `freecode-plugins-catalog.ts`, `skills-catalog.test.ts`, `plugins-catalog.test.ts` |
| **Phase 5 (Agents Library)** | `freecode-agents-catalog.ts` *(new)*, `AgentsLibraryView.tsx` *(new)*, `freecode-extensions.ts`, `opencodeClient.ts`, `agents-catalog.test.ts` *(new)* |
| **Phase 6 (Tools Library)** | `freecode-tools-catalog.ts` *(new)*, `ToolsLibraryView.tsx` *(new)*, `freecode-extensions.ts`, `opencodeClient.ts`, `tools-catalog.test.ts` *(new)* |
| **Phase 7 (`INSTALL BY AI`)** | `frontend/src/utils/installByAiPrompt.ts` *(new)*, `App.tsx`, `ChatThread.tsx`, all 5 library views |
| **Phase 8 (AI Direct Tools)** | `freecode-library-mcp.ts` *(new)*, `freecode-extensions.ts`, `SuggestedInstallCard.tsx`, `library-mcp-tools.test.ts` *(new)* |
| **Phase 9 (Full Verify)** | `ui.test.tsx`, full `bun test` + `tsc` + `vitest` + `vite build` + live smoke checks |

*(Zero `opencode/` submodule edits. Every existing fix from `v1.0.55`–`v1.0.61` and `next20.md`–`next22.md` is 100% preserved!)*
