# FREE-CODE 3-System Separate Live Libraries Plan (`next22.md`)

> **Core Principle (Zero Mixing / Zero Gojamil):**
> **MCP**, **Skills**, and **Plugins** are **3 completely separate, dedicated live ecosystems** — each with its own:
> - Backend catalog module (zero giant monolith)
> - Authenticated REST endpoints
> - Dedicated SSE event (`freecode.mcp.updated` / `freecode.skills.updated` / `freecode.plugins.updated`)
> - Dedicated lazy-loaded React view inside `WorkspaceHubModal.tsx` (zero cold-boot JS weight)
> - Dedicated `freecode-core` AI MCP tools (100% bidirectional live sync with UI)
> - Dedicated unit & DOM tests
>
> **Hard Rules:**
> - Zero `opencode/` submodule edits.
> - Zero blind config guessing (always inspect real upstream README / `SKILL.md` / `package.json`).
> - Mandatory Security Review Modal before every third-party install.
> - All REST routes guarded by `isAuthorized(req, opts.password)`.
> - Strict traversal & slug validation (`/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/`) on every install/uninstall path.

---

## Clean Separation Architecture

```mermaid
flowchart TB
  subgraph HUB["WorkspaceHubModal (3 Separate Tabs — Zero Mixing)"]
    T_MCP["MCP Library (MarketplaceView.tsx)"]
    T_SK["Skills Tab (SkillsLibraryView.tsx)"]
    T_PL["Plugins Tab (PluginsLibraryView.tsx)"]
  end

  subgraph API["Dedicated Auth-Protected Endpoints"]
    A_MCP["/api/experimental/marketplace/*"]
    A_SK["/api/experimental/skills-library/*"]
    A_PL["/api/experimental/plugins-library/*"]
  end

  subgraph BE["Separate Backend Modules"]
    B_SH["freecode-catalog-shared.ts (cache, GitHub auth, URL norm, dedupe)"]
    B_MCP["freecode-marketplace.ts (MCP Only)"]
    B_SK["freecode-skills-catalog.ts (Skills Only)"]
    B_PL["freecode-plugins-catalog.ts (Plugins Only)"]
  end

  subgraph SSE["Dedicated Live SSE Events"]
    E_MCP["freecode.mcp.updated"]
    E_SK["freecode.skills.updated"]
    E_PL["freecode.plugins.updated"]
  end

  T_MCP <--> A_MCP <--> B_MCP
  T_SK <--> A_SK <--> B_SK
  T_PL <--> A_PL <--> B_PL
  B_MCP --> B_SH
  B_SK --> B_SH
  B_PL --> B_SH
  B_MCP --> E_MCP
  B_SK --> E_SK
  B_PL --> E_PL
```

---

## Side-by-Side Comparison of the 3 Separate Systems

| Dimension | **MCP Library** *(Already Built ✅)* | **Skills Library** *(New)* | **Plugins Library** *(New)* |
|---|---|---|---|
| **Backend Module** | `freecode-marketplace.ts` | `freecode-skills-catalog.ts` | `freecode-plugins-catalog.ts` |
| **REST Prefix** | `/api/experimental/marketplace/*` | `/api/experimental/skills-library/*` | `/api/experimental/plugins-library/*` |
| **SSE Event** | `freecode.mcp.updated` | `freecode.skills.updated` | `freecode.plugins.updated` |
| **Frontend View (Lazy)** | `MarketplaceView.tsx` *(MCP only!)* | `SkillsLibraryView.tsx` | `PluginsLibraryView.tsx` |
| **Hub Tab** | `marketplace` *(rename label: `MCP Library`)* | `skills` *(Installed + Discover)* | `plugins` *(Installed + Discover)* |
| **Live Sources** | 1. Official MCP Registry<br>2. GitHub `mcp-server`<br>3. `awesome-mcp-servers`<br>4. npm MCP | 1. Official Dirs (`anthropics`, `vercel-labs`, `openai`, `obra/superpowers`)<br>2. GitHub (`topic:agent-skills` / `SKILL.md`)<br>3. `VoltAgent/awesome-agent-skills` README<br>4. npm skill packs | 1. `awesome-opencode/awesome-opencode` README<br>2. GitHub (`topic:opencode-plugin` / `opencode plugin`)<br>3. npm (`opencode-plugin` / `opencode-`)<br>4. Reusable-only indexes (`claude-plugins-official`, `awesome-copilot`) |
| **Filter Chips** | `All` \| `Remote` \| `Local` \| `Android Ready` \| `Official` | `All` \| `Official` \| `Single Skill` \| `Pack` \| `Workflow` \| `Installed` | `All` \| `Native` \| `Official` \| `Reusable Only` \| `Installed` |
| **Upstream Inspector** | README JSON/CLI + `package.json` | Real **`SKILL.md` frontmatter + body** (`name`, `description`, `triggers`, required tools/bins) | Real **`package.json` + `README.md`** (hooks, permissions, env hints, compatibility) |
| **Android-Safe Install** | Direct node launch + repair + 0600 secrets vault | **Direct raw `SKILL.md` / repo fetch** primary fallback (when `npx skills add` is slow/fails on Termux!) | Strict config write + update check + clean remove + restart banner |
| **Discover Card Actions** | `Installed · Active / Attention` + `Connect`/`Disconnect`/`Auth`/`Repair`/`Remove` | `Installed` + `Activate` / `View SKILL.md` / `Remove` | `Installed · Active` + `Check Update` / `Remove` |
| **AI Tools (`freecode-core`)** | `marketplace_search` *(keep alias)* + `suggest_install` | `skills_search`, `skills_inspect`, `skills_suggest_install` | `plugins_search`, `plugins_inspect`, `plugins_suggest_install` |

---

## Phase 1 — Shared Tiny Helpers (`freecode-catalog-shared.ts`) + Clean MCP Boundary

### Goal
Extract ONLY generic reusable utilities — zero domain mixing! Keep all MCP behavior **100% unchanged** (`16/16` backend tests & `79/79` frontend tests stay GREEN).

### Exact Changes
1. Create `opencode-runtime/src/freecode-catalog-shared.ts`:
   - `readCatalogCache<T>(key, ttlMs)` & `writeCatalogCache<T>(key, payload)` (`~/.cache/freecode/marketplace/`)
   - `normalizeGithubRepoKey(rawUrl?: string): string | null`
   - `buildGithubHeaders(): Record<string, string>` (auto-attaches `getActiveCredentialForGit()` token if signed in!)
   - `fetchWithTimeout(url, init, timeoutMs)`
   - `extractEnvHints(text: string): string[]` (scans `*_API_KEY|*_TOKEN|*_SECRET|*_PASSWORD`)
   - `isSafeGithubSlug(slug: string): boolean` (`/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/`)
2. Update `opencode-runtime/src/freecode-marketplace.ts` to import those shared helpers (keep MCP exports & `queryMarketplaceCatalog` backward-compatible).
3. Add `"freecode.skills.updated"` and `"freecode.plugins.updated"` to `CORE_SSE_EVENTS` in `opencode-runtime/src/freecode-core-mcp.ts`.

### Verification
- `bun test opencode-runtime/tests/marketplace.test.ts` passes with zero regression.

---

## Phase 2 — Skills Backend (`opencode-runtime/src/freecode-skills-catalog.ts`)

### Dedicated Sources (4 Parallel Live Sources)
1. **Official Repos:** `anthropics/skills/skills`, `vercel-labs/agent-skills/skills`, `openai/skills/skills`, `obra/superpowers`
2. **GitHub Live Search:** `api.github.com/search/repositories` (`${q} agent skill` / `topic:agent-skills`, sorted by stars, uses GitHub auth token!)
3. **Zero-Limit README Index:** `VoltAgent/awesome-agent-skills` `README.md` (6h cache, pure `parseAwesomeSkillsMarkdown()` function!)
4. **npm Search:** `registry.npmjs.org/-/v1/search` (`${q} agent skills` / `claude skill`)

### Dedicated Types & Helpers
- `SkillCatalogEntry`: `{ id, name, description, source, sources[], url, repoSlug, skillPath?, format: "single" | "pack", category?, stars?, verified?, androidReady: boolean, requiredBins?: string[], envHints?: string[], updatedAt? }`
- `parseSkillFrontmatter(markdown: string)`: extracts YAML frontmatter (`name`, `description`, `license`, `triggers`, `allowed-tools`) + body preview + detected shell/bin dependencies (`php`, `python`, `node`, `docker`, etc.).
- `inspectSkillUpstream(url, skillPath?)`: fetches real `SKILL.md` (or repo `README.md` if pack) from `main`/`master` and returns structured preview + safety warning + env hints.
- `installSkillDirect(opts)`:
  - **Primary safe path for single `SKILL.md`:** downloads raw `SKILL.md` directly into `~/.config/opencode/skills/<safe-slug>/SKILL.md` (instant, zero npm/npx overhead, works cleanly on native Termux!).
  - **Pack path:** validates strict `owner/repo` slug → runs `npx -y skills add <slug>` with Termux shebang patch fallback.
  - Emits `freecode.skills.updated` (`{ action: "installed", id, path }`)!
- `uninstallSkill(id)`: removes safely ONLY inside `~/.config/opencode/skills/` (strict canonical `resolve` path containment check — zero traversal!) and emits `freecode.skills.updated` (`{ action: "removed", id }`).

### Dedicated REST Endpoints (`freecode-extensions.ts`)
- `GET /api/experimental/skills-library/catalog?q=&filter=&limit=&cursor=&refresh=`
- `POST /api/experimental/skills-library/inspect`
- `POST /api/experimental/skills-library/install`
- `POST /api/experimental/skills-library/uninstall`

### Verification
- New `opencode-runtime/tests/skills-catalog.test.ts`:
  - `parseAwesomeSkillsMarkdown`
  - `parseSkillFrontmatter`
  - Cross-source dedupe/merge
  - Path containment guard in `uninstallSkill`

---

## Phase 3 — Skills Dedicated Frontend (`SkillsLibraryView.tsx`) & AI Tools

### UI (`frontend/src/components/SkillsLibraryView.tsx` — Lazy-Loaded!)
- Replaces the basic skills block inside `WorkspaceHubModal.tsx` `tab === "skills"` (keeping existing `Activate` / `View SKILL.md` flow intact!).
- **Top Sub-Sections:**
  1. **Installed Skills** (compact cards with `Activate`, `View SKILL.md`, `Remove`)
  2. **Discover Skills** (search bar + refresh button + skill-only filter chips: `All Skills` | `Official` | `Single Skill` | `Pack` | `Workflow` | `Installed`)
  3. **4-Source Live Status Strip:** `Official` · `GitHub` · `awesome-skills` · `npm` (exact counts!)
  4. **Card Badges:** `Official`, `Single` / `Pack`, `★ stars`, `category`, `Installed` pill (replaces `Review & Install` with `Activate` / `Remove`!)
  5. **Mandatory Security Review Modal:** displays parsed **`SKILL.md` frontmatter** (`name`, `description`, `allowed-tools`), required bins/env vars, full raw preview, and **`Direct Download (Fast)`** vs **`Pack Install`** note!
  6. **Skills-Only Directories** section (`anthropics/skills`, `openai/skills`, `vercel-labs/agent-skills`, `skills.sh`, `SkillsMP`, `VoltAgent/awesome-agent-skills`, `obra/superpowers`).
- Subscribes dynamically to **`freecode.skills.updated`** SSE (zero manual reload!).

### Client & AI Sync
- `frontend/src/api/opencodeClient.ts`: `getSkillsCatalog`, `inspectSkillItem`, `installSkillItem`, `uninstallSkillItem`.
- `opencode-runtime/src/freecode-extras.ts` (or dedicated `freecode-library-mcp.ts`):
  - `skills_search({ q, filter, limit })`
  - `skills_inspect({ url, skillPath })`
  - `skills_suggest_install({ id, name, url, reason, format })` (emits suggestion card → opens Skills Security Review Modal!)

---

## Phase 4 — Plugins Backend (`opencode-runtime/src/freecode-plugins-catalog.ts`)

### Dedicated Sources (4 Parallel Live Sources)
1. **Zero-Limit README Index:** `awesome-opencode/awesome-opencode` `README.md` (6h cache, pure `parseAwesomeOpencodeMarkdown()`!)
2. **GitHub Live Search:** `api.github.com/search/repositories` (`topic:opencode-plugin` / `${q} opencode plugin`, sorted by stars, GitHub auth token!)
3. **npm Live Search:** `registry.npmjs.org/-/v1/search` (`${q} opencode plugin` / `opencode-plugin`, 0 API rate-limit!)
4. **Reusable-Only Indexes:** `anthropics/claude-plugins-official`, `anthropics/claude-plugins-community`, `github/awesome-copilot` (strictly tagged `compatibility: "reusable-only"` so users never mistakenly expect unsupported wrapper loading!)

### Dedicated Types & Helpers
- `PluginCatalogEntry`: `{ id, name, description, source, sources[], url, packageName?, version?, compatibility: "native" | "reusable-only", compatNote?, category?, stars?, verified?, envHints?: string[], updatedAt? }`
- `inspectPluginUpstream(url, packageName?)`: fetches real `package.json` (npm registry or raw GitHub) + `README.md` preview → detects `main`/`exports`, `peerDependencies`, `keywords`, `envHints`, and warns if wrapper format is `reusable-only`.
- `installPluginEntry(pkgSpec)`: validates strict npm package name or GitHub repo spec, writes cleanly into `opencode.json` `plugins[]` (no duplicate!), emits `freecode.plugins.updated` (`{ action: "installed", package }`), returns `{ restartRequired: true }`.
- `uninstallPluginEntry(pkgSpec)`: removes exact entry from `opencode.json` `plugins[]`, emits `freecode.plugins.updated` (`{ action: "removed", package }`), returns `{ restartRequired: true }`.

### Dedicated REST Endpoints (`freecode-extensions.ts`)
- `GET /api/experimental/plugins-library/catalog?q=&filter=&limit=&cursor=&refresh=`
- `POST /api/experimental/plugins-library/inspect`
- `POST /api/experimental/plugins-library/install`
- `POST /api/experimental/plugins-library/uninstall`
- `POST /api/experimental/plugins-library/update`

### Verification
- New `opencode-runtime/tests/plugins-catalog.test.ts`:
  - `parseAwesomeOpencodeMarkdown`
  - Strict npm package spec validation (blocks shell injection / invalid specs)
  - `reusable-only` tagging guard
  - Cross-source dedupe/merge

---

## Phase 5 — Plugins Dedicated Frontend (`PluginsLibraryView.tsx`) & AI Tools

### UI (`frontend/src/components/PluginsLibraryView.tsx` — Lazy-Loaded!)
- Replaces the basic plugins block inside `WorkspaceHubModal.tsx` `tab === "plugins"` (keeps existing `Check Updates` / `Update All` / manual `Add Plugin` flow intact!).
- **Top Sub-Sections:**
  1. **Installed Plugins** (compact cards with version badge, `Update Available` pill, `Remove`, and subtle `Restart engine to apply` banner when pending!)
  2. **Discover Plugins** (search bar + refresh + plugin-only filter chips: `All Plugins` | `Native` | `Official` | `Reusable Only` | `Installed`)
  3. **Live Source Status Strip:** `awesome-opencode` · `GitHub` · `npm` · `Reusable Indexes`
  4. **Card Badges:** `Native` / `Reusable Only`, `Official`, `★ stars`, `vX.Y.Z`, `category`, `Installed` pill (with `Remove` / `Update`!)
  5. **Mandatory Security Review Modal:** shows parsed `package.json` metadata (`name`, `version`, `peerDependencies`), `envHints`, `README.md` preview, and clear `Reusable Only` warning if applicable!
  6. **Plugins-Only Directories** section (`OpenCode Ecosystem Plugins`, `awesome-opencode`, `opencode.cafe`, `Claude Marketplace`, `claude-plugins-official`, `awesome-copilot`).
- Subscribes dynamically to **`freecode.plugins.updated`** SSE (zero manual reload!).

### Client & AI Sync
- `frontend/src/api/opencodeClient.ts`: `getPluginsCatalog`, `inspectPluginItem`, `installPluginItem`, `uninstallPluginItem`, `updatePluginItems`.
- `freecode-core` AI tools:
  - `plugins_search({ q, filter, limit })`
  - `plugins_inspect({ url, packageName })`
  - `plugins_suggest_install({ id, name, url, packageName, reason })`

---

## Phase 6 — Clean Up MCP Library Tab (`MarketplaceView.tsx` Becomes MCP-Only!)

### Goal
Zero overlap! Now that Skills and Plugins each have their own dedicated live tabs:
1. Inside `frontend/src/components/MarketplaceView.tsx`:
   - Remove the mixed `All` / `Skills` / `Plugins` kind tabs (`FILTER_TABS`).
   - Hard-scope `MarketplaceView` strictly to `kind: "mcp"` (keeping all 4-source live MCP discovery, transport filters, README config extractor, Docker badges, `Installed · Active / Attention` badges, quick actions, and Security Review Modal!).
   - Show **MCP-only** Ecosystem Directories.
2. In `WorkspaceHubModal.tsx`:
   - Label the `marketplace` tab cleanly as **`MCP Library`** (or place `MCP` / `MCP Library` / `Skills` / `Plugins` cleanly).
   - Keep `SkillsLibraryView`, `PluginsLibraryView`, and `MarketplaceView` **all independently `React.lazy()`** inside `<Suspense>` + `<ErrorBoundary>`!

---

## Phase 7 — Full Verification Matrix

1. **Backend Tests:**
   - `bun test opencode-runtime/tests/` (existing 16 + new `skills-catalog.test.ts` + `plugins-catalog.test.ts`).
2. **Frontend Typecheck, Tests & Build:**
   - `node node_modules/typescript/bin/tsc --noEmit` (0 errors)
   - `node node_modules/vitest/vitest.mjs run --testTimeout=15000` (all existing 79 + new `SkillsLibraryView` + `PluginsLibraryView` + MCP-only `MarketplaceView` + CSS token guard!)
   - `node node_modules/vite/bin/vite.js build` (verify cold-boot `index-*.js` stays `< 500 kB` — all 3 libraries are lazy chunks!)
3. **Live Smoke Tests:**
   - Skills: `querySkillsCatalog({ q: "react" })` — confirm live multi-source + `SKILL.md` frontmatter parse.
   - Plugins: `queryPluginsCatalog({ q: "" })` — confirm live `awesome-opencode` + GitHub + npm + `reusable-only` tagging.
   - MCP: `queryMarketplaceCatalog({ kind: "mcp", q: "postgres" })` — confirm zero regression.
4. **Update `SuggestedInstallCard.tsx`** so AI suggestions route `mcp` → MCP inspector, `skill` → Skills inspector (`SKILL.md`), and `plugin` → Plugins inspector (`package.json`)!

---

## Expected Files to Create / Modify

| Phase | Files |
|---|---|
| **Phase 1 (Shared)** | `opencode-runtime/src/freecode-catalog-shared.ts` *(new)*, `opencode-runtime/src/freecode-marketplace.ts`, `opencode-runtime/src/freecode-core-mcp.ts` |
| **Phase 2 (Skills BE)** | `opencode-runtime/src/freecode-skills-catalog.ts` *(new)*, `opencode-runtime/src/freecode-extensions.ts`, `opencode-runtime/tests/skills-catalog.test.ts` *(new)* |
| **Phase 3 (Skills FE + AI)** | `frontend/src/components/SkillsLibraryView.tsx` *(new)*, `frontend/src/components/WorkspaceHubModal.tsx`, `frontend/src/api/opencodeClient.ts`, `opencode-runtime/src/freecode-extras.ts`, `frontend/src/test/ui.test.tsx` |
| **Phase 4 (Plugins BE)** | `opencode-runtime/src/freecode-plugins-catalog.ts` *(new)*, `opencode-runtime/src/freecode-extensions.ts`, `opencode-runtime/tests/plugins-catalog.test.ts` *(new)* |
| **Phase 5 (Plugins FE + AI)** | `frontend/src/components/PluginsLibraryView.tsx` *(new)*, `frontend/src/components/WorkspaceHubModal.tsx`, `frontend/src/api/opencodeClient.ts`, `opencode-runtime/src/freecode-extras.ts`, `frontend/src/test/ui.test.tsx` |
| **Phase 6 (MCP Cleanup)** | `frontend/src/components/MarketplaceView.tsx`, `frontend/src/components/SuggestedInstallCard.tsx`, `frontend/src/components/WorkspaceHubModal.tsx`, `frontend/src/test/ui.test.tsx` |

*(Zero modifications to `opencode/` submodule. Each of the 3 systems stays clean, small, lazy-loaded, and independently testable.)*
