/**
 * Dedicated Agents Library backend catalog (next23.md Phase 5).
 *
 * Completely separate from MCP, Skills, Plugins, and Tools. Reuses only generic
 * helpers from `freecode-catalog-shared.ts` and `freecode-library-index.ts`.
 *
 * 4 parallel live sources:
 *  1. VoltAgent/awesome-claude-code-subagents (`HEAD/README.md`, 6h cache)
 *  2. msitarzewski/agency-agents (`HEAD/README.md`, 6h cache)
 *  3. Curated Official & Role Presets (agentsmd/agents.md, Security, Architect, Laravel, React, QA, DevOps)
 *  4. GitHub Live Search (`topic:agents-md`, `topic:subagents`, `"AGENTS.md" template`, `per_page=100`)
 *
 * Installs strictly as single markdown files into `~/.config/opencode/agents/<safe-slug>.md`
 * (zero `npx`, SSRF-safe, 256 KB cap, symlink/traversal containment).
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"
import {
  AWESOME_CACHE_TTL_MS,
  CATALOG_CACHE_TTL_MS,
  buildGithubHeaders,
  fetchWithTimeout,
  isSafeGithubSlug,
  normalizeGithubRepoKey,
  readCatalogCache,
  writeCatalogCache,
} from "./freecode-catalog-shared"
import {
  registerLibrarySyncRunner,
  scheduleBackgroundSync,
  searchLocalIndex,
  upsertIndexItems,
} from "./freecode-library-index"

export type AgentFormat = "agents-md" | "subagent" | "persona"
export type AgentFilter = "all" | "official" | "subagent" | "persona" | "agents-md" | "installed"

export interface AgentCatalogEntry {
  id: string
  name: string
  description: string
  source: string
  sources: string[]
  url: string
  repoSlug: string
  filePath?: string
  format: AgentFormat
  category?: string
  stars?: number
  verified?: boolean
  estTokens?: number
  modelHint?: string
  toolsHint?: string[]
  updatedAt?: string
  presetContent?: string
}

export interface AgentDirectorySource {
  id: string
  name: string
  url: string
  notes: string
  official?: boolean
}

export interface AgentCatalogResponse {
  items: AgentCatalogEntry[]
  directories: AgentDirectorySource[]
  awesomeLive: boolean
  githubLive: boolean
  officialLive: boolean
  installedSlugs: string[]
  totalItems: number
  sourceCounts: { official: number; awesome: number; github: number }
  nextCursor?: string
}

export interface AgentInspectResult {
  url: string
  repoSlug?: string
  filePath?: string
  branch?: string
  fileType: "AGENTS.md" | "agent.md" | "README.md" | "preset" | "none"
  role?: string
  modelHint?: string
  toolsHint: string[]
  estTokens: number
  preview: string
  warning: string
}

const CACHE_NS = "agents-catalog"
const MAX_AGENT_MD_BYTES = 256 * 1024

export const AWESOME_AGENT_FEEDS = [
  {
    id: "voltagent-subagents",
    label: "VoltAgent/awesome-claude-code-subagents",
    repoSlug: "VoltAgent/awesome-claude-code-subagents",
    sourceTag: "subagents",
    defaultFormat: "subagent" as AgentFormat,
    url: "https://raw.githubusercontent.com/VoltAgent/awesome-claude-code-subagents/HEAD/README.md",
  },
  {
    id: "agency-agents",
    label: "msitarzewski/agency-agents",
    repoSlug: "msitarzewski/agency-agents",
    sourceTag: "agency-agents",
    defaultFormat: "persona" as AgentFormat,
    url: "https://raw.githubusercontent.com/msitarzewski/agency-agents/HEAD/README.md",
  },
] as const

export const GITHUB_AGENT_QUERIES = [
  "topic:agents-md",
  "topic:subagents",
  "\"AGENTS.md\" template",
] as const

export const AGENT_DIRECTORIES: AgentDirectorySource[] = [
  {
    id: "dir-agents-md",
    name: "agentsmd/agents.md",
    url: "https://github.com/agentsmd/agents.md",
    notes: "Open standard for AGENTS.md instructions",
    official: true,
  },
  {
    id: "dir-voltagent-subagents",
    name: "VoltAgent/awesome-claude-code-subagents",
    url: "https://github.com/VoltAgent/awesome-claude-code-subagents",
    notes: "Curated subagent markdown library",
  },
  {
    id: "dir-agency-agents",
    name: "msitarzewski/agency-agents",
    url: "https://github.com/msitarzewski/agency-agents",
    notes: "Specialized role-based coding personas",
  },
  {
    id: "dir-collabnix-agents",
    name: "collabnix/awesome-ai-coding-agents",
    url: "https://github.com/collabnix/awesome-ai-coding-agents",
    notes: "Community AI coding agents catalog",
  },
]

const NON_CONTENT_SECTIONS = new Set([
  "contents",
  "table of contents",
  "legend",
  "contributing",
  "contribute",
  "license",
  "faq",
  "sponsors",
  "star history",
  "acknowledgements",
  "acknowledgments",
  "about",
  "installation",
  "how to install",
  "getting started",
])

export const OFFICIAL_AGENT_PRESETS: AgentCatalogEntry[] = [
  {
    id: "agent-preset-agents-md-standard",
    name: "AGENTS.md (Standard Lean)",
    description: "Minimal high-signal AGENTS.md template following the open agentsmd/agents.md specification.",
    source: "agentsmd/agents.md",
    sources: ["Official"],
    url: "https://github.com/agentsmd/agents.md",
    repoSlug: "agentsmd/agents.md",
    format: "agents-md",
    category: "Standard",
    verified: true,
    estTokens: 160,
    presetContent: `---
name: agents-md-standard
description: Lean repository instructions following agentsmd/agents.md
mode: all
---
# Repository Instructions

- Keep changes minimal, focused, and matched to existing codebase conventions.
- Run the narrowest relevant tests and type checks before reporting completion.
- Never hardcode secrets, tokens, or destructive shell commands.
- Summarize modified files, verification commands, and remaining risks concisely.
`,
  },
  {
    id: "agent-preset-security-reviewer",
    name: "Security Reviewer",
    description: "Audits auth, SSRF, injection, secret leaks, path traversal, and permission boundaries.",
    source: "FREE-CODE Official",
    sources: ["Official"],
    url: "https://github.com/dzshowrav/FREE-CODE",
    repoSlug: "dzshowrav/FREE-CODE",
    format: "subagent",
    category: "Security",
    verified: true,
    estTokens: 155,
    toolsHint: ["read", "grep", "glob"],
    presetContent: `---
name: security-reviewer
description: Read-only security auditor for auth, injection, SSRF, secrets, and traversal
mode: subagent
---
# Security Reviewer

Review diffs and files for:
1. Authentication/authorization bypasses on every new endpoint.
2. Command injection, shell string interpolation, and unsafe archive extraction.
3. SSRF against internal IPs or untrusted hostnames.
4. Secret leaks in logs, errors, configs, or client bundles.
5. Path traversal and symlink escape on filesystem writes/deletes.

Report concrete file/line findings ordered by severity with minimal fix proposals.
`,
  },
  {
    id: "agent-preset-react-ts-architect",
    name: "React & TypeScript Architect",
    description: "Specializes in strict TS types, lazy bundle splitting, accessibility, and responsive mobile UI.",
    source: "FREE-CODE Official",
    sources: ["Official"],
    url: "https://github.com/dzshowrav/FREE-CODE",
    repoSlug: "dzshowrav/FREE-CODE",
    format: "persona",
    category: "Frontend",
    verified: true,
    estTokens: 140,
    presetContent: `---
name: react-ts-architect
description: Frontend architect for React, TypeScript, bundle budgets, and mobile UX
mode: subagent
---
# React & TypeScript Architect

Focus on:
- Keeping cold-boot JS entry lean via React.lazy() + Suspense + ErrorBoundary.
- Strict TypeScript types without unsafe casts or duplicate state.
- Responsive mobile-first layouts (360px+ phones), keyboard focus, and ARIA roles.
- Clean design-token usage with full light/dark theme parity.
`,
  },
  {
    id: "agent-preset-laravel-php-specialist",
    name: "Laravel / PHP Specialist",
    description: "Modern PHP 8.2+ & Laravel expert covering Eloquent, queues, FormRequests, and Pest/PHPUnit.",
    source: "FREE-CODE Official",
    sources: ["Official"],
    url: "https://github.com/dzshowrav/FREE-CODE",
    repoSlug: "dzshowrav/FREE-CODE",
    format: "persona",
    category: "Backend",
    verified: true,
    estTokens: 135,
    presetContent: `---
name: laravel-php-specialist
description: Modern PHP 8.2+ and Laravel architecture, queries, and testing specialist
mode: subagent
---
# Laravel / PHP Specialist

- Prefer strict types, FormRequests, Policies, and eager loading to avoid N+1 queries.
- Wrap multi-step writes in DB transactions and keep controllers thin.
- Cover new behavior with focused Feature/Unit tests before finishing.
`,
  },
  {
    id: "agent-preset-qa-auditor",
    name: "QA & Regression Auditor",
    description: "Finds edge cases, flaky async timing, missing assertions, and full-sync gaps.",
    source: "FREE-CODE Official",
    sources: ["Official"],
    url: "https://github.com/dzshowrav/FREE-CODE",
    repoSlug: "dzshowrav/FREE-CODE",
    format: "subagent",
    category: "QA",
    verified: true,
    estTokens: 130,
    presetContent: `---
name: qa-auditor
description: Finds edge cases, race conditions, flaky tests, and regression gaps
mode: subagent
---
# QA & Regression Auditor

- Verify empty, error, offline, rate-limited, and boundary inputs.
- Check async race conditions, stale closures, and duplicate fetches.
- Ensure frontend UI state and backend persistence/events stay 100% synced.
`,
  },
  {
    id: "agent-preset-devops-engineer",
    name: "DevOps & CI Engineer",
    description: "Hardens GitHub Actions workflows, timeouts, caching, reproducibility, and release notes.",
    source: "FREE-CODE Official",
    sources: ["Official"],
    url: "https://github.com/dzshowrav/FREE-CODE",
    repoSlug: "dzshowrav/FREE-CODE",
    format: "subagent",
    category: "DevOps",
    verified: true,
    estTokens: 125,
    presetContent: `---
name: devops-engineer
description: CI/CD workflow reliability, timeouts, caching, and release automation
mode: subagent
---
# DevOps & CI Engineer

- Always set explicit job timeouts and concurrency cancellation on CI workflows.
- Pin critical actions/versions and verify checksums before running downloaded binaries.
- Ensure every release includes a complete What's Changed changelog.
`,
  },
]

const AGENT_SECURITY_WARNING =
  "Third-party agent prompts and AGENTS.md templates steer AI reasoning, tool selection, and code edits. Review the full markdown instructions and token footprint before installing."

export function getAgentsInstallDir(): string {
  const cfgDir =
    process.env.OPENCODE_CONFIG_DIR?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "opencode")
  return join(cfgDir, "agents")
}

export function sanitizeAgentSlug(raw: string): string {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 80)
  if (!cleaned || cleaned === "." || cleaned === "..") return ""
  return cleaned
}

export function estimateAgentTokens(text: string): number {
  const len = String(text || "").trim().length
  return len > 0 ? Math.ceil(len / 4) : 0
}

function isSafeRelativeAgentPath(subPath?: string): string | undefined {
  if (!subPath) return undefined
  const trimmed = subPath.trim().replace(/^\/+|\/+$/g, "")
  if (!trimmed) return undefined
  const segments = trimmed.split("/")
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("\\") || !/^[a-zA-Z0-9._@+-]+$/.test(seg)) {
      return undefined
    }
  }
  return segments.join("/")
}

export function parseGithubAgentUrl(rawUrl: string): {
  repoSlug: string
  branch?: string
  filePath?: string
} | null {
  const trimmed = String(rawUrl || "").trim()
  if (!/^https?:\/\/github\.com\//i.test(trimmed)) return null
  if (/(?:\.\.|%2e%2e|\\)/i.test(trimmed)) return null
  try {
    const u = new URL(trimmed)
    const parts = u.pathname.split("/").filter(Boolean)
    if (parts.length < 2) return null
    const owner = parts[0]
    const repo = parts[1].replace(/\.git$/i, "")
    const repoSlug = `${owner}/${repo}`
    if (!isSafeGithubSlug(repoSlug)) return null
    if (parts.length >= 4 && (parts[2] === "blob" || parts[2] === "tree")) {
      const branch = parts[3]
      const rawPath = parts.slice(4).join("/")
      const filePath = isSafeRelativeAgentPath(rawPath)
      if (rawPath && !filePath) return null
      return { repoSlug, branch, ...(filePath ? { filePath } : {}) }
    }
    return { repoSlug }
  } catch {
    return null
  }
}

export function parseAgentFrontmatterHints(markdown: string): {
  role?: string
  modelHint?: string
  toolsHint: string[]
} {
  const text = String(markdown || "")
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return { toolsHint: [] }
  const block = m[1]
  let role: string | undefined
  let modelHint: string | undefined
  const toolsHint: string[] = []
  for (const line of block.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/)
    if (!kv) continue
    const k = kv[1].toLowerCase()
    const v = kv[2].trim().replace(/^["']|["']$/g, "")
    if ((k === "role" || k === "name") && !role) role = v
    else if (k === "model" && !modelHint) modelHint = v
    else if (k === "tools" || k === "allowed-tools" || k === "allowed_tools") {
      const cleaned = v.replace(/^\[|\]$/g, "")
      for (const tok of cleaned.split(/[, ]+/)) {
        const t = tok.trim().replace(/^["']|["']$/g, "")
        if (t && !toolsHint.includes(t)) toolsHint.push(t)
      }
    }
  }
  return { role, modelHint, toolsHint }
}

export function parseAwesomeAgentsMarkdown(
  markdown: string,
  sourceLabel: string,
  sourceTag: string,
  defaultFormat: AgentFormat = "subagent",
  defaultRepoSlug?: string,
): AgentCatalogEntry[] {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n")
  const items: AgentCatalogEntry[] = []
  const seen = new Set<string>()
  let currentCategory = ""
  let skipSection = false

  const pushEntry = (rawName: string, rawHref: string, rawDesc: string) => {
    const cleanName = rawName.replace(/[*_`]/g, "").replace(/<[^>]+>/g, "").trim()
    const href = rawHref.trim()
    if (!cleanName || !href) return
    if (/^(SPONSORS|CONTRIBUTING|LICENSE|README|SECURITY|CHANGELOG)\.md$/i.test(href)) return

    let url = href
    let parsed: { repoSlug: string; branch?: string; filePath?: string } | null = null
    if (/^https?:\/\/github\.com\//i.test(href)) {
      parsed = parseGithubAgentUrl(href)
    } else if (
      defaultRepoSlug &&
      isSafeGithubSlug(defaultRepoSlug) &&
      /\.md$/i.test(href) &&
      !href.startsWith("http") &&
      !href.startsWith("#")
    ) {
      const safeRel = isSafeRelativeAgentPath(href.replace(/^\.\//, ""))
      if (!safeRel) return
      parsed = { repoSlug: defaultRepoSlug, filePath: safeRel }
      url = `https://github.com/${defaultRepoSlug}/blob/main/${safeRel}`
    }
    if (!parsed) return
    if (/awesome-claude-code-subagents$|agency-agents$/i.test(parsed.repoSlug) && !parsed.filePath) return

    const key = `${parsed.repoSlug.toLowerCase()}::${(parsed.filePath || "").toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)

    const isAgentsMd = /agents\.md/i.test(`${cleanName} ${parsed.filePath || ""} ${rawDesc}`)
    const format: AgentFormat = isAgentsMd ? "agents-md" : defaultFormat
    const desc = (rawDesc.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim() || `Agent definition from ${parsed.repoSlug}`).slice(0, 280)
    const idBase = parsed.filePath ? `${parsed.repoSlug}-${parsed.filePath}` : parsed.repoSlug

    items.push({
      id: `agent-${sourceTag}-${sanitizeAgentSlug(idBase)}`,
      name: cleanName,
      description: desc,
      source: sourceLabel,
      sources: [sourceTag],
      url,
      repoSlug: parsed.repoSlug,
      ...(parsed.filePath ? { filePath: parsed.filePath } : {}),
      format,
      ...(currentCategory ? { category: currentCategory } : {}),
      estTokens: estimateAgentTokens(desc) + 250,
    })
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const heading = line.match(/^#{2,4}\s+(?:<[^>]+>\s*)?(.+)$/)
    if (heading) {
      const cat = heading[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim()
      const lower = cat.toLowerCase().replace(/^[^\w]+/, "").trim()
      skipSection = NON_CONTENT_SECTIONS.has(lower) || lower.startsWith("table of contents")
      if (!skipSection && cat.length > 0 && cat.length <= 64) {
        currentCategory = cat.replace(/^[\p{Extended_Pictographic}\s]+/u, "").trim() || cat
      }
      continue
    }
    if (skipSection) continue

    // 1. Markdown bullet: `- [**name**](url-or-relative.md) - description`
    const bullet = line.match(
      /^[-*]\s+(?:\*\*|__)?\[([^\]]+)\]\(([^)\s]+)\)(?:\*\*|__)?(?:\s*[-–—:]\s*(.+))?$/,
    )
    if (bullet) {
      pushEntry(bullet[1], bullet[2], bullet[3] || "")
      continue
    }

    // 2. Markdown table row (agency-agents): `| icon [Name](path.md) | desc | use case |`
    if (line.startsWith("|")) {
      const cols = line.split("|").map((c) => c.trim()).filter(Boolean)
      if (cols.length >= 2 && !/^[-:\s]+$/.test(cols[0])) {
        const cellLink = cols[0].match(/\[([^\]]+)\]\(([^)\s]+)\)/)
        if (cellLink && (/\.md$/i.test(cellLink[2]) || /^https?:\/\/github\.com\//i.test(cellLink[2]))) {
          const desc = cols.slice(1).filter((c) => c.length > 2).join(" — ")
          pushEntry(cellLink[1], cellLink[2], desc)
        }
      }
    }
  }
  return items
}

function getAgentMergeKey(entry: AgentCatalogEntry): string {
  const repo = normalizeGithubRepoKey(entry.url) || entry.repoSlug.toLowerCase()
  const fp = (entry.filePath || "").trim().toLowerCase()
  if (entry.presetContent) return `preset:${entry.id.toLowerCase()}`
  return fp ? `${repo}::${fp}` : repo
}

export function dedupeAndMergeAgentEntries(entries: AgentCatalogEntry[]): AgentCatalogEntry[] {
  const map = new Map<string, AgentCatalogEntry>()
  for (const entry of entries) {
    const key = getAgentMergeKey(entry)
    const prev = map.get(key)
    if (!prev) {
      map.set(key, {
        ...entry,
        sources: Array.from(new Set(entry.sources && entry.sources.length > 0 ? entry.sources : [entry.source])),
      })
      continue
    }
    const mergedSources = Array.from(
      new Set([...prev.sources, ...(entry.sources && entry.sources.length > 0 ? entry.sources : [entry.source])]),
    )
    map.set(key, {
      ...prev,
      name: entry.verified && !prev.verified ? entry.name : prev.name,
      description:
        entry.description.length > prev.description.length && prev.description.startsWith("Agent definition from ")
          ? entry.description
          : prev.description,
      sources: mergedSources,
      category: prev.category || entry.category,
      stars: Math.max(prev.stars || 0, entry.stars || 0) || undefined,
      verified: Boolean(prev.verified || entry.verified),
      estTokens: prev.estTokens || entry.estTokens,
      filePath: prev.filePath || entry.filePath,
      updatedAt: prev.updatedAt || entry.updatedAt,
      presetContent: prev.presetContent || entry.presetContent,
    })
  }
  return Array.from(map.values())
}

export function listInstalledAgentSlugs(dirOverride?: string): string[] {
  const dir = dirOverride || getAgentsInstallDir()
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".md") && !f.startsWith("."))
      .map((f) => f.replace(/\.md$/i, ""))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

async function fetchAwesomeAgentsIndex(
  forceRefresh = false,
): Promise<{ items: AgentCatalogEntry[]; live: boolean }> {
  const results = await Promise.all(
    AWESOME_AGENT_FEEDS.map(async (feed) => {
      const cacheKey = `awesome_${feed.id}`
      if (!forceRefresh) {
        const cached = readCatalogCache<AgentCatalogEntry[]>(CACHE_NS, cacheKey, AWESOME_CACHE_TTL_MS)
        if (cached && cached.length > 0) return { items: cached, live: true }
      }
      const urls = [
        feed.url,
        feed.url.replace("/HEAD/", "/main/"),
        feed.url.replace("/HEAD/", "/master/"),
      ]
      for (const url of urls) {
        try {
          const res = await fetchWithTimeout(url, { headers: { "User-Agent": "FREE-CODE-Android-App" } }, 7500)
          if (!res.ok) continue
          const md = await res.text()
          const items = parseAwesomeAgentsMarkdown(md, feed.label, feed.sourceTag, feed.defaultFormat, feed.repoSlug)
          if (items.length > 0) {
            writeCatalogCache(CACHE_NS, cacheKey, items)
            return { items, live: true }
          }
        } catch {
          // Try next branch
        }
      }
      return { items: [], live: false }
    }),
  )
  const combined: AgentCatalogEntry[] = []
  let live = false
  for (const r of results) {
    if (r.live) live = true
    combined.push(...r.items)
  }
  return { items: dedupeAndMergeAgentEntries(combined), live }
}

async function fetchGithubAgentsSearch(
  query: string,
  forceRefresh = false,
  page = 1,
  sincePushed?: string,
): Promise<{ items: AgentCatalogEntry[]; live: boolean }> {
  const qNorm = query.trim().toLowerCase()
  const safePage = Math.min(10, Math.max(1, Math.floor(page || 1)))
  const perPage = 100
  const pushedFilter = sincePushed && /^\d{4}-\d{2}-\d{2}$/.test(sincePushed) ? ` pushed:>${sincePushed}` : ""
  const cacheKey = `gh_agents_${qNorm || "multitopic"}_p${safePage}${pushedFilter ? `_${sincePushed}` : ""}`
  if (!forceRefresh) {
    const cached = readCatalogCache<AgentCatalogEntry[]>(CACHE_NS, cacheKey, CATALOG_CACHE_TTL_MS)
    if (cached) return { items: cached, live: true }
  }
  const queries = qNorm
    ? [`${query.trim()} AGENTS.md OR subagent in:name,description,topics${pushedFilter}`]
    : GITHUB_AGENT_QUERIES.map((q) => `${q}${pushedFilter}`)
  let anyOk = false
  const collected: AgentCatalogEntry[] = []

  await Promise.all(
    queries.map(async (searchQuery) => {
      try {
        const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(searchQuery)}&sort=stars&order=desc&per_page=${perPage}&page=${safePage}`
        const res = await fetchWithTimeout(url, { headers: buildGithubHeaders() }, 7000)
        if (!res.ok) return
        anyOk = true
        const data = (await res.json()) as {
          items?: Array<{
            full_name?: string
            name?: string
            description?: string
            html_url?: string
            stargazers_count?: number
            updated_at?: string
            topics?: string[]
          }>
        }
        for (const repo of data.items || []) {
          const slug = repo.full_name?.trim() || ""
          if (!slug || !isSafeGithubSlug(slug)) continue
          const desc = (repo.description || `Agent repository ${slug}`).trim().slice(0, 280)
          const blob = `${repo.name} ${desc} ${(repo.topics || []).join(" ")}`.toLowerCase()
          const format: AgentFormat = /agents\.md|agents-md/.test(blob)
            ? "agents-md"
            : /subagent/.test(blob)
              ? "subagent"
              : "persona"
          collected.push({
            id: `agent-gh-${sanitizeAgentSlug(slug)}`,
            name: repo.name || slug,
            description: desc,
            source: slug,
            sources: ["GitHub"],
            url: repo.html_url || `https://github.com/${slug}`,
            repoSlug: slug,
            format,
            stars: typeof repo.stargazers_count === "number" ? repo.stargazers_count : undefined,
            updatedAt: repo.updated_at,
          })
        }
      } catch {
        // Ignore single query failure when others succeed
      }
    }),
  )
  if (!anyOk) return { items: [], live: false }
  const merged = dedupeAndMergeAgentEntries(collected)
  writeCatalogCache(CACHE_NS, cacheKey, merged)
  return { items: merged, live: true }
}

function agentIndexKey(item: Record<string, unknown>): string {
  if (typeof item.presetContent === "string" && item.presetContent) {
    return `preset:${String(item.id || "").toLowerCase()}`
  }
  const url = typeof item.url === "string" ? item.url : ""
  const fp = typeof item.filePath === "string" ? item.filePath.trim().toLowerCase() : ""
  const repo = normalizeGithubRepoKey(url) || String(item.repoSlug || "").toLowerCase()
  return fp ? `${repo}::${fp}` : repo || String(item.id || "").toLowerCase()
}

let agentsIndexerRegistered = false
export function initAgentsLibraryIndexer(): void {
  if (agentsIndexerRegistered) return
  agentsIndexerRegistered = true
  registerLibrarySyncRunner("agents", async ({ mode, lastPushedCursor }) => {
    const [awesomeRes, ghRes] = await Promise.all([
      fetchAwesomeAgentsIndex(mode === "full"),
      fetchGithubAgentsSearch("", mode === "full", 1, mode === "incremental" ? lastPushedCursor : undefined),
    ])
    const merged = dedupeAndMergeAgentEntries([
      ...OFFICIAL_AGENT_PRESETS,
      ...awesomeRes.items,
      ...ghRes.items,
    ])
    return {
      items: merged as unknown as Array<Record<string, unknown>>,
      lastPushedCursor: new Date().toISOString().slice(0, 10),
      getKey: agentIndexKey,
    }
  })
}

export async function queryAgentsCatalog(opts: {
  q?: string
  filter?: string
  limit?: number
  cursor?: string
  forceRefresh?: boolean
  agentsDirOverride?: string
} = {}): Promise<AgentCatalogResponse> {
  const q = String(opts.q || "").trim()
  const qLower = q.toLowerCase()
  const filter: AgentFilter =
    opts.filter === "official" ||
    opts.filter === "subagent" ||
    opts.filter === "persona" ||
    opts.filter === "agents-md" ||
    opts.filter === "installed"
      ? opts.filter
      : "all"
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100)
  const offset = Math.max(Number(opts.cursor) || 0, 0)
  const forceRefresh = Boolean(opts.forceRefresh)

  initAgentsLibraryIndexer()
  const localIndexed = searchLocalIndex<AgentCatalogEntry & Record<string, unknown>>("agents", q).items
  scheduleBackgroundSync("agents")

  const [awesomeRes, ghRes] = await Promise.all([
    fetchAwesomeAgentsIndex(forceRefresh),
    fetchGithubAgentsSearch(q, forceRefresh, 1),
  ])

  const liveCombined = dedupeAndMergeAgentEntries([
    ...OFFICIAL_AGENT_PRESETS,
    ...awesomeRes.items,
    ...ghRes.items,
  ])
  if (liveCombined.length > 0) {
    try {
      upsertIndexItems(
        "agents",
        liveCombined as unknown as Array<Record<string, unknown>>,
        { mode: "incremental", getKey: agentIndexKey, emit: false },
      )
    } catch {
      // ignore disk errors
    }
  }

  const merged = dedupeAndMergeAgentEntries([...liveCombined, ...localIndexed])
  const installedSlugs = listInstalledAgentSlugs(opts.agentsDirOverride)
  const installedSet = new Set(installedSlugs.map((s) => s.toLowerCase()))

  const isInstalled = (item: AgentCatalogEntry): boolean => {
    const candidates = [
      sanitizeAgentSlug(item.name),
      sanitizeAgentSlug(item.filePath ? item.filePath.split("/").pop() || "" : ""),
      sanitizeAgentSlug(item.repoSlug.split("/").pop() || ""),
      sanitizeAgentSlug(item.id.replace(/^agent-preset-/, "")),
    ].filter(Boolean)
    return candidates.some((c) => installedSet.has(c))
  }

  let filtered = merged
  if (qLower) {
    const tokens = qLower.split(/\s+/).filter(Boolean)
    filtered = filtered.filter((item) => {
      const hay = `${item.name} ${item.description} ${item.repoSlug} ${item.category || ""} ${item.format}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }
  if (filter === "official") {
    filtered = filtered.filter((item) => Boolean(item.verified))
  } else if (filter === "subagent") {
    filtered = filtered.filter((item) => item.format === "subagent")
  } else if (filter === "persona") {
    filtered = filtered.filter((item) => item.format === "persona")
  } else if (filter === "agents-md") {
    filtered = filtered.filter((item) => item.format === "agents-md")
  } else if (filter === "installed") {
    filtered = filtered.filter(isInstalled)
  }

  filtered.sort((a, b) => {
    if (Boolean(b.verified) !== Boolean(a.verified)) return Number(Boolean(b.verified)) - Number(Boolean(a.verified))
    const starDiff = (b.stars || 0) - (a.stars || 0)
    if (starDiff !== 0) return starDiff
    return a.name.localeCompare(b.name)
  })

  const page = filtered.slice(offset, offset + limit)
  const nextOffset = offset + page.length
  const nextCursor = nextOffset < filtered.length ? String(nextOffset) : undefined

  return {
    items: page,
    directories: AGENT_DIRECTORIES,
    awesomeLive: awesomeRes.live,
    githubLive: ghRes.live,
    officialLive: true,
    installedSlugs,
    totalItems: filtered.length,
    sourceCounts: {
      official: OFFICIAL_AGENT_PRESETS.length,
      awesome: awesomeRes.items.length,
      github: ghRes.items.length,
    },
    ...(nextCursor ? { nextCursor } : {}),
  }
}

async function fetchRawAgentMarkdown(
  repoSlug: string,
  filePath?: string,
  preferredBranch?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; url: string; branch: string; fileType: AgentInspectResult["fileType"] } | null> {
  if (!isSafeGithubSlug(repoSlug)) return null
  const branches = Array.from(new Set([preferredBranch, "HEAD", "main", "master"].filter((b): b is string => Boolean(b))))
  const safePath = isSafeRelativeAgentPath(filePath)
  const paths: Array<{ path: string; type: AgentInspectResult["fileType"] }> = []
  if (safePath) {
    if (safePath.toLowerCase().endsWith(".md")) {
      paths.push({ path: safePath, type: safePath.toUpperCase().endsWith("AGENTS.MD") ? "AGENTS.md" : "agent.md" })
    } else {
      paths.push({ path: `${safePath}/AGENTS.md`, type: "AGENTS.md" })
      paths.push({ path: `${safePath}/README.md`, type: "README.md" })
    }
  } else {
    paths.push({ path: "AGENTS.md", type: "AGENTS.md" })
    paths.push({ path: "README.md", type: "README.md" })
  }

  for (const cand of paths) {
    for (const branch of branches) {
      const url = `https://raw.githubusercontent.com/${repoSlug}/${branch}/${cand.path}`
      if (!url.startsWith("https://raw.githubusercontent.com/")) continue
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 7000)
        const res = await fetchImpl(url, {
          signal: ctrl.signal,
          headers: { "User-Agent": "FREE-CODE-Android-App" },
        })
        clearTimeout(timer)
        if (!res.ok) continue
        const text = await res.text()
        if (Buffer.byteLength(text, "utf8") > MAX_AGENT_MD_BYTES) {
          return {
            text: text.slice(0, MAX_AGENT_MD_BYTES),
            url,
            branch,
            fileType: cand.type,
          }
        }
        return { text, url, branch, fileType: cand.type }
      } catch {
        // try next candidate
      }
    }
  }
  return null
}

export async function inspectAgentUpstream(
  rawUrl: string,
  filePathArg?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AgentInspectResult> {
  const url = String(rawUrl || "").trim()
  const preset = OFFICIAL_AGENT_PRESETS.find((p) => p.url === url || p.id === rawUrl)
  if (preset && preset.presetContent && !filePathArg) {
    const hints = parseAgentFrontmatterHints(preset.presetContent)
    return {
      url: preset.url,
      repoSlug: preset.repoSlug,
      fileType: "preset",
      role: hints.role || preset.name,
      modelHint: hints.modelHint,
      toolsHint: hints.toolsHint,
      estTokens: estimateAgentTokens(preset.presetContent),
      preview: preset.presetContent,
      warning: AGENT_SECURITY_WARNING,
    }
  }

  const parsed = parseGithubAgentUrl(url)
  if (!parsed) {
    return {
      url,
      fileType: "none",
      toolsHint: [],
      estTokens: 0,
      preview: "",
      warning: AGENT_SECURITY_WARNING,
    }
  }

  const filePath = isSafeRelativeAgentPath(filePathArg) || parsed.filePath
  const fetched = await fetchRawAgentMarkdown(parsed.repoSlug, filePath, parsed.branch, fetchImpl)
  if (!fetched) {
    return {
      url,
      repoSlug: parsed.repoSlug,
      ...(filePath ? { filePath } : {}),
      fileType: "none",
      toolsHint: [],
      estTokens: 0,
      preview: "",
      warning: AGENT_SECURITY_WARNING,
    }
  }

  const hints = parseAgentFrontmatterHints(fetched.text)
  return {
    url: fetched.url,
    repoSlug: parsed.repoSlug,
    ...(filePath ? { filePath } : {}),
    branch: fetched.branch,
    fileType: fetched.fileType,
    role: hints.role,
    modelHint: hints.modelHint,
    toolsHint: hints.toolsHint,
    estTokens: estimateAgentTokens(fetched.text),
    preview: fetched.text.slice(0, 4000),
    warning: AGENT_SECURITY_WARNING,
  }
}

export async function installAgentDirect(opts: {
  id?: string
  name?: string
  url?: string
  repoSlug?: string
  filePath?: string
  branch?: string
  content?: string
  agentsDirOverride?: string
  fetchImpl?: typeof fetch
}): Promise<{
  ok: boolean
  status?: number
  id?: string
  path?: string
  estTokens?: number
  error?: string
}> {
  const agentsDir = opts.agentsDirOverride || getAgentsInstallDir()
  const preset = OFFICIAL_AGENT_PRESETS.find(
    (p) => (opts.id && p.id === opts.id) || (opts.url && p.url === opts.url && p.name === opts.name),
  )

  let markdown = typeof opts.content === "string" && opts.content.trim() ? opts.content : preset?.presetContent || ""
  let slugSeed =
    opts.name ||
    preset?.name ||
    (opts.filePath ? opts.filePath.split("/").pop() : "") ||
    (opts.repoSlug ? opts.repoSlug.split("/").pop() : "") ||
    opts.id ||
    ""

  if (!markdown) {
    const parsedUrl = opts.url ? parseGithubAgentUrl(opts.url) : null
    const repoSlug = (opts.repoSlug && isSafeGithubSlug(opts.repoSlug) ? opts.repoSlug.trim() : "") || parsedUrl?.repoSlug || ""
    if (!repoSlug) {
      return { ok: false, status: 400, error: "Valid GitHub owner/repo or preset content required to install agent." }
    }
    const filePath = isSafeRelativeAgentPath(opts.filePath) || parsedUrl?.filePath
    const fetched = await fetchRawAgentMarkdown(repoSlug, filePath, opts.branch || parsedUrl?.branch, opts.fetchImpl || fetch)
    if (!fetched) {
      return { ok: false, status: 404, error: `Could not locate agent markdown file in ${repoSlug}.` }
    }
    markdown = fetched.text
    if (!slugSeed) slugSeed = filePath ? filePath.split("/").pop() || repoSlug.split("/")[1] : repoSlug.split("/")[1]
  }

  if (Buffer.byteLength(markdown, "utf8") > MAX_AGENT_MD_BYTES) {
    return { ok: false, status: 413, error: `Agent markdown exceeds 256 KB safety limit.` }
  }

  const slug = sanitizeAgentSlug(slugSeed)
  if (!slug) {
    return { ok: false, status: 400, error: "Invalid agent slug." }
  }

  mkdirSync(agentsDir, { recursive: true })
  const baseReal = realpathSync(agentsDir)
  const targetPath = resolve(baseReal, `${slug}.md`)
  if (!targetPath.startsWith(baseReal + sep)) {
    return { ok: false, status: 400, error: "Refused path outside agents directory." }
  }
  if (existsSync(targetPath) && lstatSync(targetPath).isSymbolicLink()) {
    return { ok: false, status: 400, error: "Refused to overwrite symlink inside agents directory." }
  }

  writeFileSync(targetPath, markdown, "utf8")
  return {
    ok: true,
    id: slug,
    path: targetPath,
    estTokens: estimateAgentTokens(markdown),
  }
}

export function uninstallAgent(
  rawId: string,
  dirOverride?: string,
): { ok: boolean; status?: number; removed?: string; error?: string } {
  const input = String(rawId || "").trim()
  if (!input || input.includes("/") || input.includes("\\") || input.includes("..")) {
    return { ok: false, status: 400, error: "Invalid agent id." }
  }
  const slug = sanitizeAgentSlug(input)
  if (!slug) {
    return { ok: false, status: 400, error: "Invalid agent id." }
  }
  const agentsDir = dirOverride || getAgentsInstallDir()
  if (!existsSync(agentsDir)) {
    return { ok: false, status: 404, error: `Agent "${slug}" not found.` }
  }
  const baseReal = realpathSync(agentsDir)
  const target = resolve(baseReal, `${slug}.md`)
  if (!target.startsWith(baseReal + sep)) {
    return { ok: false, status: 400, error: "Refused path outside agents directory." }
  }
  if (!existsSync(target)) {
    return { ok: false, status: 404, error: `Agent "${slug}" not found.` }
  }
  if (lstatSync(target).isSymbolicLink()) {
    return { ok: false, status: 400, error: "Refused to remove symlink outside containment." }
  }
  const realTarget = realpathSync(target)
  if (!realTarget.startsWith(baseReal + sep)) {
    return { ok: false, status: 400, error: "Refused target escaping agents directory." }
  }
  rmSync(target)
  return { ok: true, removed: slug }
}
