import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export type MarketplaceKind = "mcp" | "skill" | "plugin"
export type MarketplaceCompat = "native" | "reusable-only" | "directory-only"

export interface MarketplaceEntry {
  id: string
  name: string
  description: string
  kind: MarketplaceKind
  source: string
  url: string
  compatibility: MarketplaceCompat
  compatNote?: string
  installCommand?: string
  mcpConfig?: Record<string, unknown>
  verified?: boolean
  envHints?: string[]
  isDirectory?: boolean
}

export interface DirectorySource {
  id: string
  name: string
  kind: MarketplaceKind
  url: string
  notes: string
  compatibility: MarketplaceCompat
}

export const CURATED_DIRECTORIES: DirectorySource[] = [
  // MCP directories
  { id: "dir-mcp-official", name: "Official MCP Registry", kind: "mcp", url: "https://registry.modelcontextprotocol.io", notes: "Primary live API source", compatibility: "native" },
  { id: "dir-mcp-glama", name: "Glama MCP Servers", kind: "mcp", url: "https://glama.ai/mcp/servers", notes: "Large directory with quality grades", compatibility: "native" },
  { id: "dir-mcp-pulsemcp", name: "PulseMCP", kind: "mcp", url: "https://www.pulsemcp.com/servers", notes: "Curated server directory", compatibility: "native" },
  { id: "dir-mcp-so", name: "mcp.so", kind: "mcp", url: "https://mcp.so", notes: "Community MCP listings", compatibility: "native" },
  { id: "dir-mcpservers-org", name: "mcpservers.org", kind: "mcp", url: "https://mcpservers.org", notes: "Tighter curated list", compatibility: "native" },
  { id: "dir-awesome-mcp", name: "awesome-mcp-servers", kind: "mcp", url: "https://github.com/punkpeye/awesome-mcp-servers", notes: "GitHub community index", compatibility: "native" },
  { id: "dir-mcp-ref", name: "MCP Reference Servers", kind: "mcp", url: "https://github.com/modelcontextprotocol/servers", notes: "Official reference examples", compatibility: "native" },
  { id: "dir-smithery", name: "Smithery", kind: "mcp", url: "https://smithery.ai", notes: "Directory only — hosted proxy and API ended Oct 31, 2026", compatibility: "directory-only" },
  // Skills directories
  { id: "dir-skills-anthropic", name: "anthropics/skills", kind: "skill", url: "https://github.com/anthropics/skills", notes: "Official SKILL.md repository", compatibility: "native" },
  { id: "dir-skills-openai", name: "openai/skills", kind: "skill", url: "https://github.com/openai/skills", notes: "Codex skills repository", compatibility: "native" },
  { id: "dir-skills-vercel", name: "vercel-labs/agent-skills", kind: "skill", url: "https://github.com/vercel-labs/agent-skills", notes: "React, Next.js & web design skills", compatibility: "native" },
  { id: "dir-skills-sh", name: "skills.sh", kind: "skill", url: "https://skills.sh", notes: "Directory ranked by installs", compatibility: "native" },
  { id: "dir-skillsmp", name: "SkillsMP", kind: "skill", url: "https://skillsmp.com", notes: "Independent skill search index", compatibility: "native" },
  { id: "dir-skills-voltagent", name: "VoltAgent/awesome-agent-skills", kind: "skill", url: "https://github.com/VoltAgent/awesome-agent-skills", notes: "Developer team skills index", compatibility: "native" },
  { id: "dir-skills-superpowers", name: "obra/superpowers", kind: "skill", url: "https://github.com/obra/superpowers", notes: "Coding workflow skills", compatibility: "native" },
  // Plugins directories
  { id: "dir-plugins-ecosystem", name: "OpenCode Ecosystem Plugins", kind: "plugin", url: "https://opencode.ai/docs/ecosystem#plugins", notes: "Native ecosystem plugin docs", compatibility: "native" },
  { id: "dir-plugins-awesome", name: "awesome-opencode", kind: "plugin", url: "https://github.com/awesome-opencode/awesome-opencode", notes: "Community plugin index", compatibility: "native" },
  { id: "dir-plugins-cafe", name: "opencode.cafe", kind: "plugin", url: "https://opencode.cafe", notes: "Community search directory", compatibility: "native" },
  { id: "dir-plugins-claude-mkt", name: "Claude Marketplace", kind: "plugin", url: "https://claude.com/marketplace/plugins", notes: "Skills & MCPs reusable; full plugin format differs", compatibility: "reusable-only" },
  { id: "dir-plugins-claude-off", name: "claude-plugins-official", kind: "plugin", url: "https://github.com/anthropics/claude-plugins-official", notes: "Skills & MCPs reusable; plugin wrapper incompatible", compatibility: "reusable-only" },
  { id: "dir-plugins-claude-com", name: "claude-plugins-community", kind: "plugin", url: "https://github.com/anthropics/claude-plugins-community", notes: "Skills & MCPs reusable; plugin wrapper incompatible", compatibility: "reusable-only" },
  { id: "dir-plugins-copilot", name: "awesome-copilot", kind: "plugin", url: "https://github.com/github/awesome-copilot", notes: "Reuse prompts/MCPs only", compatibility: "reusable-only" },
]

const SEED_ENTRIES: MarketplaceEntry[] = [
  {
    id: "mcp-sequential-thinking",
    name: "Sequential Thinking",
    description: "Structured step-by-step reasoning MCP reference server (stdio).",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-sequential-thinking",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-sequential-thinking"],
      enabled: true,
    },
  },
  {
    id: "mcp-memory",
    name: "Memory Knowledge Graph",
    description: "Persistent local knowledge-graph memory MCP server.",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-memory",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-memory"],
      enabled: true,
    },
  },
  {
    id: "mcp-filesystem",
    name: "Filesystem (Workspace)",
    description: "Sandboxed local filesystem access MCP server.",
    kind: "mcp",
    source: "modelcontextprotocol/servers",
    url: "https://github.com/modelcontextprotocol/servers",
    compatibility: "native",
    verified: true,
    installCommand: "npx -y @modelcontextprotocol/server-filesystem .",
    mcpConfig: {
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "."],
      enabled: true,
    },
  },
  {
    id: "mcp-nararouter",
    name: "NaraRouter MCP",
    description: "Remote NaraRouter MCP connector (uses {env:NARAROUTER_API_KEY}).",
    kind: "mcp",
    source: "router.bynara.id",
    url: "https://router.bynara.id/mcp",
    compatibility: "native",
    verified: true,
    envHints: ["NARAROUTER_API_KEY"],
    mcpConfig: {
      type: "remote",
      url: "https://router.bynara.id/mcp",
      headers: { Authorization: "Bearer {env:NARAROUTER_API_KEY}" },
      enabled: true,
    },
  },
  {
    id: "skill-anthropic-official",
    name: "Anthropic Official Skills",
    description: "Official SKILL.md collection for documents, frontend, and workflows.",
    kind: "skill",
    source: "anthropics/skills",
    url: "https://github.com/anthropics/skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add anthropics/skills",
  },
  {
    id: "skill-vercel-agent",
    name: "Vercel React & Web Skills",
    description: "React, Next.js, and modern web design agent skills.",
    kind: "skill",
    source: "vercel-labs/agent-skills",
    url: "https://github.com/vercel-labs/agent-skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add vercel-labs/agent-skills",
  },
  {
    id: "skill-openai-codex",
    name: "OpenAI Codex Skills",
    description: "Reusable coding & repository workflow skills.",
    kind: "skill",
    source: "openai/skills",
    url: "https://github.com/openai/skills",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add openai/skills",
  },
  {
    id: "skill-superpowers",
    name: "obra/superpowers",
    description: "Battle-tested TDD, planning, and debugging coding workflow skills.",
    kind: "skill",
    source: "obra/superpowers",
    url: "https://github.com/obra/superpowers",
    compatibility: "native",
    verified: true,
    installCommand: "npx skills add obra/superpowers",
  },
  {
    id: "plugin-awesome-opencode",
    name: "awesome-opencode Index",
    description: "Community plugins built natively for the runtime ecosystem.",
    kind: "plugin",
    source: "awesome-opencode/awesome-opencode",
    url: "https://github.com/awesome-opencode/awesome-opencode",
    compatibility: "native",
    verified: true,
  },
  {
    id: "plugin-claude-official",
    name: "Claude Plugins (Official)",
    description: "Inspect and reuse individual SKILL.md or MCP servers.",
    kind: "plugin",
    source: "anthropics/claude-plugins-official",
    url: "https://github.com/anthropics/claude-plugins-official",
    compatibility: "reusable-only",
    compatNote: "Claude plugin wrappers do not install directly; reuse their skills/MCPs separately.",
  },
  {
    id: "plugin-awesome-copilot",
    name: "awesome-copilot",
    description: "Prompt recipes and reusable MCP/skill references from GitHub.",
    kind: "plugin",
    source: "github/awesome-copilot",
    url: "https://github.com/github/awesome-copilot",
    compatibility: "reusable-only",
    compatNote: "Copilot plugin wrappers do not load directly; reuse individual skills/MCPs.",
  },
]

const CACHE_TTL_MS = 30 * 60 * 1000
const memoryCache = new Map<string, { ts: number; items: MarketplaceEntry[]; total?: number }>()

function getCacheFile(key: string): string {
  const dir = join(homedir(), ".cache", "freecode", "marketplace")
  mkdirSync(dir, { recursive: true })
  const safe = key.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)
  return join(dir, `${safe}.json`)
}

function readCache(key: string): { items: MarketplaceEntry[]; total?: number } | null {
  const mem = memoryCache.get(key)
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
    return { items: mem.items, total: mem.total }
  }
  try {
    const file = getCacheFile(key)
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      ts: number
      items: MarketplaceEntry[]
      total?: number
    }
    if (Date.now() - parsed.ts < CACHE_TTL_MS && Array.isArray(parsed.items)) {
      memoryCache.set(key, parsed)
      return { items: parsed.items, total: parsed.total }
    }
  } catch {
    // Ignore stale cache errors
  }
  return null
}

function writeCache(key: string, items: MarketplaceEntry[], total?: number) {
  const payload = { ts: Date.now(), items, total }
  memoryCache.set(key, payload)
  try {
    writeFileSync(getCacheFile(key), JSON.stringify(payload), "utf8")
  } catch {
    // Cache persistence is best-effort
  }
}

export async function fetchOfficialMcpRegistry(query: string, limit = 30): Promise<{ items: MarketplaceEntry[]; total?: number; live: boolean }> {
  const cleanQ = query.trim()
  const cacheKey = `mcp_reg_${cleanQ.toLowerCase()}_${limit}`
  const cached = readCache(cacheKey)
  if (cached) return { ...cached, live: true }

  try {
    const params = new URLSearchParams({
      limit: String(Math.min(50, Math.max(10, limit))),
      version: "latest",
    })
    if (cleanQ) params.set("search", cleanQ)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5000)
    const res = await fetch(`https://registry.modelcontextprotocol.io/v0/servers?${params.toString()}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    })
    clearTimeout(timer)
    if (!res.ok) return { items: [], live: false }
    const json = (await res.json()) as {
      servers?: Array<{
        server?: {
          name?: string
          description?: string
          repository?: { url?: string }
          remotes?: Array<{ url?: string; transportType?: string }>
          packages?: Array<{ identifier?: string; registryType?: string; environmentVariables?: Array<{ name?: string }> }>
        }
        name?: string
        description?: string
        repository?: { url?: string }
      }>
      metadata?: { totalCount?: number }
    }
    const rawList = Array.isArray(json.servers) ? json.servers : []
    const items: MarketplaceEntry[] = []
    for (const row of rawList) {
      const s = row.server ?? row
      const name = typeof s.name === "string" ? s.name.trim() : ""
      if (!name) continue
      const desc = typeof s.description === "string" ? s.description.trim() : "MCP server from Official Registry"
      const repoUrl = s.repository?.url || `https://registry.modelcontextprotocol.io`
      const remoteUrl = "remotes" in s && Array.isArray(s.remotes) ? s.remotes[0]?.url : undefined
      const pkg = "packages" in s && Array.isArray(s.packages) ? s.packages[0] : undefined
      const envHints = Array.isArray(pkg?.environmentVariables)
        ? pkg!.environmentVariables!.map((e) => e.name || "").filter(Boolean)
        : []
      const installCmd = pkg?.identifier ? `npx -y ${pkg.identifier}` : undefined
      const mcpConfig: Record<string, unknown> | undefined = remoteUrl
        ? { type: "remote", url: remoteUrl, enabled: true }
        : pkg?.identifier
          ? { type: "local", command: ["npx", "-y", pkg.identifier], enabled: true }
          : undefined
      items.push({
        id: `reg-${name.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        name,
        description: desc,
        kind: "mcp",
        source: "Official MCP Registry",
        url: remoteUrl || repoUrl,
        compatibility: "native",
        verified: true,
        installCommand: installCmd,
        mcpConfig,
        envHints,
      })
    }
    const total = json.metadata?.totalCount
    writeCache(cacheKey, items, total)
    return { items, total, live: true }
  } catch {
    return { items: [], live: false }
  }
}

async function fetchGithubDirEntries(
  ownerRepo: string,
  subPath: string,
  kind: "mcp" | "skill" | "plugin",
): Promise<{ items: MarketplaceEntry[]; live: boolean }> {
  const cacheKey = `gh_dir_${ownerRepo.replace("/", "_")}_${subPath || "root"}_${kind}`
  const cached = readCache(cacheKey)
  if (cached) return { items: cached.items, live: true }
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4500)
    const apiPath = subPath
      ? `https://api.github.com/repos/${ownerRepo}/contents/${subPath}`
      : `https://api.github.com/repos/${ownerRepo}/contents`
    const res = await fetch(apiPath, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "FREE-CODE-Android-App",
      },
    })
    clearTimeout(timer)
    if (!res.ok) return { items: [], live: false }
    const raw = (await res.json()) as Array<{ name?: string; type?: string; html_url?: string }>
    if (!Array.isArray(raw)) return { items: [], live: false }
    const items: MarketplaceEntry[] = []
    for (const entry of raw) {
      if (entry.type !== "dir" || !entry.name || entry.name.startsWith(".")) continue
      const safeName = entry.name.trim()
      items.push({
        id: `gh-${kind}-${ownerRepo.replace("/", "-")}-${safeName.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
        name: safeName,
        description:
          kind === "skill"
            ? `Skill from ${ownerRepo}/${subPath}/${safeName}`
            : `Reference ${kind.toUpperCase()} package from ${ownerRepo}`,
        kind,
        source: ownerRepo,
        url: entry.html_url || `https://github.com/${ownerRepo}/tree/main/${subPath}/${safeName}`,
        compatibility: "native",
        installCommand:
          kind === "skill"
            ? `npx skills add ${ownerRepo}`
            : kind === "mcp"
              ? `npx -y @modelcontextprotocol/server-${safeName}`
              : undefined,
        mcpConfig:
          kind === "mcp"
            ? { type: "local", command: ["npx", "-y", `@modelcontextprotocol/server-${safeName}`], enabled: true }
            : undefined,
      })
    }
    writeCache(cacheKey, items, items.length)
    return { items, live: items.length > 0 }
  } catch {
    return { items: [], live: false }
  }
}

async function fetchGithubIndex(kind: "all" | "mcp" | "skill" | "plugin"): Promise<{ items: MarketplaceEntry[]; live: boolean }> {
  const jobs: Array<Promise<{ items: MarketplaceEntry[]; live: boolean }>> = []
  if (kind === "all" || kind === "mcp") {
    jobs.push(fetchGithubDirEntries("modelcontextprotocol/servers", "src", "mcp"))
  }
  if (kind === "all" || kind === "skill") {
    jobs.push(fetchGithubDirEntries("anthropics/skills", "skills", "skill"))
    jobs.push(fetchGithubDirEntries("vercel-labs/agent-skills", "skills", "skill"))
    jobs.push(fetchGithubDirEntries("openai/skills", "skills", "skill"))
  }
  const results = await Promise.all(jobs)
  const items: MarketplaceEntry[] = []
  let live = false
  for (const r of results) {
    if (r.live) live = true
    items.push(...r.items)
  }
  return { items, live }
}

export async function queryMarketplaceCatalog(opts: {
  kind?: string
  q?: string
  limit?: number
  cursor?: string
}): Promise<{
  items: MarketplaceEntry[]
  directories: DirectorySource[]
  liveRegistryConnected: boolean
  githubLiveConnected: boolean
  totalMcpRegistry?: number
  totalItems: number
  nextCursor?: string
}> {
  const kind = opts.kind === "mcp" || opts.kind === "skill" || opts.kind === "plugin" ? opts.kind : "all"
  const q = (opts.q || "").trim().toLowerCase()
  const limit = Math.min(60, Math.max(10, opts.limit || 30))
  const offset = Math.max(0, Number.parseInt(opts.cursor || "0", 10) || 0)

  let liveItems: MarketplaceEntry[] = []
  let githubItems: MarketplaceEntry[] = []
  let liveRegistryConnected = false
  let githubLiveConnected = false
  let totalMcpRegistry: number | undefined

  const tasks: Array<Promise<void>> = []
  if (kind === "all" || kind === "mcp") {
    tasks.push(
      fetchOfficialMcpRegistry(q, Math.max(limit, 50)).then((reg) => {
        liveItems = reg.items
        liveRegistryConnected = reg.live
        totalMcpRegistry = reg.total
      }),
    )
  }
  tasks.push(
    fetchGithubIndex(kind).then((gh) => {
      githubItems = gh.items
      githubLiveConnected = gh.live
    }),
  )
  await Promise.all(tasks)

  const combined: MarketplaceEntry[] = []
  const seen = new Set<string>()
  for (const item of [...SEED_ENTRIES, ...liveItems, ...githubItems]) {
    if (kind !== "all" && item.kind !== kind) continue
    if (q) {
      const hay = `${item.name} ${item.description} ${item.source} ${item.kind}`.toLowerCase()
      if (!hay.includes(q)) continue
    }
    if (seen.has(item.id)) continue
    seen.add(item.id)
    combined.push(item)
  }

  const dirs = CURATED_DIRECTORIES.filter((d) => {
    if (kind !== "all" && d.kind !== kind) return false
    if (!q) return true
    return `${d.name} ${d.notes} ${d.url}`.toLowerCase().includes(q)
  })

  const pageItems = combined.slice(offset, offset + limit)
  const nextOffset = offset + pageItems.length
  return {
    items: pageItems,
    directories: dirs,
    liveRegistryConnected,
    githubLiveConnected,
    totalMcpRegistry,
    totalItems: combined.length,
    nextCursor: nextOffset < combined.length ? String(nextOffset) : undefined,
  }
}

export async function inspectMarketplaceItem(url: string): Promise<{
  ok: boolean
  url: string
  warning: string
  envHints: string[]
  readmePreview?: string
}> {
  const envHints: string[] = []
  let readmePreview: string | undefined
  const ghMatch = url.match(/github\.com\/([^/]+)\/([^/#?]+)/i)
  if (ghMatch) {
    const owner = ghMatch[1]
    const repo = ghMatch[2].replace(/\.git$/, "")
    for (const branch of ["main", "master"]) {
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 3500)
        const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`, {
          signal: ctrl.signal,
        })
        clearTimeout(timer)
        if (r.ok) {
          const text = await r.text()
          readmePreview = text.slice(0, 1200)
          const matches = text.match(/\b[A-Z][A-Z0-9_]{2,}(?:_API_KEY|_TOKEN|_SECRET)\b/g) || []
          for (const m of matches) {
            if (!envHints.includes(m)) envHints.push(m)
          }
          break
        }
      } catch {
        // Ignore network errors during preview
      }
    }
  }
  return {
    ok: true,
    url,
    warning:
      "Third-party tools can execute commands or access network resources. Always review scripts, source repo, and required API keys before installing.",
    envHints: envHints.slice(0, 12),
    readmePreview,
  }
}
